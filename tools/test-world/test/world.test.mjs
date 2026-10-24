import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateLevel, validateChunk, validateWorld, sanitize, settings, rules } from '../validate.mjs';
import { T, get, readGzip, writeGzip } from '../nbt.mjs';
import { writeRegion } from '../anvil.mjs';

const tag = (t, v) => ({t, v});
const compound = entries => tag(T.compound, new Map(Object.entries(entries)));
const str = v => tag(T.string, v);
function level() {
  return {
    WorldGenSettings: {seed: 0n, generate_features: 0, dimensions: {'minecraft:overworld': {
      type: 'minecraft:overworld', generator: {type: 'minecraft:flat', settings: structuredClone(settings)}
    }}},
    GameRules: {...rules, randomTickSpeed: '3'}, GameType: 1, allowCommands: 1,
    Difficulty: 2, SpawnX: 0, SpawnY: -60, SpawnZ: 0, DayTime: 6000n,
    raining: 0, thundering: 0, DataPacks: {Enabled: ['vanilla', 'mod:terralith', 'file/mod-test-world'], Disabled: []}
  };
}
function chunk() {
  const palette = ['bedrock', 'dirt', 'grass_block', 'air'].map(b => new Map([['Name', str(`minecraft:${b}`)]]));
  const words = new BigInt64Array(256);
  for (let i = 0; i < 4096; i++) {
    const y = i >> 8, index = y === 0 ? 0 : y < 3 ? 1 : y === 3 ? 2 : 3;
    words[i >> 4] |= BigInt(index) << BigInt((i % 16) * 4);
  }
  return compound({xPos: tag(T.int, 64), zPos: tag(T.int, 64), Status: str('minecraft:full'),
    sections: tag(T.list, {of: T.compound, items: [compound({Y: tag(T.byte, -4),
      biomes: compound({palette: tag(T.list, {of:T.string, items:['minecraft:plains']})}),
      block_states: compound({palette: tag(T.list, {of:T.compound, items:palette}), data: tag(T.longArray, words)})
    }).v]}), structures: compound({starts: compound({})}), block_entities: tag(T.list, {of:T.compound, items:[]})});
}
test('properties-only Terralith regression is rejected; explicit dimension succeeds', () => {
  const d = level(); validateLevel(d);
  d.WorldGenSettings.dimensions['minecraft:overworld'].generator = {type:'minecraft:noise', settings:'minecraft:overworld'};
  assert.throws(() => validateLevel(d), /minecraft:flat/);
});
test('disabled or lower-priority override, structures and spawning fail closed', () => {
  for (const mutate of [d => d.DataPacks.Enabled.pop(), d => d.DataPacks.Enabled.push('mod:terralith'),
    d => d.DataPacks.Disabled.push('file/mod-test-world'), d => d.WorldGenSettings.generate_features = 1,
    d => d.GameRules.doMobSpawning = 'true', d => d.WorldGenSettings.dimensions['minecraft:overworld'].generator.settings.features = true]) {
    const d = level(); mutate(d); assert.throws(() => validateLevel(d));
  }
});
test('every block is decoded; water, extra dirt, wrong floor and structure starts fail', () => {
  validateChunk(chunk());
  for (const name of ['minecraft:water', 'minecraft:dirt']) {
    const c = chunk(); c.v.get('sections').v.items[0].get('block_states').v.get('palette').v.items[3].get('Name').v = name;
    assert.throws(() => validateChunk(c), /block/);
  }
  const c = chunk(); c.v.get('structures').v.get('starts').v.set('village', compound({id:str('minecraft:village')}));
  assert.throws(() => validateChunk(c), /structure/);
  const badFloor=chunk(); badFloor.v.get('sections').v.items[0].get('block_states').v.get('data').v[0] |= 1n;
  assert.throws(() => validateChunk(badFloor), /unexpected block at 0,-64,0/);
  const truncated=chunk(); truncated.v.get('sections').v.items[0].get('block_states').v.delete('data');
  assert.throws(() => validateChunk(truncated), /missing packed block data/);
  const upper=chunk();
  const section=compound({Y:tag(T.byte,0),biomes:compound({palette:tag(T.list,{of:T.string,items:['minecraft:plains']})}),
    block_states:compound({palette:tag(T.list,{of:T.compound,items:[new Map([['Name',str('minecraft:air')]])]})})});
  upper.v.get('sections').v.items.push(section.v); validateChunk(upper);
  section.v.get('block_states').v.get('palette').v.items[0].get('Name').v='minecraft:water';
  assert.throws(()=>validateChunk(upper),/unexpected block/);
});

function typed(value, key='') {
  if(typeof value==='string')return str(value);
  if(typeof value==='bigint')return tag(T.long,value);
  if(typeof value==='boolean')return tag(T.byte,Number(value));
  if(typeof value==='number')return tag(['allowCommands','Difficulty','generate_features','raining','thundering'].includes(key)?T.byte:T.int,value);
  if(Array.isArray(value)){
    const values=value.map(v=>typed(v)); return tag(T.list,{of:values[0]?.t??T.end,items:values.map(v=>v.v)});
  }
  return compound(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,typed(v,k)])));
}
test('saved-world scan requires all 65,536 columns and rejects entities, pack tampering and missing new area', () => {
  const parent=fileURLToPath(new URL('../../../.test-world-artifacts/unit/',import.meta.url));
  fs.mkdirSync(parent,{recursive:true}); const world=fs.mkdtempSync(path.join(parent,'scan-'));
  try {
    fs.mkdirSync(path.join(world,'datapacks'),{recursive:true});
    fs.cpSync(fileURLToPath(new URL('../datapack',import.meta.url)),path.join(world,'datapacks/mod-test-world'),{recursive:true});
    const data=level(); data.Player={Score:123}; data.ModRegistry={opaque:98765432123456n};
    fs.writeFileSync(path.join(world,'level.dat'),writeGzip({name:'',root:typed({Data:data})}));
    fs.mkdirSync(path.join(world,'playerdata')); fs.writeFileSync(path.join(world,'playerdata/player.dat'),'private');
    sanitize(world,'Flat Test unit');
    const sanitized=get(readGzip(fs.readFileSync(path.join(world,'level.dat'))).root,'Data');
    assert.equal(get(sanitized,'ModRegistry','opaque').v,data.ModRegistry.opaque);
    assert.equal(get(sanitized,'GameType').t,T.int); assert.equal(get(sanitized,'allowCommands').t,T.byte);
    assert.equal(get(sanitized,'DayTime').t,T.long);
    fs.mkdirSync(path.join(world,'region'));
    const chunks=[];
    for(let x=64;x<80;x++)for(let z=64;z<80;z++){
      const root=chunk();root.v.get('xPos').v=x;root.v.get('zPos').v=z;
      chunks.push({index:(x%32)+(z%32)*32,timestamp:0,doc:{name:'',root}});
    }
    const region=path.join(world,'region/r.2.2.mca'); writeRegion(region,chunks);
    assert.equal(validateWorld(world,1).columns,65536);
    assert.throws(()=>validateWorld(world,2),/reserved area missing chunk 256,256/);
    const premature=chunk();premature.v.get('xPos').v=256;premature.v.get('zPos').v=256;
    const nextRegion=path.join(world,'region/r.8.8.mca');
    writeRegion(nextRegion,[{index:0,timestamp:0,doc:{name:'',root:premature}}]);
    assert.throws(()=>validateWorld(world,1),/reopen area was already generated/);
    fs.unlinkSync(nextRegion);
    writeRegion(region,chunks.slice(1)); assert.throws(()=>validateWorld(world,1),/reserved area missing/);
    writeRegion(region,chunks);
    fs.mkdirSync(path.join(world,'entities'));
    writeRegion(path.join(world,'entities/r.2.2.mca'),[{index:0,timestamp:0,doc:{name:'',root:typed({Entities:[{id:'minecraft:zombie'}]})}}]);
    assert.throws(()=>validateWorld(world,1),/ambient entities/);
    fs.writeFileSync(path.join(world,'datapacks/mod-test-world/pack.mcmeta'),'tampered');
    assert.throws(()=>validateWorld(world,1),/datapack drift/);
  } finally { fs.rmSync(world,{recursive:true,force:true}); }
});
test('canonical dimension is the precise flat override and load hook preserves random ticks', () => {
  const root = fileURLToPath(new URL('../datapack/', import.meta.url));
  const recipe=JSON.parse(fs.readFileSync(new URL('../recipe.json',import.meta.url)));
  for (const [file,hash] of Object.entries(recipe.datapackSHA256))
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),hash,file);
  const d = JSON.parse(fs.readFileSync(`${root}/data/minecraft/dimension/overworld.json`));
  assert.deepEqual(d, {type:'minecraft:overworld', generator:{type:'minecraft:flat', settings}});
  const f = fs.readFileSync(`${root}/data/mod_test_world/functions/quiet.mcfunction`, 'utf8');
  assert.doesNotMatch(f, /randomTickSpeed|kill /);
  for (const [key, value] of Object.entries(rules)) assert.ok(f.includes(`gamerule ${key} ${value}`));
});
