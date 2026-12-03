import test from 'node:test';
import assert from 'node:assert/strict';
import {scorePixels} from '../../src/codecs/metric.js';

test('exact displayed equality meets a 100% floor',()=>{
  const a=new Uint8Array(8*8*4).fill(255);
  const b=a.slice();
  assert.equal(scorePixels(a,b,8,8),100);
  a[3]=b[3]=0;
  b[0]=17;
  assert.equal(scorePixels(a,b,8,8),100);
  b[5]--;
  assert.ok(scorePixels(a,b,8,8)<100);
});
