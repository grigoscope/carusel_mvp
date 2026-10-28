/** Minimal safe, deterministic inline Markdown for Canvas slides.
 * No HTML interpretation, URLs or network calls. Supports emphasis, code,
 * strike-through and nested formatting (e.g. **bold *italic***).
 */
export interface RichSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  underline: boolean;
  code: boolean;
  scale: number;
}
export type RichMeasureContext = Pick<CanvasRenderingContext2D, "measureText" | "font">;
const emptyStyle = {bold:false, italic:false, strike:false, underline:false, code:false, scale:1};

export function parseInlineMarkdown(value: string): RichSpan[] {
  const spans: RichSpan[] = [];
  const style = {...emptyStyle};
  const sizeStack: number[] = [];
  const opened: Partial<Record<"bold" | "italic" | "strike" | "underline" | "code",string>> = {};
  let buffer = "";
  const flush = () => {
    if (buffer) spans.push({text:buffer,...style});
    buffer = "";
  };
  for (let i=0; i<value.length;) {
    const openSize = value.slice(i).match(/^\[\[s:(0\.[5-9]|1(?:\.[0-9])?|2(?:\.0)?)\]\]/);
    if (openSize) {
      flush(); sizeStack.push(style.scale); style.scale = Number(openSize[1]); i += openSize[0].length; continue;
    }
    if (value.startsWith("[[/s]]",i) && sizeStack.length) {
      flush(); style.scale = sizeStack.pop()!; i += 6; continue;
    }
    if (value[i] === "\\" && i+1 < value.length && "*_~`\\".includes(value[i+1])) {
      buffer += value[i+1]; i+=2; continue;
    }
    let found=false;
    for (const [mark, field] of [
      ["**","bold"],["__","bold"],["~~","strike"],["++","underline"],
      ["*","italic"],["_","italic"],["`","code"]
    ] as const) {
      if (!value.startsWith(mark,i)) continue;
      if (opened[field] === mark) {
        flush();
        style[field] = false;
        delete opened[field];
        i += mark.length;
        found = true;
        break;
      }
      if (!opened[field] && value.indexOf(mark,i+mark.length)>=0) {
        flush();
        style[field] = true;
        opened[field] = mark;
        i += mark.length;
        found = true;
        break;
      }
    }
    if (!found) {buffer+=value[i];i++;}
  }
  flush();
  return spans;
}

export function fontForSpan(size: number, weight: number, span: RichSpan, family = "Arial, sans-serif"): string {
  const isMuller = !span.code && family.includes("SwipeLab Muller");
  // Use the actual licensed Muller Bold (700) instead of synthesizing 800.
  // Preserve ExtraBold (800) / Black (900) when already chosen for the block.
  const resolvedWeight = span.bold
    ? (isMuller ? Math.max(700, weight) : 800)
    : (isMuller ? weight : (weight >= 650 ? 800 : weight));
  return `${span.italic ? "italic " : ""}${resolvedWeight} ${Math.round(size * (span.scale || 1))}px ${span.code ? "monospace" : family}`;
}

export interface RichLine { spans: RichSpan[]; width: number; }

function richTokens(source: string): RichSpan[] {
  const tokens: RichSpan[] = [];
  for (const span of parseInlineMarkdown(source)) {
    for (const part of span.text.split(/(\n|[ \t]+)/)) {
      if (part) tokens.push({...span,text:part});
    }
  }
  return tokens;
}

export function measureRichLines(
  ctx: RichMeasureContext,
  source: string,
  maxWidth: number,
  fontSize: number,
  weight = 400,
  family = "Arial, sans-serif"
): RichLine[] {
  const lines: RichLine[] = [];
  let line: RichSpan[] = [];
  let width = 0;
  const pushLine = () => {lines.push({spans:line,width});line=[];width=0;};
  const measure = (token: RichSpan): number => {
    ctx.font=fontForSpan(fontSize,weight,token,family);
    return ctx.measureText(token.text).width;
  };
  const put = (token: RichSpan, chunkWidth: number) => {
    line.push(token);width+=chunkWidth;
  };
  for (const token of richTokens(source)) {
    if (token.text==="\n") {pushLine();continue;}
    if (/^[ \t]+$/.test(token.text) && !line.length) continue;
    const tokenWidth=measure(token);
    if (line.length && width+tokenWidth>maxWidth) {
      pushLine();
      if (/^[ \t]+$/.test(token.text)) continue;
    }
    if (tokenWidth <= maxWidth) {
      put(token,tokenWidth);
      continue;
    }
    for (const char of Array.from(token.text)) {
      const next={...token,text:char};
      const charWidth=measure(next);
      if (line.length && width+charWidth>maxWidth) pushLine();
      put(next,charWidth);
    }
  }
  if (line.length || !lines.length) pushLine();
  return lines;
}

export function drawRichText(
  ctx: CanvasRenderingContext2D,
  source: string,
  x: number,
  baseline: number,
  width: number,
  fontSize: number,
  lineHeight: number,
  maxLines: number,
  weight = 400,
  family = "Arial, sans-serif"
): { endY:number; lines:number } {
  const all=measureRichLines(ctx,source,width,fontSize,weight,family);
  const drawn=all.slice(0,Math.max(1,maxLines));
  drawn.forEach((line,index)=>{
    let left=x;
    for (const span of line.spans) {
      ctx.font=fontForSpan(fontSize,weight,span,family);
      ctx.fillText(span.text,left,baseline+index*lineHeight);
      const spanWidth=ctx.measureText(span.text).width;
      if (span.underline) {
        ctx.beginPath();
        ctx.moveTo(left, baseline + index * lineHeight + fontSize * .1);
        ctx.lineTo(left + spanWidth, baseline + index * lineHeight + fontSize * .1);
        ctx.stroke();
      }
      if (span.strike) {
        ctx.beginPath();
        ctx.moveTo(left,baseline+index*lineHeight-fontSize*.34);
        ctx.lineTo(left+spanWidth,baseline+index*lineHeight-fontSize*.34);
        ctx.stroke();
      }
      left+=spanWidth;
    }
    // Never manufacture an ellipsis: show only the user's actual text.
    // The sizing/layout layer is responsible for any explicit bounds.
  });
  return {endY:baseline+drawn.length*lineHeight,lines:drawn.length};
}
