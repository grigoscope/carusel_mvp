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

/** Muller is one family, with separately licensed local weights. */
export const MULLER_WEIGHTS = [
  {value:300,label:"Light"},{value:400,label:"Regular"},
  {value:500,label:"Medium"},{value:600,label:"SemiBold"},
  {value:700,label:"Bold"},{value:800,label:"ExtraBold"},{value:900,label:"Black"}
] as const;
const MULLER_DB="swipelab-local-fonts";
const MULLER_STORE="fonts";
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
  if(/light|thin|hairline/.test(label))return 300;
  return 400;
}
let mullerLoaded=false;
async function registerMuller(bytes:ArrayBuffer,weight:number):Promise<void>{
  const face=new FontFace("SwipeLab Muller",bytes,{weight:String(weight),style:"normal"});
  await face.load();
  (document.fonts as FontFaceSet & {add(face:FontFace):void}).add(face);
}
export async function restoreMullerFont():Promise<boolean>{
  if(mullerLoaded)return true;
  if(typeof indexedDB==="undefined"||typeof document==="undefined")return false;
  const db=await openMullerDb();
  try {
    const stored=await new Promise<Array<{key:string;bytes:ArrayBuffer}>>((resolve,reject)=>{
      const store=db.transaction(MULLER_STORE,"readonly").objectStore(MULLER_STORE);
      const keys=store.getAllKeys();
      keys.onerror=()=>reject(keys.error);
      keys.onsuccess=()=>{
        const names=keys.result.map(String).filter(key=>key==="muller"||key.startsWith("muller-"));
        if(!names.length){resolve([]);return;}
        const rows:Array<{key:string;bytes:ArrayBuffer}>=[];
        let pending=names.length;
        for(const key of names){
          const req=store.get(key);
          req.onerror=()=>reject(req.error);
          req.onsuccess=()=>{
            if(req.result instanceof ArrayBuffer)rows.push({key,bytes:req.result});
            if(--pending===0)resolve(rows);
          };
        }
      };
    });
    if(!stored.length)return false;
    for(const item of stored){
      const n=Number(item.key.split("-")[1]);
      await registerMuller(item.bytes,Number.isFinite(n)&&n>=100&&n<=900?n:400);
    }
    mullerLoaded=true;
    return true;
  }finally{db.close();}
}

/** Local-only storage; never upload font binaries to the app server. */
export async function installMullerFonts(files:File[]):Promise<number>{
  if(typeof indexedDB==="undefined")throw new Error("Этот браузер не поддерживает хранение шрифтов.");
  if(!files.length)throw new Error("Выбери файлы шрифта Muller.");
  const imports:Array<{bytes:ArrayBuffer;weight:number}>=[];
  for(const file of files){
    if(!/\\.(woff2?|ttf|otf)$/i.test(file.name)||file.size<100||file.size>2_000_000
      ||!/muller/i.test(file.name)||/trial|demo|narrow/i.test(file.name)){
      throw new Error("Нужны лицензированные файлы Muller (не Trial, Demo и не Narrow), до 2 МБ каждый.");
    }
    const weight=mullerWeightFromFilename(file.name);
    imports.push({bytes:await file.arrayBuffer(),weight});
  }
  for(const item of imports)await registerMuller(item.bytes,item.weight);
  const db=await openMullerDb();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(MULLER_STORE,"readwrite");
      const store=tx.objectStore(MULLER_STORE);
      for(const item of imports)store.put(item.bytes,"muller-"+item.weight);
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close();}
  mullerLoaded=true;
  return imports.length;
}
export async function installMullerFont(file:File):Promise<void> {
  await installMullerFonts([file]);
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
