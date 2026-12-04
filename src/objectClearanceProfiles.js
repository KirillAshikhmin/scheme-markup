// Semantic certainty is separate from decorative object meshes.
export function objectClearanceProfile(catalogKey,geometry,explicitVolumes=[]) {
 const solids=explicitVolumes.filter(v=>v.kind==="solid");
 const hasBody=solids.length>0;
 const knownParts=hasBody?solids.every(v=>v.body):catalogKey!=="deskSet"&&!!geometry.body;
 return {completeness:knownParts&&explicitVolumes.every(v=>v.body)?"known":knownParts?"partial":"unknown",
  solids:hasBody?solids.filter(v=>v.body).map(v=>v.body):knownParts?[geometry.body]:[],
  free:explicitVolumes.filter(v=>v.kind==="free"&&v.body).map(v=>v.body),
  service:explicitVolumes.filter(v=>v.kind==="service"&&v.body).map(v=>v.body),
  airflow:explicitVolumes.filter(v=>v.kind==="airflow"&&v.body).map(v=>v.body),
  ...(!knownParts?{reason:"partsUnknown"}:{})};
}
