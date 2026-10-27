/** Shared editor geometry: the Canvas and its controls use the same transformations. */
export interface Rectangle {x:number;y:number;width:number;height:number}
export function normalizeAngle(value:number): number {
  const tenths=Math.round(value*10);
  return ((tenths % 3600 + 3600) % 3600) / 10;
}
export function rotationDelta(start:number,end:number):number {
  return ((end-start+540)%360)-180;
}
export function angleFromCenter(x:number,y:number,cx:number,cy:number):number {
  return Math.atan2(y-cy,x-cx)*180/Math.PI;
}
export function rotatedBounds(rect:Rectangle,angle=0):Rectangle {
  const t=angle*Math.PI/180;
  const w=Math.abs(rect.width*Math.cos(t))+Math.abs(rect.height*Math.sin(t));
  const h=Math.abs(rect.width*Math.sin(t))+Math.abs(rect.height*Math.cos(t));
  return {x:rect.x+(rect.width-w)/2,y:rect.y+(rect.height-h)/2,width:w,height:h};
}
export function hitRotatedRect(x:number,y:number,rect:Rectangle,angle=0,padding=0):boolean {
  const cx=rect.x+rect.width/2, cy=rect.y+rect.height/2, r=angle*Math.PI/180;
  const dx=x-cx,dy=y-cy;
  const lx=dx*Math.cos(r)+dy*Math.sin(r), ly=-dx*Math.sin(r)+dy*Math.cos(r);
  return Math.abs(lx)<=rect.width/2+padding&&Math.abs(ly)<=rect.height/2+padding;
}

/** Same box for text drawing, selection handles and floating toolbars. */
export function floatingTextRect(note:{
  x:number;y:number;width:number;fontScale:number
}, slideWidth:number,slideHeight:number,lineCount:number):Rectangle {
  const fontSize=32*note.fontScale;
  const textWidth=Math.max(0,Math.min(note.width*slideWidth,slideWidth-note.x*slideWidth));
  return {
    x:note.x*slideWidth,
    y:note.y*slideHeight-fontSize*.85,
    width:textWidth,
    height:Math.max(fontSize*1.6,Math.max(1,lineCount)*fontSize*1.28)
  };
}
