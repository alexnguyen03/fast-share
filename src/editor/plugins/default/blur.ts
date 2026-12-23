// Resolution-independent blur grid and safe canvas export dimensions.
// Self-check: `node scripts/check-blur.ts`.

export const MAX_CANVAS_EDGE = 8192;
/** Safely below iOS WKWebView's 16,777,216-pixel (<canvas> 4096x4096) backing-store ceiling. */
export const MAX_CANVAS_AREA = 16_000_000;
/** Each mosaic block spans 3% of the image's shorter side at every render resolution. */
const BLUR_CELL_RATIO = 0.03;

export function exportDimensions(
  naturalWidth: number,
  naturalHeight: number,
): { width: number; height: number; scale: number } {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const edgeScale = MAX_CANVAS_EDGE / Math.max(safeW, safeH);
  const areaScale = Math.sqrt(MAX_CANVAS_AREA / (safeW * safeH));
  const scale = Math.min(1, edgeScale, areaScale);
  return {
    width: Math.max(1, Math.floor(safeW * scale)),
    height: Math.max(1, Math.floor(safeH * scale)),
    scale,
  };
}

export function blurGridSize(
  markW: number,
  markH: number,
  viewW: number,
  viewH: number,
): { cols: number; rows: number } {
  const minEdge = Math.min(viewW, viewH);
  if (minEdge <= 0) {
    return { cols: 1, rows: 1 };
  }
  const cellPx = minEdge * BLUR_CELL_RATIO;
  return {
    cols: Math.max(1, Math.round((markW * viewW) / cellPx)),
    rows: Math.max(1, Math.round((markH * viewH) / cellPx)),
  };
}
