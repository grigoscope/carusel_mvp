import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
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
  onMoveUp?:()=>void;
  onMoveDown?:()=>void;
}

/** Reusable per-card edit/preview switch. Preview uses exactly the export Canvas. */
export function IdeaSlideCard({
  slide,index,total,platform,ratioWidth,ratioHeight,theme,handle,onChange,onDelete,onMoveUp,onMoveDown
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
      <div className="composer-card-identity">
        <span className="composer-card-index">{String(index+1).padStart(2,"0")}</span>
        <div className="composer-card-heading-text">
          <strong>{label}</strong>
          <small>{roleHint}</small>
        </div>
      </div>
      <div className="composer-card-actions">
        {slide.role === "content" && <div className="composer-move-controls" role="group"
          aria-label={"Изменить порядок: "+label}>
          <button type="button" disabled={!onMoveUp} onClick={onMoveUp}
            aria-label={"Поднять "+label+" выше"} title="Переместить вверх"><Icon name="chevron-up" size={15}/></button>
          <button type="button" disabled={!onMoveDown} onClick={onMoveDown}
            aria-label={"Опустить "+label+" ниже"} title="Переместить вниз"><Icon name="chevron-down" size={15}/></button>
        </div>}
        {onDelete && <button type="button" className="composer-remove" onClick={onDelete}
          aria-label={"Удалить "+label}>Удалить</button>}
        <div className="composer-switch" role="group" aria-label={"Режим "+label}>
          <button type="button" aria-pressed={!preview} className={!preview?"active":""}
            onClick={()=>setPreview(false)}>Редактор</button>
          <button type="button" aria-pressed={preview} className={preview?"active":""}
            onClick={()=>setPreview(true)}>Превью</button>
        </div>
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
