// Strict overworld acceptance scan. NBT/Anvil primitives are copied from Herbal Witch's
// save-upgrade qualification tools; no dependency on another checkout at runtime.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { T, get, readGzip, writeGzip } from './nbt.mjs';
import { readRegion, regionFiles, sectionIndices } from './anvil.mjs';

export const settings = {
  biome:'minecraft:plains', lakes:false, features:false, structure_overrides:[],
  layers:[{block:'minecraft:bedrock',height:1},{block:'minecraft:dirt',height:2},{block:'minecraft:grass_block',height:1}]
};
export const rules = {
  doMobSpawning:'false', doPatrolSpawning:'false', doTraderSpawning:'false', doInsomnia:'false',
  disableRaids:'true', doDaylightCycle:'false', doWeatherCycle:'false', spawnRadius:'0'
};
export const areas = [{x:64,z:64,size:16},{x:256,z:256,size:16}];
const unpack = tag => tag.t === T.compound ? Object.fromEntries([...tag.v].map(([k,v]) => [k,unpack(v)])) :
  tag.t === T.list ? tag.v.items.map(v => unpack({t:tag.v.of,v})) : tag.v;
const flag = v => v === false || v === 0;

export function validateLevel(d) {
  const w = d.WorldGenSettings, g = w.dimensions['minecraft:overworld'].generator;
  assert.equal(g.type, 'minecraft:flat', 'overworld generator must be minecraft:flat (Terralith override?)');
  assert.equal(w.dimensions['minecraft:overworld'].type, 'minecraft:overworld');
  assert.equal(g.settings.biome, settings.biome);
  assert.deepEqual(g.settings.layers, settings.layers);
  assert.ok(flag(g.settings.features), 'features must be false');
  assert.ok(flag(g.settings.lakes), 'lakes must be false');
  assert.deepEqual(g.settings.structure_overrides, []);
  assert.ok(flag(w.generate_features), 'generate_features must be false');
  assert.equal(w.seed, 0n);
  for (const [key,value] of Object.entries(rules)) assert.equal(d.GameRules[key], value, key);
  assert.equal(d.GameRules.randomTickSpeed, '3', 'keep normal random ticks for functional tests');
  assert.equal(d.DataPacks.Enabled.at(-1), 'file/mod-test-world', 'override must be enabled last');
  assert.ok(!d.DataPacks.Disabled.includes('file/mod-test-world'), 'override disabled');
  assert.equal(d.GameType, 1); assert.equal(d.allowCommands, 1); assert.equal(d.Difficulty, 2);
  assert.deepEqual([d.SpawnX,d.SpawnY,d.SpawnZ], [0,-60,0]);
  assert.equal(d.DayTime, 6000n); assert.ok(flag(d.raining)); assert.ok(flag(d.thundering));
  assert.equal(d.Player, undefined, 'template retains personal Player data');
}

export function validateChunk(root) {
  const cx=get(root,'xPos').v, cz=get(root,'zPos').v, label=`chunk ${cx},${cz}`;
  assert.ok(['full','minecraft:full'].includes(get(root,'Status')?.v), `${label}: not fully generated`);
  const starts = get(root,'structures','starts');
  if (starts) for (const [name, value] of starts.v) assert.equal(get(value,'id')?.v, 'INVALID', `${label}: structure ${name}`);
  assert.equal(get(root,'block_entities')?.v.items.length ?? 0, 0, `${label}: block entities`);
  assert.equal(get(root,'entities')?.v.items.length ?? 0, 0, `${label}: ambient entities`);
  const seen = new Set();
  for (const section of get(root,'sections').v.items) {
    const sec={t:T.compound,v:section}, sy=get(sec,'Y').v;
    assert.ok(!seen.has(sy), `${label}: duplicate section`); seen.add(sy);
    const states=get(sec,'block_states');
    if (!states) { assert.notEqual(sy,-4, `${label}: missing floor`); continue; }
    const palette=get(states,'palette').v.items;
    assert.ok(palette.length > 0, `${label}: empty palette`);
    assert.ok(palette.length === 1 || get(states,'data'), `${label}: missing packed block data`);
    const biomes=get(sec,'biomes','palette');
    if (sy>=-4&&sy<20) assert.deepEqual(biomes?.v.items,['minecraft:plains'],`${label}: biome`);
    // A single palette entry encodes all 4096 cells. Prove uniform air in one comparison;
    // always decode the floor and mixed/non-air sections so isolated contamination fails.
    if(sy!==-4 && palette.length===1 && palette[0].get('Name')?.v==='minecraft:air') continue;
    const indices=sectionIndices(states);
    for (let i=0;i<4096;i++) {
      const y=sy*16+(i>>8), state=palette[indices ? indices[i] : 0];
      const expected=y===-64?'minecraft:bedrock':y===-63||y===-62?'minecraft:dirt':y===-61?'minecraft:grass_block':'minecraft:air';
      assert.equal(state?.get('Name')?.v,expected,`${label}: unexpected block at ${i&15},${y},${(i>>4)&15}`);
      const props=state.get('Properties')?.v;
      if (props?.has('waterlogged')) assert.equal(props.get('waterlogged').v,'false', `${label}: waterlogged block`);
      if (expected==='minecraft:grass_block') assert.equal(props?.get('snowy')?.v ?? 'false','false',`${label}: snowy grass`);
    }
  }
  assert.ok(seen.has(-4),`${label}: missing floor section`);
}

export function sanitize(world, name) {
  const file=path.join(world,'level.dat'), doc=readGzip(fs.readFileSync(file)), data=get(doc.root,'Data');
  for (const [key,t,v] of [['GameType',T.int,1],['allowCommands',T.byte,1],['SpawnX',T.int,0],
    ['SpawnY',T.int,-60],['SpawnZ',T.int,0],['DayTime',T.long,6000n],['LevelName',T.string,name]]) data.v.set(key,{t,v});
  data.v.delete('Player');
  for (const dir of ['playerdata','stats','advancements']) fs.rmSync(path.join(world,dir),{recursive:true,force:true});
  fs.writeFileSync(file,writeGzip(doc));
  // Do not leave an unsanitized fallback level.dat containing personal data.
  fs.copyFileSync(file,path.join(world,'level.dat_old'));
}

export function validateWorld(world, count=2) {
  assert.ok([1,2].includes(count),'scan area count must be 1 or 2');
  validateLevel(unpack(get(readGzip(fs.readFileSync(path.join(world,'level.dat'))).root,'Data')));
  const canonical=fileURLToPath(new URL('./datapack/',import.meta.url));
  for (const rel of fs.readdirSync(canonical,{recursive:true}).filter(f=>fs.statSync(path.join(canonical,f)).isFile())) {
    assert.deepEqual(fs.readFileSync(path.join(world,'datapacks','mod-test-world',rel)),fs.readFileSync(path.join(canonical,rel)),`datapack drift: ${rel}`);
  }
  const requested=areas.slice(0,count), seen=new Set(); let fullChunks=0;
  for (const file of regionFiles(path.join(world,'region'))) for (const {doc} of readRegion(file)) {
    const x=get(doc.root,'xPos').v,z=get(doc.root,'zPos').v;
    if(count===1){
      const next=areas[1];
      assert.ok(!(x>=next.x&&x<next.x+next.size&&z>=next.z&&z<next.z+next.size),'reopen area was already generated before reopening');
    }
    const reserved=requested.some(a=>x>=a.x&&x<a.x+a.size&&z>=a.z&&z<a.z+a.size);
    if (reserved || ['full','minecraft:full'].includes(get(doc.root,'Status')?.v)) {
      validateChunk(doc.root); fullChunks++;
      if (reserved) seen.add(`${x},${z}`);
    }
  }
  for (const a of requested) for (let x=a.x;x<a.x+a.size;x++) for (let z=a.z;z<a.z+a.size;z++)
    assert.ok(seen.has(`${x},${z}`),`reserved area missing chunk ${x},${z}`);
  for (const file of regionFiles(path.join(world,'entities'))) for (const {doc} of readRegion(file))
    assert.equal(get(doc.root,'Entities')?.v.items.length ?? 0,0,`${file}: ambient entities`);
  for (const dir of ['playerdata','stats','advancements']) assert.ok(!fs.existsSync(path.join(world,dir)) || fs.readdirSync(path.join(world,dir)).length===0, `personal ${dir}`);
  return {generator:'minecraft:flat',fullChunks,areas:requested,columns:seen.size*256,unexpectedBlocks:0,structures:0,ambientEntities:0,datapackEnabledLast:true,
    ...(count===1?{reopenAreaAbsent:true}:{})};
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [action,world,value]=process.argv.slice(2);
  if (action==='sanitize') sanitize(path.resolve(world),value ?? 'Flat Test');
  else if (action==='packs') {
    const enabled=get(readGzip(fs.readFileSync(path.join(world,'level.dat'))).root,'Data','DataPacks','Enabled').v.items;
    console.log([...enabled.filter(p=>p!=='file/mod-test-world'),'file/mod-test-world'].join(','));
  }
  else if (action==='scan') console.log(JSON.stringify(validateWorld(world,Number(value??2)),null,2));
  else throw new Error('Usage: node validate.mjs scan <world> [1|2] | sanitize <world> <name>');
}
