import {cabinetCableTwists} from "./twistedPairs.js";
import {strings} from "./strings.js";
import {cabinetProduct,cabinetParse} from "./cabinetCatalog.js";
import {cabinetAdd,cabinetArrange,cabinetWireIssue,cabinetAddRow} from "./cabinet.js";

import {cabinetConnections,cabinetPorts} from "./cabinetPorts.js";
import {cabinetAutoComb} from "./cabinetCombs.js";

const cabWireWords=strings.cabinet;
export const cabinetSignals=["L1","L2","L3","N","PE","+24V","+12V","GND","A","B","COM","IN","NO","NC","DA1","DA2","LAN","0–10 V","CT","KNX","CAN","1-Wire","PWM","DC","PATH"];
export function cabinetCableData(project,wire){
  const cable=project.routingCables?.find(c=>c.id===wire.cableId);
  const line=project.routingLines?.find(l=>l.id===wire.lineId);
  const profile=cable?.profileSnapshot||project.routingProfiles?.find(p=>p.id===cable?.profileId);
  const cores=profile?.data?.cores||[];
  const core=cores.find(c=>c.label===wire.core);
  const section=wire.section||core?.sectionMm2||[...new Set(cores.map(c=>c.sectionMm2).filter(Boolean))].join(" / ");
  const type=wire.type||profile?.label||profile?.data?.execution||"";
  const nodes=[cable?.from,cable?.to].map(end=>end&&project.routingNodes?.find(n=>n.id===end.nodeId));
  return {cable,line,type,section,cores,nodes};
}
// A branch can have a more specific name than the common protective group.
// Keep bare identifiers (e.g. DALI-2) and add the destination where useful.
export function cabinetCableCaption(project,wire){
  const {cable,line}=cabinetCableData(project,wire);
  const end=(wire.from?wire.end:wire.start)||"";
  const clean=s=>String(s||"").replace(/^[КK][-\s]?\d+\s*(?:[·:–—-]\s*|$)/i,"")
    .replace(/^(?:QF|QD|QFD|АВДТ|DI)[- ]?\d+\s*[·:–—-]\s*/i,"").trim();
  if(!wire.cableId&&!wire.lineId)return end||wire.label||wire.signal;
  const title=clean(cable?.label)||clean(line?.label)||clean(wire.label);
  const point=end.split(" · ")[0];
  if(!title)return end||wire.signal;
  if(!wire.from&&point&&point!==title)return point+" → "+title;
  if(point&&/^(?:DALI|RS-?485|LAN)\b/i.test(title)&&!title.includes(point))return title.split(" · ")[0]+" · "+point;
  return title;
}
// Relative stroke for a conductor, not the outside diameter of the cable.
export function cabinetWireWidth(section){
  const area=Number(String(section??"").trim().replace(",",".").replace(/\s*(мм|mm)[²2]$/i,""));
  return Number.isFinite(area)&&area>0?Math.max(1.7,Math.min(10,.65+2.55*Math.sqrt(area))):3.6;
}
function cabinetStyle(item){
  return cabinetProduct(item?.device.code).style;
}
function cabinetPhases(design){
  return ["L1","L2","L3"].slice(0,design.phases);
}
function cabSpdSignals(item){
  return cabinetProduct(item.device.code).multi?["L1","L2","L3","N","PE"]:["L1","N","PE"];
}
export function cabinetSpdStatus(draft,item){
  if(cabinetStyle(item)!=="spd")return "";
  const wires=draft.board.design?.wires.filter(w=>[w.from,w.to].includes(item.unitId))||[];
  if(!wires.length)return item.device.spdAuto?"spdMissing":"spdReserve";
  return cabSpdSignals(item).every(s=>wires.some(w=>w.signal===s))?"":"spdPartial";
}
// The standard template is a parallel branch. Never guess a breaker,
// bridge N to PE, or overwrite a manually drawn branch.
export function cabinetConnectSpd(draft,item){
  const {items,board:{design}}=draft;
  const inputs=cabSpdSignals(item);
  if(!item.device.spdAuto||cabinetStyle(item)!=="spd"||design.kind!=="power"||design.phases!==inputs.length-2)return;
  const mains=items.filter(i=>["main","main3"].includes(i.device.code));
  const earth=items.filter(i=>["earth","busbar"].includes(cabinetStyle(i))&&
    design.wires.some(w=>!w.from&&w.to===i.unitId&&w.signal==="PE"));
  if(mains.length!==1||earth.length!==1||!!cabinetProduct(mains[0].device.code).multi!==(design.phases===3))return;
  const old=design.wires.filter(w=>[w.from,w.to].includes(item.unitId));
  const add=[];
  for(const signal of inputs){
    const from=(signal==="PE"?earth[0]:mains[0]).unitId;
    const existing=old.filter(w=>w.signal===signal);
    if(existing.length){
      if(existing.length!==1||existing[0].from!==from||existing[0].to!==item.unitId)return;
      continue;
    }
    const wire={from,to:item.unitId,signal,start:signal,end:signal,auto:true};
    if(cabinetWireIssue(draft,wire))return;
    add.push(wire);
  }
  if(!add.length)return;
  const wires=[...design.wires,...add];
  const {assignments,uses}=cabinetConnections({...draft,board:{design:{wires}}});
  for(const w of [...old,...add]){
    const {from,to}=assignments.get(w);
    if(!from||!to||!from.side||uses.get(to)!==1||w.signal==="PE"&&uses.get(from)!==1)return;
  }
  design.wires=wires;
}
function cabinetSupply(draft,link){
  const {items,board:{design}}=draft;
  const first=style=>items.find(item=>cabinetStyle(item)===style);
  const main=first("main"),monitor=first("monitor"),bars=first("busbar");
  const neutral=first("neutral")||bars,earth=first("earth")||bars;
  const phases=cabinetPhases(design);
  const inputs=[...phases,"N"];
  const supply=bars||first("cross")||(design.phases===1&&first("phaseBlock"));
  const feeder={};
  if(main){
    for(const signal of inputs){
      const start=cabWireWords.incoming+" "+signal;
      link(null,main,signal,{start,type:design.inletType||"",section:design.inletSection||""});
      let current=main;
      if(monitor&&design.phases===1){
        link(main,monitor,signal);
        if(signal!=="N"||/^Welrok LN-/.test(monitor.device.code))current=monitor;
      }
      const target=signal==="N"?neutral:supply;
      if(target)link(current,target,signal);
      feeder[signal]=target||current;
    }
  }else{
    for(const signal of inputs)feeder[signal]=signal==="N"?neutral:supply;
  }
  if(earth)link(null,earth,"PE",{start:cabWireWords.incoming+" PE",type:design.inletType||"",section:design.inletSection||""});
  const groupRcd=new Map();
  const rcds=items.filter(i=>cabinetStyle(i)==="rcd");
  for(const item of rcds){
    const group=item.device.group||"";
    groupRcd.set(group,groupRcd.has(group)?null:item);
  }
  if(monitor&&design.phases>1&&cabinetProduct(monitor.device.code).multi){
    for(const signal of inputs)link(feeder[signal],monitor,signal);
  }
  for(const item of items){
    const style=cabinetStyle(item);
    const {phase,group}=item.device;
    const source=groupRcd.get(group||"");
    const needsRcd=style==="breaker"&&source&&(source.device.phase==="3L"||source.device.phase===phase);
    const lines=phase==="3L"?phases:[phase||"L1"];
    if(["breaker","rcbo","rcd","psu","contactor","meter"].includes(style)){
      for(const signal of lines)link(needsRcd?source:feeder[signal],item,signal);
      if(style!=="breaker")link(feeder.N,item,"N");
    }
    if(["breaker","rcbo"].includes(style)&&!item.device.lineId){
      const end=item.device.tag+" · "+(group||cabWireWords.output);
      for(const signal of lines)link(item,null,signal,{end});
      link(style==="rcbo"?item:needsRcd?source:feeder.N,null,"N",{end});
      link(earth,null,"PE",{end});
    }
    if(style==="master"&&first("contactor"))link(feeder[lines[0]],item,lines[0],{end:"COM",label:cabWireWords.control});
    if(style==="contactor"&&first("master")){
      link(first("master"),item,"NO",{start:"NO",end:"A1",label:cabWireWords.control});
    }
    if(item.device.code==="WB-MAP6S"){
      link(feeder[lines[0]],item,lines[0]);
      link(feeder.N,item,"N");
      link(earth,item,"PE");
    }
    if(style==="ct"&&items.find(i=>i.device.code.startsWith("WB-MAP"))){
      const meter=items.find(i=>i.device.code.startsWith("WB-MAP"));
      for(const pin of ["S1","S2"])link(item,meter,"CT",{start:pin,end:"CT1 "+pin});
    }
  }
}
function cabinetAutomation(draft,link){
  const {items}=draft;
  const first=style=>items.find(i=>cabinetStyle(i)===style);
  const hub=first("hub"),psu=first("psu");
  const lan=first("lan");
  const router=first("router");
  if(lan&&router)link(router,lan,"LAN",{start:"LAN",end:"RJ45"});
  if(lan&&hub)link(lan,hub,"LAN",{start:"RJ45",end:"LAN"});
  const modules=items.filter(item=>cabinetProduct(item.device.code).rtu);
  const busEnds=new Map();
  if(hub){
    for(const item of modules){
      const bus=item.device.bus||"1",previous=busEnds.get(bus)||hub;
      for(const signal of ["A","B"])link(previous,item,signal,{start:previous===hub?signal+bus:signal,end:signal,label:"Modbus RTU · RS-485 / "+bus});
      busEnds.set(bus,item);
    }
  }
  if(psu){
    const branch=new Map();
    for(const item of [hub,...modules].filter(Boolean)){
      const bus=item.device.bus||"1";
      const inChain=item!==hub&&draft.board.design.busSupply&&cabinetProduct(item.device.code).rtu;
      const source=inChain&&branch.get(bus)||psu;
      for(const signal of ["DC","GND"])link(source,item,signal,{start:signal==="DC"?"V+":signal,end:signal==="DC"?"V+":signal,
        ...(source!==psu?{label:"Modbus RTU · RS-485 / "+bus}:{})});
      if(inChain)branch.set(bus,item);
    }
  }
  for(const item of items.filter(i=>i.device.code==="contact")){
    const pos=items.filter(i=>i.device.code==="contact").indexOf(item);
    const input=items.filter(i=>i.device.code==="WB-MCM8")[Math.floor(pos/8)];
    if(input)for(const signal of ["IN","COM"])link(item,input,signal,{end:signal==="IN"?"IN"+(pos%8+1):signal});
  }
  return busEnds;
}
// Lines can mix active branches and reserves. Keep active branches and
// lines awaiting their first cable, even if a sibling path is reserved.
export function cabinetProjectLines(project,exclude=c=>c.status==="reserve",keep=[]){
  const skipped=new Set(),used=new Set(keep);
  for(const cable of project.routingCables||[]){
    const ids=exclude(cable)?skipped:used;
    for(const role of cable.roles||[])ids.add(role.lineId);
  }
  return (project.routingLines||[]).filter(l=>!skipped.has(l.id)||used.has(l.id));
}
// Read the actual cores at a cabinet boundary, not just the first cable of
// the line. The same cable can have multiple roles and either orientation.
function cabinetProjectWires(project,draft,link,busEnds){
  const {items,board}=draft;
  const at=id=>id&&items.find(i=>i.unitId===id);
  const first=style=>items.find(i=>cabinetStyle(i)===style);
  const bars=first("busbar"),earth=first("earth")||bars;
  const nodes=new Map((project.routingNodes||[]).map(n=>[n.id,n]));
  const lines=new Map((project.routingLines||[]).map(l=>[l.id,l]));
  const enclosure=board.enclosureUnitId;
  const through=i=>["terminal","passNP","split3"].includes(i.device.code);
  const assigned=new Map(items.filter(i=>i.device.lineId&&!through(i)).map(i=>[i.device.lineId,i]));
  const terminals=new Map();
  for(const item of items.filter(through)){
    for(const id of [item.device.lineId,...(item.device.extraLineIds||[])])if(id)terminals.set(id,item);
  }
  for(const cable of project.routingCables||[]){
    if(cable.status==="reserve")continue;
    const ends=[cable.from,cable.to].map(e=>nodes.get(e?.nodeId));
    for(const role of cable.roles||[]){
      const line=lines.get(role.lineId);
      if(!line)continue;
      const terminal=terminals.get(line.id);
      const owner=at(line.settings?.protectionUnitId)||assigned.get(line.id);
      // Each role of a shared dry-contact cable has its own source port.
      // Resolve that port through the actual input functions. A common
      // physical exit is not necessarily a single controller.
      const dry=line.system==="signal"&&line.settings?.contact?.type==="dry";
      const contacts=[cable.from,cable.to].map((e,k)=>{
        const port=dry&&role.coreMap?.[0]?.[k?"to":"from"];
        return port?.portId?port:e;
      });
      const ref=ends.map((n,k)=>{
        if(!n||n.data?.equipmentUnitId||!dry||
          n?.id!==line.source?.nodeId||contacts[k]?.portId!==line.source?.portId)return n?.data?.equipmentUnitId;
        const ids=new Set((project.equipmentFunctions||[]).filter(f=>f.kind==="input"&&f.endpoints.some(e=>
          e.nodeId===n.id&&e.portId===contacts[k].portId)).map(f=>f.unitId));
        if(ids.size===1)return [...ids][0];
      });
      const inside=ends.map((n,k)=>Boolean(at(ref[k])||enclosure&&ref[k]===enclosure||(owner||terminal&&line.system!=="power")&&n?.id===line.source?.nodeId));
      if(!inside.some(Boolean))continue;
      const k=inside[0]?0:1;
      const node=ends[k],other=ends[1-k];
      const direct=at(ref[k]),next=inside[1-k]?at(ref[1-k]):null;
      const low=board.design.kind==="low";
      const rtu=line.system==="modbusRtu";
      const network=line.system==="ethernet";
      const functions=(project.equipmentFunctions||[]).filter(f=>f.unitId===direct?.unitId&&f.endpoints.some(e=>e.nodeId===node?.id&&e.portId===contacts[k].portId));
      // Only a recorded terminal group joins a common feeder to the relay.
      // Never infer that contact inputs share a supply just from the bus or line.
      const split=terminal?.device.code==="split3"&&low&&direct&&line.system==="power"&&node?.kind==="junction";
      const groups=split?(project.routingTerminals||[]).filter(t=>t.nodeId===node.id):[];
      const feeds=split?(project.routingCables||[]).filter(c=>c.to?.nodeId===node.id&&c.status==="connected"&&
        c.roles?.some(r=>r.lineId===line.id)):[];
      const inlet=feeds.length===1?feeds[0].to.portId:null;
      const cores=network?[{function:"LAN"}]:role.coreMap?.length?role.coreMap:[{function:"PATH"}];
      for(const core of cores){
        let signal=core.function||"PATH";
        if(signal==="L")signal=owner?.device.phase==="3L"?"L1":owner?.device.phase||"L1";
        let from=direct||owner,to=next||null;
        let start=signal;
        const end=dry&&cable.roles.length>1&&other?.label?other.label+" · "+line.label:other?.label||line.label;
        const label=line.label;
        const pin=(side,part)=>{
          const onNode=ends[side];
          const endpoint=contacts[side];
          const name=(side?core.to:core.from)?.signal||signal;
          if(!part||["N","PE","COM"].includes(name))return name;
          const matches=(project.equipmentFunctions||[]).filter(f=>f.unitId===part.unitId&&f.endpoints.some(e=>
            e.nodeId===onNode?.id&&e.portId===endpoint.portId&&(!e.signal||e.signal===name)));
          return matches.length?matches.map(f=>f.channelKey||name).join(" / ")+(line.system==="dali"?" "+name:""):name;
        };
        let target=to?pin(1-k,to):end;
        if(line.system==="power"){
          if(split&&(k===1||signal==="N"||signal==="PE")){
            const contact=k?core.to:core.from;
            const phase=/^L[123]$/.test(signal);
            const group=groups.find(t=>t.contacts.some(c=>c.portId===contact?.portId&&c.signal===contact.signal)&&
              t.contacts.some(c=>c.portId===inlet&&c.signal===(phase?"L":signal)));
            if(!group||group.contacts.length>4)continue;
            const branches=group.contacts.filter(c=>c.portId!==inlet)
              .sort((a,b)=>node.ports.findIndex(p=>p.id===a.portId)-node.ports.findIndex(p=>p.id===b.portId));
            const data={lineId:line.id,cableId:cable.id,core:core.core||"",label};
            if(k===1&&contact.portId===inlet&&(phase||signal==="N"||signal==="PE")){
              link(null,terminal,signal,{...data,start:end,end:phase?"L":signal});
              if(phase)for(const [i,c] of branches.entries()){
                const inputs=(project.equipmentFunctions||[]).filter(f=>f.unitId===direct.unitId&&f.kind==="input"&&
                  f.endpoints.some(e=>e.nodeId===node.id&&e.portId===c.portId&&e.signal===c.signal));
                if(inputs.length===1&&inputs[0].channelKey)link(terminal,direct,signal,{start:(i+1)+":L",end:inputs[0].channelKey,label,lineId:line.id});
              }
            }else if(k===0){
              const branch=branches.findIndex(c=>c.portId===contact.portId);
              if(branch>=0)link(terminal,null,signal,{...data,start:(branch+1)+":"+signal,end});
            }
            continue;
          }
          const relay=direct||next;
          if(low){
            // Switched mains routed to automation: through conductors are
            // kept at the cabinet boundary, never on a relay's N/PE pin.
            if(relay&&["N","PE"].includes(signal)){
              if(!terminal)continue;
              from=terminal;
              start=node.label+" · "+signal;
            }else from=direct||first("ups")||first("psu");
          }else if(signal==="PE")from=earth;
          else if(signal==="N"&&cabinetStyle(owner)==="breaker"){
            from=items.find(i=>cabinetStyle(i)==="rcd"&&(i.device.group||"")===(owner.device.group||""))||first("neutral")||bars;
          }else if(signal!=="switchedPhase")from=owner;
          if(!low&&next&&["PE","N","L1","L2","L3"].includes(signal)){
            if(!terminal&&["PE","N"].includes(signal))continue;
            if(terminal){
              to=terminal;target=signal;
              if(!["PE","N"].includes(signal)){
                for(const end of pin(1-k,next).split(" / "))link(terminal,next,signal,{end,label,lineId:line.id});
              }
            }
          }
          if(!low&&terminal&&direct&&signal!=="switchedPhase")from=terminal;
        }else if(!direct&&!owner){
          if(terminal)from=terminal;
          else if(network)from=first("lan")||first("router");
          else if(rtu)from=items.find(i=>i.device.code==="distributor")||first("hub");
          else from=first("terminal")||first("router");
        }
        if(from&&from===direct)start=pin(k,direct);
        if(terminal&&direct&&line.system==="signal"){
          const endPin=(line.label||line.id)+" · "+signal;
          const assignedChannel=functions.some(f=>f.endpoints.some(e=>e.signal===signal));
          const jumper=line.settings?.twistedPairPlan?.panelTermination;
          const spec=jumper?.cableType&&jumper.jumperAreaMm2>0?{type:jumper.cableType,
            core:core.core,section:String(jumper.jumperAreaMm2),sectionNote:jumper.note||""}:{};
          if(assignedChannel)link(direct,terminal,signal,{start,end:endPin,label,lineId:line.id,...spec});
          start=assignedChannel?endPin:endPin+" · "+cabWireWords.reservePath;
          from=terminal;
        }
        if(from?.device.code==="distributor"&&rtu)start=signal+" · "+line.label.split(" · ")[0];
        if(!from)continue;
        const incoming=k===1&&!next;
        const data={lineId:line.id,cableId:cable.id,core:core.core||"",label};
        if(incoming)link(null,from,signal,{...data,start:end,end:start});
        else link(from,to,signal,{...data,start,end:target});
      }
    }
  }
  const hub=first("hub"),term=items.find(i=>i.device.code==="distributor");
  if(term&&hub){
    for(const bus of ["1","2"])for(const signal of ["A","B"]){
      const prev=busEnds.get(bus)||hub;
      link(prev,term,signal,{start:prev===hub?signal+bus:signal,end:signal+bus,label:"RS-485 / "+bus});
    }
  }
}
// The primary remains one uninterrupted wire. Only the two secondary
// leads terminate on the clamp. Validate both before changing either.
export function cabinetClamp(draft,item,primary,meter,channel,auto=false){
  const {wires}=draft.board.design;
  const id=item.unitId,fail="ctConflict";
  if(!draft.items.includes(item)||cabinetStyle(item)!=="clamp")return fail;
  if(primary&&(!wires.includes(primary)||!/^L[123]$/.test(primary.signal)||primary.comb||
    primary.clampId&&primary.clampId!==id||[primary.from,primary.to].includes(id)))return fail;
  const leads=[];
  if(meter){
    if(!draft.items.includes(meter)||meter.device.code!=="WB-MAP6S"||!Number.isInteger(channel)||channel<1||channel>6||
      primary&&primary.signal!==(meter.device.phase||"L1"))return fail;
    const pins=cabinetPorts(meter);
    const {assignments}=cabinetConnections(draft);
    for(const start of ["S1","S2"]){
      const pin=pins.find(p=>p.name===channel+(start==="S1"?"+":"−"));
      if(!pin||wires.some(w=>w.from!==id&&w.to!==id&&["from","to"].some(k=>w[k]===meter.unitId&&assignments.get(w)[k]?.key===pin.key)))return fail;
      const prior=wires.find(w=>w.from===id&&w.start===start&&w.signal==="CT");
      const next={...prior,from:id,to:meter.unitId,start,end:"CT"+channel+" "+start,signal:"CT",auto};
      if(prior?.to!==next.to||prior.end!==next.end)delete next.toPin;
      leads.push(next);
    }
  }
  for(const w of wires)if(w.clampId===id)delete w.clampId;
  if(primary)primary.clampId=id;
  draft.board.design.wires=[...wires.filter(w=>w.from!==id&&w.to!==id),...leads];
  return "";
}
function cabinetAutoClamps(draft,old){
  const {design}=draft.board;
  for(const item of draft.items.filter(i=>cabinetStyle(i)==="clamp")){
    const id=item.unitId;
    const prev=old.find(w=>w.clampId===id);
    const primary=prev?design.wires.find(w=>["from","to","signal","cableId","start","end"].every(k=>prev[k]===w[k])):
      design.wires.find(w=>!w.clampId&&w.signal===(item.device.phase||"L1")&&(!w.from||!w.to)&&
        draft.items.some(i=>i.unitId===(w.from||w.to)&&["main","breaker","rcbo"].includes(cabinetStyle(i))));
    if(prev&&primary&&!primary.clampId)primary.clampId=id;
    if(design.wires.some(w=>w.from===id||w.to===id))continue;
    const meter=draft.items.find(i=>i.device.code==="WB-MAP6S"&&(i.device.phase||"L1")===primary?.signal);
    if(!meter)continue;
    for(let n=1;n<=6;n++)if(!cabinetClamp(draft,item,primary,meter,n,true))break;
  }
}
export function cabinetGenerate(project,draft){
  draft.cableTwists=cabinetCableTwists(project);
  const {design}=draft.board;
  const old=design.wires;
  design.wires=design.wires.filter(w=>!w.auto);
  const restored=design.wires.filter(w=>w.cableId&&w.core&&(!w.from||!w.to));
  function link(from,to,signal,options={}){
    if((!from||!to)&&restored.some(w=>w.cableId===options.cableId&&w.core===options.core))return;
    if(from===undefined||to===undefined||!from&&!options.start||!to&&!options.end||from===to||!from&&!to)return;
    const wire={from:from?.unitId||null,to:to?.unitId||null,signal,start:signal,end:signal,auto:true,...options};
    if(to&&design.wires.some(w=>w.comb&&w.to===wire.to&&w.signal===signal))return;
    if(!cabinetWireIssue(draft,wire))design.wires.push(wire);
  }
  if(design.kind==="power")cabinetSupply(draft,link);
  const busEnds=cabinetAutomation(draft,link);
  cabinetProjectWires(project,draft,link,busEnds);
  // A hand-drawn conductor already on those screws takes precedence
  // over the same inferred link, even when drawn in reverse.
  const fixed=design.wires.filter(w=>!w.auto&&!w.cableId&&w.fromPin&&w.toPin);
  if(fixed.length){
    const generated=design.wires.filter(w=>w.auto);
    const {assignments}=cabinetConnections({...draft,board:{design:{wires:generated}}});
    design.wires=design.wires.filter(w=>{
      if(!w.auto||w.cableId||!w.from||!w.to)return true;
      const {from,to}=assignments.get(w);
      return !fixed.some(m=>m.from===w.from&&m.to===w.to&&m.fromPin===from?.key&&m.toPin===to?.key||
        m.from===w.to&&m.to===w.from&&m.fromPin===to?.key&&m.toPin===from?.key);
    });
  }
  if(design.kind==="power")cabinetAutoClamps(draft,old);
  for(const item of draft.items)if(item.device.spdAuto)cabinetConnectSpd(draft,item);
  const edges=new Map(old.filter(w=>w.cableId&&w.edge).map(w=>[w.cableId,w.edge]));
  // A new route can keep the specification of an unchanged internal lead.
  for(const w of design.wires){
    if(w.auto&&edges.has(w.cableId))w.edge=edges.get(w.cableId);
    // Keep an existing PE landing on its own bar when rebuilding the journal.
    if(w.auto&&w.cableId&&w.signal==="PE"&&w.from&&design.kind==="power"){
      const prev=old.find(c=>c.auto&&c.cableId===w.cableId&&c.core===w.core&&c.signal==="PE");
      if(prev&&draft.items.some(i=>i.unitId===prev.from&&cabinetStyle(i)==="earth")){
        w.from=prev.from;
        if(prev.fromPin)w.fromPin=prev.fromPin;
      }
    }
    if(!w.auto||w.cableId||!w.from||!w.to)continue;
    const prior=old.find(c=>c.auto&&!c.cableId&&["from","to","signal","start","end","lineId","fromPin","toPin"].every(k=>c[k]===w[k]));
    if(prior)for(const k of ["section","type","sectionNote"])if(prior[k])w[k]=prior[k];
  }
}
export function cabinetPreview(project,source,options){
  const draft=structuredClone(source),design=draft.board.design;
  const {items,unknown,ratings,settings,groups}=cabinetParse(options.description||"");
  if(unknown.length)return {error:cabWireWords.unknown+" · "+unknown.join(", ")};
  if(settings.phases&&settings.phases!==design.phases){
    if(draft.items.length||design.wires.length)return {error:cabWireWords.changeFirst};
    design.phases=settings.phases;
  }
  if(settings.rows){
    const same=draft.rails.length===settings.rows&&draft.rails.every(r=>r.capacityModules===settings.width);
    if(!same){
      if(draft.items.length||draft.rails.some(r=>r.keepouts?.length||!r.capacityModules||r.evidence)||draft.board.reserve?.some(r=>r.railId))return {error:cabWireWords.changeFirst};
      draft.rails=[];
      for(let i=0;i<settings.rows;i++)cabinetAddRow(draft,settings.width);
    }
  }
  const power=design.kind==="power";
  const add=code=>{
    const multi=design.phases>1&&["main","isolator","rcd","monitor"].includes(code)||design.phases===3&&code==="spd";
    const item=cabinetAdd(draft,multi?code+"3":code);
    if(item&&["breaker","rcbo"].includes(cabinetStyle(item))&&!cabinetProduct(code).multi){
      const index=draft.items.filter(i=>["breaker","rcbo"].includes(cabinetStyle(i))).length-1;
      item.device.phase="L"+(index%design.phases+1);
    }
    return item;
  };
  if(options.arrange&&!cabinetArrange(draft))return {error:cabWireWords.noRoom};
  if(options.base){
    const styles=new Set([...items,...draft.items.map(i=>i.device.code)].map(c=>cabinetProduct(c).style));
    const separate=design.phases===1&&(styles.has("phaseBlock")||styles.has("neutral")&&styles.has("earth"));
    for(const code of power?["main",separate&&!styles.has("busbar")?"phaseBlock":"busbar"]:["sprut","psu"]){
      if(!styles.has(cabinetProduct(code).style)&&!add(code))return {error:cabWireWords.noRoom};
    }
  }
  for(const [index,code] of items.entries()){
    if(cabinetProduct(code).multi&&design.phases<3)return {error:cabWireWords.incompatible};
    const item=add(code);
    if(!item)return {error:cabWireWords.noRoom};
    item.device.rating=ratings[index];
    item.device.group=groups[index];
  }
  if(options.lines){
    const allocated=new Set((project.equipmentBoardAllocations||[]).map(i=>i.unitId));
    const nodes=new Map((project.routingNodes||[]).map(n=>[n.id,n]));
    for(const line of cabinetProjectLines(project)){
      const node=nodes.get(line.source?.nodeId);
      const owner=power?line.settings?.protectionUnitId:node?.data?.equipmentUnitId;
      const existing=draft.items.find(i=>i.unitId===owner||i.device.lineId===line.id);
      if(existing||allocated.has(owner))continue;
      if(power&&!line.settings?.powerGroup||!power&&!["dali","modbusRtu","ethernet","signal"].includes(line.system))continue;
      if(draft.board.enclosureUnitId&&node?.data?.equipmentUnitId&&node.data.equipmentUnitId!==draft.board.enclosureUnitId&&!owner)continue;
      const unit=project.equipmentUnits?.find(u=>u.id===owner&&u.kind==="device");
      const code=power?"rcbo":"terminal";
      const item=unit?cabinetAdd(draft,"blank",{unitId:owner,title:unit.label,width:unit.mounting?.widthModules||2}):add(code);
      if(!item)return {error:cabWireWords.noRoom};
      item.device.lineId=line.id;
      item.device.tag=line.settings?.powerGroup?.designation||item.device.tag;
      item.device.group=line.label;
    }
  }
  if(options.arrange&&!cabinetArrange(draft))return {error:cabWireWords.noRoom};
  if(options.busSupply!=null)design.busSupply=options.busSupply;
  if(options.wires)cabinetGenerate(project,draft);
  if(settings.comb||options.comb)cabinetAutoComb(draft,settings.comb||"PIN");
  return {draft};
}
