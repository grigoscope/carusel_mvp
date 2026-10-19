import type { Platform, Slide, ThemeName } from "./types";
import { formatDimensions } from "./platformFormats.js";

export interface Palette {
  background: string;
  foreground: string;
  muted: string;
  accent: string;
  gradient?: { from: string; to: string };
  frame?: boolean;
}

export const themes: Record<ThemeName, Palette> = {
  midnight: { background: "#161527", foreground: "#f6f1ff", muted: "#b3afca", accent: "#c5adff" },
  paper: { background: "#f4efe6", foreground: "#201f1c", muted: "#777067", accent: "#dd654c" },
  electric: { background: "#c1fa66", foreground: "#1b2b23", muted: "#46624f", accent: "#244aa4" },
  editorial: { background: "#753f55", foreground: "#fff1e3", muted: "#efc8b4", accent: "#ffc59b" },
  latte: { background: "#e9d0b2", foreground: "#51362b", muted: "#775b4c", accent: "#9c654a" },
  clay: { background: "#f6e8d5", foreground: "#654035", muted: "#9d7460", accent: "#bb7658", frame: true },
  sage: { background: "#e2e9d9", foreground: "#31493e", muted: "#617464", accent: "#829b78", frame: true },
  sunset: {
    background: "#eeb77f", foreground: "#392c37", muted: "#533940", accent: "#ffead7",
    gradient: { from: "#f7d49b", to: "#c17c83" }
  },
  ocean: {
    background: "#174d64", foreground: "#fff8eb", muted: "#c0d9dc", accent: "#f0c59c",
    gradient: { from: "#14808a", to: "#132948" }
  },
  aurora: {
    background: "#523c75", foreground: "#fff8f3", muted: "#e4d7eb", accent: "#ffd1ba",
    gradient: { from: "#392d6a", to: "#b56591" }
  }
};

export function canvasDimensions(platform: Platform, ratioWidth = 4, ratioHeight = 5) {
  return formatDimensions(platform, ratioWidth, ratioHeight);
}

/** Put newly pasted media in a predictable lower-right area of the slide. */
export function initialImagePlacement(width: number, height: number) {
  return { imageX: .56, imageY: height < width ? .36 : .50, imageScale: .34 };
}

/** Identical image geometry for preview, export, hit testing and resize handles.
 * Preserve the complete source aspect ratio. Never crop a pasted screenshot.
 */
export function illustrationBounds(
  slide: Slide, width: number, height: number,
  picture?: Pick<HTMLImageElement, "naturalWidth" | "naturalHeight">
) {
  const scale = typeof slide.imageScale === "number" && Number.isFinite(slide.imageScale)
    ? Math.max(.16, Math.min(.75, slide.imageScale)) : .34;
  const rawWidth = picture?.naturalWidth && picture.naturalWidth > 0 ? picture.naturalWidth : 1;
  const rawHeight = picture?.naturalHeight && picture.naturalHeight > 0 ? picture.naturalHeight : 1;
  const aspect = rawHeight / rawWidth;
  const maxWidth = Math.min(width * .86, height * .58 / aspect);
  const w = maxWidth * (scale / .75);
  const h = w * aspect;
  const coordinateX = (slide.imageX ?? .56) * width;
  const coordinateY = (slide.imageY ?? .50) * height;
  const x = Math.max(0, Math.min(width - w, Number.isFinite(coordinateX) ? coordinateX : 0));
  const y = Math.max(0, Math.min(height - h, Number.isFinite(coordinateY) ? coordinateY : 0));
  return { x, y, width: w, height: h };
}

function linesFor(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = current ? current + " " + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      // Break very long words as a fallback (URLs and unspaced text).
      for (const char of word) {
        if (current && ctx.measureText(current + char).width > maxWidth) {
          lines.push(current);
          current = char;
        } else {
          current += char;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  size: number,
  lineHeight: number,
  maxLines: number,
  weight = 700
): number {
  ctx.font = `${weight} ${size}px Arial, sans-serif`;
  let lines = linesFor(ctx, text, width);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    let tail = lines[maxLines - 1];
    while (tail && ctx.measureText(tail + "…").width > width) tail = tail.slice(0, -1);
    lines[maxLines - 1] = tail + "…";
  }
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

/** Fill a rectangle without stretching a user-provided illustration. */
function drawCoverImage(
  ctx: CanvasRenderingContext2D, image: HTMLImageElement,
  x: number, y: number, width: number, height: number
): void {
  const sourceWidth = image.naturalWidth;
  const sourceHeight = image.naturalHeight;
  if (!sourceWidth || !sourceHeight) return;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const croppedWidth = width / scale;
  const croppedHeight = height / scale;
  ctx.drawImage(
    image,
    (sourceWidth - croppedWidth) / 2, (sourceHeight - croppedHeight) / 2,
    croppedWidth, croppedHeight, x, y, width, height
  );
}

export function drawSlide(
  canvas: HTMLCanvasElement,
  slide: Slide,
  platform: Platform,
  theme: ThemeName,
  index: number,
  total: number,
  handle: string,
  illustration?: HTMLImageElement,
  dimensionsOverride?: { width: number; height: number }
): void {
  const { width, height } = dimensionsOverride || canvasDimensions(platform);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas не поддерживается браузером");
  const p = themes[theme];
  const pad = 94;
  const usable = width - pad * 2;
  if (p.gradient) {
    const background = ctx.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, p.gradient.from);
    background.addColorStop(1, p.gradient.to);
    ctx.fillStyle = background;
  } else {
    ctx.fillStyle = p.background;
  }
  ctx.fillRect(0, 0, width, height);
  if (illustration && slide.imageMode === "background") {
    ctx.save();
    ctx.globalAlpha = 0.24;
    drawCoverImage(ctx, illustration, 0, 0, width, height);
    ctx.restore();
  }
  if (p.frame) {
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.47;
    ctx.strokeRect(39, 39, width - 78, height - 78);
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = 0.1;
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(width + 65, height * 0.25, 360, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(width + 65, height * 0.25, 450, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = p.accent;
  ctx.fillRect(pad, 76, 44, 9);
  ctx.font = "bold 24px Arial, sans-serif";
  ctx.fillText((slide.eyebrow || "SWIPELAB").toUpperCase().slice(0, 44), pad, 146);

  const isCover = slide.role === "cover";
  const isClosing = slide.role === "closing";
  // Wide formats (YouTube 16:9) need a compact typography scale to keep
  // both the headline and description clear of the footer.
  const compact = height < 950;
  const headlineTop = compact
    ? height * (isCover ? .27 : isClosing ? .25 : .20)
    : isCover ? height * .30 : isClosing ? height * .37 : 292;
  const titleSize = compact ? (isCover ? 61 : 49) : isCover ? 90 : isClosing ? 77 : 70;
  const titleLines = compact ? 3 : isCover ? 6 : 5;
  ctx.fillStyle = p.foreground;

  // Scale long headlines down before rendering, so text remains inside the safe area.
  let fitted = titleSize;
  while (fitted > (compact ? 30 : 38)) {
    ctx.font = `bold ${fitted}px Arial, sans-serif`;
    if (linesFor(ctx, slide.title || "Без заголовка", usable).length <= titleLines) break;
    fitted -= 4;
  }
  const titleEnd = drawText(
    ctx, slide.title || "Без заголовка", pad, headlineTop,
    usable, fitted, fitted * (compact ? 1.12 : 1.18), titleLines, 800
  );
  ctx.fillStyle = p.accent;
  ctx.fillRect(pad, titleEnd + 10, 110, 6);
  ctx.fillStyle = p.muted;
  const bodyTop = titleEnd + (compact ? 40 : 80);
  const bodySize = compact ? 23 : 32;
  const bodyLineHeight = compact ? 31 : 43;
  const availableLines = Math.max(1, Math.floor(
    (height - (compact ? 178 : 210) - bodyTop) / bodyLineHeight
  ));
  const hasInsetImage = !!illustration && slide.imageMode !== "background";
  const bounds = hasInsetImage && illustration ? illustrationBounds(slide, width, height, illustration) : null;
  // Keep body text in the left column only while the media occupies the right.
  const bodyWidth = bounds && bounds.x > width * .48 && bounds.y < height * .76
    ? Math.max(160, Math.min(usable, bounds.x - pad - 26)) : usable;
  drawText(ctx, slide.body, pad, bodyTop, bodyWidth, bodySize, bodyLineHeight, availableLines, 400);
  if (bounds && illustration) {
    // PNG/WEBP transparency stays visible. Do not 'cover' crop screenshots,
    // add decorative frames, or stretch charts to fit an arbitrary rectangle.
    ctx.drawImage(illustration, bounds.x, bounds.y, bounds.width, bounds.height);
  }

  ctx.strokeStyle = p.muted;
  ctx.globalAlpha = 0.32;
  ctx.beginPath();
  ctx.moveTo(pad, height - 133);
  ctx.lineTo(width - pad, height - 133);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.foreground;
  ctx.font = "bold 23px Arial, sans-serif";
  ctx.fillText(handle.trim().slice(0, 36) || "SwipeLab", pad, height - 83);
  ctx.textAlign = "right";
  ctx.fillText(`${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, width - pad, height - 83);
  ctx.textAlign = "left";
}
