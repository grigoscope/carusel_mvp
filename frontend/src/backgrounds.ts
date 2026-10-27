import type { Draft } from "./projectStore.js";

export type BackgroundScope = "current" | "all";

/** One stored image per upload, shared by reference across multiple slides. */
export function applyBackground(draft: Draft, slideId: string, assetId: string,
  source: string, scope: BackgroundScope): Draft {
  const slides = draft.slides.map(slide =>
    (scope === "all" || slide.id === slideId) ? {...slide, backgroundId: assetId} : slide
  );
  if (!slides.some(slide => slide.backgroundId === assetId)) return draft;
  const used = new Set(slides.map(slide => slide.backgroundId));
  const assets = Object.fromEntries(
    Object.entries(draft.backgroundAssets ?? {}).filter(([id]) => used.has(id))
  );
  assets[assetId] = source;
  return {...draft,slides,backgroundAssets:assets};
}

export function removeBackground(draft: Draft, slideId: string): Draft {
  const slides = draft.slides.map(slide =>
    slide.id === slideId ? {...slide,backgroundId:undefined} : slide
  );
  const used = new Set(slides.map(slide => slide.backgroundId));
  return {...draft,slides,backgroundAssets:Object.fromEntries(
    Object.entries(draft.backgroundAssets ?? {}).filter(([id]) => used.has(id))
  )};
}

export function backgroundAssetBytes(draft: Draft): number {
  return Object.values(draft.backgroundAssets ?? {}).reduce((size,value) => size+value.length,0);
}

/** Keep enough space beneath Neon account API's hard 4.5 MB JSON payload cap. */
export function cloudDraftFits(draft: Draft): boolean {
  const payload = JSON.stringify({draft});
  return new TextEncoder().encode(payload).byteLength <= 4_300_000;
}
