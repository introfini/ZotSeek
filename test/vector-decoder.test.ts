/**
 * What the index cache holds: unit vectors, packed into shared blocks, read by
 * whichever base64 decoder the running Zotero has.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VectorDecoder } from '../src/core/vector-decoder';

const base64 = (values: number[]) =>
  Buffer.from(new Float32Array(values).buffer).toString('base64');

const unit3x4 = Array.from(new Float32Array([0.6, 0.8]));

// Node 22 has no setFromBase64, and neither does Firefox below 133.
const paths = typeof (Uint8Array.prototype as any).setFromBase64 === 'function' ? [false, true] : [false];

for (const native of paths) {
  const via = native ? 'setFromBase64' : 'atob';

  test(`${via}: base64 comes out L2-normalized`, () => {
    assert.deepEqual(Array.from(new VectorDecoder(native).decode(base64([3, 4]))), unit3x4);
  });

  test(`${via}: a legacy JSON row comes out the same`, () => {
    assert.deepEqual(Array.from(new VectorDecoder(native).decode('[3,4]')), unit3x4);
  });

  test(`${via}: unreadable input gives an empty vector`, () => {
    const decoder = new VectorDecoder(native);
    const threeBytes = Buffer.from([1, 2, 3]).toString('base64');
    for (const stored of [null, '', '[1,', '{"a":1}', '%%%', '%%%%%%%%', threeBytes]) {
      assert.equal(decoder.decode(stored).length, 0, String(stored));
    }
  });

  test(`${via}: a zero vector stays zero`, () => {
    assert.deepEqual(Array.from(new VectorDecoder(native).decode(base64([0, 0, 0]))), [0, 0, 0]);
  });

  test(`${via}: vectors share blocks and keep their own values`, () => {
    const decoder = new VectorDecoder(native);
    // One 1 at a position that differs per vector, so an overwrite shows.
    const inputs = Array.from({ length: 601 }, (_, n) => {
      const values = new Array(n === 600 ? 1024 : 768).fill(0);
      values[n] = 1;
      return values;
    });
    const decoded = inputs.map((values) => decoder.decode(base64(values)));

    decoded.forEach((vector, n) => assert.deepEqual(Array.from(vector), inputs[n], `vector ${n}`));
    assert.ok(new Set(decoded.map((v) => v.buffer)).size < 10);
  });
}
