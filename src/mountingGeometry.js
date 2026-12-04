// Physical geometry only. No model imports and no display dimensions.
const mountingFinite = value => typeof value === "number" && Number.isFinite(value);
const mountingNumber = value => mountingFinite(value) ? value : null;
const mountingObject = value => !!value && typeof value === "object" && !Array.isArray(value);
const mountingSources = ["measured","drawing","manufacturer","manual"];
export function mountingValid(value) {
  if (!mountingObject(value) || !mountingObject(value.host) || !mountingObject(value.elevation)) return false;
  const h=value.host,e=value.elevation;
  if (!["floor","ceiling","wall","opening","objectSection","free"].includes(h.kind)) return false;
  if (h.kind!=="free" && (typeof h.id!=="string" || !h.id)) return false;
  if (h.kind==="ceiling" && !["finished","structural"].includes(h.part)) return false;
  if (h.kind==="opening" && (!["frame","sash","reveal"].includes(h.part) || h.part==="sash" && !h.sectionId)) return false;
  if (h.kind==="objectSection" && !h.sectionId) return false;
  if (h.face!=null && !["left","right","front","back","top","bottom","inside","outside"].includes(h.face)) return false;
  return ["flat","upright","surface"].includes(value.orientation) &&
    ["floor","finishedCeiling","structuralCeiling","host"].includes(e.reference) &&
    ["center","bottom","top","mount"].includes(e.anchor) && mountingFinite(e.offsetMm) &&
    (value.turnDeg==null||mountingFinite(value.turnDeg)) && mountingSources.includes(value.source) && (value.note==null || typeof value.note==="string") &&
    (value.position==null || mountingObject(value.position) && Object.entries(value.position).every(([k,v])=>["xMm","yMm","alongMm","acrossMm","normalMm"].includes(k)&&mountingFinite(v)));
}
export function mountingConnectionValid(value) {
  return mountingObject(value) && ["body","floor","host"].includes(value.reference) &&
    mountingObject(value.position) && ["xMm","yMm","zMm"].every(k=>mountingFinite(value.position[k])) &&
    mountingSources.includes(value.source) && (value.label==null || typeof value.label==="string");
}
export function mountingCeilingValid(value) {
  return mountingObject(value) && mountingSources.includes(value.source) &&
    ["finished","structural"].every(k=>value[k]==null || mountingObject(value[k]) && mountingFinite(value[k].heightMm) && value[k].heightMm>=0) &&
    (value.dropMm==null || mountingFinite(value.dropMm)&&value.dropMm>=0) &&
    (value.parallel==null || typeof value.parallel==="boolean") &&
    (value.finished!=null || value.structural!=null || value.dropMm!=null);
}
export function resolveCeilingSurfaces(context={}) {
  const c=context.ceiling || {};
  const provenance={};
  const issues=[];
  let finishedMm=mountingNumber(c.finished?.heightMm),structuralMm=mountingNumber(c.structural?.heightMm),dropMm=mountingNumber(c.dropMm);
  if (finishedMm!=null) provenance.finishedMm=c.source;
  if (structuralMm!=null) provenance.structuralMm=c.source;
  if (dropMm!=null) provenance.dropMm=c.source;
  if (context.hasCeiling===false) return {finishedMm:null,structuralMm,dropMm:null,provenance,issues:[{code:"ceilingAbsent"}]};
  if(finishedMm==null&&structuralMm!=null&&dropMm!=null){finishedMm=structuralMm-dropMm;provenance.finishedMm="derived";}
  if (finishedMm==null && mountingFinite(context.legacyFinishedMm)) {
    finishedMm=context.legacyFinishedMm;provenance.finishedMm="legacy";
  }
  if (!context.sloped || c.parallel===true) {
    if (finishedMm!=null && structuralMm!=null && dropMm==null) {dropMm=structuralMm-finishedMm;provenance.dropMm="derived";}
    else if (finishedMm!=null && structuralMm==null && dropMm!=null) {structuralMm=finishedMm+dropMm;provenance.structuralMm="derived";}
    else if (finishedMm==null && structuralMm!=null && dropMm!=null) {finishedMm=structuralMm-dropMm;provenance.finishedMm="derived";}
    if (finishedMm!=null && structuralMm!=null && dropMm!=null && Math.abs(structuralMm-finishedMm-dropMm)>0.1) issues.push({code:"ceilingConflict"});
  }
  if ([finishedMm,structuralMm,dropMm].some(v=>v!=null&&v<0)) issues.push({code:"ceilingConflict"});
  if(context.sloped&&mountingFinite(context.slopeHeightMm)){
    finishedMm=context.slopeHeightMm;provenance.finishedMm="slope";
    if(c.parallel===true){
      if(dropMm!=null){structuralMm=finishedMm+dropMm;provenance.structuralMm="parallelSlope";}
      else {structuralMm=null;issues.push({code:"ceilingParallelUnknown"});}
    }else if(c.dropMm!=null){dropMm=null;issues.push({code:"ceilingParallelUnknown"});}
  }
  return {finishedMm,structuralMm,dropMm,provenance,issues};
}
export function mountingFrame(origin,turnDeg=0,normal=null) {
  const angle=(mountingNumber(turnDeg)||0)*Math.PI/180;
  let x={x:Math.cos(angle),y:Math.sin(angle),z:0},y={x:-Math.sin(angle),y:Math.cos(angle),z:0},z={x:0,y:0,z:1};
  if (normal && [normal.x,normal.y,normal.z].every(mountingFinite)) {
    const n=Math.hypot(normal.x,normal.y,normal.z);
    if (n>0) {
      z={x:normal.x/n,y:normal.y/n,z:normal.z/n};
      const dot=x.x*z.x+x.y*z.y;
      x={x:x.x-dot*z.x,y:x.y-dot*z.y,z:-dot*z.z};
      const length=Math.hypot(x.x,x.y,x.z);
      if (length<1e-8) {
        const seed=Math.abs(z.z)<.9?{x:0,y:0,z:1}:{x:0,y:1,z:0};
        const dot=seed.x*z.x+seed.y*z.y+seed.z*z.z;
        const projected={x:seed.x-dot*z.x,y:seed.y-dot*z.y,z:seed.z-dot*z.z};
        const size=Math.hypot(projected.x,projected.y,projected.z);
        x={x:projected.x/size,y:projected.y/size,z:projected.z/size};
      }
      else x={x:x.x/length,y:x.y/length,z:x.z/length};
      y={x:z.y*x.z-z.z*x.y,y:z.z*x.x-z.x*x.z,z:z.x*x.y-z.y*x.x};
    }
  }
  return {origin:origin && [origin.x,origin.y,origin.z].every(mountingFinite) ? {...origin} : null,x,y,z};
}
export function mountingTransform(frame,point) {
  if (!frame?.origin || !point || ![point.x,point.y,point.z].every(mountingFinite)) return null;
  const result={};
  for (const k of ["x","y","z"]) result[k]=frame.origin[k]+frame.x[k]*point.x+frame.y[k]*point.y+frame.z[k]*point.z;
  return result;
}
export function mountingBody(frame,sizeMm) {
  if (!frame?.origin || !sizeMm || !["x","y","z"].every(k=>mountingFinite(sizeMm[k])&&sizeMm[k]>0)) return null;
  const corners=[];
  for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])corners.push(mountingTransform(frame,{x:x*sizeMm.x/2,y:y*sizeMm.y/2,z:z*sizeMm.z/2}));
  return {shape:"box",frame,sizeMm:{...sizeMm},corners,bounds:{min:{x:Math.min(...corners.map(p=>p.x)),y:Math.min(...corners.map(p=>p.y)),z:Math.min(...corners.map(p=>p.z))},max:{x:Math.max(...corners.map(p=>p.x)),y:Math.max(...corners.map(p=>p.y)),z:Math.max(...corners.map(p=>p.z))}}};
}
export function mountingSplitPath(points,polygons=[]) {
 const out=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y,cuts=[0,1];
  for(const polygon of polygons)for(let j=0;j<polygon.length;j++){
   const c=polygon[j],d=polygon[(j+1)%polygon.length],ex=d.x-c.x,ey=d.y-c.y,cross=dx*ey-dy*ex;
   if(Math.abs(cross)<1e-9)continue;
   const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/cross;
   const u=((c.x-a.x)*dy-(c.y-a.y)*dx)/cross;
   if(t>0&&t<1&&u>=0&&u<=1)cuts.push(t);
  }
  for(const t of [...new Set(cuts)].sort((x,y)=>x-y)){
   const point={x:a.x+dx*t,y:a.y+dy*t};
   if(!out.length||Math.hypot(point.x-out.at(-1).x,point.y-out.at(-1).y)>1e-6)out.push(point);
  }
 }
 return out;
}

export function mountingHostPoint(frame,position={},horizontal=false) {
 return mountingTransform(frame,{x:position.alongMm??position.xMm??0,y:horizontal?position.acrossMm??position.yMm??0:position.normalMm??position.yMm??0,z:horizontal?position.normalMm??0:position.acrossMm??0});
}

export function mountingGeometryInFrame(geometry,from,to) {
 if(!from?.origin||!to?.origin||!geometry.frame?.origin)return geometry;
 const vector=v=>mountingTransform({...to,origin:{x:0,y:0,z:0}},{
  x:v.x*from.x.x+v.y*from.x.y+v.z*from.x.z,
  y:v.x*from.y.x+v.y*from.y.y+v.z*from.y.z,
  z:v.x*from.z.x+v.y*from.z.y+v.z*from.z.z});
 const point=p=>{const d=vector({x:p.x-from.origin.x,y:p.y-from.origin.y,z:p.z-from.origin.z});return {x:to.origin.x+d.x,y:to.origin.y+d.y,z:to.origin.z+d.z};};
 const frame={origin:point(geometry.frame.origin),x:vector(geometry.frame.x),y:vector(geometry.frame.y),z:vector(geometry.frame.z)};
 const body=mountingBody(frame,geometry.body?.sizeMm);
 return {...geometry,frame,body,pointMm:{x:frame.origin.x,y:frame.origin.y},centerMm:frame.origin.z,bottomMm:body?.bounds.min.z??null,topMm:body?.bounds.max.z??null,
  connectionPoints:geometry.connectionPoints.map(c=>c.reference==="floor"||!c.pointMm?c:{...c,pointMm:point(c.pointMm)})};
}

export function mountingResolveConnections(rows,frame,hostFrame) {
 return (rows||[]).map(c=>{
  let pointMm=null;
  if(mountingConnectionValid(c)){
   const p={x:c.position.xMm,y:c.position.yMm,z:c.position.zMm};
   pointMm=c.reference==="floor"?p:mountingTransform(c.reference==="body"?frame:hostFrame,p);
  }
  return {id:c.id,label:c.label||"",reference:c.reference,pointMm,source:c.source};
 });
}

export function resolveMountingGeometry(context={}) {
  const m=context.mounting,s=context.sizes||{},issues=[...(context.surfaceIssues||[])];
  const explicit=m!=null,valid=!explicit || mountingValid(m);
  const hostValid=!explicit || context.hostValid!==false;
  if (!valid) issues.push({code:"mountingShape"});
  if (!hostValid) issues.push({code:"mountingHost"});
  const orientation=explicit&&valid?m.orientation:context.legacySeat||"flat";
  const upright=orientation==="upright";
  const sizeMm=context.bodySizeMm ? {...context.bodySizeMm} : {x:mountingNumber(s.length),y:mountingNumber(upright?s.depth:s.width),z:mountingNumber(upright?s.width:s.depth)};
  // A signed wall depth describes recess; its physical extent is positive.
  if(sizeMm.y!=null) sizeMm.y=Math.abs(sizeMm.y);
  if(sizeMm.z!=null) sizeMm.z=Math.abs(sizeMm.z);
  let at=context.pointMm?{...context.pointMm}:null;
  const frame=mountingFrame(null,(context.turnDeg||0)+(explicit?(context.hostTurnDeg||0)+(m.turnDeg||0):0),orientation==="surface"?context.surfaceNormal:null);
  const vertical=sizeMm && ["x","y","z"].every(k=>mountingFinite(sizeMm[k])) ?
    Math.abs(frame.x.z)*sizeMm.x+Math.abs(frame.y.z)*sizeMm.y+Math.abs(frame.z.z)*sizeMm.z : null;
  let centerMm=null;
  if(explicit&&valid&&hostValid) {
    const p=m.position||{};
    if (m.host.kind==="free"||m.host.kind==="floor"||m.host.kind==="ceiling") {
      if (mountingFinite(p.xMm)&&mountingFinite(p.yMm)) at={x:p.xMm,y:p.yMm};
    } else if(context.hostFrame?.origin) {
      const xy=mountingHostPoint(context.hostFrame,p,context.hostHorizontal);
      if(xy)at={x:xy.x,y:xy.y};
    } else {at=null;issues.push({code:"mountingHostGeometry"});}
    if(context.resolvedPointMm)at={...context.resolvedPointMm};
    const e=m.elevation;
    const refs={floor:0,finishedCeiling:context.finishedMm,structuralCeiling:context.structuralMm,host:mountingHostPoint(context.hostFrame,p,context.hostHorizontal)?.z};
    const z=mountingNumber(refs[e.reference]);
    if(z!=null) {
      const anchor=z+e.offsetMm;
      if(e.anchor==="center") centerMm=anchor;
      else if(vertical!=null) centerMm=anchor+(e.anchor==="bottom"?vertical/2:e.anchor==="top"?-vertical/2:m.host.kind==="ceiling"?-vertical/2:vertical/2);
    }
  } else if(!explicit) {
    if(mountingFinite(context.legacyBottomMm)&&vertical!=null) centerMm=context.legacyBottomMm+vertical/2;
    else if(mountingFinite(s.heightAboveFloor)) centerMm=s.heightAboveFloor===0&&!upright&&vertical!=null?vertical/2:s.heightAboveFloor;
    else if(mountingFinite(context.finishedMm)&&vertical!=null) centerMm=context.finishedMm-vertical/2;
  }
  frame.origin=at&&[at.x,at.y,centerMm].every(mountingFinite)?{x:at.x,y:at.y,z:centerMm}:null;
  const body=mountingBody(frame,sizeMm);
  const connectionPoints=mountingResolveConnections(context.connections,frame,context.hostFrame);
  for(const c of connectionPoints)if(!c.pointMm)issues.push({code:"mountingConnection",connectionPointId:c.id});
  const bottomMm=centerMm!=null&&vertical!=null?centerMm-vertical/2:null;
  const topMm=centerMm!=null&&vertical!=null?centerMm+vertical/2:null;
  const completeness=body&&valid&&hostValid&&!issues.length?"known":(at||centerMm!=null||Object.values(sizeMm).some(v=>v!=null))?"partial":"unknown";
  return {owner:context.owner||null,orientation,frame,body,pointMm:at,mountSurface:explicit?m.host:null,connectionPoints,bottomMm,centerMm,topMm,completeness,
    provenance:{mode:explicit?"explicit":"legacy",source:explicit?m.source:null,surfaces:context.surfaceProvenance||{},body:context.owner||null},issues};
}
