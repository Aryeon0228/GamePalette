// Run with node --test tests/compositionProps.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const { PROPS, PROP_IDS, WIDTH, HEIGHT, SLOTS, sizeInFrame, keepInFrame, propAsset } = require('../src/lib/composition/props.ts');
const { unpackMesh, measureProp } = require('../src/lib/composition/propMesh.ts');
const { initialStudy } = require('../src/stores/compositionSessionStore.ts');
const read = (id, type) => fs.readFileSync(path.join(__dirname, '../public', propAsset(id, type)));

test('all lesson presets use five independent, visible props and start in frame', () => {
  for (const lesson of ['scale', 'space', 'direction']) {
    for (const preset of [0, 1]) {
      const { objects } = initialStudy(lesson, preset);
      assert.equal(objects.length, 5);
      assert.deepEqual(new Set(objects.map(o => o.id)), new Set(SLOTS));
      for (const item of objects) {
        assert.equal(item.prop, item.id);
        assert.equal(item.turn, 0);
        assert.deepEqual(keepInFrame(item), item);
      }
    }
  }
});

test('an invalid or truncated mesh cannot reach the renderer', () => {
  assert.throws(() => unpackMesh(new Uint8Array(3)));
  assert.throws(() => unpackMesh(new Uint8Array(128)), /Invalid/);
  assert.throws(() => unpackMesh(gunzipSync(read('cup', 'bin')).subarray(0, -1)), /Invalid/);
});

test('each model has a matching fixed view, valid indices and a complete 360 degree turn', () => {
  assert.equal(PROP_IDS.length, 12);
  for (const id of PROP_IDS) {
    const still = read(id, 'webp');
    assert.equal(still.toString('ascii', 8, 12), 'WEBP');
    const { vertices, indices } = unpackMesh(gunzipSync(read(id, 'bin')));
    assert.ok(vertices.length / 16 > 100);
    assert.equal(indices.length % 3, 0);
    assert.ok(indices.every(i => i < vertices.length / 16));
    const pose = measureProp(id, vertices);
    const front = pose(0);
    assert.ok(Math.abs(front.width - PROPS[id].width) < 0.05, id);
    assert.ok(Math.abs(front.height - PROPS[id].height) < 0.05, id);
    assert.ok(Math.abs(pose(180).width - pose(-180).width) < 1e-6);
    for (let turn = -180; turn <= 180; turn += 5) {
      const bounds = pose(turn);
      assert.ok(bounds.width > 0 && bounds.width < bounds.side, id);
      assert.ok(bounds.height > 0 && bounds.height < bounds.side, id);
      // The pencil starts as the longest slot. Swap it for every other prop,
      // enlarge, tilt and drag out of the frame in both directions.
      for (const angle of [0, 42, 90, 135, -168]) {
        const object = { id: 'pencil', prop: id, x: 900, y: -800, scale: 1.85, angle, turn };
        const fixed = keepInFrame(object, bounds);
        const { width, height } = sizeInFrame(fixed, bounds);
        const a = angle * Math.PI / 180;
        for (const x of [-width / 2, width / 2]) {
          for (const y of [-height / 2, height / 2]) {
            const px = fixed.x + x * Math.cos(a) - y * Math.sin(a);
            const py = fixed.y + x * Math.sin(a) + y * Math.cos(a);
            assert.ok(px >= 10 && px <= WIDTH - 10 && py >= 10 && py <= HEIGHT - 10, id);
          }
        }
      }
    }
  }
});
