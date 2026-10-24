import test from 'node:test';
import assert from 'node:assert/strict';
import {startupFailure} from '../run-server.mjs';

test('Oculus fatal CONSTRUCT failure ends startup wait even if mod threads keep Java alive',()=>{
  assert.equal(startupFailure('[13:45:39] [main/FATAL] [ne.mi.fm.ModLoader/LOADING]: Failed to complete lifecycle event CONSTRUCT, 1 errors found'),true);
  assert.equal(startupFailure('[main/ERROR] [minecraft/Main]: Failed to start the minecraft server'),true);
});
test('optional compatibility and offline update warnings do not fail startup',()=>{
  assert.equal(startupFailure('[main/WARN] [mixin/]: Error loading class: optional.Mod (ClassNotFoundException)'),false);
  assert.equal(startupFailure('[Iron Furnaces Update Checker/ERROR]: Update Check failed! Connection refused'),false);
});
