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
