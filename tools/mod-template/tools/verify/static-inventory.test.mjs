import test from 'node:test';
import assert from 'node:assert/strict';
import { bytecodeFor } from './static-inventory.mjs';
test('verbose javap separates classes before parsing registration methods', () => {
  for (const newline of ['\n', '\r\n']) {
    const output = ['Classfile jar:first', '  Compiled from "First.java"', 'public class example.First',
      '{', '  static {};', '    // first only', '}', 'Classfile jar:second',
      '  Compiled from "Second.java"', 'public class example.Second extends java.lang.Object',
      '{', '  static {};', '    // dynamic second', '}'].join(newline);
    assert.ok(bytecodeFor(output, 'example.First').includes('first only'));
    assert.ok(!bytecodeFor(output, 'example.First').includes('dynamic second'));
    assert.ok(bytecodeFor(output, 'example.Second').includes('dynamic second'));
    assert.equal(bytecodeFor(output, 'example.Missing'), undefined);
  }
});
