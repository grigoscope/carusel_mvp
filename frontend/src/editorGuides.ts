/** Nonpersistent guides appear only while dragging near the slide midpoint. */
export interface AlignResult {x:number;y:number;vertical:boolean;horizontal:boolean}
export function snapObjectCenter(
  x:number,y:number,width:number,height:number,
  slideWidth:number,slideHeight:number,threshold:number,
  disabled=false
):AlignResult {
  if(disabled||slideWidth<=0||slideHeight<=0)return {x,y,vertical:false,horizontal:false};
  const vertical=Math.abs(x+width/2-slideWidth/2)<=threshold;
  const horizontal=Math.abs(y+height/2-slideHeight/2)<=threshold;
  return {
    x:vertical ? (slideWidth-width)/2 : x,
    y:horizontal ? (slideHeight-height)/2 : y,
    vertical,horizontal
  };
}
