/** Evaluated once at page load. Product requirement: exactly 1 in 10 reloads. */
export function shouldShowAiHint(random: number): boolean {
  return Number.isFinite(random) && random >= 0 && random < 0.1;
}

export type AiCarouselMode = "auto" | "steps" | "case" | "list";
export interface AiCarouselInput {
  prompt: string;
  slideCount: number;
  mode: AiCarouselMode;
}
export function validAiInput(input: AiCarouselInput): boolean {
  return input.prompt.trim().length >= 15 && input.prompt.trim().length <= 3000 &&
    Number.isInteger(input.slideCount) && input.slideCount >= 3 && input.slideCount <= 12 &&
    ["auto","steps","case","list"].includes(input.mode);
}
