/** Curated Cyrillic-capable Google Fonts. Stored IDs, never arbitrary CSS. */
export const FONT_OPTIONS = [
  {id:"arial", label:"Arial (стандарт)", family:"Arial, sans-serif"},
  {id:"inter", label:"Inter", family:"'Inter', Arial, sans-serif"},
  {id:"montserrat", label:"Montserrat", family:"'Montserrat', Arial, sans-serif"},
  {id:"manrope", label:"Manrope", family:"'Manrope', Arial, sans-serif"},
  {id:"rubik", label:"Rubik", family:"'Rubik', Arial, sans-serif"},
  {id:"pt-serif", label:"PT Serif", family:"'PT Serif', Georgia, serif"},
  {id:"oswald", label:"Oswald", family:"'Oswald', Arial, sans-serif"},
  {id:"caveat", label:"Caveat", family:"'Caveat', cursive"},
  {id:"muller", label:"Muller (свой файл)", family:"'SwipeLab Muller', Arial, sans-serif"}
] as const;

export type FontId = typeof FONT_OPTIONS[number]["id"];

export function isFontId(value: unknown): value is FontId {
  return typeof value === "string" && FONT_OPTIONS.some(item => item.id === value);
}

export function fontFamilyFor(id?: FontId): string {
  return FONT_OPTIONS.find(item => item.id === id)?.family ?? FONT_OPTIONS[0].family;
}

/**
 * Muller is a licensed commercial typeface. Import a legitimately owned file
 * locally; proprietary bytes never enter Neon or the public repository.
 */
const MULLER_DB="swipelab-local-fonts";
const MULLER_STORE="fonts";

function openMullerDb(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(MULLER_DB,1);
    request.onupgradeneeded=()=>{
      if(!request.result.objectStoreNames.contains(MULLER_STORE))
        request.result.createObjectStore(MULLER_STORE);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function readMullerFont(): Promise<ArrayBuffer|null> {
  if(typeof indexedDB==="undefined")return null;
  const db=await openMullerDb();
  try {
    return await new Promise((resolve,reject)=>{
      const req=db.transaction(MULLER_STORE,"readonly").objectStore(MULLER_STORE).get("muller");
      req.onsuccess=()=>resolve(req.result instanceof ArrayBuffer?req.result:null);
      req.onerror=()=>reject(req.error);
    });
  } finally {db.close();}
}
async function registerMuller(bytes:ArrayBuffer): Promise<void> {
  const face=new FontFace("SwipeLab Muller",bytes,{weight:"100 900"});
  await face.load();
  (document.fonts as FontFaceSet & {add(face:FontFace):void}).add(face);
}
let mullerLoaded=false;
export async function restoreMullerFont(): Promise<boolean> {
  if(mullerLoaded)return true;
  const bytes=await readMullerFont();
  if(!bytes)return false;
  await registerMuller(bytes);
  mullerLoaded=true;
  return true;
}
export async function installMullerFont(file:File): Promise<void> {
  if(!/\.(woff2?|ttf|otf)$/i.test(file.name)||file.size<100||file.size>2_000_000)
    throw new Error("Нужен лицензированный файл Muller (.woff2, .woff, .ttf, .otf) до 2 МБ.");
  const bytes=await file.arrayBuffer();
  await registerMuller(bytes);
  const db=await openMullerDb();
  try {
    await new Promise<void>((resolve,reject)=>{
      const req=db.transaction(MULLER_STORE,"readwrite").objectStore(MULLER_STORE).put(bytes,"muller");
      req.onsuccess=()=>resolve();
      req.onerror=()=>reject(req.error);
    });
  } finally {db.close();}
  mullerLoaded=true;
}

/** Wait for the font face before Canvas export; avoid replacing it silently. */
export async function ensureFontsLoaded(ids: (FontId | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is FontId => !!id && id !== "arial"))];
  if (!unique.length || typeof document === "undefined" || !document.fonts) return;
  for (const id of unique) {
    if(id==="muller") {
      if(!await restoreMullerFont()) throw new Error("Для Muller загрузи лицензированный файл этого шрифта.");
      continue;
    }
    const family = fontFamilyFor(id);
    const regular = await document.fonts.load(`400 28px ${family}`);
    const bold = await document.fonts.load(`800 28px ${family}`);
    if (!regular.length || !bold.length) {
      throw new Error("Шрифт " + FONT_OPTIONS.find(item => item.id === id)?.label + " не загрузился. Проверь интернет.");
    }
  }
}
