import type { FontId } from "./fontCatalog.js";

export type Platform =
  | "instagram_portrait" | "instagram_square" | "instagram_stories" | "linkedin"
  | "telegram_post" | "telegram_stories" | "threads_post"
  | "facebook_post" | "facebook_stories" | "youtube_thumbnail"
  | "youtube_shorts" | "custom";
export type Language = "ru" | "en";
export type SlideRole = "cover" | "content" | "closing";
export type ThemeName = "midnight" | "paper" | "electric" | "editorial" | "latte" | "clay" | "sage" | "sunset" | "ocean" | "aurora" | "noir" | "blush" | "forest" | "frost";

export type TextBlockKey = "eyebrow" | "title" | "body";

/** Normalized positions, relative width and independent font scaling. */
export interface TextBlockPlacement {
  x: number;
  y: number;
  width: number;
  fontScale: number;
  font?: FontId;
  fontWeight?: number;
  rotation?: number;
}
export type TextBlockPlacements = Partial<Record<TextBlockKey, TextBlockPlacement>>;

export interface FloatingText {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontScale: number;
  font?: FontId;
  fontWeight?: number;
  rotation?: number;
}

export interface Slide {
  id: string;
  order: number;
  role: SlideRole;
  eyebrow: string;
  title: string;
  body: string;
  image?: string;
  /** Shared photo ID from Draft.backgroundAssets; one image for many cards. */
  backgroundId?: string;
  /** Crop focus and zoom for the shared background asset, per slide. */
  backgroundX?: number;
  backgroundY?: number;
  backgroundScale?: number;
  /** Hidden built-in text fields can be restored without losing content. */
  hiddenTextBlocks?: TextBlockKey[];
  handleFont?: FontId;
  pageFont?: FontId;
  imageMode?: "illustration" | "background";
  /** Normalized relative to the entire slide, not the preview element. */
  imageX?: number;
  imageY?: number;
  imageScale?: number;
  imageRotation?: number;
  imageFlipX?: boolean;
  imageFlipY?: boolean;
  floatingTexts?: FloatingText[];
  /** Custom text in the page counter; omit to use automatic numbering. */
  pageLabel?: string;
  textBlocks?: TextBlockPlacements;
}

export interface GenerateResponse {
  topic: string;
  platform: Platform;
  language: Language;
  slides: Slide[];
  warnings: string[];
  generator: "outline_v1";
}

export interface GenerateRequest {
  topic: string;
  source_text: string;
  slide_count: number;
  platform: Platform;
  language: Language;
  closing_title?: string;
  closing_body?: string;
}
