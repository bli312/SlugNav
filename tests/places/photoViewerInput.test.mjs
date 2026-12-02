import assert from "node:assert/strict";
import { test } from "node:test";

import {
  keyStep,
  stepIndex,
  swipeStep,
} from "../../src/components/places/photoViewerInput.ts";

test("dragging left shows the next photo and dragging right the previous", () => {
  assert.equal(swipeStep(-80, 5), "next");
  assert.equal(swipeStep(80, -5), "previous");
});

test("short or mostly up-and-down drags are not swipes", () => {
  assert.equal(swipeStep(-49, 0), null);
  assert.equal(swipeStep(60, 90), null);
  assert.equal(swipeStep(0, 0), null);
});

test("only the left and right arrow keys move between photos", () => {
  assert.equal(keyStep("ArrowRight"), "next");
  assert.equal(keyStep("ArrowLeft"), "previous");
  assert.equal(keyStep("ArrowUp"), null);
  assert.equal(keyStep("Enter"), null);
});

test("stepping stays within the first and last photo", () => {
  assert.equal(stepIndex(0, 3, "next"), 1);
  assert.equal(stepIndex(2, 3, "next"), 2);
  assert.equal(stepIndex(1, 3, "previous"), 0);
  assert.equal(stepIndex(0, 3, "previous"), 0);
  assert.equal(stepIndex(1, 3, null), 1);
});
