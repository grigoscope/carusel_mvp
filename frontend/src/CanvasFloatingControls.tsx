import { createPortal } from "react-dom";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Rectangle } from "./editorTransforms";

/** Render outside the slide's clipping/stacking context. */
export function CanvasFloatingControls({canvas,anchor,kind,children}:{
  canvas: HTMLCanvasElement | null;
  anchor: Rectangle;
  kind: "toolbar"|"gizmo";
  children: ReactNode;
}) {
  const ref=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({left:0,top:0,ready:false});
  useLayoutEffect(()=>{
    if (!canvas) return;
    let frame=0;
    const update=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const bound=canvas.getBoundingClientRect();
        const controls=ref.current?.getBoundingClientRect();
        if (!controls || !bound.width || !bound.height) return;
        const ratioX=bound.width/canvas.width,ratioY=bound.height/canvas.height;
        const center=bound.left+(anchor.x+anchor.width/2)*ratioX;
        const top=bound.top+anchor.y*ratioY;
        const bottom=top+anchor.height*ratioY;
        const w=controls.width,h=controls.height;
        const left=Math.max(8,Math.min(window.innerWidth-w-8,center-w/2));
        const preferred=kind==="toolbar" ? top-h-12 : bottom+10;
        const alternate=kind==="toolbar" ? bottom+12 : top-h-10;
        const topFit=preferred>=8&&preferred+h<=window.innerHeight-8 ? preferred : alternate;
        setPosition({left,top:Math.max(8,Math.min(window.innerHeight-h-8,topFit)),ready:true});
      });
    };
    update();
    const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(update);
    observer?.observe(canvas);
    if(ref.current)observer?.observe(ref.current);
    window.addEventListener("scroll",update,true);
    window.addEventListener("resize",update);
    return ()=>{cancelAnimationFrame(frame);observer?.disconnect();
      window.removeEventListener("scroll",update,true);window.removeEventListener("resize",update);};
  },[canvas,anchor.x,anchor.y,anchor.width,anchor.height,kind]);
  return createPortal(
    <div ref={ref} className={"canvas-floating-portal canvas-floating-"+kind}
      style={{left:position.left,top:position.top,visibility:position.ready?"visible":"hidden"}}>
      {children}
    </div>, document.body
  );
}
