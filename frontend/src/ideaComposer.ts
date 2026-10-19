import type { Slide } from "./types";

export function newIdeaSlides(makeId: () => string): Slide[] {
  return [
    {id:makeId(),order:1,role:"cover",eyebrow:"КАРУСЕЛЬ",title:"",body:"Листайте дальше →"},
    {id:makeId(),order:2,role:"closing",eyebrow:"ВАШ ХОД",
     title:"Что попробуете первым?",body:"Сохраните, чтобы не потерять."}
  ];
}

export function newContentSlide(makeId: () => string): Slide {
  return {id:makeId(),order:0,role:"content",eyebrow:"СЛАЙД",title:"",body:""};
}

export function validateIdeaSlides(slides: Slide[]): boolean {
  if (slides.length<2 || slides.length>30 || slides[0]?.role!=="cover" ||
      slides[slides.length-1]?.role!=="closing") return false;
  return slides.every(slide=>slide.title.trim().length>=3);
}

/** No server-generated filler. Exactly the cards and order authored by the user. */
export function composeSlides(slides: Slide[]): Slide[] {
  if (!validateIdeaSlides(slides)) throw new Error("Заполни заголовки всех карточек.");
  return slides.map((slide,i)=>({
    ...slide,order:i+1,
    role:i===0?"cover":i===slides.length-1?"closing":"content"
  }));
}

/**
 * Insert a content card at the requested visual gap (1 = after cover).
 * Existing callers without an index keep adding immediately before closing.
 */
export function insertIdeaCard(
  slides: Slide[], makeId: () => string, beforeIndex = slides.length - 1
): Slide[] {
  if (slides.length >= 30 || slides.length < 2) return slides;
  const at = Number.isFinite(beforeIndex)
    ? Math.max(1, Math.min(slides.length - 1, Math.trunc(beforeIndex)))
    : slides.length - 1;
  return [
    ...slides.slice(0, at),
    newContentSlide(makeId),
    ...slides.slice(at)
  ].map((slide, index) => ({ ...slide, order: index + 1 }));
}

export function removeIdeaCard(slides: Slide[],id:string): Slide[] {
  return slides.filter(slide=>slide.id!==id || slide.role!=="content")
    .map((slide,index)=>({...slide,order:index+1}));
}

/**
 * Upgrade historical "from bullet points" drafts to visible editable cards.
 * Reuse existing slide IDs, so a later edit in the planner can retain the
 * original image and text placement in the complete rendered slides.
 * Source/topic strings remain stored for compatibility; never delete them.
 */
export function legacyOutlineToCards(
  slides: Slide[],
  topic: string,
  source: string,
  closingTitle: string,
  closingBody: string,
  makeId: () => string
): Slide[] {
  const plan = newIdeaSlides(makeId);
  if (slides.length) {
    const converted = slides.slice(0,30).map((slide,index,list)=>({
      id: slide.id, order:index+1,
      role: (index===0?"cover":index===list.length-1 && list.length>1?"closing":"content") as Slide["role"],
      eyebrow:slide.eyebrow, title:slide.title, body:slide.body
    }));
    if (converted.length===1) {
      converted[0].role="cover";
      converted.push({...plan[1],order:2});
    }
    return converted;
  }
  const points = source.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).slice(0,28);
  const middle = points.map((line,index):Slide=>({
    ...newContentSlide(makeId),order:index+2,
    // Match legacy free-form authoring without inventing any extra content.
    title:line.slice(0,250),
    body:line.length>250 ? line.slice(250,1350) : ""
  }));
  return [
    {...plan[0],title:topic.slice(0,250)},
    ...middle,
    {...plan[1],order:middle.length+2,
      title:closingTitle.slice(0,250) || plan[1].title,
      body:closingBody.slice(0,1100)}
  ];
}

/** Rebuild from edited card text without silently deleting pictures/placements. */
export function reconcileComposedSlides(
  cards: Slide[],
  existing: Slide[]
): Slide[] {
  const previous = new Map(existing.map(slide=>[slide.id,slide]));
  return composeSlides(cards).map(slide=>{
    const saved=previous.get(slide.id);
    // Planning cards may contain explicit image: undefined (from a previous
    // card reorder). Only overwrite the authored text/order/role: a sparse
    // plan must NEVER erase existing images or block positions.
    return saved ? {
      ...saved,
      order: slide.order, role: slide.role,
      eyebrow: slide.eyebrow, title: slide.title, body: slide.body
    } : slide;
  });
}
