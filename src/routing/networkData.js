// Pure contracts shared by patch validation, geometry, planner and checks.
export const ROUTING_NETWORK_SYSTEMS = Object.freeze(["power","signal","dali","modbusRtu","ledDc","ethernet"]);
export const ROUTING_NETWORK_STATUSES = Object.freeze(["draft","owner","proposed","selected","verified"]);
export const ROUTING_INSTALLATION_METHODS = Object.freeze(["wall","ceiling","floor","conduit","tray","shaft","soil"]);
export const ROUTING_SCREEN_TYPES = Object.freeze(["none","partition","conduit","shield"]);
export const ROUTING_ENTRY_RULES = Object.freeze(["allowed","forbidden","unknown"]);
const networkNonblank = value => typeof value === "string" && !!value.trim();
const networkNumber = value => value == null || Number.isFinite(value) && value >= 0;
const networkChoice = (value,choices) => value == null || choices.includes(value);
const networkObject = value => !!value && typeof value === "object" && !Array.isArray(value);
const networkProvenanceValid = value => networkChoice(value.status,ROUTING_NETWORK_STATUSES) && (value.sourceHidden==null||typeof value.sourceHidden==="boolean") && (value.source == null || typeof value.source === "string") && (value.status !== "verified" || networkNonblank(value.source) || value.sourceHidden===true);
/** Экран действует, только когда объявлены тип, область действия, источник и
 * статус. Одно слово «экран» предел не ослабляет. */
function networkScreenValid(screen) {
  if(screen == null)return true;
  if(!networkObject(screen)||!ROUTING_SCREEN_TYPES.includes(screen.type)||
    !networkChoice(screen.scope,["pair","segment"])||!networkNumber(screen.distanceMm)||
    screen.note!=null&&typeof screen.note!=="string")return false;
  if(screen.type==="none")return screen.status==null||ROUTING_NETWORK_STATUSES.includes(screen.status);
  return networkProvenanceValid(screen)&&screen.scope!=null&&(screen.status!=="verified"||networkNonblank(screen.source));
}
/** Зона прокладки линии: наружная или внутренняя зона щита/прибора. Для
 * внутренней зоны принадлежность, границы и условия задаются явно; одной
 * привязки концов кабеля к устройству недостаточно. */
export function routingZoneValid(zone) {
  if(zone==null)return true;
  if(!networkObject(zone)||!["external","internal"].includes(zone.kind))return false;
  if(zone.kind==="external")return zone.boardUnitId==null&&zone.boundaries==null&&zone.conditions==null;
  return ["boardUnitId","boundaries","conditions"].every(key=>zone[key]==null||typeof zone[key]==="string");
}
export function routingNetworkSettingsValid(settings) {
  if(settings?.contactModelVersion!=null&&settings.contactModelVersion!==1)return false;
  if(!routingZoneValid(settings?.zone))return false;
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
    if(!networkChoice(rule.method,ROUTING_INSTALLATION_METHODS)||!networkChoice(rule.entry,ROUTING_ENTRY_RULES)||!networkScreenValid(rule.screen))return false;
    const key=[...rule.systems].sort().join("/");if(seen.has(key))return false;seen.add(key);return true;
  });
}
function networkPairRule(project,a,b,context={}) {
  const key=[a,b].sort().join("/");
  const matches=(Array.isArray(project.routingSettings?.separationRules)?project.routingSettings.separationRules:[]).filter(rule=>Array.isArray(rule.systems)&&[...rule.systems].sort().join("/")===key);
  if(matches.length>1)return {systems:[a,b],distanceMm:null,sharedPath:"unknown",sharedCable:"unknown",origin:"conflict"};
  if(matches.length) {
    const rule=matches[0], method=rule.method??null;
    const methods=Array.isArray(context.methods)?context.methods.filter(Boolean):[];
    // Правило, привязанное к способу прокладки, не применяется вслепую. Если
    // способ участка не совпадает или неизвестен, нужна проверка контекста.
    const contextMissing=method!=null&&(methods.length===0||!methods.every(item=>item===method));
    return {...rule,systems:[a,b],origin:contextMissing?"context":"explicit",
      ...(contextMissing?{requiredMethod:method,sharedPath:"unknown",sharedCable:"unknown",distanceMm:null}:{distanceMm:Number.isFinite(rule.distanceMm)&&rule.distanceMm>=0?rule.distanceMm:null})};
  }
  if(a===b)return {systems:[a,b],distanceMm:0,sharedPath:"allowed",sharedCable:"allowed",origin:"same"};
  const distance=project.routingSettings?.systemDistanceMm;
  return {systems:[a,b],distanceMm:Number.isFinite(distance)&&distance>=0?distance:null,sharedPath:distance===0?"allowed":Number.isFinite(distance)&&distance>0?"forbidden":"unknown",sharedCable:"unknown",origin:"legacy"};
}
export function routingSeparationBetween(project,first,second,context={}) {
  const keys=new Set(),pairs=[];
  for(const a of first)for(const b of second) {const key=[a,b].sort().join("/");if(keys.has(key))continue;keys.add(key);pairs.push(networkPairRule(project,a,b,context));}
  const screens=pairs.filter(pair=>pair.screen&&pair.screen.type&&pair.screen.type!=="none");
  const applied=screens.filter(pair=>pair.screen.status==="verified"&&networkNonblank(pair.screen.source)&&pair.screen.scope);
  const screenUnconfirmed=screens.some(pair=>!applied.includes(pair));
  for(const pair of applied)if(Number.isFinite(pair.screen.distanceMm))pair.distanceMm=pair.distanceMm==null?pair.screen.distanceMm:Math.min(pair.distanceMm,pair.screen.distanceMm);
  const choice=field=>pairs.some(p=>p[field]==="forbidden")?"forbidden":pairs.some(p=>p[field]!=="allowed")?"unknown":"allowed";
  return {pairs,distanceMm:pairs.some(p=>p.distanceMm===null)?null:Math.max(0,...pairs.map(p=>p.distanceMm)),sharedPath:choice("sharedPath"),sharedCable:choice("sharedCable"),contextMissing:pairs.some(p=>p.origin==="context"),screenUnconfirmed,screens};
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
