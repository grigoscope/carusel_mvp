/** Curated Cyrillic-capable Google Fonts. Stored IDs, never arbitrary CSS. */
export const FONT_OPTIONS = [
  {id:"arial", label:"Arial (стандарт)", family:"Arial, sans-serif"},
  {id:"inter", label:"Inter", family:"'Inter', Arial, sans-serif"},
  {id:"montserrat", label:"Montserrat", family:"'Montserrat', Arial, sans-serif"},
  {id:"manrope", label:"Manrope", family:"'Manrope', Arial, sans-serif"},
  {id:"rubik", label:"Rubik", family:"'Rubik', Arial, sans-serif"},
  {id:"pt-serif", label:"PT Serif", family:"'PT Serif', Georgia, serif"},
  {id:"oswald", label:"Oswald", family:"'Oswald', Arial, sans-serif"},
  {id:"caveat", label:"Caveat", family:"'Caveat', cursive"}
] as const;

export type FontId = typeof FONT_OPTIONS[number]["id"];

export function isFontId(value: unknown): value is FontId {
  return typeof value === "string" && FONT_OPTIONS.some(item => item.id === value);
}

export function fontFamilyFor(id?: FontId): string {
  return FONT_OPTIONS.find(item => item.id === id)?.family ?? FONT_OPTIONS[0].family;
}

/** Wait for the font face before Canvas export; avoid replacing it silently. */
export async function ensureFontsLoaded(ids: (FontId | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is FontId => !!id && id !== "arial"))];
  if (!unique.length || typeof document === "undefined" || !document.fonts) return;
  for (const id of unique) {
    const family = fontFamilyFor(id);
    const regular = await document.fonts.load(`400 28px ${family}`);
    const bold = await document.fonts.load(`800 28px ${family}`);
    if (!regular.length || !bold.length) {
      throw new Error("Шрифт " + FONT_OPTIONS.find(item => item.id === id)?.label + " не загрузился. Проверь интернет.");
    }
  }
}
