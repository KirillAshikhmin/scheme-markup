import { wallBodyGeometry } from "./wallBodyGeometry.js";
import {mountingBody,mountingTransform} from "./mountingGeometry.js";
export const OPENING_SECTION_OPERATIONS=Object.freeze(["fixed","turn","tilt","turnTilt","slide"]);
export function openingSectionsValid(rows) {
 if(!Array.isArray(rows)||!rows.length)return false;
 const ids=rows.filter(r=>r?.id!=null).map(r=>r.id);
 if(new Set(ids).size!==ids.length)return false;
 for(const r of rows){
  const b=r?.bounds;
  if(!b||![b.u0,b.u1,b.v0,b.v1].every(v=>typeof v==="number"&&Number.isFinite(v))||b.u0<0||b.v0<0||b.u1>1||b.v1>1||b.u0>=b.u1||b.v0>=b.v1)return false;
  if(!OPENING_SECTION_OPERATIONS.includes(r.operation)||!["measured","drawing","manufacturer","manual"].includes(r.source))return false;
  if(r.operation==="fixed"&&(r.hinge!=null||r.swing!=null))return false;
  if(r.operation!=="fixed"&&(!["start","end"].includes(r.hinge)||!["left","right"].includes(r.swing)))return false;
 }
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
  const a=rows[i].bounds,b=rows[j].bounds;
  if(Math.min(a.u1,b.u1)>Math.max(a.u0,b.u0)+1e-9&&Math.min(a.v1,b.v1)>Math.max(a.v0,b.v0)+1e-9)return false;
 }
 return true;
}
export function resolveOpeningSections(opening,rows) {
 const issues=openingSectionsValid(rows)?[]:[{code:"openingSectionsShape"}];
 const sections=(rows||[]).filter(r=>r?.bounds).map(r=>({...r,
  fromMm:opening.atMm+opening.widthMm*r.bounds.u0,toMm:opening.atMm+opening.widthMm*r.bounds.u1,
  bottomMm:opening.heightAboveFloorMm+opening.heightMm*r.bounds.v0,topMm:opening.heightAboveFloorMm+opening.heightMm*r.bounds.v1,
  areaMm2:opening.widthMm*opening.heightMm*(r.bounds.u1-r.bounds.u0)*(r.bounds.v1-r.bounds.v0)}));
 return {sections,openableAreaMm2:issues.length?null:sections.filter(s=>s.operation!=="fixed").reduce((n,s)=>n+s.areaMm2,0),issues};
}
import {openingSectionKey,openingSectionIsOpen,openingSectionAction} from "./sim/openingState.js";
export {openingSectionKey,openingSectionIsOpen,openingSectionAction};
export function openingSectionLeaf(wall,opening,row,open) {
  wall = wallBodyGeometry(wall);
 const section=resolveOpeningSections(opening,[row]).sections[0];
 if(!section)return null;
 const dx=wall.bMm.x-wall.aMm.x,dy=wall.bMm.y-wall.aMm.y,l=Math.hypot(dx,dy);
 if(!l)return null;
 const u={x:dx/l,y:dy/l,z:0},n={x:-dy/l,y:dx/l,z:0},up={x:0,y:0,z:1};
 const from=section.fromMm+35,to=section.toMm-35,bottom=section.bottomMm+35,top=section.topMm-35;
 const width=to-from,height=top-bottom;if(width<=0||height<=0)return null;
 let x={...u},z={...up},centre={x:wall.aMm.x+u.x*(from+to)/2,y:wall.aMm.y+u.y*(from+to)/2,z:(bottom+top)/2};
 if(open&&row.operation!=="fixed"){
  const side=row.swing==="right"?-1:1;
  const reverse=row.hinge==="end"?-1:1;
  if(row.operation==="slide"){centre.x+=u.x*width*reverse;centre.y+=u.y*width*reverse;}
  else if(row.operation==="tilt"){
   const a=15*Math.PI/180;z={x:n.x*side*Math.sin(a),y:n.y*side*Math.sin(a),z:Math.cos(a)};
   centre={x:centre.x+z.x*height/2,y:centre.y+z.y*height/2,z:bottom+z.z*height/2};
  }else{
   const a=75*Math.PI/180;x={x:u.x*Math.cos(a)+n.x*side*reverse*Math.sin(a),y:u.y*Math.cos(a)+n.y*side*reverse*Math.sin(a),z:0};
   const hinge=row.hinge==="end"?to:from;
   centre={x:wall.aMm.x+u.x*hinge+x.x*reverse*width/2,y:wall.aMm.y+u.y*hinge+x.y*reverse*width/2,z:centre.z};
  }
 }
 const y={x:z.y*x.z-z.z*x.y,y:z.z*x.x-z.x*x.z,z:z.x*x.y-z.y*x.x};
 const frame={origin:centre,x,y,z},thick=Math.min(35,wall.thicknessMm/3),bar=28;
 const bodies=[];
 for(const rect of [{x:0,z:(height-bar)/2,w:width,h:bar},{x:0,z:-(height-bar)/2,w:width,h:bar},{x:(width-bar)/2,z:0,w:bar,h:height-2*bar},{x:-(width-bar)/2,z:0,w:bar,h:height-2*bar}]){
  const origin=mountingTransform(frame,{x:rect.x,y:0,z:rect.z});
  const body=mountingBody({...frame,origin},{x:rect.w,y:thick,z:rect.h});if(body)bodies.push(body);
 }
 return {id:row.id,openingId:opening.id,operation:row.operation,movable:row.operation!=="fixed",frame,bodies,widthMm:width,heightMm:height};
}
