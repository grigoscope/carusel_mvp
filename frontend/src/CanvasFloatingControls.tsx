import { createPortal } from "react-dom";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Rectangle } from "./editorTransforms";

type FloatingKind="toolbar"|"gizmo";
/** Keep authoring controls away from the editable text and inside the visible viewport. */
export function CanvasFloatingControls({canvas,anchor,kind,children,editing=false}:{
  canvas: HTMLCanvasElement | null;
  anchor: Rectangle;
  kind: FloatingKind;
  children: ReactNode;
  editing?:boolean;
}) {
  const ref=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({left:0,top:0,ready:false});
  useLayoutEffect(()=>{
    if(!canvas)return;
    let frame=0;
    const update=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const bounds=canvas.getBoundingClientRect(),panel=ref.current?.getBoundingClientRect();
        if(!panel||!bounds.width||!bounds.height)return;
        const vv=window.visualViewport;
        const viewportWidth=vv?.width??window.innerWidth;
        const viewportHeight=(vv?.height??window.innerHeight)+(vv?.offsetTop??0);
        const xScale=bounds.width/canvas.width,yScale=bounds.height/canvas.height;
        const itemLeft=bounds.left+anchor.x*xScale;
        const itemTop=bounds.top+anchor.y*yScale;
        const itemBottom=itemTop+anchor.height*yScale;
        const center=itemLeft+anchor.width*xScale/2;
        const w=panel.width,h=panel.height;
        const xLimit=Math.max(8,viewportWidth-w-8),yLimit=Math.max(8,viewportHeight-h-8);
        const clamp=(value:number,max:number)=>Math.max(8,Math.min(max,value));
        let left=clamp(center-w/2,xLimit);
        let top=0;
        if(kind==="gizmo"){
          const below=itemBottom+10,above=itemTop-h-10;
          top=clamp(below+h<viewportHeight-8?below:above,yLimit);
        }else{
          // First try alongside the slide, then just outside its top/bottom,
          // never directly over the input being edited.
          const right=bounds.right+10,leftOfSlide=bounds.left-w-10;
          if(right+w<=viewportWidth-8){left=right;top=clamp(itemTop,yLimit);}
          else if(leftOfSlide>=8){left=leftOfSlide;top=clamp(itemTop,yLimit);}
          else if(bounds.top-h-10>=8){
            top=clamp(bounds.top-h-10,yLimit);
          }else if(bounds.bottom+h+10<viewportHeight-8){
            top=clamp(bounds.bottom+10,yLimit);
          }else{
            // Mobile/keyboard fallback: opposite edge of the visible window.
            const above=8,below=yLimit;
            const distAbove=Math.abs(itemTop-(above+h));
            const distBelow=Math.abs(below-itemBottom);
            top=distAbove>distBelow?above:below;
          }
          // In editing mode the toolbar never follows the caret inside the block.
          if(editing && top<8)top=8;
        }
        setPosition(old=>old.left===left&&old.top===top&&old.ready?old:{left,top,ready:true});
      });
    };
    update();
    const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(update);
    observer?.observe(canvas);
    if(ref.current)observer?.observe(ref.current);
    window.addEventListener("scroll",update,true);
    window.addEventListener("resize",update);
    window.visualViewport?.addEventListener("resize",update);
    window.visualViewport?.addEventListener("scroll",update);
    return ()=>{cancelAnimationFrame(frame);observer?.disconnect();
      window.removeEventListener("scroll",update,true);
      window.removeEventListener("resize",update);
      window.visualViewport?.removeEventListener("resize",update);
      window.visualViewport?.removeEventListener("scroll",update);
    };
  },[canvas,anchor.x,anchor.y,anchor.width,anchor.height,kind,editing]);
  return createPortal(
    <div ref={ref} className={"canvas-floating-portal canvas-floating-"+kind}
      style={{left:position.left,top:position.top,visibility:position.ready?"visible":"hidden"}}>
      {children}
    </div>,document.body
  );
}
