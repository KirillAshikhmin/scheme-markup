import {strings} from "./strings.js";
import {cabinetProduct} from "./cabinetCatalog.js";
import {cabinetCombFeed} from "./cabinetCombs.js";
import {cabinetWireIssue} from "./cabinet.js";
import {cabinetConnections,cabTwistedWire} from "./cabinetPorts.js";

// An ordinal within a row identifies a repeated terminal bank. A1/B1
// and A2/B2 stay separate, as do the two V+ GND A B blocks of WB-MR6.
function cabTerminal(name){
  const n=name.toUpperCase().replace(/^\d+[:.]/,"").replaceAll("−","-");
  const pair=n.match(/^(A|B|V\+|V-|VOUT|VIN|\+|GND|0V|-)(\d*)$/);
  if(pair){
    const kind=pair[1],channel=pair[2];
    const signal=["A","B"].includes(kind)?kind:["GND","V-","0V","-"].includes(kind)?"GND":"DC";
    return {signal,channel};
  }
  if(/^\+?(12|24)V$/.test(n))return {signal:"+"+n.replace("+",""),channel:""};
  return {signal:n};
}
export function cabContact(entry,pin){
  const {item,ports}=entry;
  const {signal:name,channel}=cabTerminal(pin.name);
  const phase=item.device.phase;
  const style=cabinetProduct(item.device.code).style;
  let signal="";
  let mate;
  if(channel!=null){
    const data=name==="A"||name==="B";
    if(data&&style==="contactor")return {signal};
    const row=ports.filter(p=>p.side===pin.side);
    const group=key=>row.filter(p=>{
      const s=cabTerminal(p.name);
      return s.channel===channel&&(s.signal===key||key==="DC"&&s.signal.startsWith("+"));
    });
    const kind=name.startsWith("+")?"DC":name;
    const peers=group(kind),others=group({A:"B",B:"A",GND:"DC",DC:"GND"}[kind]);
    if(peers.length===others.length)mate=others[peers.indexOf(pin)];
    else if(others.length===1)mate=others[0];
    else{
      const near=others.filter(p=>Math.abs(p.index-pin.index)===1);
      if(near.length===1)mate=near[0];
    }
    if(!data||mate||!channel)signal=name;
  }else if(/^L[1-3]?$/.test(name))signal=name==="L"&&/^L[123]$/.test(phase)?phase:name;
  else if(["N","PE","AC","COM","NO","NC"].includes(name))signal=name;
  else if(/^LAN\d*$/.test(name)||name==="RJ45")signal="LAN";
  else if(/^IN\d*$/.test(name))signal="IN";
  else if(name==="IGND")signal="COM";
  else if(/^DA\d+[+-]$/.test(name))signal=name.endsWith("+")?"DA1":"DA2";
  return {signal,mate};
}
function cabLinkSignal(a,b,phases){
  if(!a||!b)return "";
  if(a==="L"&&b==="L")return phases===1?"L1":"";
  if(a===b)return a;
  if(a==="L"&&/^L[123]$/.test(b)||a==="DC"&&/^\+/.test(b))return b;
  if(b==="L"&&/^L[123]$/.test(a)||b==="DC"&&/^\+/.test(a))return a;
  return null;
}

// A plan never mutates the project. Apply both conductors in one history
// entry, or neither when a physical contact cannot be used.
export function cabinetLink(draft,start,end,single=false,connections=cabinetConnections(draft)){
  const {data,assignments,uses}=connections;
  const from=start.unitId,to=end.unitId;
  const a=data.get(from),b=data.get(to);
  const find=(entry,point)=>entry?.ports.find(p=>p.key===point.pin.key);
  const first=find(a,start),last=find(b,end);
  const fail={error:"incompatible"};
  if(!first||!last||from===to)return fail;
  const {design}=draft.board,wires=design.wires;
  const extra=[];
  const prior=(p,q)=>wires.find(w=>{
    const pins=assignments.get(w);
    return pins.from===p&&pins.to===q||pins.from===q&&pins.to===p;
  });
  const left=cabContact(a,first),right=cabContact(b,last);
  const pair=!single&&left.mate&&right.mate;
  const companion=pair&&(prior(first,last)||prior(left.mate,right.mate));
  const input=[[first,last]];
  if(pair)input.push([left.mate,right.mate]);
  for(const [p,q] of input){
    const signal=cabLinkSignal(cabContact(a,p).signal,cabContact(b,q).signal,design.phases);
    if(signal===null||[p,q].every(t=>/^VOUT$/i.test(t.name)))return fail;
    if(prior(p,q))continue;
    const wire={from,to,fromPin:p.key,toPin:q.key,start:p.name,end:q.name,signal,auto:false};
    if([a,b].some((e,i)=>(e.bus||e.item.device.code==="phaseBlock")&&uses.has(i?q:p)))return fail;
    const mount=strings.cabinet.wireTypes[0];
    if(!signal){
      if([left,right].some(c=>/^(L[123]?|PE|N)$/.test(c.signal)))wire.type=mount;
      return {manual:wire};
    }
    if(companion&&!companion.cableId){
      if(companion.route)wire.route=companion.route;
      if(companion.from===to)Object.assign(wire,{from:to,to:from,fromPin:q.key,toPin:p.key,start:q.name,end:p.name});
    }
    const bus=entry=>entry.ports.some(t=>/^B\d*$/.test(t.name));
    const twisted=signal==="A"||signal==="B"||pair&&bus(a)&&bus(b);
    wire.type=signal==="LAN"?strings.cabinet.patchCord:twisted?cabTwistedWire:mount;
    wire.sectionNote=strings.cabinet.linkCheck;
    if(/^L[1-3]$|^N$/.test(signal)&&cabinetCombFeed(draft,wire)===-2)return {error:"combConflict"};
    const error=cabinetWireIssue(draft,wire);
    if(error)return {error};
    extra.push(wire);
  }
  return extra.length?{extra}:{error:"duplicated"};
}
