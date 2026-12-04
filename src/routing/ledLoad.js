import {electricalPositive,electricalNonnegative,electricalRef,electricalValue,electricalSource} from "./loadValues.js";
import {routingCalculationCheck} from "./rules.js";
const LED_CHANNELS = Object.freeze({mono:['mono'],cct:['cw','ww'],rgb:['r','g','b'],rgbw:['r','g','b','w'],rgbcct:['r','g','b','cw','ww']});
export const ledSum = values => values.every(electricalNonnegative) ? values.reduce((a,b)=>a+b,0) : null;
export const ledMax = values => values.length && values.every(electricalNonnegative) ? Math.max(...values) : null;
export function ledContext(ruleSet,checks,refs,rule='led') {
  return detail => {const check=routingCalculationCheck(ruleSet,detail.ruleId||rule,{refs,...detail});checks.push(check);return check;};
}
export function ledSectionLoad(section,ruleSet,checks,assumptions) {
  const ref=electricalRef('routingLedSections',section.id),add=ledContext(ruleSet,checks,[ref]);
  const snapshot=section.profileSnapshot,d=snapshot?.data||{},lengthM=electricalPositive(section.geometry?.lengthMm)?section.geometry.lengthMm/1000:null;
  const names=Object.hasOwn(LED_CHANNELS,d.mode)?LED_CHANNELS[d.mode]:[];const missing=[];
  if(!lengthM)missing.push('geometry.lengthMm');if(!names.length)missing.push('led.mode');
  if(!electricalPositive(d.voltageV))missing.push('led.voltageV');if(!electricalSource(snapshot))missing.push('led.source.document');
  const channels=names.map(label=>{
    const matches=(d.channels||[]).filter(c=>c.label===label),c=matches.length===1?matches[0]:{};
    let perMeter=null;
    if(d.powerBasis==='perChannelPower'&&electricalNonnegative(c.powerPerMeterW))perMeter=c.powerPerMeterW;
    if(d.powerBasis==='perChannelCurrent'&&electricalNonnegative(c.currentPerMeterA)&&electricalPositive(d.voltageV))perMeter=c.currentPerMeterA*d.voltageV;
    if(d.powerBasis==='totalPower'&&electricalNonnegative(d.powerPerMeterW)&&electricalNonnegative(c.powerShare)&&c.powerShare<=1)perMeter=d.powerPerMeterW*c.powerShare;
    if(perMeter===null)missing.push('led.channels.'+label+'.rating');
    const powerW=lengthM!==null&&perMeter!==null?lengthM*perMeter:null;
    return {label,powerW,currentA:powerW!==null&&electricalPositive(d.voltageV)?powerW/d.voltageV:null,dropV:null,dropPercent:null};
  });
  if(d.powerBasis==='totalPower'&&(d.channels||[]).length===names.length&&(d.channels||[]).every(c=>electricalNonnegative(c.powerShare))&&Math.abs((d.channels||[]).reduce((n,c)=>n+c.powerShare,0)-1)>1e-9){missing.push('led.channels.powerShare');add({status:'fail',reason:'ledPowerShares',missing:['led.channels.powerShare']});}
  let modes=[{label:'allChannels',channels:names}],confirmed=d.simultaneityMode==='allChannels'&&electricalSource(snapshot);
  if(d.simultaneityMode==='operatingModes'&&d.operatingModes?.length){
    modes=d.operatingModes.map(m=>({label:m.label,channels:String(m.channels||'').split(',').map(s=>s.trim()).filter(Boolean)}));
    confirmed=electricalSource(snapshot)&&modes.every(m=>m.channels.length&&new Set(m.channels).size===m.channels.length&&m.channels.every(c=>names.includes(c)))&&names.every(c=>modes.some(m=>m.channels.includes(c)));
    if(!confirmed){modes=[{label:'allChannels',channels:names}];missing.push('led.operatingModes');}
  }
  if(!confirmed){missing.push('led.simultaneityMode');assumptions.push({reason:'ledAllChannelsEstimate',refs:[ref]});}
  const currents=modes.map(m=>ledSum(channels.filter(c=>m.channels.includes(c.label)).map(c=>c.currentA)));
  let powerW=ledMax(modes.map(m=>ledSum(channels.filter(c=>m.channels.includes(c.label)).map(c=>c.powerW))));
  if(!names.length)powerW=null;
  if(names.length&&powerW===null&&d.powerBasis==='totalPower'&&electricalNonnegative(d.powerPerMeterW)&&lengthM!==null)powerW=d.powerPerMeterW*lengthM;
  add({status:missing.length?'incomplete':'pass',reason:'ledNominalCurrent',formula:'Pchannel = W/m × actualLength; Ichannel = Pchannel / Unom; Icommon = Σ IactiveChannels',inputs:[electricalValue('lengthM',lengthM,'m'),electricalValue('voltageV',d.voltageV,'V'),electricalValue('powerBasis',d.powerBasis,'category'),electricalValue('simultaneityMode',d.simultaneityMode,'category'),electricalValue('passportSource',snapshot?.source,'document')],value:powerW,unit:'W',missing});
  const out={ref,markRef:electricalRef('marks',section.markId),powerSupplyRef:section.powerSupplyNodeId?electricalRef('routingNodes',section.powerSupplyNodeId):null,controllerRef:section.controllerNodeId?electricalRef('routingNodes',section.controllerNodeId):null,voltageV:d.voltageV??null,mode:d.mode||null,lengthM,powerW,commonCurrentA:names.length?(ledMax(currents)??(powerW!==null&&electricalPositive(d.voltageV)?powerW/d.voltageV:null)):null,channels,feeds:[],model:'nominalCvCurrent',internalVerified:false};
  if(d.commonCurrentPerMeterA!=null){const rating=lengthM!==null&&electricalNonnegative(d.commonCurrentPerMeterA)?lengthM*d.commonCurrentPerMeterA:null;add({reason:'ledCommonRating',status:rating===null||out.commonCurrentA===null?'incomplete':out.commonCurrentA<=rating?'pass':'fail',value:out.commonCurrentA,limit:rating,unit:'A',missing:rating===null?['led.commonCurrentPerMeterA']:[]});}
  return {section,data:d,out,modes,confirmed};
}
