import { Icon } from "./Icon";
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { canvasDimensions, drawSlide } from "./canvas";
import type { Platform, Slide, ThemeName } from "./types";

interface Props {
  slide: Slide;
  index: number;
  total: number;
  platform: Platform;
  ratioWidth: number;
  ratioHeight: number;
  theme: ThemeName;
  handle: string;
  onChange: (field:"title"|"body"|"eyebrow",value:string)=>void;
  onDelete?:()=>void;
  onDragStart?: (event: DragEvent<HTMLElement>)=>void;
  onDragEnd?: ()=>void;
  onKeyReorder?: (direction:-1|1)=>void;
}

/** Reusable per-card edit/preview switch. Preview uses exactly the export Canvas. */
export function IdeaSlideCard({
  slide,index,total,platform,ratioWidth,ratioHeight,theme,handle,onChange,onDelete,onDragStart,onDragEnd,onKeyReorder
}:Props){
  const [preview,setPreview]=useState(false);
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const dimensions=canvasDimensions(platform,ratioWidth,ratioHeight);
  useEffect(()=>{
    if(preview && canvasRef.current){
      drawSlide(canvasRef.current,slide,platform,theme,index,total,handle,undefined,dimensions);
    }
  },[preview,slide,platform,theme,index,total,handle,dimensions.width,dimensions.height]);
  const label=slide.role==="cover"?"Обложка":slide.role==="closing"?"Финальный слайд":`Слайд ${index+1}`;
  const roleHint = slide.role === "cover" ? "Первое впечатление"
    : slide.role === "closing" ? "Завершение карусели"
    : "Основная мысль";
  return <section className={`composer-card composer-card--${slide.role}`} aria-label={label}>
    <div className="composer-card-heading">
      <div className={"composer-card-identity"+(slide.role==="content"?" composer-card-heading-draggable":"")}
        draggable={slide.role==="content"}
        tabIndex={slide.role==="content"?0:undefined}
        onDragStart={onDragStart} onDragEnd={onDragEnd}
        onKeyDown={(event:KeyboardEvent<HTMLDivElement>)=>{
          if(event.altKey && (event.key==="ArrowUp" || event.key==="ArrowDown")){
            event.preventDefault();
            onKeyReorder?.(event.key==="ArrowUp"?-1:1);
          }
        }}
        title={slide.role==="content"?"Перетащи за заголовок для смены порядка":undefined}>
        <span className="composer-card-index">{String(index+1).padStart(2,"0")}</span>
        <div className="composer-card-heading-text">
          <strong>{label}</strong>
          <small>{roleHint}</small>
        </div>
      </div>
      <div className="composer-card-actions">
        <div className="composer-switch" role="group" aria-label={"Режим "+label}>
          <button type="button" aria-pressed={!preview} className={!preview?"active":""}
            onClick={()=>setPreview(false)}>Редактор</button>
          <button type="button" aria-pressed={preview} className={preview?"active":""}
            onClick={()=>setPreview(true)}>Превью</button>
        </div>
        {onDelete && <button type="button" className="composer-remove composer-remove-icon"
          onClick={onDelete} title="Удалить слайд" aria-label={"Удалить "+label}>
          <Icon name="trash" size={17}/>
        </button>}
      </div>
    </div>
    {preview ? <div className="composer-preview">
      <canvas ref={canvasRef} width={dimensions.width} height={dimensions.height}
        style={{aspectRatio:`${dimensions.width} / ${dimensions.height}`}}
        aria-label={"Предпросмотр: "+(slide.title || "Без названия")} />
    </div> : <div className="composer-fields">
      <label htmlFor={"eyebrow-"+slide.id}>Надпись</label>
      <input id={"eyebrow-"+slide.id} value={slide.eyebrow}
        maxLength={100} onChange={e=>onChange("eyebrow",e.target.value)}
        placeholder="Надпись над заголовком"/>
      <label htmlFor={"title-"+slide.id}>Заголовок *</label>
      <textarea id={"title-"+slide.id} rows={2} maxLength={250}
        value={slide.title} onChange={e=>onChange("title",e.target.value)}
        placeholder="О чём этот слайд?"/>
      <label htmlFor={"body-"+slide.id}>Описание</label>
      <textarea id={"body-"+slide.id} rows={3} maxLength={1100}
        value={slide.body} onChange={e=>onChange("body",e.target.value)}
        placeholder="Раскрой идею несколькими предложениями"/>
    </div>}
  </section>;
}
