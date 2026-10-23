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

/** Fixed structural prompts only; the author writes every title and description. */
export const composerPresets = [
  { id:"steps", name:"Инструкция", description:"5 шагов + обложка и финал",
    stages:["ШАГ 1","ШАГ 2","ШАГ 3","ШАГ 4","ШАГ 5"] },
  { id:"case", name:"Кейс", description:"Контекст → проблема → решение → результат",
    stages:["КОНТЕКСТ","ПРОБЛЕМА","РЕШЕНИЕ","РЕЗУЛЬТАТ"] },
  { id:"list", name:"Подборка", description:"5 отдельных идей или советов",
    stages:["ПУНКТ 1","ПУНКТ 2","ПУНКТ 3","ПУНКТ 4","ПУНКТ 5"] }
] as const;
export type ComposerPresetId = typeof composerPresets[number]["id"];

/** Only empty, two-card plans accept a preset. Never erase authored slides. */
export function applyComposerPreset(
  slides: Slide[], presetId: ComposerPresetId, makeId: () => string
): Slide[] {
  if (slides.length !== 2 || slides[0]?.role !== "cover" || slides[1]?.role !== "closing") {
    return slides;
  }
  const preset = composerPresets.find(item => item.id === presetId);
  if (!preset) return slides;
  const middle = preset.stages.map(label => ({
    ...newContentSlide(makeId), eyebrow:label
  }));
  return [slides[0],...middle,slides[1]]
    .map((slide,index) => ({...slide,order:index+1}));
}

/** Move only content cards. Cover and final remain fixed, IDs stay stable. */
export function moveIdeaCard(slides: Slide[], id: string, direction: -1 | 1): Slide[] {
  const position = slides.findIndex(slide => slide.id === id && slide.role === "content");
  const target = position + direction;
  if (position <= 0 || position >= slides.length - 1 ||
      target <= 0 || target >= slides.length - 1) return slides;
  const result = [...slides];
  [result[position], result[target]] = [result[target], result[position]];
  return result.map((slide,index) => ({...slide,order:index+1}));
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

/** Drop a content card into a gap before index 1..last index.
 * Immutable and stable-ID, keeping cover and closing as endpoints.
 */
export function moveIdeaCardToGap(slides: Slide[], id: string, beforeIndex: number): Slide[] {
  const source = slides.findIndex(slide=>slide.id===id);
  if (source<=0 || source>=slides.length-1 || slides[source].role!=="content" ||
      !Number.isInteger(beforeIndex) || beforeIndex<1 || beforeIndex>=slides.length) return slides;
  const destination=beforeIndex>source?beforeIndex-1:beforeIndex;
  if (destination===source) return slides;
  const next=[...slides];
  const [picked]=next.splice(source,1);
  next.splice(destination,0,picked);
  return next.map((slide,index)=>({...slide,order:index+1}));
}

/** Interpret a drop on a slide surface, not only on a tiny insertion gutter. */
export function targetDropGap(index:number,total:number,after:boolean):number {
  if (total<2)return 0;
  return Math.min(total-1,Math.max(1,index+(after?1:0)));
}
