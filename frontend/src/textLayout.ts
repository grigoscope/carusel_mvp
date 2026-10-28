import { fontFamilyFor } from "./fontCatalog.js";
import type { Slide, TextBlockKey, TextBlockPlacement } from "./types";
import { measureRichLines, type RichMeasureContext } from "./richText.js";
import { clampTextFontScale } from "./editorSizing.js";

export interface TextBlockRect {
  key: TextBlockKey;
  x: number;
  top: number;
  baseline: number;
  width: number;
  height: number;
  fontSize: number;
  fontScale: number;
  fontFamily: string;
  lineHeight: number;
  maxLines: number;
  weight: number;
}

const constrain = (value: number, lower: number, upper: number) =>
  Math.max(lower, Math.min(upper, value));

export function clampTextPlacement(value: TextBlockPlacement): TextBlockPlacement {
  return {
    x: constrain(Number.isFinite(value.x) ? value.x : .08,0,.95),
    y: constrain(Number.isFinite(value.y) ? value.y : .3,.03,.94),
    width: constrain(Number.isFinite(value.width) ? value.width : .65,.16,.92),
    fontScale: clampTextFontScale(value.fontScale),
    ...(value.font ? {font:value.font} : {}),
    ...(value.fontWeight && [300,400,500,600,700,800,900].includes(value.fontWeight) ? {fontWeight:value.fontWeight} : {}),
    ...(typeof value.rotation === "number" && Number.isFinite(value.rotation) ? {rotation:((Math.round(value.rotation*10)/10%360)+360)%360} : {})
  };
}

function measuredLineCount(ctx: RichMeasureContext, source: string,
  width: number, fontSize: number, weight: number, maxLines: number, family: string) {
  return Math.min(maxLines,measureRichLines(ctx,source,Math.max(50,width),fontSize,weight,family).length);
}

/** One geometry model drives Canvas output and editing handles. */
export function computeSlideTextLayout(
  ctx: RichMeasureContext,
  slide: Slide,
  width: number,
  height: number,
  imageBounds?: { x:number; y:number; width:number; height:number }
): Record<TextBlockKey,TextBlockRect> {
  const pad=94;
  const usable=width-pad*2;
  const compact=height<950;
  const cover=slide.role==="cover";
  const closing=slide.role==="closing";
  const defaults={
    eyebrow: {x:pad,y:146,width:usable,baseSize:24,weight:700,maxLines:2,mult:1.24},
    title: {
      x:pad, y:compact ? height*(cover?.27:closing?.25:.20)
        : cover?height*.30:closing?height*.37:292,
      width:usable,baseSize:compact?(cover?61:49):cover?90:closing?77:70,
      weight:800,maxLines:compact?3:cover?6:5,mult:compact?1.12:1.18
    },
    body: {
      x:pad,y:0,width:imageBounds && imageBounds.x>width*.48 && imageBounds.y<height*.76
        ? Math.max(160,Math.min(usable,imageBounds.x-pad-26)):usable,
      baseSize:compact?23:32,weight:400,maxLines:25,mult:compact?31/23:43/32
    }
  };
  const make=(key:TextBlockKey,original:string,baseY:number) => {
    const base=defaults[key];
    const config=slide.textBlocks?.[key];
    const normalized=config?clampTextPlacement(config):null;
    const fontScale=normalized?.fontScale??1;
    const family=fontFamilyFor(normalized?.font);
    const weight=normalized?.fontWeight ?? base.weight;
    const requestedX=normalized?normalized.x*width:base.x;
    const x=constrain(requestedX,0,Math.max(0,width-130));
    const requestedWidth=normalized?normalized.width*width:base.width;
    const blockWidth=constrain(requestedWidth,Math.min(110,width-x),Math.max(110,width-x));
    const baseline=constrain(normalized?normalized.y*height:baseY,base.baseSize*.7,height-54);
    let font=base.baseSize*fontScale;
    // Automatic title fitting is only for untouched legacy slides.
    // Once the user has moved or resized a text block, their chosen font size
    // is authoritative, even when the title wraps to more lines.
    if (key==="title" && !normalized) {
      while (font>(compact?30:38)
        && measuredLineCount(ctx,original,blockWidth,font,weight,100,family)>base.maxLines) {
        font-=4;
      }
    }
    const lineHeight=font*base.mult;
    // Never truncate authored text or insert an ellipsis. Extra lines remain
    // in the actual block; the user can reposition or resize it.
    const limit = Math.max(1, measuredLineCount(ctx, original, blockWidth, font, weight, 1000, family));
    const lines = limit;
    return {
      key,x,baseline,top:baseline-font*.85,width:blockWidth,
      height:Math.max(font,lineHeight*lines),fontSize:font,
      fontScale:font/base.baseSize,fontFamily:family,lineHeight,maxLines:limit,weight
    };
  };
  const eyebrow=make("eyebrow",slide.eyebrow||"SWIPELAB",defaults.eyebrow.y);
  const title=make("title",slide.title||"Без заголовка",defaults.title.y);
  const defaultBodyBaseline=title.baseline+title.lineHeight*
    measuredLineCount(ctx,slide.title||"Без заголовка",title.width,title.fontSize,title.weight,title.maxLines,title.fontFamily)
    +(compact?40:80);
  const body=make("body",slide.body,defaultBodyBaseline);
  return {eyebrow,title,body};
}
