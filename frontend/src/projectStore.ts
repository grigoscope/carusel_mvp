import { isFontId } from "./fontCatalog.js";
import type { Language, Platform, Slide, ThemeName } from "./types";
import { newIdeaSlides, validateIdeaSlides, legacyOutlineToCards } from "./ideaComposer.js";
import { IMAGE_SCALE_MIN, IMAGE_SCALE_MAX, TEXT_FONT_MIN, TEXT_FONT_MAX } from "./editorSizing.js";

export interface Draft {
  topic: string;
  /** Dashboard label independent of the cover slide headline. */
  projectName?: string;
  favorite?: boolean;
  source: string;
  platform: Platform;
  language: Language;
  slideCount: number;
  ratioWidth: number;
  ratioHeight: number;
  closingTitle: string;
  closingBody: string;
  theme: ThemeName;
  handle: string;
  slides: Slide[];
  /** Background data URLs stored once and referenced by slide backgroundId. */
  backgroundAssets?: Record<string, string>;
  /** Default background selected in the design step, shared by generated slides. */
  designBackgroundId?: string;
  /** Kept as a fixed value to read/write legacy local projects safely. */
  compositionMode: "cards";
  ideaSlides: Slide[];
}

export interface LocalProject {
  id: string;
  createdAt: number;
  updatedAt: number;
  draft: Draft;
}

const PROJECTS_KEY = "swipelab_projects_v1";
const LEGACY_KEY = "carusel_draft_v1";
const THEMES: ThemeName[] = [
  "midnight", "paper", "electric", "editorial", "latte",
  "clay", "sage", "sunset", "ocean", "aurora",
  "noir", "blush", "forest", "frost"
];
const PLATFORMS: Platform[] = [
  "instagram_portrait", "instagram_square", "instagram_stories", "linkedin",
  "telegram_post", "telegram_stories", "threads_post", "facebook_post",
  "facebook_stories", "youtube_thumbnail", "youtube_shorts", "custom"
];

export function emptyDraft(): Draft {
  return {
    topic: "",
    source: "",
    platform: "instagram_portrait",
    language: "ru",
    slideCount: 7,
    ratioWidth: 7,
    ratioHeight: 13,
    closingTitle: "Что попробуете первым?",
    closingBody: "Сохраните пост, чтобы не потерять.",
    theme: "latte",
    handle: "@your.handle",
    slides: [],
    compositionMode: "cards",
    ideaSlides: newIdeaSlides(createLocalId)
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sanitizeDraft(value: unknown): Draft {
  const base = emptyDraft();
  if (!isObject(value)) return base;
  const backgroundAssets: Record<string,string> = {};
  if (isObject(value.backgroundAssets)) {
    let totalBytes = 0;
    for (const [id,source] of Object.entries(value.backgroundAssets).slice(0,20)) {
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || typeof source !== "string" ||
        source.length > 1_600_000 ||
        !(source.startsWith("data:image/png;base64,") ||
          source.startsWith("data:image/jpeg;base64,"))) continue;
      if (totalBytes + source.length > 8_000_000) break;
      backgroundAssets[id] = source;
      totalBytes += source.length;
    }
  }
  const slides = Array.isArray(value.slides)
    ? value.slides.filter((item): item is Record<string, unknown> => (
      isObject(item) && typeof item.id === "string" &&
      typeof item.title === "string" && typeof item.body === "string" &&
      typeof item.eyebrow === "string" &&
      ["cover", "content", "closing"].includes(String(item.role))
    )).slice(0, 30).map((item, index) => ({
      id: String(item.id).slice(0, 100),
      order: index + 1,
      role: item.role as Slide["role"],
      title: String(item.title).slice(0, 250),
      body: String(item.body).slice(0, 1100),
      eyebrow: String(item.eyebrow).slice(0, 100),
      image: typeof item.image === "string" &&
        (item.image.startsWith("data:image/jpeg;base64,") ||
         item.image.startsWith("data:image/png;base64,")) &&
        item.image.length <= 1_600_000 ? item.image : undefined,
      backgroundId: typeof item.backgroundId === "string" && backgroundAssets[item.backgroundId]
        ? item.backgroundId : undefined,
      backgroundX: typeof item.backgroundX === "number" && Number.isFinite(item.backgroundX)
        ? Math.max(0,Math.min(1,item.backgroundX)) : undefined,
      backgroundY: typeof item.backgroundY === "number" && Number.isFinite(item.backgroundY)
        ? Math.max(0,Math.min(1,item.backgroundY)) : undefined,
      backgroundScale: typeof item.backgroundScale === "number" && Number.isFinite(item.backgroundScale)
        ? Math.max(1,Math.min(3,item.backgroundScale)) : undefined,
      hiddenTextBlocks: Array.isArray(item.hiddenTextBlocks)
        ? (["eyebrow","title","body"] as const).filter(key => (item.hiddenTextBlocks as unknown[]).includes(key))
        : undefined,
      handleFont: isFontId(item.handleFont) ? item.handleFont : undefined,
      pageFont: isFontId(item.pageFont) ? item.pageFont : undefined,
      imageMode: item.imageMode === "background" ? "background" as const : "illustration" as const,
      imageX: typeof item.imageX === "number" && Number.isFinite(item.imageX)
        ? Math.max(0, Math.min(1, item.imageX)) : undefined,
      imageY: typeof item.imageY === "number" && Number.isFinite(item.imageY)
        ? Math.max(0, Math.min(1, item.imageY)) : undefined,
      imageScale: typeof item.imageScale === "number" && Number.isFinite(item.imageScale)
        ? Math.max(IMAGE_SCALE_MIN, Math.min(IMAGE_SCALE_MAX, item.imageScale)) : undefined,
      pageLabel: typeof item.pageLabel === "string" ? item.pageLabel.slice(0,40) : undefined,
      imageRotation: typeof item.imageRotation === "number" && Number.isFinite(item.imageRotation)
        ? ((Math.round(item.imageRotation) % 360) + 360) % 360 : undefined,
      imageFlipX: item.imageFlipX === true,
      imageFlipY: item.imageFlipY === true,
      floatingTexts: Array.isArray(item.floatingTexts)
        ? item.floatingTexts.filter(isObject).slice(0, 20).map((note,index) => {
            const clamp = (value: unknown, fallback: number, min: number, max: number) =>
              typeof value === "number" && Number.isFinite(value)
                ? Math.max(min,Math.min(max,value)) : fallback;
            return {
              id: typeof note.id === "string" ? note.id.slice(0,100) : "text-" + index,
              text: typeof note.text === "string" ? note.text.slice(0,1500) : "",
              x: clamp(note.x,.15,0,.9),
              y: clamp(note.y,.35,.03,.94),
              width: clamp(note.width,.6,.15,.9),
              fontScale: clamp(note.fontScale,1,.5,3),
              font: isFontId(note.font) ? note.font : undefined,
              fontWeight: typeof note.fontWeight === "number" && [300,400,500,600,700,800,900].includes(note.fontWeight) ? note.fontWeight : undefined,
              rotation: typeof note.rotation === "number" && Number.isFinite(note.rotation) ? ((Math.round(note.rotation*10)/10%360)+360)%360 : undefined
            };
          }) : undefined,
      textBlocks: isObject(item.textBlocks)
        ? Object.fromEntries((["title", "body", "eyebrow"] as const).flatMap(key => {
            const entry = item.textBlocks as Record<string, unknown>;
            const config = entry[key];
            if (!isObject(config)) return [];
            const bounded = (value: unknown, fallback: number, min: number, max: number) =>
              typeof value === "number" && Number.isFinite(value)
                ? Math.max(min, Math.min(max, value)) : fallback;
            return [[key, {
              x: bounded(config.x, .08, 0, .95),
              y: bounded(config.y, .25, .03, .94),
              width: bounded(config.width, .65, .16, .92),
              fontScale: bounded(config.fontScale, 1, TEXT_FONT_MIN, TEXT_FONT_MAX),
              ...(isFontId(config.font) ? {font:config.font} : {}),
              ...(typeof config.fontWeight === "number" && [300,400,500,600,700,800,900].includes(config.fontWeight) ? {fontWeight:config.fontWeight} : {}),
              ...(typeof config.rotation === "number" && Number.isFinite(config.rotation) ? {rotation:((Math.round(config.rotation*10)/10%360)+360)%360} : {})
            }]] as const;
          }))
        : undefined
    })) : [];
  return {
    topic: typeof value.topic === "string" ? value.topic.slice(0, 180) : base.topic,
    projectName: typeof value.projectName === "string" && value.projectName.trim()
      ? value.projectName.trim().slice(0, 80) : undefined,
    favorite: value.favorite === true,
    source: typeof value.source === "string" ? value.source.slice(0, 10000) : base.source,
    platform: PLATFORMS.includes(value.platform as Platform) ? value.platform as Platform : base.platform,
    language: value.language === "en" ? "en" : "ru",
    slideCount: typeof value.slideCount === "number" &&
      Number.isInteger(value.slideCount) && value.slideCount >= 3 && value.slideCount <= 12
      ? value.slideCount : base.slideCount,
    ratioWidth: typeof value.ratioWidth === "number" && Number.isInteger(value.ratioWidth) &&
      value.ratioWidth >= 1 && value.ratioWidth <= 30 ? value.ratioWidth : base.ratioWidth,
    ratioHeight: typeof value.ratioHeight === "number" && Number.isInteger(value.ratioHeight) &&
      value.ratioHeight >= 1 && value.ratioHeight <= 30 ? value.ratioHeight : base.ratioHeight,
    closingTitle: typeof value.closingTitle === "string" ? value.closingTitle.slice(0, 250) : base.closingTitle,
    closingBody: typeof value.closingBody === "string" ? value.closingBody.slice(0, 1100) : base.closingBody,
    theme: THEMES.includes(value.theme as ThemeName) ? value.theme as ThemeName : base.theme,
    handle: typeof value.handle === "string" ? value.handle.slice(0, 50) : base.handle,
    // UI has one authoring flow now. Older outline data is converted into
    // editable cards without discarding the actual completed slides or media.
    compositionMode: "cards",
    ideaSlides: value.compositionMode === "cards" &&
      Array.isArray(value.ideaSlides) && value.ideaSlides.length >= 2
      ? value.ideaSlides.slice(0,30).filter((item): item is Record<string,unknown> =>
          isObject(item) && typeof item.id === "string" &&
          typeof item.title === "string" && typeof item.body === "string" &&
          typeof item.eyebrow === "string"
        ).map((item,index,list)=>({
          id:String(item.id).slice(0,100), order:index+1,
          role:(index===0?"cover":index===list.length-1?"closing":"content") as Slide["role"],
          title:String(item.title).slice(0,250),
          body:String(item.body).slice(0,1100),
          eyebrow:String(item.eyebrow).slice(0,100)
        }))
      : legacyOutlineToCards(
          slides,
          typeof value.topic === "string" ? value.topic : "",
          typeof value.source === "string" ? value.source : "",
          typeof value.closingTitle === "string" ? value.closingTitle : base.closingTitle,
          typeof value.closingBody === "string" ? value.closingBody : base.closingBody,
          createLocalId
        ),
    slides,
    backgroundAssets,
    designBackgroundId: typeof value.designBackgroundId === "string" && backgroundAssets[value.designBackgroundId]
      ? value.designBackgroundId : undefined
  };
}

/**
 * Project IDs are local identifiers, not authentication tokens.
 * crypto.randomUUID() is unavailable on plain HTTP IP / Tailnet URLs
 * in some browsers. getRandomValues works in those contexts and makes
 * the same RFC4122 v4 UUID. Last resort supports restricted webviews.
 */
export function createLocalId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Continue to a compatible UUID generator.
  }
  const bytes = new Uint8Array(16);
  try {
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0"));
  return hex.slice(0, 4).join("") + "-" + hex.slice(4, 6).join("") + "-" +
    hex.slice(6, 8).join("") + "-" + hex.slice(8, 10).join("") + "-" +
    hex.slice(10).join("");
}

export function createProject(): LocalProject {
  const now = Date.now();
  return { id: createLocalId(), createdAt: now, updatedAt: now, draft: emptyDraft() };
}

/** Duplicate a project as an independent local draft, keeping slide art and layout.
 *
 * Drafts are already JSON data in localStorage, so JSON cloning matches the
 * persisted model and avoids sharing nested slides/text positions with source.
 * Preserve identity links between idea slides and rendered slides by remapping
 * the same source slide ID to the same fresh ID in both arrays.
 */
export function duplicateLocalProject(original: LocalProject): LocalProject {
  const draft: Draft = JSON.parse(JSON.stringify(original.draft)) as Draft;
  const slideIds = new Map<string, string>();
  function freshSlideId(oldId: string): string {
    let next = slideIds.get(oldId);
    if (!next) {
      next = createLocalId();
      slideIds.set(oldId, next);
    }
    return next;
  }
  draft.slides = draft.slides.map(slide => ({...slide, id: freshSlideId(slide.id)}));
  draft.ideaSlides = draft.ideaSlides.map(slide => ({...slide, id: freshSlideId(slide.id)}));
  const title = projectDisplayName(original);
  draft.projectName = title.slice(0, 72) + " (копия)";
  const now = Date.now();
  return {
    id: createLocalId(),
    createdAt: now,
    updatedAt: now,
    draft
  };
}

export function projectDisplayName(project: LocalProject): string {
  return project.draft.projectName?.trim() ||
    project.draft.topic.trim() ||
    project.draft.ideaSlides[0]?.title.trim() || "Без названия";
}

/** Dashboard names never change cover text. Useful for many similar slides. */
export function renameLocalProject(project: LocalProject, name: string): LocalProject {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    throw new Error("Название должно содержать от 1 до 80 символов.");
  }
  return {...project, updatedAt: Date.now(), draft: {...project.draft, projectName: trimmed}};
}

export function setProjectFavorite(project: LocalProject, favorite: boolean): LocalProject {
  return {...project, updatedAt: Date.now(), draft: {...project.draft, favorite}};
}

/** Case-insensitive dashboard filters and stable local-only ordering. */
export function searchLocalProjects(projects: LocalProject[], query: string): LocalProject[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return projects;
  return projects.filter(project => projectDisplayName(project).toLocaleLowerCase().includes(term));
}

export type ProjectSort = "updated" | "created" | "name";
export function filterAndSortProjects(
  projects: LocalProject[], query: string, favoritesOnly: boolean, sort: ProjectSort
): LocalProject[] {
  const filtered = searchLocalProjects(projects, query)
    .filter(project => !favoritesOnly || project.draft.favorite === true);
  return [...filtered].sort((a, b) => {
    if (sort === "name") return projectDisplayName(a).localeCompare(projectDisplayName(b), "ru") || a.id.localeCompare(b.id);
    if (sort === "created") return b.createdAt - a.createdAt || a.id.localeCompare(b.id);
    return b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
  });
}

/** Existing single-draft users keep their previous texts, theme and images on upgrade. */
export function readProjects(): LocalProject[] {
  try {
    const value = localStorage.getItem(PROJECTS_KEY);
    if (value !== null) {
      const parsed: unknown = JSON.parse(value);
      if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.projects)) {
        throw new Error("invalid project index");
      }
      return parsed.projects.filter((entry: unknown): entry is Record<string, unknown> =>
        isObject(entry) && typeof entry.id === "string" && entry.id.length > 0
      ).slice(0, 40).map(entry => ({
        id: String(entry.id).slice(0, 100),
        createdAt: typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt)
          ? entry.createdAt : Date.now(),
        updatedAt: typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt)
          ? entry.updatedAt : Date.now(),
        draft: sanitizeDraft(entry.draft)
      }));
    }
    const old = localStorage.getItem(LEGACY_KEY);
    if (old) {
      const parsed: unknown = JSON.parse(old);
      if (isObject(parsed)) {
        const now = Date.now();
        return [{ id: createLocalId(), createdAt: now, updatedAt: now, draft: sanitizeDraft(parsed) }];
      }
    }
  } catch {
    // A private-mode browser may disallow storage: still allow in-session editing.
  }
  return [];
}

export function persistProjects(projects: LocalProject[]): boolean {
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify({ version: 1, projects }));
    return true;
  } catch {
    return false;
  }
}

export function canProceed(draft: Draft): boolean {
  return validateIdeaSlides(draft.ideaSlides);
}
