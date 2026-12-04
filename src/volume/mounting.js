import {mountingTransform,mountingBody,mountingFrame} from "../mountingGeometry.js";
import {volumeFaceNormal,volumeFace} from "./faces.js";
export function mountingBodyFaces(body,rgb,out=[],options={}) {
 if(!body?.corners||body.corners.length!==8)return out;
 for(const ids of [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])out.push(volumeFace(ids.map(i=>({...body.corners[i]})),rgb,options));
 return out;
}
export function mountingCurtainFaces(geometry,rgb,out=[],options={}) {
 for(const row of geometry.rows)for(const body of row.bodies)mountingBodyFaces(body,rgb,out,{...options,clear:"sheer"});
 // The rail and motor are visual symbols only; no assumed dimension enters a takeoff.
 for(let i=1;i<geometry.pointsMm.length;i++){
  const a=geometry.pointsMm[i-1],b=geometry.pointsMm[i],length=Math.hypot(b.x-a.x,b.y-a.y);
  const frame=mountingFrame({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:geometry.topMm},Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI);
  mountingBodyFaces(mountingBody(frame,{x:length,y:20,z:20}),rgb,out,options);
 }
 for(const point of geometry.motorPoints)mountingBodyFaces(mountingBody(mountingFrame(point),{x:36,y:36,z:90}),rgb,out,options);
 return out;
}

// Affine adapter keeps existing detailed models, textures and interaction tags.
export function mountingVolumeMap(source,geometry) {
 if(!source||!geometry.body||!geometry.frame.origin)return null;
 const centre={x:source.at.x,y:source.at.y,z:source.bottomMm+source.heightMm/2};
 const size=geometry.body.sizeMm;
 const point=p=>{
  const dx=p.x-centre.x,dy=p.y-centre.y;
  return mountingTransform(geometry.frame,{
   x:(dx*source.u.x+dy*source.u.y)*size.x/source.widthMm,
   y:-(dx*source.f.x+dy*source.f.y)*size.y/source.depthMm,
   z:(p.z-centre.z)*size.z/source.heightMm});
 };
 const vector=v=>{
  const a=point(centre),b=point({x:centre.x+v.x,y:centre.y+v.y,z:centre.z+(v.z||0)});
  const d={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},n=Math.hypot(d.x,d.y,d.z)||1;
  return {x:d.x/n,y:d.y/n,z:d.z/n};
 };
 return {point,vector};
}
export function mountingVolumeFaces(faces,from,map) {
 if(!map)return faces;
 for(let i=from;i<faces.length;i++){
  const face=faces[i];
  if(face.p){face.p=face.p.map(map.point);if(face.n)face.n=volumeFaceNormal(face.p);}
 }
 return faces;
}
export function mountingVolumeLineMap(place,sourcePath,path,profile) {
 if(sourcePath.length<2||path.points.length<2||path.lengthMm==null)return null;
 const dx=path.vertices[0].x-sourcePath[0].x,dy=path.vertices[0].y-sourcePath[0].y;
 const nearest=(points,p)=>{
  let best=null;
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],vx=b.x-a.x,vy=b.y-a.y,length2=vx*vx+vy*vy;
   const t=length2?Math.max(0,Math.min(1,((p.x-a.x)*vx+(p.y-a.y)*vy)/length2)):0;
   const at={x:a.x+vx*t,y:a.y+vy*t,z:Number.isFinite(a.z)?a.z+(b.z-a.z)*t:0};
   const distance=Math.hypot(p.x-at.x,p.y-at.y);
   if(!best||distance<best.distance)best={at,distance,index:i-1};
  }
  return best;
 };
 return {point:p=>{
  const old=nearest(sourcePath,p);
  const prism=(place.prisms||[])[Math.min(old.index,(place.prisms||[]).length-1)];
  if(!prism)return {...p,x:p.x+dx,y:p.y+dy,z:p.z+(path.points[0].z-place.anchor.z)};
  const tilt=prism.tilt;
  const lift=tilt?((p.x-tilt.at.x)*tilt.u.x+(p.y-tilt.at.y)*tilt.u.y)*tilt.perMm:0;
  const sourceHeight=prism.topMm-prism.bottomMm;
  const sourceCenter=(prism.topMm+prism.bottomMm)/2+lift;
  const destination=nearest(path.points,{x:p.x+dx,y:p.y+dy});
  const corners=prism.corners||[];
  const sourceWidth=corners.length>2?Math.min(Math.hypot(corners[1].x-corners[0].x,corners[1].y-corners[0].y),Math.hypot(corners[2].x-corners[1].x,corners[2].y-corners[1].y)):0;
  const ratio=profile.widthMm>0&&sourceWidth>0?profile.widthMm/sourceWidth:1;
  return {x:destination.at.x+(p.x-old.at.x)*ratio,y:destination.at.y+(p.y-old.at.y)*ratio,z:destination.at.z+(p.z-sourceCenter)*(profile.heightMm>0&&sourceHeight>0?profile.heightMm/sourceHeight:1)};
 },vector:v=>({...v})};
}

export function mountingVolumeSource(place) {
 if(place.frame)return place.frame;
 const prisms=place.prisms||[];
 const points=prisms.flatMap(p=>p.corners||[]);
 if(!points.length)return null;
 const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x));
 const front=Math.min(...points.map(p=>p.y)),back=Math.max(...points.map(p=>p.y));
 const bottom=Math.min(...prisms.map(p=>p.bottomMm)),top=Math.max(...prisms.map(p=>p.topMm));
 return {at:{x:(left+right)/2,y:(front+back)/2},bottomMm:bottom,u:{x:1,y:0},f:{x:0,y:-1},widthMm:right-left,depthMm:back-front,heightMm:top-bottom};
}
