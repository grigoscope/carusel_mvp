import type { Platform } from "./types";

export interface OutputFormat {
  id: Platform;
  label: string;
  ratio: string;
  width: number;
  height: number;
}

/** Export pixel sizes are the actual Canvas/PDF dimensions, not UI-only labels. */
export const outputFormats: OutputFormat[] = [
  { id: "instagram_portrait", label: "Instagram · пост 4:5", ratio: "4:5", width: 1080, height: 1350 },
  { id: "instagram_square", label: "Instagram · квадратный пост", ratio: "1:1", width: 1080, height: 1080 },
  { id: "instagram_stories", label: "Instagram · Stories / Reels", ratio: "9:16", width: 1080, height: 1920 },
  { id: "linkedin", label: "LinkedIn · пост", ratio: "4:5", width: 1080, height: 1350 },
  { id: "telegram_post", label: "Telegram · пост", ratio: "1:1", width: 1080, height: 1080 },
  { id: "telegram_stories", label: "Telegram · Stories", ratio: "9:16", width: 1080, height: 1920 },
  { id: "threads_post", label: "Threads · пост", ratio: "4:5", width: 1080, height: 1350 },
  { id: "facebook_post", label: "Facebook · пост", ratio: "1:1", width: 1080, height: 1080 },
  { id: "facebook_stories", label: "Facebook · Stories", ratio: "9:16", width: 1080, height: 1920 },
  { id: "youtube_thumbnail", label: "YouTube · обложка видео", ratio: "16:9", width: 1280, height: 720 },
  { id: "youtube_shorts", label: "YouTube · Shorts", ratio: "9:16", width: 1080, height: 1920 },
  { id: "custom", label: "Свой формат", ratio: "настроить", width: 1080, height: 1350 }
];

export function customDimensions(ratioWidth: number, ratioHeight: number): { width: number; height: number } {
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 30;
  const w = valid(ratioWidth) ? ratioWidth : 4;
  const h = valid(ratioHeight) ? ratioHeight : 5;
  // Integer multiplier maintains the exact requested ratio (including 7:13)
  // while respecting the browser's resource budget.
  const multiplier = Math.max(1, Math.floor(2160 / Math.max(w, h)));
  return { width: w * multiplier, height: h * multiplier };
}

export function formatDimensions(
  platform: Platform,
  ratioWidth = 4,
  ratioHeight = 5
): { width: number; height: number } {
  if (platform === "custom") return customDimensions(ratioWidth, ratioHeight);
  const format = outputFormats.find(entry => entry.id === platform);
  return format ? { width: format.width, height: format.height } : { width: 1080, height: 1350 };
}
