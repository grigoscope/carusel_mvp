/** Background crop is deterministic and shared by preview/export. */
export interface CoverCrop {x:number;y:number;width:number;height:number;maxX:number;maxY:number;scale:number}
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
/** Avoid tiny float remainders at the crop edges after pointer dragging. */
const snapFocus=(value:number)=>{
  const clamped=clamp(value,0,1);
  if(clamped<1e-10)return 0;
  if(clamped>1-1e-10)return 1;
  return clamped;
};
export function coverCrop(sourceWidth:number,sourceHeight:number,viewWidth:number,viewHeight:number,
  zoom=1,focusX=.5,focusY=.5):CoverCrop|null {
  if(sourceWidth<=0||sourceHeight<=0||viewWidth<=0||viewHeight<=0)return null;
  const scale=Math.max(viewWidth/sourceWidth,viewHeight/sourceHeight)*clamp(zoom,1,3);
  const width=viewWidth/scale,height=viewHeight/scale;
  const maxX=Math.max(0,sourceWidth-width),maxY=Math.max(0,sourceHeight-height);
  return {x:maxX*clamp(focusX,0,1),y:maxY*clamp(focusY,0,1),
    width,height,maxX,maxY,scale};
}
/** Moving a picture right moves the source crop to the left. */
export function panCover(sourceWidth:number,sourceHeight:number,viewWidth:number,viewHeight:number,
  zoom:number,focusX:number,focusY:number,deltaX:number,deltaY:number):{x:number;y:number} {
  const crop=coverCrop(sourceWidth,sourceHeight,viewWidth,viewHeight,zoom,focusX,focusY);
  if(!crop)return {x:.5,y:.5};
  return {
    x:crop.maxX>1e-8 ? snapFocus(focusX-deltaX/(crop.scale*crop.maxX)) : .5,
    y:crop.maxY>1e-8 ? snapFocus(focusY-deltaY/(crop.scale*crop.maxY)) : .5
  };
}
