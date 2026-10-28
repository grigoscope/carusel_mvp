import { fontFamilyFor } from "./fontCatalog.js";
import { coverCrop } from "./backgroundPosition.js";
import type { Platform, Slide, ThemeName } from "./types";
import { formatDimensions } from "./platformFormats.js";
import { drawRichText, measureRichLines } from "./richText.js";
import { computeSlideTextLayout } from "./textLayout.js";
import { floatingTextRect } from "./editorTransforms.js";
import { imageSizing, clampImageScale } from "./editorSizing.js";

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
  },
  noir: {
    background: "#101317", foreground: "#f7f5ee", muted: "#b0b5b7",
    accent: "#e4c16a", frame: true
  },
  blush: {
    background: "#f6dce4", foreground: "#563144", muted: "#805767",
    accent: "#a83265", gradient: { from: "#fde7da", to: "#e6b8cf" }
  },
  forest: {
    background: "#173e32", foreground: "#f3f5e9", muted: "#bad1c3",
    accent: "#f1ca77", gradient: { from: "#0f322d", to: "#436c54" }
  },
  frost: {
    background: "#e1f3f7", foreground: "#163a56", muted: "#4a7288",
    accent: "#277fb4", gradient: { from: "#f2fbff", to: "#bedde8" }, frame: true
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
  const rawWidth = picture?.naturalWidth && picture.naturalWidth > 0 ? picture.naturalWidth : 1;
  const rawHeight = picture?.naturalHeight && picture.naturalHeight > 0 ? picture.naturalHeight : 1;
  const aspect = rawHeight / rawWidth;
  const sizing = imageSizing(width, height, aspect);
  const scale = clampImageScale(slide.imageScale ?? .34, sizing.maxScale);
  // No hidden '58% of slide height' cap after the user explicitly resizes it.
  const w = sizing.baseWidth * (scale / .75);
  const h = w * aspect;
  const coordinateX = (slide.imageX ?? .56) * width;
  const coordinateY = (slide.imageY ?? .50) * height;
  const x = Math.max(0, Math.min(width - w, Number.isFinite(coordinateX) ? coordinateX : 0));
  const y = Math.max(0, Math.min(height - h, Number.isFinite(coordinateY) ? coordinateY : 0));
  return { x, y, width: w, height: h };
}

/** Fill a rectangle without stretching a user-provided illustration. */
function drawCoverImage(
  ctx: CanvasRenderingContext2D, image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
  focusX=.5, focusY=.5, zoom=1
): void {
  const crop=coverCrop(image.naturalWidth,image.naturalHeight,width,height,zoom,focusX,focusY);
  if (!crop) return;
  ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,x,y,width,height);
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
  dimensionsOverride?: { width: number; height: number },
  hiddenEditingBlock?: "eyebrow" | "title" | "body",
  hiddenFloatingTextId?: string,
  backgroundImage?: HTMLImageElement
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
  if (backgroundImage) {
    // A real full-slide photo, behind decorations and all text.
    ctx.save();
    ctx.globalAlpha = .78;
    drawCoverImage(ctx, backgroundImage, 0, 0, width, height,
      slide.backgroundX ?? .5,slide.backgroundY ?? .5,slide.backgroundScale ?? 1);
    ctx.restore();
  } else if (illustration && slide.imageMode === "background") {
    // Preserve the original legacy faded-background behavior.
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

  const hasInsetImage = !!illustration && slide.imageMode !== "background";
  const bounds = hasInsetImage && illustration
    ? illustrationBounds(slide, width, height, illustration) : null;
  const layout = computeSlideTextLayout(ctx, slide, width, height, bounds ?? undefined);

  ctx.fillStyle = p.accent;
  ctx.fillRect(pad, 76, 44, 9);
  const paintCtx=ctx;
  function drawTextBlock(key:"eyebrow"|"title"|"body",source:string) {
    const rect=layout[key];
    const rotation=slide.textBlocks?.[key]?.rotation ?? 0;
    paintCtx.save();
    if (rotation) {
      const cx=rect.x+rect.width/2,cy=rect.top+rect.height/2;
      paintCtx.translate(cx,cy);paintCtx.rotate(rotation*Math.PI/180);paintCtx.translate(-cx,-cy);
    }
    const result=drawRichText(paintCtx,source,rect.x,rect.baseline,rect.width,rect.fontSize,
      rect.lineHeight,rect.maxLines,rect.weight,rect.fontFamily);
    paintCtx.restore();
    return result;
  }
  if (hiddenEditingBlock !== "eyebrow" && !slide.hiddenTextBlocks?.includes("eyebrow"))
    drawTextBlock("eyebrow",(slide.eyebrow || "SWIPELAB").toUpperCase());

  ctx.fillStyle = p.foreground;
  const titleEnd = hiddenEditingBlock === "title" || slide.hiddenTextBlocks?.includes("title")
    ? layout.title.baseline + layout.title.height
    : drawTextBlock("title",slide.title || "Без заголовка").endY;

  ctx.fillStyle = p.accent;
  ctx.fillRect(layout.title.x, titleEnd + 10, 110, 6);
  ctx.fillStyle = p.muted;
  if (hiddenEditingBlock !== "body" && !slide.hiddenTextBlocks?.includes("body")) drawTextBlock("body",slide.body);
  for (const note of slide.floatingTexts ?? []) {
    if (note.id === hiddenFloatingTextId) continue;
    ctx.fillStyle = p.foreground;
    const fontSize = 32 * note.fontScale;
    const lineHeight = fontSize * 1.28;
    ctx.save();
    if (note.rotation) {
      const blockWidth=Math.min(note.width * width,width-note.x*width);
      const lineCount=measureRichLines(ctx,note.text,blockWidth,fontSize,note.fontWeight??400,
        fontFamilyFor(note.font)).length;
      const rect=floatingTextRect(note,width,height,lineCount);
      const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;
      ctx.translate(cx,cy);ctx.rotate(note.rotation*Math.PI/180);ctx.translate(-cx,-cy);
    }
    drawRichText(ctx, note.text, note.x * width, note.y * height,
      Math.min(note.width * width, width - note.x * width),
      fontSize, lineHeight, 100, note.fontWeight??400, fontFamilyFor(note.font));
    ctx.restore();
  }
  if (bounds && illustration) {
    // PNG/WEBP transparency stays visible. Do not 'cover' crop screenshots,
    // add decorative frames, or stretch charts to fit an arbitrary rectangle.
    ctx.save();
    ctx.translate(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    ctx.rotate((slide.imageRotation ?? 0) * Math.PI / 180);
    ctx.scale(slide.imageFlipX ? -1 : 1, slide.imageFlipY ? -1 : 1);
    ctx.drawImage(illustration, -bounds.width / 2, -bounds.height / 2, bounds.width, bounds.height);
    ctx.restore();
  }

  ctx.strokeStyle = p.muted;
  ctx.globalAlpha = 0.32;
  ctx.beginPath();
  ctx.moveTo(pad, height - 133);
  ctx.lineTo(width - pad, height - 133);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.foreground;
  ctx.font = `bold 23px ${fontFamilyFor(slide.handleFont)}`;
  ctx.fillText(handle.trim().slice(0, 36) || "SwipeLab", pad, height - 83);
  ctx.textAlign = "right";
  ctx.font = `bold 23px ${fontFamilyFor(slide.pageFont)}`;
  ctx.fillText(slide.pageLabel ?? `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, width - pad, height - 83);
  ctx.textAlign = "left";
}
