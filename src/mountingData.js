// Typed collections share the project ID/merge engine. No implicit migration.
export const MOUNTING_COLLECTIONS=Object.freeze(["mountingConnections","openingSections","objectVolumes","objectMountSections","curtainRows"]);
export const MOUNTING_ID_OWNERS=Object.freeze([
 {key:"mountingConnections",refs:{markId:"marks",objectId:"schemeObjects"}},
 {key:"openingSections",refs:{openingId:"openings"}},
 {key:"objectVolumes",refs:{objectId:"schemeObjects"}},
 {key:"objectMountSections",refs:{objectId:"schemeObjects"},lists:{freeVolumeIds:"objectVolumes",serviceVolumeIds:"objectVolumes"}},
 {key:"curtainRows",refs:{markId:"marks",objectId:"schemeObjects"}}
]);
export function mountingHasData(p) {
 return MOUNTING_COLLECTIONS.some(k=>p[k]?.length) ||
  ["marks","schemeObjects"].some(k=>(p[k]||[]).some(x=>x.mounting!=null||x.curtainInstallation!=null)) ||
  ["schemes","outlines"].some(k=>(p[k]||[]).some(x=>x.ceiling!=null)) ||
  (p.marks||[]).some(x=>x.device?.sectionId!=null) ||
  (p.routingNodes||[]).some(x=>x.host?.connectionPointId!=null||x.ports?.some(port=>port.connectionPointId!=null));
}
export function mountingMoveRecord(row,move) {
 let r=row;
 const m=row.mounting;
 if(m?.host) {
  const h=m.host,kind={floor:"schemes",ceiling:"schemes",wall:"walls",opening:"openings",objectSection:"schemeObjects"}[h.kind];
  r={...r,mounting:{...m,host:{...h,...(kind?{id:move(kind,h.id)}:{}),
   ...(h.sectionId!=null?{sectionId:move(h.kind==="opening"?"openingSections":"objectMountSections",h.sectionId)}:{}),
   ...(h.outlineId!=null?{outlineId:move("outlines",h.outlineId)}:{})}}};
 }
 const c=row.curtainInstallation;
 if(c)r={...r,curtainInstallation:{...c,
  ...(c.connectionPointId!=null?{connectionPointId:move("mountingConnections",c.connectionPointId)}:{}),
  ...(c.nicheHost!=null?{nicheHost:move("schemeObjects",c.nicheHost)}:{}),
  ...(c.span?.kind==="betweenWalls"?{span:{...c.span,start:{...c.span.start,wallId:move("walls",c.span.start.wallId)},end:{...c.span.end,wallId:move("walls",c.span.end.wallId)}}}:{})}};
 return r;
}

function mountingPublicPick(value,schema) {
 if(value==null)return value;
 if(Array.isArray(schema))return Array.isArray(value)?value.map(v=>mountingPublicPick(v,schema[0])):[];
 if(schema===true)return typeof value==="number"||typeof value==="string"||typeof value==="boolean"?value:null;
 const out={};
 for(const [key,shape] of Object.entries(schema))if(Object.hasOwn(value,key))out[key]=mountingPublicPick(value[key],shape);
 return out;
}
export function mountingPublicProjection(project) {
 const xyz={x:true,y:true,z:true},point={xMm:true,yMm:true,zMm:true},source={source:true};
 const frame={origin:xyz,turnDeg:true},position={...point,alongMm:true,acrossMm:true,normalMm:true};
 const mount={host:{kind:true,id:true,part:true,sectionId:true,outlineId:true,face:true,edge:true},orientation:true,turnDeg:true,position,elevation:{reference:true,anchor:true,offsetMm:true},...source};
 const ceiling={finished:{heightMm:true},structural:{heightMm:true},dropMm:true,parallel:true,...source};
 const end={wallId:true,face:true,setbackMm:true},installation={span:{kind:true,start:end,end},motorSide:true,connectionPointId:true,nicheHost:true};
 const common={id:true,label:true,markId:true,objectId:true,...source};
 const schemas={
  mountingConnections:{...common,reference:true,position:point},
  openingSections:{id:true,openingId:true,label:true,bounds:{u0:true,u1:true,v0:true,v1:true},operation:true,hinge:true,swing:true,order:true,...source},
  objectVolumes:{...common,kind:true,shape:true,frame,sizeMm:xyz,polygonMm:[{x:true,y:true}],zRangeMm:{bottom:true,top:true}},
  objectMountSections:{...common,surface:true,freeVolumeIds:[true],serviceVolumeIds:[true],access:{status:true,location:true}},
  curtainRows:{...common,offsetMm:true,fabricDropMm:true,fabricThicknessMm:true,stackStartMm:true,stackEndMm:true,stackProjectionMm:true}
 };
 const patch={};
 for(const kind of MOUNTING_COLLECTIONS)if(Array.isArray(project[kind]))patch[kind]=project[kind].map(row=>mountingPublicPick(row,schemas[kind]));
 for(const kind of ["marks","schemeObjects","schemes","outlines"])if(Array.isArray(project[kind]))patch[kind]=project[kind].map(row=>({...row,
  ...(row.mounting?{mounting:mountingPublicPick(row.mounting,mount)}:{}),...(row.ceiling?{ceiling:mountingPublicPick(row.ceiling,ceiling)}:{}),
  ...(row.curtainInstallation?{curtainInstallation:mountingPublicPick(row.curtainInstallation,installation)}:{})}));
 return patch;
}
