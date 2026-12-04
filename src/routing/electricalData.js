import { routingIssue } from "./model.js";

// Данные электропроекта не читают состояние симуляции и не создают проводку.
export const ELECTRICAL_PROTOCOLS = Object.freeze(["power","signal","dali","modbusRtu","knx","ethernet","other"]);
export const ELECTRICAL_LOAD_FIELDS = Object.freeze(["inputKind","network","powerW","currentA","voltageV","cosPhi","efficiency","simultaneity","phase","balanced","thirdHarmonicPercent","inrushA","inrushMs","leakageMa","requiredRcdType","voltageDropPercent"]);
const ELECTRICAL_NUMBERS = new Set(["powerW","designPowerW","controlledPowerW","currentA","voltageV","cosPhi","efficiency","simultaneity"]);
const electricalMarkFields = new Set([...ELECTRICAL_NUMBERS,"inputKind","network","connection","ip","protocols","source","sourceUrl","status","balanced","nature","role","purpose","currentKind","powerBasis","modelName","modelEquipmentId","modelStatus","controlledLoadState","controlledMarkIds"]);
export const electricalText = value => typeof value === "string" && !!value.trim();
export const projectElectricalRef = (collection,id) => ({collection,id});
export function electricalIssue(code, refs=[], field="", severity="incomplete") {
  return {...routingIssue(code,field,refs),key:"electricalProject:"+code+":"+refs.map(r=>r.collection+"."+r.id).join(":")+":"+field,severity,messageKey:"electricalProject.problems."+code};
}
export function electricalMarkData(input,project=null,markId=null) {
  const fail = field => ({value:null,problems:[electricalIssue("invalidData",[],field,"error")]});
  if(!input || typeof input !== "object" || Array.isArray(input)) return fail("electrical");
  const value={};
  for(const [key,item] of Object.entries(input)) {
    if(!electricalMarkFields.has(key)) return fail(key);
    if(item === null || item === undefined || item === "") continue;
    if(ELECTRICAL_NUMBERS.has(key)) {
      if(!Number.isFinite(item) || item < 0 || ["voltageV","cosPhi","efficiency"].includes(key)&&item===0 || ["cosPhi","efficiency","simultaneity"].includes(key)&&item>1) return fail(key);
      value[key]=item;
    } else if(key==="controlledMarkIds") {
      if(!Array.isArray(item)||new Set(item).size!==item.length||item.some(id=>typeof id!=="string"||!/^[1-9][0-9]*$/.test(id)||id===markId||project&&!project.marks.some(mark=>mark.id===id&&mark.kind!=="comment")))return fail(key);
      if(item.length)value[key]=[...item];
    } else if(key==="balanced") {
      if(typeof item!=="boolean")return fail(key);
      value[key]=item;
    } else if(key==="protocols") {
      if(!Array.isArray(item)||item.some(p=>!ELECTRICAL_PROTOCOLS.includes(p))) return fail(key);
      if(item.length)value[key]=[...new Set(item)];
    } else {
      if(typeof item!=="string") return fail(key);
      const s=item.trim();if(!s)continue;
      if(["status","modelStatus"].includes(key)&&!["draft","owner","proposed","selected","verified"].includes(s) || key==="inputKind"&&!["activeInput","activeOutput","current"].includes(s) || key==="network"&&!["singlePhaseAC","balancedThreePhaseAC","dc"].includes(s)) return fail(key);
      if(key==="ip"&&!/^IP[0-6X][0-9X]$/i.test(s)) return fail(key);
      const choices={nature:["physical","virtual"],role:["source","consumer","control","junction"],currentKind:["ac","dc"],powerBasis:["passport","design"],controlledLoadState:["none","unknown","linked"]};
      if(choices[key]&&!choices[key].includes(s))return fail(key);
      if(key==="modelEquipmentId"&&(!/^[1-9][0-9]*$/.test(s)||project&&!project.equipment?.some(item=>item.id===s)))return fail(key);
      if(key==="sourceUrl"){try{const url=new globalThis.URL(s);if(!["http:","https:"].includes(url.protocol)||!url.hostname)return fail(key);}catch{return fail(key);}}

      value[key]=key==="ip"?s.toUpperCase():s;
    }
  }
  if(value.status==="verified"&&!value.source&&!value.sourceUrl) return fail("source");
  return {value:Object.keys(value).length?value:null,problems:[]};
}
