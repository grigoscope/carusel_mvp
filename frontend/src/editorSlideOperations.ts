import type { Slide } from "./types";
import { newContentSlide } from "./ideaComposer.js";

export const MAX_EDITOR_SLIDES = 30;

/** Every edit preserves the cover and closing card as fixed endpoints. */
function normalized(slides: Slide[]): Slide[] {
  return slides.map((slide,index)=>({
    ...slide, order:index+1,
    role: (index===0 ? "cover" : index===slides.length-1 ? "closing" : "content") as Slide["role"]
  }));
}

/** beforeIndex is the gap immediately before that slide (1..length-1). */
export function insertEditorSlideAt(
  slides: Slide[], beforeIndex: number, makeId: () => string
): Slide[] {
  if (slides.length < 2 || slides.length >= MAX_EDITOR_SLIDES ||
      beforeIndex < 1 || beforeIndex >= slides.length) return slides;
  const next = [...slides];
  next.splice(beforeIndex,0,newContentSlide(makeId));
  return normalized(next);
}

/** Insert a fresh independent duplicate as a content slide, even for the cover/finale. */
export function duplicateEditorSlideAt(
  slides: Slide[], id: string, makeId: () => string
): Slide[] {
  const index=slides.findIndex(slide=>slide.id===id);
  if (index<0 || slides.length < 2 || slides.length >= MAX_EDITOR_SLIDES) return slides;
  const source=slides[index];
  // Text geometry is nested; a cloned slide must never share mutable placements
  // with the original even if a future editor changes placement objects in place.
  const copy: Slide={
    ...source,id:makeId(),role:"content",
    textBlocks: source.textBlocks ? {
      eyebrow:source.textBlocks.eyebrow ? {...source.textBlocks.eyebrow} : undefined,
      title:source.textBlocks.title ? {...source.textBlocks.title} : undefined,
      body:source.textBlocks.body ? {...source.textBlocks.body} : undefined
    } : undefined
  };
  const insertAt=Math.min(index+1,slides.length-1);
  const next=[...slides];
  next.splice(insertAt,0,copy);
  return normalized(next);
}

export function deleteEditorSlideAt(slides: Slide[], id: string): Slide[] {
  const index=slides.findIndex(slide=>slide.id===id);
  if (index<=0 || index>=slides.length-1) return slides;
  return normalized(slides.filter(slide=>slide.id!==id));
}

/** Reorder by dropping a middle card into a gap. Stable IDs preserve media.
 * Dropping immediately before/after itself is a no-op.
 */
export function moveEditorSlideToGap(
  slides: Slide[], id: string, beforeIndex: number
): Slide[] {
  const index=slides.findIndex(slide=>slide.id===id);
  if (index<=0 || index>=slides.length-1 ||
      beforeIndex<1 || beforeIndex>=slides.length) return slides;
  const target=beforeIndex>index ? beforeIndex-1 : beforeIndex;
  if (target===index) return slides;
  const next=[...slides];
  const [item]=next.splice(index,1);
  next.splice(target,0,item);
  return normalized(next);
}
