import {isUserFontId,userFontFamily,ensureUserFont} from "./userFonts.js";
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

export type FontId = typeof FONT_OPTIONS[number]["id"] | `userfont-${string}`;

export function isFontId(value: unknown): value is FontId {
  return typeof value === "string" && (FONT_OPTIONS.some(item => item.id === value) || isUserFontId(value));
}

export function fontFamilyFor(id?: FontId): string {
  return id && isUserFontId(id) ? userFontFamily(id) : FONT_OPTIONS.find(item => item.id === id)?.family ?? FONT_OPTIONS[0].family;
}

import { isMullerZip, unpackMullerZip, type LocalFontFile } from "./mullerZip.js";

/** Locally imported Muller styles, never publicly served or synced to Neon. */
export const MULLER_WEIGHTS = [
  {value:100,label:"Hairline"},{value:200,label:"Thin / UltraLight"},
  {value:300,label:"Light"},{value:400,label:"Regular"},
  {value:500,label:"Medium"},{value:600,label:"SemiBold"},
  {value:700,label:"Bold"},{value:800,label:"ExtraBold"},
  {value:900,label:"Black / Heavy"}
] as const;
const MULLER_DB="swipelab-local-fonts";
const MULLER_STORE="fonts";
const FONT_FAMILY="SwipeLab Muller";
const imported=new Set<string>();
let restored=false;

function openMullerDb():Promise<IDBDatabase>{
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

export function mullerWeightFromFilename(name:string):number {
  const label=name.toLowerCase().replace(/[^a-z]/g,"");
  if(/extrabold/.test(label))return 800;
  if(/semibold|demibold/.test(label))return 600;
  if(/ultrablack|black|heavy|fat/.test(label))return 900;
  if(/bold/.test(label))return 700;
  if(/medium/.test(label))return 500;
  if(/hairline/.test(label))return 100;
  if(/ultralight|thin/.test(label))return 200;
  if(/light/.test(label))return 300;
  return 400;
}
export function mullerStyleFromFilename(name:string):"italic"|"normal" {
  return /italic/i.test(name)?"italic":"normal";
}
function fontKey(weight:number,style:"normal"|"italic"):string {
  return `muller-${weight}-${style}`;
}
export function installedMullerWeights():number[] {
  return [...new Set([...imported].filter(key=>key.endsWith("-normal"))
    .map(key=>Number(key.split("-")[1])))].sort((a,b)=>a-b);
}
export function mullerHasStyle(weight:number,style:"normal"|"italic"="normal"):boolean {
  return imported.has(fontKey(weight,style));
}
async function registerMuller(bytes:ArrayBuffer,weight:number,style:"normal"|"italic"):Promise<void>{
  const face=new FontFace(FONT_FAMILY,bytes,{weight:String(weight),style});
  await face.load();
  (document.fonts as FontFaceSet & {add(face:FontFace):void}).add(face);
  imported.add(fontKey(weight,style));
}

export async function restoreMullerFont():Promise<boolean>{
  if(restored)return imported.size>0;
  if(typeof indexedDB==="undefined"||typeof document==="undefined")return false;
  const db=await openMullerDb();
  try {
    const saved=await new Promise<Array<{key:string;bytes:ArrayBuffer}>>((resolve,reject)=>{
      const store=db.transaction(MULLER_STORE,"readonly").objectStore(MULLER_STORE);
      const keys=store.getAllKeys(),values=store.getAll();
      let keyList:IDBValidKey[]|null=null,valueList:unknown[]|null=null;
      const finish=()=>{
        if(!keyList||!valueList)return;
        resolve(keyList.map((key,i)=>({key:String(key),bytes:valueList![i] as ArrayBuffer}))
          .filter(v=>(v.key==="muller"||v.key.startsWith("muller-"))&&v.bytes instanceof ArrayBuffer));
      };
      keys.onsuccess=()=>{keyList=keys.result;finish();};
      values.onsuccess=()=>{valueList=values.result;finish();};
      keys.onerror=()=>reject(keys.error);
      values.onerror=()=>reject(values.error);
    });
    for(const item of saved) {
      const pieces=item.key.split("-");
      const weight=Number(pieces[1]);
      const normalized=Number.isFinite(weight)&&weight>=100&&weight<=900?weight:400;
      const style=pieces[2]==="italic"?"italic":"normal";
      // IndexedDB survives refresh; register the actual bold/italic faces again.
      await registerMuller(item.bytes,normalized,style);
    }
    restored=true;
    return imported.size>0;
  } finally {db.close();}
}

function supportedFont(file:LocalFontFile):boolean{
  return /muller/i.test(file.name)
    && /\.(woff2?|ttf|otf)$/i.test(file.name)
    && !/trial|demo|narrow/i.test(file.name)
    && file.bytes.byteLength>=100&&file.bytes.byteLength<=2_000_000;
}

/** Import licensed ZIP or selected .otf/.woff files only on this device. */
export async function installMullerFonts(files:File[]):Promise<number>{
  if(typeof indexedDB==="undefined")throw new Error("Этот браузер не поддерживает локальное хранение шрифтов.");
  if(!files.length)throw new Error("Выбери купленный ZIP Muller или файлы шрифта.");
  const candidates:LocalFontFile[]=[];
  for(const file of files){
    if(isMullerZip(file.name)){
      candidates.push(...await unpackMullerZip(file));
    }else{
      if(file.size>2_000_000)throw new Error("Файл Muller больше 2 МБ.");
      candidates.push({name:file.name,bytes:await file.arrayBuffer()});
    }
  }
  if(candidates.some(file=>!supportedFont(file)))
    throw new Error("Нужны лицензионные Muller OTF/TTF/WOFF (без Trial, Demo, Narrow).");
  const unique=new Map<string,{weight:number;style:"normal"|"italic";bytes:ArrayBuffer}>();
  for(const file of candidates){
    const weight=mullerWeightFromFilename(file.name);
    const style=mullerStyleFromFilename(file.name);
    const key=fontKey(weight,style);
    if(!unique.has(key))unique.set(key,{weight,style,bytes:file.bytes});
  }
  if(!unique.size)throw new Error("В архиве нет подходящих начертаний Muller.");
  // Validate every font in the browser before persisting anything.
  for(const [key,item] of unique){
    if(!imported.has(key))await registerMuller(item.bytes,item.weight,item.style);
  }
  const db=await openMullerDb();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(MULLER_STORE,"readwrite"),store=tx.objectStore(MULLER_STORE);
      for(const [key,item] of unique)store.put(item.bytes,key);
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
      tx.onerror=()=>reject(tx.error);
    });
  } finally {db.close();}
  restored=true;
  return unique.size;
}
export async function installMullerFont(file:File):Promise<void>{
  await installMullerFonts([file]);
}

/** Wait for the font face before Canvas export; avoid replacing it silently. */
export async function ensureFontsLoaded(ids: (FontId | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is FontId => !!id && id !== "arial"))];
  if (!unique.length || typeof document === "undefined" || !document.fonts) return;
  for (const id of unique) {
    if(isUserFontId(id)) {
      if(!await ensureUserFont(id)) throw new Error("Свой шрифт недоступен в этом браузере. Загрузи файл шрифта ещё раз.");
      continue;
    }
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
