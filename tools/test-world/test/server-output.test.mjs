import test from 'node:test';
import assert from 'node:assert/strict';
import {serverFailure} from '../run-server.mjs';

test('watchdog shutdown is fatal even when Java has not exited yet',()=>{
  assert.equal(serverFailure('[Server Watchdog/ERROR] [minecraft/ServerWatchdog]: Considering it to be crashed, server will forcibly shutdown.'),true);
});

test('Oculus fatal CONSTRUCT failure ends startup wait even if mod threads keep Java alive',()=>{
  assert.equal(serverFailure('[13:45:39] [main/FATAL] [ne.mi.fm.ModLoader/LOADING]: Failed to complete lifecycle event CONSTRUCT, 1 errors found'),true);
  assert.equal(serverFailure('[main/ERROR] [minecraft/Main]: Failed to start the minecraft server'),true);
});
test('optional compatibility and offline update warnings do not fail startup',()=>{
  assert.equal(serverFailure('[main/WARN] [mixin/]: Error loading class: optional.Mod (ClassNotFoundException)'),false);
  assert.equal(serverFailure('[Iron Furnaces Update Checker/ERROR]: Update Check failed! Connection refused'),false);
});
