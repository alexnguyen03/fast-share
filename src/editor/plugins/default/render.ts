import { t } from "../../../shared/locales";
import type { Mark } from "../../../shared/tools";
import type { Draft } from "../../types";
import { blurGridSize, exportDimensions, MAX_CANVAS_EDGE } from "./blur";

/** A rectangle in canvas pixels; marks are stored 0..1 relative to it. */
export type View = { x: number; y: number; w: number; h: number };

export function textSize(viewWidth: number): number {
  return Math.max(14, viewWidth * 0.045);
}

export function imageDataUrl(base64: string): string {
  const trimmed = base64.trim();
  if (trimmed.startsWith("/9j/")) {
    return `data:image/jpeg;base64,${trimmed}`;
  }
  if (trimmed.startsWith("R0lGOD")) {
    return `data:image/gif;base64,${trimmed}`;
  }
  if (trimmed.startsWith("UklGR")) {
    return `data:image/webp;base64,${trimmed}`;
  }
  return `data:image/png;base64,${trimmed}`;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = src;
  });
}

export function primaryColor(): string {
  if (typeof document === "undefined") {
    return "#0f8a4b";
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--primary")
    .trim();
  return value || "#0f8a4b";
}

function haloColor(color: string): string {
  const value = color.toLowerCase();
  return value === "#ffffff" || value === "#fff" || value === "white"
    ? "rgba(10, 14, 12, 0.55)"
    : "rgba(255, 255, 255, 0.92)";
}

export function drawMark(
  context: CanvasRenderingContext2D,
  mark: Mark,
  view: View,
  image: HTMLImageElement,
): void {
  if (mark.tool === "crop") {
    const x = view.x + mark.x * view.w;
    const y = view.y + mark.y * view.h;
    const w = mark.w * view.w;
    const h = mark.h * view.h;
    const right = view.x + view.w;
    const bottom = view.y + view.h;
    const unit = Math.max(1, view.w / 400);
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.5)";
    if (y > view.y) {
      context.fillRect(view.x, view.y, view.w, y - view.y);
    }
    if (y + h < bottom) {
      context.fillRect(view.x, y + h, view.w, bottom - (y + h));
    }
    if (x > view.x) {
      context.fillRect(view.x, y, x - view.x, h);
    }
    if (x + w < right) {
      context.fillRect(x + w, y, right - (x + w), h);
    }
    context.restore();
    context.strokeStyle = "rgba(0, 0, 0, 0.45)";
    context.lineWidth = 4 * unit;
    context.strokeRect(x, y, w, h);
    context.strokeStyle = primaryColor();
    context.lineWidth = 2 * unit;
    context.strokeRect(x, y, w, h);
    return;
  }
  if (mark.tool === "arrow" || mark.tool === "line") {
    drawArrow(context, view, mark);
    return;
  }
  if (mark.tool === "rect" || mark.tool === "ellipse") {
    drawOutline(context, view, mark);
    return;
  }
  if (mark.tool === "text") {
    const size = textSize(view.w) * (mark.size ?? 1);
    context.font = `600 ${size}px sans-serif`;
    const width = context.measureText(mark.text).width;
    context.save();
    // rotate around the centre of the text box
    context.translate(view.x + mark.x * view.w + width / 2, view.y + mark.y * view.h - size / 2);
    context.rotate(mark.rotation ?? 0);
    context.lineJoin = "round";
    context.lineWidth = Math.max(3, size * 0.16);
    context.strokeStyle = haloColor(mark.color);
    context.strokeText(mark.text, -width / 2, size / 2);
    context.fillStyle = mark.color;
    context.fillText(mark.text, -width / 2, size / 2);
    context.restore();
    return;
  }
  const sx = mark.x * image.naturalWidth;
  const sy = mark.y * image.naturalHeight;
  const sw = Math.max(1, mark.w * image.naturalWidth);
  const sh = Math.max(1, mark.h * image.naturalHeight);
  const dx = view.x + mark.x * view.w;
  const dy = view.y + mark.y * view.h;
  const dw = mark.w * view.w;
  const dh = mark.h * view.h;
  const grid = blurGridSize(mark.w, mark.h, view.w, view.h);
  const sample = document.createElement("canvas");
  sample.width = grid.cols;
  sample.height = grid.rows;
  const sampleContext = sample.getContext("2d");
  if (!sampleContext) {
    return;
  }
  sampleContext.drawImage(image, sx, sy, sw, sh, 0, 0, sample.width, sample.height);
  context.save();
  context.imageSmoothingEnabled = false;
  context.drawImage(sample, dx, dy, dw, dh);
  context.restore();
}

function drawArrow(
  context: CanvasRenderingContext2D,
  view: View,
  mark: Extract<Mark, { tool: "arrow" | "line" }>,
): void {
  const x1 = view.x + mark.x1 * view.w;
  const y1 = view.y + mark.y1 * view.h;
  const x2 = view.x + mark.x2 * view.w;
  const y2 = view.y + mark.y2 * view.h;
  const halo = haloColor(mark.color);
  const unit = Math.max(1, view.w / 400);
  context.lineCap = "round";
  context.lineJoin = "round";

  const strokeLine = (): void => {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  };

  context.strokeStyle = halo;
  context.lineWidth = 7 * unit;
  strokeLine();
  context.strokeStyle = mark.color;
  context.lineWidth = 3 * unit;
  strokeLine();

  if (mark.tool === "line") {
    return;
  }
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 12 * unit;
  context.beginPath();
  context.moveTo(x2, y2);
  context.lineTo(x2 - head * Math.cos(angle - 0.4), y2 - head * Math.sin(angle - 0.4));
  context.lineTo(x2 - head * Math.cos(angle + 0.4), y2 - head * Math.sin(angle + 0.4));
  context.closePath();
  context.strokeStyle = halo;
  context.lineWidth = 4 * unit;
  context.stroke();
  context.fillStyle = mark.color;
  context.fill();
}

function drawOutline(
  context: CanvasRenderingContext2D,
  view: View,
  mark: Extract<Mark, { tool: "rect" | "ellipse" }>,
): void {
  const x = view.x + mark.x * view.w;
  const y = view.y + mark.y * view.h;
  const w = mark.w * view.w;
  const h = mark.h * view.h;
  const unit = Math.max(1, view.w / 400);
  const trace = (): void => {
    context.beginPath();
    if (mark.tool === "ellipse") {
      context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else {
      context.roundRect(x, y, w, h, 3 * unit);
    }
    context.stroke();
  };
  context.lineJoin = "round";
  context.strokeStyle = haloColor(mark.color);
  context.lineWidth = 7 * unit;
  trace();
  context.strokeStyle = mark.color;
  context.lineWidth = 3 * unit;
  trace();
}

function cropCanvas(
  source: HTMLCanvasElement,
  crop: Extract<Mark, { tool: "crop" }>,
): HTMLCanvasElement {
  const output = document.createElement("canvas");
  const sx = crop.x * source.width;
  const sy = crop.y * source.height;
  const sw = Math.max(1, crop.w * source.width);
  const sh = Math.max(1, crop.h * source.height);
  output.width = Math.max(1, Math.round(sw));
  output.height = Math.max(1, Math.round(sh));
  output
    .getContext("2d")
    ?.drawImage(source, sx, sy, sw, sh, 0, 0, output.width, output.height);
  return output;
}

/** The bytes to send for one draft: the untouched image, or the marked-up (and cropped) one. */
export async function exportDraft(item: Draft): Promise<string> {
  const source = item.pngBase64.trim();
  const isJpeg = source.startsWith("/9j/");
  const image = await loadImage(imageDataUrl(source));
  if (
    item.marks.length === 0 &&
    image.naturalWidth <= MAX_CANVAS_EDGE &&
    image.naturalHeight <= MAX_CANVAS_EDGE
  ) {
    return item.pngBase64;
  }
  const { width: canvasWidth, height: canvasHeight } = exportDimensions(
    image.naturalWidth,
    image.naturalHeight,
  );
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error(t().tossFailed);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvasWidth, canvasHeight);
  const view = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  for (const mark of item.marks) {
    if (mark.tool !== "crop") {
      drawMark(context, mark, view, image);
    }
  }
  const crop = [...item.marks].reverse().find((mark) => mark.tool === "crop");
  const output = crop && crop.tool === "crop" ? cropCanvas(canvas, crop) : canvas;
  const exportMime = isJpeg ? "image/jpeg" : "image/png";
  const dataUrl =
    exportMime === "image/jpeg" ? output.toDataURL(exportMime, 0.95) : output.toDataURL(exportMime);
  const comma = dataUrl.indexOf(",");
  const encoded = comma >= 0 ? dataUrl.slice(comma + 1) : "";
  if (!encoded) {
    throw new Error(t().tossFailed);
  }
  return encoded;
}
