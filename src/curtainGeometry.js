import { wallBodyGeometry } from "./wallBodyGeometry.js";
import {mountingBody,mountingFrame} from "./mountingGeometry.js";
const curtainNumber=v=>typeof v==="number"&&Number.isFinite(v);
export function curtainRowValid(row) {
 return !!row&&typeof row.label==="string"&&["manual","measured","drawing","manufacturer"].includes(row.source)&&
  ["offsetMm","fabricDropMm","fabricThicknessMm","stackStartMm","stackEndMm","stackProjectionMm"].every(k=>row[k]==null||curtainNumber(row[k])&&(k==="offsetMm"||row[k]>=0));
}
export function curtainInstallationValid(value) {
 if(!value||!["start","end","both","none","unknown"].includes(value.motorSide)||!["drawn","betweenWalls"].includes(value.span?.kind))return false;
 if(value.span.kind==="betweenWalls")for(const end of [value.span.start,value.span.end])if(!end||typeof end.wallId!=="string"||!["inside","left","right"].includes(end.face)||!curtainNumber(end.setbackMm)||end.setbackMm<0)return false;
 return (value.connectionPointId==null||typeof value.connectionPointId==="string")&&(value.nicheHost==null||typeof value.nicheHost==="string");
}
function curtainWallEnd(wall,face,origin,direction,midpoint) {
 wall=wallBodyGeometry(wall);
 if(!wall)return null;
 const dx=wall.bMm.x-wall.aMm.x,dy=wall.bMm.y-wall.aMm.y,l=Math.hypot(dx,dy);if(!l)return null;
 const u={x:dx/l,y:dy/l},n={x:-dy/l,y:dx/l};
 const sign=face==="left"?-1:face==="right"?1:((midpoint.x-wall.aMm.x)*n.x+(midpoint.y-wall.aMm.y)*n.y)>=0?1:-1;
 const a={x:wall.aMm.x+n.x*sign*wall.thicknessMm/2,y:wall.aMm.y+n.y*sign*wall.thicknessMm/2};
 const cross=direction.x*u.y-direction.y*u.x;if(Math.abs(cross)<1e-9)return null;
 const t=((a.x-origin.x)*u.y-(a.y-origin.y)*u.x)/cross;
 const p={x:origin.x+direction.x*t,y:origin.y+direction.y*t};
 const along=(p.x-a.x)*u.x+(p.y-a.y)*u.y;
 return along>=-0.1&&along<=l+0.1?{point:p,t}:null;
}
function curtainSpan(context,issues) {
 let points=(context.pointsMm||[]).map(p=>({...p}));
 if(points.length<2||points.some(p=>!curtainNumber(p.x)||!curtainNumber(p.y))){issues.push({code:"curtainPathUnknown"});return [];}
 const span=context.installation?.span;
 if(span?.kind!=="betweenWalls")return points;
 const a=points[0],b=points.at(-1),length=Math.hypot(b.x-a.x,b.y-a.y);
 if(!length){issues.push({code:"curtainSpan"});return [];}
 const u={x:(b.x-a.x)/length,y:(b.y-a.y)/length},mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
 if(points.some(p=>Math.abs((p.x-a.x)*u.y-(p.y-a.y)*u.x)>0.1)){issues.push({code:"curtainSpan"});return [];}
 const start=curtainWallEnd((context.walls||[]).find(w=>w.id===span.start.wallId),span.start.face,a,u,mid);
 const end=curtainWallEnd((context.walls||[]).find(w=>w.id===span.end.wallId),span.end.face,a,u,mid);
 if(!start||!end||end.t-span.end.setbackMm<=start.t+span.start.setbackMm){issues.push({code:"curtainSpan"});return [];}
 return [{x:start.point.x+u.x*span.start.setbackMm,y:start.point.y+u.y*span.start.setbackMm},{x:end.point.x-u.x*span.end.setbackMm,y:end.point.y-u.y*span.end.setbackMm}];
}
function curtainPathBodies(points,from,to,offset,depth,top,drop) {
 const bodies=[];let cursor=0;
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],len=Math.hypot(b.x-a.x,b.y-a.y),low=Math.max(from,cursor),high=Math.min(to,cursor+len);
  if(high>low&&len>0){
   const u={x:(b.x-a.x)/len,y:(b.y-a.y)/len},middle=(low+high)/2-cursor;
   const body=mountingBody(mountingFrame({x:a.x+u.x*middle-u.y*offset,y:a.y+u.y*middle+u.x*offset,z:top-drop/2},Math.atan2(u.y,u.x)*180/Math.PI),{x:high-low,y:depth,z:drop});
   if(body)bodies.push(body);
  }
  cursor+=len;
 }
 return bodies;
}
export function resolveCurtainGeometry(context={},openShare=0) {
 const issues=[],points=curtainSpan(context,issues),lengthMm=points.length?points.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-points[i].x,p.y-points[i].y),0):null;
 const share=Math.max(0,Math.min(1,Number.isFinite(openShare)?openShare:0)),top=context.topMm;
 const mode=context.curtainSide==="center"?"both":context.curtainSide==="right"?"end":"start";
 const rows=(context.rows||[]).map(row=>{
  const result={id:row.id,label:row.label,offsetMm:row.offsetMm,bodies:[]};
  if(!curtainRowValid(row)||!curtainNumber(top)||!curtainNumber(lengthMm)||!curtainNumber(row.offsetMm)||!(row.fabricDropMm>0)||!(row.fabricThicknessMm>0)){
   issues.push({code:"curtainGeometryUnknown",rowId:row.id});return result;
  }
  const spans=mode==="both"?[[0,lengthMm/2,"start"],[lengthMm/2,lengthMm,"end"]]:[[0,lengthMm,mode]];
  for(const [from,to,side] of spans){
   const packet=side==="start"?row.stackStartMm:row.stackEndMm;
   if(share>0&&(!curtainNumber(packet)||!(row.stackProjectionMm>0))){issues.push({code:"curtainStackUnknown",rowId:row.id});continue;}
   if(packet!=null&&packet>to-from){issues.push({code:"curtainStackTooWide",rowId:row.id});continue;}
   const width=(to-from)*(1-share)+(packet??0)*share;
   const depth=row.fabricThicknessMm*(1-share)+(row.stackProjectionMm??row.fabricThicknessMm)*share;
   const low=side==="start"?from:to-width,high=side==="start"?from+width:to;
   result.bodies.push(...curtainPathBodies(points,low,high,row.offsetMm,depth,top,row.fabricDropMm));
  }
  return result;
 });
 if(!rows.length)issues.push({code:"curtainRowsUnknown"});
 if(!context.installation||context.installation.motorSide==="unknown")issues.push({code:"curtainMotorUnknown"});
 const motorPoints=[];
 if(points.length&&curtainNumber(top)){
  if(["start","both"].includes(context.installation?.motorSide))motorPoints.push({...points[0],z:top});
  if(["end","both"].includes(context.installation?.motorSide))motorPoints.push({...points.at(-1),z:top});
 }
 return {pointsMm:points,lengthMm,topMm:curtainNumber(top)?top:null,motorSide:context.installation?.motorSide||"unknown",motorPoints,rows,openShare:share,issues,completeness:issues.length?(lengthMm!=null?"partial":"unknown"):"known"};
}
