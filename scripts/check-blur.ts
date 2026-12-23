// Self-check for src/editor/plugins/default/blur.ts. Run: node scripts/check-blur.ts.
import assert from "node:assert/strict";
import {
  blurGridSize,
  exportDimensions,
  MAX_CANVAS_AREA,
  MAX_CANVAS_EDGE,
} from "../src/editor/plugins/default/blur.ts";

// Preview on a 351x759 CSS stage vs full 1170x2530 Retina screenshot vs 4032x3024 camera export:
// the mosaic grid count must be identical so what looks redacted on the phone stays redacted on PC.
const previewGrid = blurGridSize(0.4, 0.12, 351, 759);
const exportRetinaGrid = blurGridSize(0.4, 0.12, 1170, 2530);
assert.deepEqual(previewGrid, exportRetinaGrid);

const photoPreview = blurGridSize(0.25, 0.2, 360, 270);
const photoExport = blurGridSize(0.25, 0.2, 4032, 3024);
assert.deepEqual(photoPreview, photoExport);

// 24MP (5712x4284) and 48MP (8064x6048) photos are clamped safely below WebKit's 16.77MP canvas cap.
for (const [w, h] of [
  [5712, 4284],
  [8064, 6048],
  [12000, 1080],
]) {
  const out = exportDimensions(w, h);
  assert.ok(out.width <= MAX_CANVAS_EDGE && out.height <= MAX_CANVAS_EDGE);
  assert.ok(out.width * out.height <= MAX_CANVAS_AREA, `exceeded area: ${out.width}x${out.height}`);
}

// Normal screenshots stay at 1:1 resolution.
const normal = exportDimensions(1290, 2796);
assert.deepEqual(normal, { width: 1290, height: 2796, scale: 1 });

console.log("blur: ok");
