// Pure contracts shared by patch validation, geometry, planner and checks.
export const ROUTING_NETWORK_SYSTEMS = Object.freeze(["power","signal","dali","modbusRtu","ledDc","ethernet"]);
export const ROUTING_NETWORK_STATUSES = Object.freeze(["draft","owner","proposed","selected","verified"]);
const networkNonblank = value => typeof value === "string" && !!value.trim();
const networkNumber = value => value == null || Number.isFinite(value) && value >= 0;
const networkChoice = (value,choices) => value == null || choices.includes(value);
const networkObject = value => !!value && typeof value === "object" && !Array.isArray(value);
const networkProvenanceValid = value => networkChoice(value.status,ROUTING_NETWORK_STATUSES) && (value.sourceHidden==null||typeof value.sourceHidden==="boolean") && (value.source == null || typeof value.source === "string") && (value.status !== "verified" || networkNonblank(value.source) || value.sourceHidden===true);
export function routingNetworkSettingsValid(settings) {
  if(settings?.contactModelVersion!=null&&settings.contactModelVersion!==1)return false;
  if(settings?.ethernet != null) {
    const d=settings.ethernet;
    if(!networkObject(d) || !networkProvenanceValid(d) ||
      !networkChoice(d.medium,["baseT","singlePair","other","unknown"]) || !networkChoice(d.linkMode,["pointToPoint","multidrop","unknown"]) ||
      !networkChoice(d.shield,["none","shielded","unknown"]) || !networkChoice(d.poe,["none","present","unknown"]) ||
      !networkNumber(d.maxChannelLengthMm) || d.maxChannelLengthMm===0 || !networkNumber(d.speedMbps) || d.speedMbps===0 ||
      d.pairs!=null&&(!Number.isInteger(d.pairs)||d.pairs<1) || d.category!=null&&typeof d.category!=="string") return false;
  }
  if(settings?.contact != null) {
    const d=settings.contact;
    if(!networkObject(d)||!networkProvenanceValid(d)||!networkChoice(d.type,["dry","unknown"])||!networkChoice(d.currentKind,["ac","dc","unknown"]) ||
      !["voltageV","maxCurrentA","maxLengthMm"].every(k=>networkNumber(d[k])) || ["voltageV","maxCurrentA","maxLengthMm"].some(k=>d[k]===0))return false;
  }
  return true;
}
export function routingSeparationRulesValid(rules) {
  if(rules == null)return true;
  if(!Array.isArray(rules))return false;
  const seen=new Set();
  return rules.every(rule=>{
    if(!networkObject(rule)||!Array.isArray(rule.systems)||rule.systems.length!==2||rule.systems.some(s=>!ROUTING_NETWORK_SYSTEMS.includes(s))||
      !networkNumber(rule.distanceMm)||!["allowed","forbidden","unknown"].includes(rule.sharedPath)||!["allowed","forbidden","unknown"].includes(rule.sharedCable)||!networkProvenanceValid(rule))return false;
    const key=[...rule.systems].sort().join("/");if(seen.has(key))return false;seen.add(key);return true;
  });
}
function networkPairRule(project,a,b) {
  const key=[a,b].sort().join("/");
  const matches=(Array.isArray(project.routingSettings?.separationRules)?project.routingSettings.separationRules:[]).filter(rule=>Array.isArray(rule.systems)&&[...rule.systems].sort().join("/")===key);
  if(matches.length>1)return {systems:[a,b],distanceMm:null,sharedPath:"unknown",sharedCable:"unknown",origin:"conflict"};
  if(matches.length) {const rule=matches[0];return {...rule,systems:[a,b],distanceMm:Number.isFinite(rule.distanceMm)&&rule.distanceMm>=0?rule.distanceMm:null,origin:"explicit"};}
  if(a===b)return {systems:[a,b],distanceMm:0,sharedPath:"allowed",sharedCable:"allowed",origin:"same"};
  const distance=project.routingSettings?.systemDistanceMm;
  return {systems:[a,b],distanceMm:Number.isFinite(distance)&&distance>=0?distance:null,sharedPath:distance===0?"allowed":Number.isFinite(distance)&&distance>0?"forbidden":"unknown",sharedCable:"unknown",origin:"legacy"};
}
export function routingSeparationBetween(project,first,second) {
  const keys=new Set(),pairs=[];
  for(const a of first)for(const b of second) {const key=[a,b].sort().join("/");if(keys.has(key))continue;keys.add(key);pairs.push(networkPairRule(project,a,b));}
  const choice=field=>pairs.some(p=>p[field]==="forbidden")?"forbidden":pairs.some(p=>p[field]!=="allowed")?"unknown":"allowed";
  return {pairs,distanceMm:pairs.some(p=>p.distanceMm===null)?null:Math.max(0,...pairs.map(p=>p.distanceMm)),sharedPath:choice("sharedPath"),sharedCable:choice("sharedCable")};
}
export function routingSharedSpan(first,second,tolerance=.001) {
  for(let i=1;i<first.length;i++)for(let j=1;j<second.length;j++) {
    const a=first[i-1],b=first[i],c=second[j-1],d=second[j];
    const v=[b.x-a.x,b.y-a.y,(b.z||0)-(a.z||0)],length=Math.hypot(...v);if(length<=tolerance)continue;
    const project=p=>{const w=[p.x-a.x,p.y-a.y,(p.z||0)-(a.z||0)],along=w.reduce((s,n,k)=>s+n*v[k],0)/length;return {along,distance:Math.hypot(...w.map((n,k)=>n-v[k]*along/length))};};
    const pc=project(c);const pd=project(d);
    if(pc.distance<=tolerance&&pd.distance<=tolerance&&Math.min(length,Math.max(pc.along,pd.along))-Math.max(0,Math.min(pc.along,pd.along))>tolerance)return true;
  }
  return false;
}
