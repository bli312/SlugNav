import assert from "node:assert/strict";
import { test } from "node:test";

import {
  containSize,
  loadedSize,
} from "../../src/components/places/photoLayout.ts";

test("a wide photo fills the width and leaves dark space above and below", () => {
  assert.deepEqual(
    containSize({ width: 400, height: 800 }, { width: 2000, height: 1000 }),
    { width: 400, height: 200 },
  );
});

test("a tall photo fills the height and leaves dark space on the sides", () => {
  assert.deepEqual(
    containSize({ width: 900, height: 600 }, { width: 1000, height: 2000 }),
    { width: 300, height: 600 },
  );
});

test("small photos are scaled up to fit the area", () => {
  assert.deepEqual(
    containSize({ width: 300, height: 300 }, { width: 100, height: 50 }),
    { width: 300, height: 150 },
  );
});

test("there is no size until the area and the photo are both known", () => {
  assert.equal(containSize(null, { width: 10, height: 10 }), null);
  assert.equal(containSize({ width: 10, height: 10 }, null), null);
  assert.equal(
    containSize({ width: 0, height: 10 }, { width: 10, height: 10 }),
    null,
  );
  assert.equal(
    containSize({ width: 10, height: 10 }, { width: 10, height: 0 }),
    null,
  );
});

test("a loaded photo's size is read on phones and on the web", () => {
  assert.deepEqual(loadedSize({ source: { width: 640, height: 480 } }), {
    width: 640,
    height: 480,
  });
  assert.deepEqual(
    loadedSize({ target: { naturalWidth: 800, naturalHeight: 600 } }),
    { width: 800, height: 600 },
  );
  assert.equal(loadedSize({}), null);
});
