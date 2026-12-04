import {mountingBody,mountingFrame,mountingTransform} from "./mountingGeometry.js";
export const CLEARANCE_TOLERANCE_MM=0.1;
const clearanceDot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const clearanceMinus=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const clearanceCross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const clearanceLength=a=>Math.hypot(a.x,a.y,a.z);
const clearanceFinite=v=>typeof v==="number"&&Number.isFinite(v);
function clearanceUnit(a){const n=clearanceLength(a);return n>1e-9?{x:a.x/n,y:a.y/n,z:a.z/n}:null;}
function clearanceUnique(points){const out=[];for(const p of points)if(!out.some(q=>clearanceLength(clearanceMinus(p,q))<1e-7))out.push(p);return out;}
function clearanceCenter(points){return {x:points.reduce((s,p)=>s+p.x,0)/points.length,y:points.reduce((s,p)=>s+p.y,0)/points.length,z:points.reduce((s,p)=>s+p.z,0)/points.length};}
export function clearanceVolumeValid(row) {
 if(!row||!["solid","free","service","airflow"].includes(row.kind)||!["box","prism"].includes(row.shape)||!["manual","measured","drawing","manufacturer"].includes(row.source))return false;
 if(!row.frame?.origin||!["x","y","z"].every(k=>clearanceFinite(row.frame.origin[k]))||!clearanceFinite(row.frame.turnDeg))return false;
 if(row.shape==="box")return row.sizeMm&&["x","y","z"].every(k=>clearanceFinite(row.sizeMm[k])&&row.sizeMm[k]>0);
 const points=row.polygonMm,z=row.zRangeMm;
 if(!Array.isArray(points)||points.length<3||points.some(p=>!clearanceFinite(p.x)||!clearanceFinite(p.y))||!z||!clearanceFinite(z.bottom)||!clearanceFinite(z.top)||z.top<=z.bottom)return false;
 let sign=0;
 for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],c=points[(i+2)%points.length],cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);if(Math.abs(cross)<1e-9)continue;if(sign&&sign!==Math.sign(cross))return false;sign=Math.sign(cross);}
 return sign!==0;
}
function clearancePoly(body) {
 if(body?.faces)return {faces:body.faces};
 if(!body?.corners?.length)return null;
 return {faces:[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]].map(ids=>ids.map(i=>body.corners[i]))};
}
function clearancePlanes(poly) {
 const all=clearanceUnique(poly.faces.flat()),center=clearanceCenter(all),planes=[];
 for(const face of poly.faces){
  if(face.length<3)continue;
  let n=clearanceUnit(clearanceCross(clearanceMinus(face[1],face[0]),clearanceMinus(face[2],face[0])));
  if(!n)continue;
  if(clearanceDot(n,clearanceMinus(center,face[0]))>0)n={x:-n.x,y:-n.y,z:-n.z};
  const d=clearanceDot(n,face[0]);
  if(!planes.some(p=>clearanceLength(clearanceMinus(p.n,n))<1e-7&&Math.abs(p.d-d)<1e-6))planes.push({n,d});
 }
 return planes;
}
function clearanceClip(poly,plane) {
 if(!poly?.faces.length)return null;
 const cut=[],faces=[];
 for(const face of poly.faces){
  const out=[];
  for(let i=0;i<face.length;i++){
   const a=face[i],b=face[(i+1)%face.length],da=clearanceDot(plane.n,a)-plane.d,db=clearanceDot(plane.n,b)-plane.d;
   if(da<=1e-7)out.push(a);
   if(da>1e-7&&db<=1e-7||da<=1e-7&&db>1e-7){
    const t=da/(da-db),p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};out.push(p);cut.push(p);
   }
  }
  const unique=clearanceUnique(out);if(unique.length>=3)faces.push(unique);
 }
 const cap=clearanceUnique(cut);
 if(cap.length>=3){
  const center=clearanceCenter(cap),x=clearanceUnit(clearanceMinus(cap[0],center)),y=clearanceCross(plane.n,x);
  cap.sort((a,b)=>Math.atan2(clearanceDot(clearanceMinus(a,center),y),clearanceDot(clearanceMinus(a,center),x))-Math.atan2(clearanceDot(clearanceMinus(b,center),y),clearanceDot(clearanceMinus(b,center),x)));
  faces.push(cap);
 }
 return faces.length?{faces}:null;
}
function clearancePositive(poly) {
 if(!poly)return false;
 const points=clearanceUnique(poly.faces.flat());if(points.length<4)return false;
 const planes=clearancePlanes(poly);
 if(planes.length<4)return false;
 return planes.every(p=>p.d-Math.min(...points.map(v=>clearanceDot(p.n,v)))>CLEARANCE_TOLERANCE_MM);
}
export function clearanceMaterialOverlap(target,solid,freeVolumes=[]) {
 let intersection=clearancePoly(target),material=clearancePoly(solid);
 if(!intersection||!material)return false;
 const tp=intersection.faces.flat();
 const sp=material.faces.flat();
 for(const k of ["x","y","z"])if(Math.min(Math.max(...tp.map(p=>p[k])),Math.max(...sp.map(p=>p[k])))-Math.max(Math.min(...tp.map(p=>p[k])),Math.min(...sp.map(p=>p[k])))<=CLEARANCE_TOLERANCE_MM)return false;
 for(const plane of clearancePlanes(material)){intersection=clearanceClip(intersection,plane);if(!intersection)return false;}
 if(!clearancePositive(intersection))return false;
 let pieces=[intersection];
 for(const free of freeVolumes){
  const cutter=clearancePoly(free);if(!cutter)continue;
  const next=[];
  for(const piece of pieces){
   let inside=piece;
   for(const plane of clearancePlanes(cutter)){
    if(!inside)break;
    const outside=clearanceClip(inside,{n:{x:-plane.n.x,y:-plane.n.y,z:-plane.n.z},d:-plane.d});
    if(clearancePositive(outside))next.push(outside);
    inside=clearanceClip(inside,plane);
   }
  }
  pieces=next;if(!pieces.length)return false;
 }
 return pieces.some(clearancePositive);
}
export function clearanceVolume(row,ownerFrame) {
 if(!clearanceVolumeValid(row)||!ownerFrame?.origin)return null;
 const origin=mountingTransform(ownerFrame,row.frame.origin);
 const local=mountingFrame(origin,row.frame.turnDeg);
 const vector=v=>({x:ownerFrame.x.x*v.x+ownerFrame.y.x*v.y+ownerFrame.z.x*v.z,y:ownerFrame.x.y*v.x+ownerFrame.y.y*v.y+ownerFrame.z.y*v.z,z:ownerFrame.x.z*v.x+ownerFrame.y.z*v.y+ownerFrame.z.z*v.z});
 const frame={origin,x:vector(local.x),y:vector(local.y),z:vector(local.z)};
 if(row.shape==="box")return {...mountingBody(frame,row.sizeMm),id:row.id,kind:row.kind,objectId:row.objectId};
 const low=row.polygonMm.map(p=>mountingTransform(frame,{...p,z:row.zRangeMm.bottom}));
 const high=row.polygonMm.map(p=>mountingTransform(frame,{...p,z:row.zRangeMm.top}));
 const faces=[low,[...high].reverse(),...low.map((p,i)=>[p,low[(i+1)%low.length],high[(i+1)%low.length],high[i]])];
 return {id:row.id,kind:row.kind,objectId:row.objectId,shape:"prism",faces,corners:[...low,...high],frame};
}
export function clearanceObstacles(target,objects) {
 const hits=[];
 for(const o of objects){
  for(const solid of o.solids||[])if(clearanceMaterialOverlap(target,solid,o.free||[])){hits.push({objectId:o.objectId,volumeId:solid.id||null});break;}
 }
 return hits;
}
