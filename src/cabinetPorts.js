import {cabDryTwists} from "./twistedPairs.js";
import {strings} from "./strings.js";
import {cabinetCombs} from "./cabinetCombs.js";
import {cabinetPinTemplate,cabinetPinRows,cabinetPorts,cabinetPinChoices} from "./cabinetPins.js";

export {cabinetPinTemplate,cabinetPinRows,cabinetPorts};
export const cabTwistedWire=strings.cabinet.wireTypes[5];

// Return an unassigned end when no matching pin exists. Do not invent a
// central terminal for unknown models or obsolete explicit bindings.
export function cabinetConnections(draft){
  const data=new Map(),assignments=new Map(),uses=new Map();
  for(const item of draft.items){
    const bus=draft.rails.find(r=>r.id===item.railId)?.busMount;
    data.set(item.unitId,{item,ports:cabinetPorts(item,bus),bus});
  }
  // A comb has one physical feed per signal, shared by its logical branches.
  const taps=new Map();
  if(draft.board.design?.wires?.some(w=>w.comb)){
    for(const run of cabinetCombs(draft).runs)if(run.kind){
      const signals=new Map();
      for(const wire of run.wires){
        if(!signals.has(wire.signal))signals.set(wire.signal,{});
        taps.set(wire,signals.get(wire.signal));
      }
    }
  }
  // Reserve named screws before allocating unpinned conductors, regardless
  // of whether the manual lead was added before or after automatic ones.
  const reserved=new Set();
  for(const wire of draft.board.design?.wires||[])for(const end of ["from","to"]){
    const part=data.get(wire[end]);
    if((part?.bus||part?.item.device.code==="phaseBlock")&&wire[end+"Pin"])reserved.add(part.ports.find(p=>p.key===wire[end+"Pin"]));
  }
  for(const wire of draft.board.design?.wires||[]){
    const ends={};
    for(const end of ["from","to"]){
      const entry=data.get(wire[end]);
      if(!entry||wire.signal==="PATH")continue;
      const {item,ports}=entry,explicit=wire[end+"Pin"];
      const tap=end==="from"&&taps.get(wire);
      if(tap?.pin){ends.from=tap.pin;continue;}
      let found=cabinetPinChoices(item,ports,wire,end);
      if(!explicit&&(entry.bus||item.device.code==="phaseBlock"))found=found.filter(p=>!uses.has(p)&&!reserved.has(p));
      const pin=found.sort((a,b)=>(uses.get(a)||0)-(uses.get(b)||0))[0];
      if(pin)uses.set(pin,(uses.get(pin)||0)+1);
      ends[end]=pin||null;
      if(tap)tap.pin=pin;
    }
    assignments.set(wire,ends);
  }
  return {data,assignments,uses};
}

// Bundle only conductors following the same route, on the same faces and
// in the same project cable. Never invent a power pair on a data-only bus.
export function cabinetPairs(draft,connections=cabinetConnections(draft)){
  const groups=new Map();
  const bundles=new Map();
  function bank(id,pin){
    if(!pin)return 0;
    const channel=pin.name.match(/^(?:A|B|GND|V\+)(\d+)$/i);
    if(channel)return Number(channel[1]);
    return connections.data.get(id).ports.filter(p=>p.side===pin.side&&p.name===pin.name&&p.index<=pin.index).length;
  }
  const design=draft.board.design,contacts=new Map();
  for(const w of design?.wires||[]){
    const pairs=cabDryTwists(draft,w);
    if(pairs){
      const pins=connections.assignments.get(w);
      if(w.from&&!pins.from||w.to&&!pins.to)continue;
      const key=JSON.stringify([w.cableId||[w.from,w.to,w.lineId,w.type,w.section],!!w.from,!!w.to,w.edge,w.route||design.route,w.bends]);
      if(!contacts.has(key))contacts.set(key,{pairs,wires:[]});
      contacts.get(key).wires.push(w);
      continue;
    }
    if(!["A","B","DC","+24V","+12V","GND"].includes(w.signal))continue;
    const {from,to}=connections.assignments.get(w);
    if(w.from&&!from||w.to&&!to||(!w.from||!w.to)&&!w.cableId)continue;
    const key=JSON.stringify([w.from,w.to,w.cableId,w.route||design.route,from?.side,to?.side,bank(w.from,from),bank(w.to,to)]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(w);
  }
  for(const {pairs,wires} of contacts.values()){
    const order=pairs.flat().map(p=>p.core);
    if(wires.length<2||new Set(wires.map(w=>w.core)).size!==wires.length||wires.some(w=>!order.includes(w.core)))continue;
    wires.sort((a,b)=>order.indexOf(a.core)-order.indexOf(b.core));
    for(const wire of wires)bundles.set(wire,wires);
  }
  for(const wires of groups.values()){
    const single=signals=>{
      const list=wires.filter(w=>signals.includes(w.signal));
      return list.length===1?list[0]:null;
    };
    const a=single(["A"]),b=single(["B"]),dc=single(["+24V","+12V","DC"]);
    const gnd=single(["GND"]);
    const power=dc&&gnd;
    const group=a&&b?(power?[a,b,dc,gnd]:[a,b]):
      power&&dc.type===cabTwistedWire&&dc.type===gnd.type?[dc,gnd]:[];
    if(!group.length)continue;
    for(const wire of group)bundles.set(wire,group);
  }
  return bundles;
}
