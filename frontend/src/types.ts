export type Platform =
  | "instagram_portrait" | "instagram_square" | "instagram_stories" | "linkedin"
  | "telegram_post" | "telegram_stories" | "threads_post"
  | "facebook_post" | "facebook_stories" | "youtube_thumbnail"
  | "youtube_shorts" | "custom";
export type Language = "ru" | "en";
export type SlideRole = "cover" | "content" | "closing";
export type ThemeName = "midnight" | "paper" | "electric" | "editorial" | "latte" | "clay" | "sage" | "sunset" | "ocean" | "aurora";

export interface Slide {
  id: string;
  order: number;
  role: SlideRole;
  eyebrow: string;
  title: string;
  body: string;
  image?: string;
  imageMode?: "illustration" | "background";
  /** Normalized relative to the entire slide, not the preview element. */
  imageX?: number;
  imageY?: number;
  imageScale?: number;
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
