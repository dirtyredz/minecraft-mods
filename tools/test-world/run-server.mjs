// One headless server at a time; console-driven creation/reopen, clean shutdown and logs.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { areas } from './validate.mjs';
import { get, readGzip } from './nbt.mjs';
import { fileURLToPath } from 'node:url';

export function serverFailure(output) {
  return /Failed to complete lifecycle event|Failed to start the minecraft server|Loading errors encountered:|Exception in thread "main"|Considering it to be crashed, server will forcibly shutdown/.test(output);
}

export async function runServer(parameters) {
  const [java,runtime,root,stageText] = parameters;
  const stage=Number(stageText);
  if (!java || !runtime || !root || ![0,1,2].includes(stage)) throw new Error('Usage: run-server.mjs <java> <runtime> <server> <0|1|2> (0: discovery, 1: fresh, 2: reopen)');
  const temp=path.join(root,'tmp'); fs.mkdirSync(temp,{recursive:true});
  const runtimePath=path.resolve(runtime).replaceAll('\\','/');
  const forgeArgs=fs.readFileSync(path.join(runtime,'win_args.txt'),'utf8').trim().split(/\s+/)
    .map(v=>v.replaceAll('libraries/',`${runtimePath}/libraries/`).replace('=libraries',`=${runtimePath}/libraries`));
  const args=['-Xms1G','-Xmx6G',`-Djava.io.tmpdir=${temp}`,'-Djava.awt.headless=true','-Dfml.versionCheck=false',
    '-Dhttp.proxyHost=127.0.0.1','-Dhttp.proxyPort=9','-Dhttps.proxyHost=127.0.0.1','-Dhttps.proxyPort=9',...forgeArgs];
  const argFile=path.join(root,`forge-server-${stage}.args`);
  fs.writeFileSync(argFile,args.map(a=>`"${a.replaceAll('\\','/').replaceAll('"','\\"')}"`).join('\n'));
  const log=fs.createWriteStream(path.join(root,`server-${stage}.console.log`));
  let output='', exited=false, exitCode;
  const child=spawn(java,[`@${argFile}`,'nogui'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,TEMP:temp,TMP:temp}});
  const done=new Promise(resolve=>child.on('exit',(code)=>{exited=true;exitCode=code;resolve();}));
  child.on('error',e=>{output+=e.stack;exited=true;exitCode=-1;});
  child.stdin.on('error',()=>{});
  for (const stream of [child.stdout,child.stderr]) stream.on('data',b=>{log.write(b);output+=b.toString();});
  const command=s=>{if(exited)throw new Error(`Server exited ${exitCode}; see ${root}/server-${stage}.console.log`);child.stdin.write(`${s}\n`);};
  async function until(predicate, seconds, label) {
    const end=Date.now()+seconds*1000;
    while (!predicate()) {
      if(serverFailure(output)) throw new Error(`Fatal server failure during ${label}; see ${root}/server-${stage}.console.log`);
      if(exited)throw new Error(`Server exited ${exitCode} during ${label}; see ${root}/server-${stage}.console.log`);
      if(Date.now()>end)throw new Error(`Timeout during ${label}; see ${root}/server-${stage}.console.log`);
      await delay(250);
    }
  }
  async function gameTime(seconds=300) {
    const start=output.length; command('time query gametime');
    await until(()=>/The time is (\d+)/.test(output.slice(start)),seconds,'time query');
    return Number(output.slice(start).match(/The time is (\d+)/)[1]);
  }
  try {
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
    os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);
    console.log(`Server PID ${child.pid}, BelowNormal, stage ${stage}: ${root}`);
    // Full-pack class transformation can exceed twenty minutes at BelowNormal on a busy host.
    await until(()=>/Done \([\d.]+s\)!/.test(output),2700,'startup');
    command('setworldspawn 0 -60 0'); command('defaultgamemode creative');
    if (stage>0) {
      // Verify the priority and generator used during creation, before any reload can conceal them.
      const offset=output.length; command('save-all flush');
      await until(()=>/Saved the game/.test(output.slice(offset)),900,'initial save');
      const saved=readGzip(fs.readFileSync(path.join(root,'world','level.dat'))).root;
      if(get(saved,'Data','DataPacks','Enabled').v.items.at(-1)!=='file/mod-test-world')
        throw new Error('Override was not enabled last during initial world loading');
      if(get(saved,'Data','WorldGenSettings','dimensions','minecraft:overworld','generator','type').v!=='minecraft:flat')
        throw new Error('Initial world generator is not minecraft:flat');
      const start=output.length; command('function mod_test_world:quiet');
      await until(()=>/Executed.*mod_test_world:quiet/.test(output.slice(start)),300,'quiet function');
      const a=areas[stage-1];
      command(`forceload add ${a.x*16} ${a.z*16} ${(a.x+a.size)*16-1} ${(a.z+a.size)*16-1}`);
      const begin=await gameTime(300); let now=begin;
      while(now-begin<1200){await delay(5000);now=await gameTime();}
      command('forceload remove all');
      fs.writeFileSync(path.join(root,`baseline-${stage}.json`),JSON.stringify({startTick:begin,endTick:now,ticks:now-begin,area:a,playerPresent:false},null,2));
    }
    command('save-all flush'); command('stop');
    await until(()=>exited,900,'clean stop');
    if(exitCode!==0)throw new Error(`Server stop exit ${exitCode}`);
    if(!/All dimensions are saved/.test(output))throw new Error('Clean save marker missing');
    console.log(`Saved and stopped PID ${child.pid}.`);
  } finally {
    if(!exited){child.stdin.write('stop\n');await Promise.race([done,delay(15000)]);}
    if(!exited){child.kill();await done;}
    log.end();
  }
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await runServer(process.argv.slice(2));
