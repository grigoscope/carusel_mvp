/** Private browser-only font library. Font binaries are never uploaded to Neon. */
export interface UserFont {id:string;name:string;addedAt:number}
interface StoredFont extends UserFont {bytes:ArrayBuffer}
const DB="swipelab-user-fonts";
const STORE="fonts";
const registered=new Set<string>();
const VALID_ID=/^userfont-[a-f0-9]{32}$/;
export const isUserFontId=(value:unknown):value is `userfont-${string}`=>
  typeof value==="string"&&VALID_ID.test(value);
export function userFontFamily(id:string):string{
  return isUserFontId(id)?`'SwipeLab ${id}', Arial, sans-serif`:"Arial, sans-serif";
}
function openDB():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:"id"});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function allStored():Promise<StoredFont[]>{
  if(typeof indexedDB==="undefined")return [];
  const db=await openDB();
  try{return await new Promise((resolve,reject)=>{
    const req=db.transaction(STORE,"readonly").objectStore(STORE).getAll();
    req.onsuccess=()=>resolve(req.result as StoredFont[]);
    req.onerror=()=>reject(req.error);
  });}finally{db.close();}
}
async function registerFont(font:StoredFont):Promise<void>{
  if(registered.has(font.id))return;
  const face=new FontFace(`SwipeLab ${font.id}`,font.bytes,{style:"normal",weight:"400"});
  await face.load();
  (document.fonts as FontFaceSet & {add(face:FontFace):void}).add(face);
  registered.add(font.id);
}
/** Load all local fonts and expose only display metadata to the editor UI. */
export async function listUserFonts():Promise<UserFont[]>{
  const rows=await allStored();
  await Promise.all(rows.map(font=>registerFont(font).catch(()=>undefined)));
  return rows.map(({id,name,addedAt})=>({id,name,addedAt}))
    .sort((a,b)=>a.name.localeCompare(b.name,"ru"));
}
export async function ensureUserFont(id:string):Promise<boolean>{
  if(!isUserFontId(id))return false;
  if(registered.has(id))return true;
  const db=await openDB();
  let font:StoredFont|undefined;
  try{font=await new Promise((resolve,reject)=>{
    const req=db.transaction(STORE,"readonly").objectStore(STORE).get(id);
    req.onsuccess=()=>resolve(req.result as StoredFont|undefined);
    req.onerror=()=>reject(req.error);
  });}finally{db.close();}
  if(!font)return false;
  await registerFont(font);
  return true;
}
/** Generic local import, ready for future Premium feature gating. */
export async function installUserFont(file:File):Promise<UserFont>{
  if(!/\.(woff2?|ttf|otf)$/i.test(file.name)||file.size<100||file.size>3_000_000)
    throw new Error("Выбери шрифт OTF, TTF, WOFF или WOFF2 до 3 МБ.");
  if(typeof indexedDB==="undefined"||typeof FontFace==="undefined")
    throw new Error("Этот браузер не поддерживает локальные шрифты.");
  const font:StoredFont={
    id:`userfont-${crypto.randomUUID().replace(/-/g,"")}`,
    name:file.name.replace(/\.[^.]+$/,"").slice(0,64),
    addedAt:Date.now(),bytes:await file.arrayBuffer()
  };
  await registerFont(font);
  const db=await openDB();
  try{await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,"readwrite");
    tx.objectStore(STORE).put(font);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
  const {id,name,addedAt}=font;
  return {id,name,addedAt};
}
export async function deleteUserFont(id:string):Promise<void>{
  if(!isUserFontId(id))return;
  const db=await openDB();
  try{await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,"readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
}
