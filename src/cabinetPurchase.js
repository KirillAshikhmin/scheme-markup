import {cabDryTwists} from "./twistedPairs.js";
import {strings} from "./strings.js";
import {cabinetRead,cabinetSummary} from "./cabinet.js";
import {cabinetProduct} from "./cabinetCatalog.js";
import {cabinetConnections,cabinetPairs,cabinetPinRows} from "./cabinetPorts.js";
import {cabinetCombs} from "./cabinetCombs.js";
import {cabinetLength,cabPathLength} from "./cabinetOptimize.js";
import {cabinetLayout,cabBusPath,cabBusExits,cabPitch} from "./cabinetLayout.js";
import {selectedCableQuantities} from "./routing/calculations.js";

const cabBuy={...strings.cabinet,m:strings.documentation.m,pieces:strings.documentation.pieces};
function cabPart(...parts){return parts.filter(Boolean).join(" · ");}
function cabMetres(mm){return Math.round(mm)/1000;}
function cabSpec(values){
  return [...new Set(values.map(v=>String(v||"").trim()).filter(Boolean))].join(" / ");
}

// A twisted bus follows the jacket, not the four unbundled routes.
// At both ends include enough length to reach the furthest screw.
function cabJacketLength(group,ctx){
  const {a,b,pts}=cabBusPath(group,ctx);
  const fan=lead=>Math.max(...lead.pins.map(p=>Math.hypot(p[0]-lead.joint[0],p[1]-lead.joint[1])));
  return (cabPathLength(pts)+fan(a)+fan(b))*18/cabPitch;
}

function cabInternalWires(draft,runs,add,journal,warn){
  const {board,items}=draft,{wires,route}=board.design;
  const connections=cabinetConnections(draft),{assignments}=connections;
  const pairs=cabinetPairs(draft,connections),layout=cabinetLayout(draft);
  const exits=cabBusExits(pairs,assignments,layout.slots),segments=new Map();
  cabinetLength(draft,runs,assignments,segments);
  const tags=new Map(items.map(i=>[i.unitId,i.device.tag]));
  const w=cabBuy;
  for(const [index,wire] of wires.entries()){
    if(wire.signal==="PATH"||wire.from==null||wire.to==null)continue;
    if(wire.cableId){
      if(!journal.has(wire.cableId))journal.set(wire.cableId,board.label);
      continue;
    }
    const group=pairs.get(wire);
    if(group&&group[0]!==wire)continue;
    if(!segments.has(wire)){
      if(!runs.some(run=>run.wires.includes(wire)))warn(w.purchaseSkip);
      continue;
    }
    const ends=assignments.get(wire),bundle=group||[wire];
    const length=group?cabJacketLength(group,{...layout,assignments,index,exits,route:wire.route||route}):segments.get(wire);
    const type=cabSpec(bundle.map(c=>c.type)),section=cabSpec(bundle.map(c=>c.section));
    const dry=group&&cabDryTwists(draft,wire);
    const signal=dry?cabPart(w.dryContact,w.pairs+" × "+dry.length):group?cabPart(group[0].signal==="A"?"RS-485":group[0].signal+"/GND",group.length===4?w.purchaseTwin:w.purchasePair):wire.signal;
    const chain=signal==="CT"?cabPart(signal,wire.start):signal.replace(/^IN\d+$/,"IN");
    const lead=["CT","AC","LAN"].includes(signal);
    const name=type||(group?w.purchaseData:signal==="LAN"?"Ethernet":w.purchaseWire);
    const issue=lead?w.purchaseSupply:!type&&!section?w.purchaseSpec:!type?w.purchaseVendor:!section?w.purchaseSize:"";
    const note=cabPart(issue,cabSpec(bundle.map(c=>c.sectionNote)),!ends.from||!ends.to||type.includes(" / ")||section.includes(" / ")?w.purchaseCheck:"");
    const pin=key=>cabPart(tags.get(wire[key]),bundle.map(c=>assignments.get(c)[key]?.[connections.data.get(c[key])?.bus?"key":"name"]).filter(Boolean).join("/"));
    const cutNote=wire.from===wire.to?cabPart(note,w.purchaseJumper,wire.label):note;
    const cut=[board.label,signal,pin("from"),pin("to"),type||w.purchaseUnknown,section||(lead?w.purchaseFactory:w.purchaseUnknown),cabMetres(length),cutNote];
    add({kind:lead&&type&&!section?"lead":"wire",name:cabPart(name,section&&section.replace(/(\d)\.(\d)/g,"$1,$2")+" "+w.mm+"²"),spec:chain,unit:w.m,base:Math.round(length),note,cut,
      target:{board:board.id,wires:bundle.map(c=>wires.indexOf(c))},ref:board.label,variant:!group&&(!type||!section)?board.design.kind:""});
  }
}

function cabEquipment(project,draft,add,warn){
  const {items,rails,board}=draft,w=cabBuy;
  const units=new Map((project.equipmentUnits||[]).map(u=>[u.id,u]));
  const models=new Map((project.equipment||[]).map(m=>[m.id,m]));
  const din=rails.filter(r=>r.capacityModules&&!r.busMount&&!r.externalRack);
  const panel=rails.some(r=>!r.capacityModules&&!r.busMount&&!r.externalRack);
  const frame=cabPart(din.length&&"DIN "+din.map(r=>r.capacityModules).join("+"),panel&&w.purchasePanel);
  const short=cabinetSummary(draft).short;
  if(short)warn(w.purchaseWarn);
  const supply=(id,part)=>{
    const u=units.get(id),p=u?.procurement,m=models.get(u?.equipmentId);
    const mode=p?.mode,included=mode==="included"||mode==="notRequired";
    const note=mode==="included"?w.purchaseIncluded:included?w.purchaseNone:mode==="unknown"||p?.packaging?w.purchaseSupply:part.note;
    const buy=included?0:1+(p?.reserve?.kind==="pieces"?p.reserve.value||0:0);
    add({...part,buy,note,target:{board:board.id,units:id===board.enclosureUnitId?[]:[id]},variant:[m?.vendor,m?.code||m?.id,part.variant]});
  };
  supply(board.enclosureUnitId,{kind:"body",name:w[board.design?.kind]||board.label,spec:frame,ref:board.label,note:short?w.purchaseWarn:w.purchaseChoose});
  for(const item of items){
    const {code,rating,tag,pins}=item.device,p=cabinetProduct(code),m=models.get(units.get(item.unitId)?.equipmentId);
    const block=!!p.barMm||code==="phaseBlock"||["terminal","distributor","busbar","cross","neutral","earth"].includes(code);
    const generic=p.make===w.brand;
    const name=p.code==="blank"?item.title:generic?m?.code?cabPart(m.vendor,m.code):m?.name||p.label:
      p.label.startsWith(p.make)?p.label:p.make+" "+p.label;
    const width=item.spanModules?item.spanModules+" "+w.module:item.spanMm?item.spanMm+" "+w.mm:"";
    const contacts=block?cabinetPinRows(item,rails.find(r=>r.id===item.railId)?.busMount)
      .map(row=>row.split(/\s+/).filter(t=>t&&t!==".").length).filter(Boolean).join("/")+" "+w.purchaseContacts:"";
    const spec=cabPart(rating!==p.label&&rating,width,contacts);
    const outputs=block?(board.design?.wires||[]).filter(c=>c.from===item.unitId&&c.to==null&&c.fromPin&&!c.cableId&&!c.auto)
      .map(c=>cabPart(c.fromPin,c.end)):[];
    supply(item.unitId,{kind:block?"blocks":"device",name,spec,unit:block?w.purchaseKit:w.pieces,
      variant:[code,pins],ref:board.label,tag:[tag,...outputs].join("\n"),note:generic&&!m?.code?w.purchaseChoose:""});
  }
}

// All groups are derived from the current allocations. An unmounted project
// unit or a hypothetical comb must not generate a purchase line.
export function cabinetPurchase(project,boardIds){
  const w=cabBuy,groups=new Map(),cuts=[],journal=new Map(),warnings=new Set();
  const order=["body","device","blocks","comb","wire","lead","journal"];
  const labels=[w.body,w.devices,w.purchaseBlocks,w.combs,w.purchaseWire,w.purchaseLeads,w.purchaseJournalKind];
  function add({kind,name,spec,unit=w.pieces,base=1,buy=base,note="",tag,ref,variant,cut,target}){
    const key=JSON.stringify([kind,name,spec,unit,cut?"":note,variant]);
    if(!groups.has(key))groups.set(key,{kind,name,spec,unit,base:0,buy:0,note,count:0,refs:new Map(),targets:[]});
    const row=groups.get(key);
    if(target)row.targets.push(target);
    row.count++;
    row.base=base==null||row.base==null?null:row.base+base;
    row.buy=buy==null||row.buy==null?null:row.buy+buy;
    if(!row.refs.has(ref))row.refs.set(ref,[]);
    if(tag)row.refs.get(ref).push(tag);
    if(cut){
      if(note&&!row.note.includes(note))row.note=cabPart(row.note,note);
      cuts.push({cut,row});
    }
  }
  for(const id of new Set(boardIds)){
    const draft=cabinetRead(project,id);
    if(!draft)continue;
    const warn=msg=>warnings.add(cabPart(draft.board.label,msg));
    cabEquipment(project,draft,add,warn);
    if(!draft.board.design)continue;
    const {runs,invalid}=cabinetCombs(draft),installed=runs.filter(r=>r.kind);
    if(invalid.length)warn(w.combLost);
    for(const run of installed){
      if(run.open.length)warn(w.combOpen+" · "+run.items[0].device.tag+" · "+run.open.join("/"));
      const size=run.teeth?run.teeth.at(-1)+1:run.wires.length;
      const pitch=run.rail.modulePitchMm||18;
      add({kind:"comb",name:cabPart(run.kind,run.pattern),spec:cabPart(size+" "+w.module,size*pitch+" "+w.mm,run.wires.length+" "+w.purchaseContacts),
        ref:draft.board.label,tag:run.items[0].device.tag+"…"+run.items.at(-1).device.tag,note:w.purchaseEnds,variant:run.teeth,target:{board:id,wires:run.wires.map(c=>draft.board.design.wires.indexOf(c)),units:run.items.map(i=>i.unitId)}});
    }
    cabInternalWires(draft,installed,add,journal,warn);
  }
  if(journal.size){
    const cables=selectedCableQuantities(project,journal);
    for(const c of cables){
      const type=c.profileSnapshot?.label;
      const target=[...boardIds].map(board=>{
        const wires=cabinetRead(project,board)?.board.design?.wires||[];
        return {board,wires:wires.flatMap((w,i)=>w.cableId===c.cableId?[i]:[])};
      }).find(t=>t.wires.length);
      add({kind:"journal",target,name:type||w.purchaseUnknown,spec:c.label,ref:journal.get(c.cableId),unit:w.m,
        base:c.installedM,buy:c.purchaseM,note:c.excluded?w.purchaseIncluded:c.missing.length?w.purchaseUnknown:w.purchaseJournalKind});
      journal.delete(c.cableId);
    }
    if(journal.size)warnings.add(w.purchaseSkip);
  }
  const rows=[...groups.values()].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind));
  let part=0;
  for(const row of rows){
    row.label=labels[order.indexOf(row.kind)];
    row.ref=[...row.refs].map(([label,tags])=>cabPart(label,tags.join(", "))).join("\n");
    if(row.kind==="wire"||row.kind==="lead"){
      row.part=++part;
      if(row.kind==="lead")row.buy=w.purchaseSupply;
      row.base=cabMetres(row.base);
      row.spec=cabPart(row.spec,row.count+" "+w.purchaseLengths);
    }
  }
  return {rows,cuts:cuts.map(({cut,row})=>[...cut,row.part]),warnings:[...warnings]};
}

export function cabinetOrder(row,extra){
  const {kind,label,name,spec,unit,base,buy,ref,note}=row;
  const total=kind==="wire"?Math.ceil(Math.round(base*1000)*(100+extra)/10000)/10:buy;
  return [label,name,spec,unit,base??cabBuy.purchaseUnknown,total??cabBuy.purchaseUnknown,ref,note];
}

// Subtotals use the rounded order per line. A complete lead or journal
// cable has its own supply rules and is never part of bulk wire stock.
export function cabinetTotals(report,extra){
  const groups=new Map();
  for(const row of report.rows){
    if(row.kind==="journal"||row.kind==="lead")continue;
    const {kind,label,unit}=row,buy=cabinetOrder(row,extra)[5];
    for(const material of kind==="wire"?[row.name,""]:[""]){
      const key=JSON.stringify([kind,material]);
      if(!groups.has(key))groups.set(key,{kind,label,unit,material,base:0,buy:0,count:0});
      const g=groups.get(key);
      g.base+=Math.round(row.base*1000);
      g.buy+=Math.round(buy*1000);
      g.count++;
    }
  }
  return [...groups.values()].map(g=>({...g,base:g.base/1000,buy:g.buy/1000,
    name:g.material||(g.kind==="wire"?cabBuy.purchaseMetres:g.label)}))
    .sort((a,b)=>Number(a.kind==="wire"&&!a.material)-Number(b.kind==="wire"&&!b.material));
}
