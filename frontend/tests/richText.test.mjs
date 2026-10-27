import test from "node:test";
import assert from "node:assert/strict";
import {parseInlineMarkdown,measureRichLines,drawRichText} from "../.tmp-tests/richText.js";
import {computeSlideTextLayout,clampTextPlacement} from "../.tmp-tests/textLayout.js";
import { clampTextFontScale } from "../.tmp-tests/editorSizing.js";

function ctx() {
  const drawn=[];
  return {
    drawn, font:"", textAlign:"left",
    fillText(text,x,y) {drawn.push({text,x,y,font:this.font});},
    measureText(value) {return {width:String(value).length * (this.font.includes("800")?11:9)};},
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}
  };
}

const slide={id:"a",order:1,role:"content",eyebrow:"TIP",
  title:"**Сильный** заголовок",body:"Больше *контента* для читателя"};

test("basic Markdown bold italic strike and code render without visible delimiters",()=>{
  const input="Обычный **жирный** и *курсив* ~~удалено~~ `код`";
  const spans=parseInlineMarkdown(input);
  assert.equal(spans.map(s=>s.text).join(""),"Обычный жирный и курсив удалено код");
  assert.ok(spans.some(s=>s.bold&&s.text==="жирный"));
  assert.ok(spans.some(s=>s.italic&&s.text==="курсив"));
  assert.ok(spans.some(s=>s.strike&&s.text==="удалено"));
  assert.ok(spans.some(s=>s.code&&s.text==="код"));
});

test("nested styles and literal unmatched stars survive safely",()=>{
  const spans=parseInlineMarkdown("**bold *and italic* text** plus unmatched *");
  assert.equal(spans.map(s=>s.text).join(""),"bold and italic text plus unmatched *");
  assert.ok(spans.some(s=>s.bold&&s.italic&&s.text==="and italic"));
  assert.ok(spans.some(s=>s.bold&&!s.italic&&s.text===" text"));
});

test("mixed weights wrap inside width and redraw at identical positions",()=>{
  const draw=ctx();
  const text="One **bold** two *italic* three four five";
  const lines=measureRichLines(draw,text,95,22,400);
  assert.ok(lines.length>1);
  const result=drawRichText(draw,text,20,100,95,22,31,5,400);
  assert.equal(result.lines,Math.min(5,lines.length));
  assert.ok(draw.drawn.some(span=>span.font.includes("800")&&span.text==="bold"));
  assert.ok(draw.drawn.some(span=>span.font.includes("italic")&&span.text==="italic"));
});

test("old slides retain sensible automatic geometry",()=>{
  const layout=computeSlideTextLayout(ctx(),slide,1080,1350);
  assert.equal(layout.title.x,94);
  assert.equal(layout.body.fontScale,1);
  assert.ok(layout.body.baseline>layout.title.baseline);
  assert.ok(layout.body.width>300);
});

test("custom text positions widths and sizes are used",()=>{
  const updated={...slide,textBlocks:{
    title:{x:.18,y:.52,width:.50,fontScale:1.25},
    body:{x:.33,y:.65,width:.34,fontScale:.8}
  }};
  const result=computeSlideTextLayout(ctx(),updated,1080,1350);
  assert.ok(result.title.x>150);
  assert.ok(result.title.baseline>600);
  assert.ok(result.body.x>300);
  assert.ok(result.body.fontSize<32);
  assert.ok(result.body.width<400);
});

test("malicious or out-of-range text positions are clamped",()=>{
  assert.deepEqual(clampTextPlacement({
    x:Infinity,y:-5,width:100,fontScale:-10
  }),{x:.08,y:.03,width:.92,fontScale:.4});
});

test("manually increased title size does not snap smaller when text wraps",()=>{
  const long="Очень длинный заголовок, который должен остаться крупным на карточке при переносе слов";
  const current={...slide,title:long,textBlocks:{title:{
    x:.08,y:.3,width:.35,fontScale:2.75
  }}};
  const rect=computeSlideTextLayout(ctx(),current,1080,1350).title;
  assert.equal(rect.fontScale,2.75);
  assert.equal(rect.fontSize,70*2.75);
  assert.ok(rect.height>rect.fontSize);
  const narrower={...current,textBlocks:{title:{...current.textBlocks.title,width:.2}}};
  const other=computeSlideTextLayout(ctx(),narrower,1080,1350).title;
  assert.equal(other.fontSize,rect.fontSize,"width changes must not shrink an explicitly sized title");
});

test("user-selected large text scales stay within explicit and stable bounds",()=>{
  assert.equal(clampTextFontScale(2.9),2.9);
  assert.equal(clampTextFontScale(999),3.5);
  assert.equal(clampTextFontScale(-100),.4);
  assert.equal(clampTextPlacement({x:.1,y:.2,width:.5,fontScale:3.25}).fontScale,3.25);
});

test("Canvas text rendering never invents ellipses even when a line limit is reached",()=>{
  const draw=ctx();
  drawRichText(draw,"One two three four five six seven eight nine",
    20,100,38,22,27,1,400);
  assert.equal(draw.drawn.some(x=>x.text.includes("…")),false);
  const many={...slide,body:"Очень длинный текст ".repeat(25),
    textBlocks:{body:{x:.08,y:.4,width:.2,fontScale:1.5}}};
  const rect=computeSlideTextLayout(ctx(),many,1080,1350).body;
  assert.ok(rect.maxLines>5,"body is no longer limited by remaining vertical space");
});

test("underlining and selected-span font sizing preserve surrounding text",()=>{
  const input="Обычный ++подчёркнутый++ и [[s:1.2]]большой[[/s]] текст";
  const spans=parseInlineMarkdown(input);
  assert.equal(spans.map(span=>span.text).join(""),"Обычный подчёркнутый и большой текст");
  assert.ok(spans.some(span=>span.underline && span.text==="подчёркнутый"));
  assert.ok(spans.some(span=>span.scale===1.2 && span.text==="большой"));
  assert.ok(spans.some(span=>span.scale===1 && span.text===" текст"));
  const render=ctx();
  drawRichText(render,input,10,100,900,25,35,5);
  assert.ok(render.drawn.some(span=>span.text==="большой" && span.font.includes("30px")));
});
