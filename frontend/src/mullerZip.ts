/** Unpack only font files from a local ZIP. Bytes never leave the browser. */
export interface LocalFontFile {name: string; bytes: ArrayBuffer}
const LIMIT_ARCHIVE = 12_000_000;
const LIMIT_FONT = 2_000_000;
const LIMIT_TOTAL = 22_000_000;

const read16=(view:DataView,offset:number)=>view.getUint16(offset,true);
const read32=(view:DataView,offset:number)=>view.getUint32(offset,true);
const matchesMuller=(filename:string)=>/muller/i.test(filename)
  && /\.(otf|ttf|woff2?)$/i.test(filename)
  && !/trial|demo|narrow/i.test(filename);

export async function unpackMullerZip(file:File):Promise<LocalFontFile[]>{
  if(file.size>LIMIT_ARCHIVE||file.size<22)throw new Error("Архив Muller должен быть не больше 12 МБ.");
  const bytes=await file.arrayBuffer();
  const view=new DataView(bytes);
  let end=-1;
  for(let i=bytes.byteLength-22;i>=Math.max(0,bytes.byteLength-65557);i--){
    if(read32(view,i)===0x06054b50){end=i;break;}
  }
  if(end<0)throw new Error("Не удалось прочитать ZIP с шрифтами.");
  const count=read16(view,end+10),directorySize=read32(view,end+12);
  const directoryStart=read32(view,end+16);
  if(count<1||count>80||directoryStart+directorySize>bytes.byteLength)
    throw new Error("ZIP содержит некорректный список файлов.");
  let cursor=directoryStart,total=0;
  const result:LocalFontFile[]=[];
  for(let entry=0;entry<count;entry++){
    if(cursor+46>bytes.byteLength||read32(view,cursor)!==0x02014b50)
      throw new Error("Повреждён список файлов ZIP.");
    const flags=read16(view,cursor+8);
    const method=read16(view,cursor+10);
    const compressed=read32(view,cursor+20);
    const expanded=read32(view,cursor+24);
    const nameLength=read16(view,cursor+28);
    const extraLength=read16(view,cursor+30);
    const commentLength=read16(view,cursor+32);
    const localOffset=read32(view,cursor+42);
    const nameEnd=cursor+46+nameLength;
    if(nameEnd>bytes.byteLength)throw new Error("Повреждён заголовок ZIP.");
    const name=new TextDecoder("utf-8").decode(new Uint8Array(bytes,cursor+46,nameLength));
    cursor=nameEnd+extraLength+commentLength;
    if(cursor>bytes.byteLength)throw new Error("Повреждён список файлов ZIP.");
    if(!matchesMuller(name))continue;
    if((flags&1)!==0||![0,8].includes(method)||expanded<100||expanded>LIMIT_FONT
      ||total+expanded>LIMIT_TOTAL)
      throw new Error("Один из шрифтов в ZIP недоступен или слишком велик.");
    if(localOffset+30>bytes.byteLength||read32(view,localOffset)!==0x04034b50)
      throw new Error("Повреждён файл шрифта внутри ZIP.");
    const offset=localOffset+30+read16(view,localOffset+26)+read16(view,localOffset+28);
    if(offset+compressed>bytes.byteLength)throw new Error("Повреждён ZIP.");
    const slice=bytes.slice(offset,offset+compressed);
    let fontBytes:ArrayBuffer;
    if(method===0){fontBytes=slice;}
    else{
      if(typeof DecompressionStream==="undefined")
        throw new Error("Этот браузер не распаковывает ZIP. Распакуй архив на устройстве и выбери .otf файлы.");
      try {
        const stream=new Blob([slice]).stream().pipeThrough(
          new DecompressionStream("deflate-raw" as CompressionFormat));
        fontBytes=await new Response(stream).arrayBuffer();
      }catch{
        throw new Error("Не удалось распаковать ZIP в браузере. Распакуй архив и загрузи файлы .otf отдельно.");
      }
    }
    if(fontBytes.byteLength!==expanded)
      throw new Error("Размер шрифта не совпадает с данными ZIP.");
    total+=expanded;
    result.push({name:name.split("/").pop()||name,bytes:fontBytes});
  }
  if(!result.length)throw new Error("В ZIP не нашлось файлов Muller .otf, .ttf, .woff или .woff2.");
  return result;
}

export function isMullerZip(filename:string):boolean{
  return /\.zip$/i.test(filename);
}
