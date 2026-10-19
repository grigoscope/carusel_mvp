/**
 * A single image-resize model for Canvas, pointer handles and persistence.
 * Existing .75-scale photos keep their previous appearance; users may grow
 * them further, up to the actual slide edges instead of the old 58% height cap.
 */
export const IMAGE_SCALE_MIN = 0.08;
export const IMAGE_SCALE_MAX = 3.5;
export const TEXT_FONT_MIN = 0.4;
export const TEXT_FONT_MAX = 3.5;

export function imageSizing(width: number, height: number, aspect: number) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const baseWidth = Math.min(width * .86, height * .58 / safeAspect);
  const availableWidth = Math.min(width * .96, height * .96 / safeAspect);
  const maxScale = Math.min(IMAGE_SCALE_MAX, availableWidth / baseWidth * .75);
  return { baseWidth, availableWidth, maxScale };
}

export function clampImageScale(value: number, maxScale: number): number {
  const lower = Math.min(IMAGE_SCALE_MIN, maxScale);
  return Math.max(lower, Math.min(maxScale, Number.isFinite(value) ? value : .34));
}

export function clampTextFontScale(value: number): number {
  return Math.max(TEXT_FONT_MIN, Math.min(TEXT_FONT_MAX,
    Number.isFinite(value) ? value : 1));
}
