import {moveItem,resizeItem} from './print-model.js';

// All positions are in page millimetres. Resolve each axis independently so
// a corner can line up with two different objects in a single drag.
function nearest(item,page,corner,axis,size,extent,leading,tolerance){
 const start=item[axis],length=item[size],limit=page[extent];
 const low=corner?.includes(leading);
 const anchors=corner?[low?0:1]:[0,1,.5];
 let best;
 function consider(target){
  for(const fraction of anchors){
   const position=target-fraction*length;
   const delta=position-start;
   if(Math.abs(delta)>tolerance||(best&&Math.abs(delta)>=Math.abs(best.delta)))continue;
   if(corner){
    if(target<0||target>limit||(low?start+length-target:target-start)<5)continue;
   }else if(position<0||position+length>limit)continue;
   best={target,delta,position};
  }
 }
 for(const other of page.items){
  if(other.id===item.id||other.hidden)continue;
  consider(other[axis]);
  consider(other[axis]+other[size]);
  consider(other[axis]+other[size]/2);
 }
 consider(0);consider(limit);consider(limit/2);
 if(!best)return;
 if(!corner)item[axis]=best.position;
 else if(low){
  item[size]=start+length-best.target;
  item[axis]=best.target;
 }else item[size]=best.target-start;
 return best.target;
}

export function dragFrame(start,page,dx,dy,corner,pixelsPerMm,snap=true){
 const {id,x,y,w,h}=start,frame={id,x,y,w,h};
 if(corner)resizeItem(frame,start,dx,dy,page,corner);
 else moveItem(frame,dx,dy,page);
 const guides={};
 if(snap){
  const tolerance=6/pixelsPerMm;
  guides.x=nearest(frame,page,corner,'x','w','width','w',dx===0?0:tolerance);
  guides.y=nearest(frame,page,corner,'y','h','height','n',dy===0?0:tolerance);
 }
 delete frame.id;
 return {frame,guides};
}
