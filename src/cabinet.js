import {cabinetCableTwists} from "./twistedPairs.js";
import {equipmentBoardPreviewSpace} from "./equipmentBoards.js";
import {strings} from "./strings.js";
import {cabinetProduct} from "./cabinetCatalog.js";

import {cabinetCombs,cabinetCombTap,cabinetSetComb} from "./cabinetCombs.js";
import {cabinetPorts,cabinetConnections} from "./cabinetPorts.js";

const cabWords=strings.cabinet;
export function cabinetNew(kind,label,rows=4,width=24,phases=1,reserve=25){
  const draft={board:{label,design:{kind,phases,route:"duct",wires:[]},reserve:[{scope:"board",kind:"percent",value:reserve,rounding:"ceil"}]},rails:[],items:[]};
  for(let i=0;i<rows;i++)cabinetAddRow(draft,width);
  return draft;
}
function cabinetBarMount(modules){
  return {id:"~bars",busMount:true,label:cabWords.builtIn,modulePitchMm:18,usableLengthMm:modules*18,orientation:"horizontal",keepouts:[]};
}
export function cabinetBuiltInBars(draft){
  const modules=draft.rails.find(r=>r.capacityModules)?.capacityModules;
  if(!modules||modules<6||draft.rails.some(r=>r.busMount))return false;
  const rail=cabinetBarMount(modules);
  const spanMm=Math.min(72,Math.floor(rail.usableLengthMm*.39));
  for(const [code,positionMm] of [["earth",0],["neutral",rail.usableLengthMm-spanMm]]){
    const product=cabinetProduct(code);
    const item={unitId:"~"+(draft.items.length+1),title:product.label,device:{code,tag:product.prefix,pin:true},positionMm,spanMm,railId:rail.id,orientation:"horizontal"};
    draft.items.push(item);
  }
  draft.rails.unshift(rail);
  return true;
}
export function cabinetAddRow(draft,width){
  const number=draft.rails.filter(r=>!r.busMount&&!r.externalRack).length+1;
  draft.rails.push({id:"~"+number,label:"DIN "+number,capacityModules:width,modulePitchMm:18,usableLengthMm:width*18,mountingProfile:"DIN 35 "+cabWords.mm,orientation:"horizontal",keepouts:[]});
}
// Read old records without inferring the type of board, model or connections.
export function cabinetRead(project,boardId){
  const board=project.equipmentBoards?.find(row=>row.id===boardId);
  if(!board)return null;
  const rows=key=>(project[key]||[]).filter(row=>row.boardId===boardId);
  const items=rows("equipmentBoardAllocations").map(row=>{
    const unit=project.equipmentUnits?.find(u=>u.id===row.unitId);
    return {...row,device:row.device||{code:"blank",tag:"U"+row.unitId},title:unit?.label||row.label||row.unitId};
  });
  // New mount records are appended to the project even for header bars.
  const rails=rows("equipmentBoardRails").sort((a,b)=>Number(!!b.busMount)-Number(!!a.busMount));
  const draft=structuredClone({board,rails,items});
  // Old auto builds attached reserve routes to the first distributor.
  // Ignore only these placeholders in the draft. Keep manual connections.
  const design=draft.board.design;
  if(design?.wires.some(w=>w.auto&&w.signal==="PATH")){
    const reserved=new Set((project.routingCables||[]).filter(c=>c.status==="reserve").map(c=>c.id));
    design.wires=design.wires.filter(w=>!(w.auto&&w.signal==="PATH"&&reserved.has(w.cableId)));
  }
  draft.cableTwists=cabinetCableTwists(project);
  return draft;
}
export function cabinetSize(rail){
  return rail?.capacityModules??((rail?.usableLengthMm||0)/(rail?.modulePitchMm||18));
}
export function cabinetPosition(item,rail){
  const pitch=rail?.modulePitchMm||18;
  return {x:item.startModule??item.positionMm/pitch,width:item.spanModules??item.spanMm/pitch};
}
export function cabinetBlocked(rail){
  return (rail.keepouts||[]).map(r=>{
    const k=r.unit==="mm"?(rail.modulePitchMm||18):1;
    return {x:r.start/k,width:(r.end-r.start)/k};
  });
}
export function cabinetFits(draft,item,rail,x,ignore=[]){
  if(!rail||!Number.isFinite(x)||x<0)return false;
  const {width}=cabinetPosition(item,rail);
  if(!(width>0)||x+width>cabinetSize(rail)+1e-6)return false;
  const blocks=cabinetBlocked(rail);
  for(const other of draft.items)if(other.railId===rail.id&&other!==item&&!ignore.includes(other))blocks.push(cabinetPosition(other,rail));
  return !blocks.some(b=>x<b.x+b.width-1e-6&&x+width>b.x+1e-6);
}
// All editing operations work on a detached draft. A failed operation never
// changes the project, even when several rows are moving together.
export function cabinetMove(draft,item,rail,x,group=false){
  if(!rail||cabinetProduct(item.device.code).style==="clamp"||item.spanMm!=null&&rail.capacityModules!=null||item.spanMm==null&&rail.capacityModules==null)return false;
  const members=group&&item.device.group?[item,...draft.items.filter(r=>r!==item&&r.device.group===item.device.group)]:[item];
  if(members.some(m=>m.device.locked&&(members.length>1||m.railId!==rail.id||Math.abs(cabinetPosition(m,rail).x-x)>1e-6)))return false;
  let at=x;
  for(const member of members){
    const origin=draft.rails.find(r=>r.id===member.railId);
    if(origin&&!!origin.busMount!==!!rail.busMount)return false;
    if((member.spanMm!=null)!==(item.spanMm!=null)||!cabinetFits(draft,member,rail,at,members))return false;
    at+=cabinetPosition(member,rail).width;
  }
  for(const member of members){
    member.railId=rail.id;
    if(member.spanMm!=null)member.positionMm=x*(rail.modulePitchMm||18);
    else member.startModule=x;
    x+=cabinetPosition(member,rail).width;
  }
  return true;
}
// A manual drag can exchange places. Catalogue insertion, form edits and
// automatic packing still use the strict, vacant-only cabinetMove.
export function cabinetDrop(draft,item,rail,x,selection=[],group=false,hit=x){
  const origin=draft.rails.find(r=>r.id===item.railId);
  const at=(i,r=origin)=>cabinetPosition(i,r);
  const named=group&&item.device.group;
  const multi=!named&&selection.length>1&&selection.includes(item.unitId);
  const members=named?[item,...draft.items.filter(i=>i!==item&&i.device.group===named)]:
    multi?draft.items.filter(i=>selection.includes(i.unitId)):[item];
  let cursor=x;
  const moves=members.map(i=>{
    const start=named?cursor:x+at(i).x-at(item).x;
    cursor+=at(i,rail).width;
    return {item:i,rail,x:start};
  });
  const blocked={moves,swap:false,next:null};
  const compatible=(i,r)=>r&&(i.spanMm!=null)===(r.capacityModules==null)&&at(i,r).width>0;
  if(members.some(m=>m.device.locked)||!origin||!rail||!Number.isFinite(x)||hit<0||hit>=cabinetSize(rail)||
    members.some(i=>!compatible(i,rail))||multi&&(members.length!==selection.length||members.some(i=>i.railId!==origin.id)))return blocked;
  if(item.spanMm!=null&&(!!origin.busMount!==!!rail.busMount||origin.modulePitchMm!==rail.modulePitchMm))return blocked;
  const same=members.every(i=>i.railId===origin.id);
  const others=draft.items.filter(i=>i.railId===rail.id&&!members.includes(i));
  const overlap=(left,width,b)=>left<b.x+b.width-1e-6&&left+width>b.x+1e-6;
  const targets=others.filter(i=>moves.some(m=>overlap(m.x,at(m.item,rail).width,at(i,rail))));
  const attempts=[x];
  if(members.length===1&&targets.length){
    // When grabbing a wide part off-centre, snap to the part under the
    // pointer. Neither of its neighbours may be pushed out of the way.
    const target=targets.find(i=>hit>=at(i,rail).x&&hit<at(i,rail).x+at(i,rail).width)||
      (targets.length===1?targets[0]:null);
    if(!target)return blocked;
    targets.splice(0,targets.length,target);
    const pos=at(target,rail),delta=pos.width-at(item,rail).width;
    const step=rail.capacityModules?1:1/(rail.modulePitchMm||18);
    if(!Number.isFinite(delta)||Math.abs(delta)>cabinetSize(rail)||Math.abs(delta)/step>10000)return blocked;
    attempts.length=0;
    for(let n=0;n<=Math.abs(delta)+1e-6;n+=step)attempts.push(pos.x+Math.sign(delta)*n);
    attempts.sort((a,b)=>Math.abs(a-x)-Math.abs(b-x));
  }
  if(targets.some(t=>t.device.locked))return blocked;
  if(targets.length&&(!same||targets.some(t=>!compatible(t,origin))))return blocked;
  const ignore=[...members,...targets];
  for(const start of attempts){
    const forward=moves.map(m=>({...m,x:m.x+(start-x)}));
    if(!forward.every(m=>cabinetFits(draft,m.item,rail,m.x,ignore)))continue;
    const back=targets.length?cabinetReturn(draft,origin,forward,targets,ignore):[];
    if(!back)continue;
    const plan=[...forward,...back];
    const changes=new Map(plan.map(m=>[m.item,m]));
    const items=draft.items.map(i=>{
      const m=changes.get(i);
      if(!m)return i;
      const place=i.spanMm==null?{startModule:m.x}:{positionMm:Math.round(m.x*(m.rail.modulePitchMm||18))};
      return {...i,...place,railId:m.rail.id};
    });
    return {moves:plan,swap:!!back.length,next:{...draft,items}};
  }
  return blocked;
}

// A comb and its feed share a wire index in the drawing. Removing the
// feed leaves the tooth in place. Removing the comb keeps actual leads.
export function cabinetRemoveWire(draft,index,bar=false){
  if(!draft?.board.design?.wires[index])return null;
  const next=structuredClone(draft);
  const wires=next.board.design.wires,wire=wires[index];
  const run=wire.comb&&cabinetCombs(next).runs.find(r=>r.kind&&r.wires.includes(wire));
  if(bar||wire.combTap){
    if(!run)return null;
    cabinetSetComb(next,run,"");
  }else if(run)wires[index]=cabinetCombTap(wire);
  else wires.splice(index,1);
  return next;
}

// Dragging the spine moves exactly the devices sharing its teeth. Refuse
// a partial swap that would split another installed comb.
export function cabinetCombDrop(draft,run,rail,x,hit){
  const units=run.items.map(i=>i.unitId);
  const plan=cabinetDrop(draft,run.items[0],rail,x,units,false,hit);
  if(plan.next&&plan.swap){
    const bad=cabinetCombs(plan.next).invalid;
    const existing=cabinetCombs(draft).invalid;
    if(bad.some(w=>!existing.includes(w)))return {units,moves:plan.moves.filter(m=>!m.back),next:null,swap:false};
  }
  return {...plan,units};
}

// The return sites must overlap vacated places. Build their allowed ranges
// in physical order, leaving room for every subsequent part before choosing
// the closest start. This also handles a shift partly over its own source.
function cabinetReturn(draft,origin,forward,targets,ignore){
  const rail=forward[0].rail;
  const scale=origin.capacityModules?1:origin.modulePitchMm||18;
  const old=forward.map(m=>cabinetPosition(m.item,origin));
  const blocks=cabinetBlocked(origin);
  for(const i of draft.items)if(i.railId===origin.id&&!ignore.includes(i))blocks.push(cabinetPosition(i,origin));
  if(origin.id===rail.id)for(const m of forward)blocks.push({x:m.x,width:cabinetPosition(m.item,origin).width});
  const free=[];
  let edge=0;
  for(const b of blocks.sort((a,b)=>a.x-b.x)){
    if(edge<b.x)free.push([edge,b.x]);
    edge=Math.max(edge,b.x+b.width);
  }
  free.push([edge,cabinetSize(origin)]);
  const rows=targets.map(item=>{
    const pos=cabinetPosition(item,rail);
    const width=Math.round(cabinetPosition(item,origin).width*scale);
    const ranges=[];
    for(const [a,b] of free)for(const spot of old){
      const lo=Math.max(Math.ceil(a*scale-1e-6),Math.round(spot.x*scale)-width+1);
      const hi=Math.min(Math.floor(b*scale+1e-6)-width,Math.round((spot.x+spot.width)*scale)-1);
      if(lo<=hi)ranges.push([lo,hi]);
    }
    const ideal=Math.round((old[0].x+pos.x-forward[0].x)*scale);
    return {item,width,ranges,ideal};
  }).sort((a,b)=>a.ideal-b.ideal);
  let right=Infinity;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    let last=-Infinity;
    for(const [lo,hi] of row.ranges)if(lo+row.width<=right)last=Math.max(last,Math.min(hi,right-row.width));
    if(last<0)return null;
    right=row.last=last;
  }
  let left=0;
  return rows.map(({item,width,ranges,ideal,last})=>{
    let x=Infinity;
    for(const [lo,hi] of ranges){
      const start=Math.max(left,lo),end=Math.min(last,hi);
      if(start>end)continue;
      const near=Math.max(start,Math.min(end,ideal));
      if(Math.abs(near-ideal)<Math.abs(x-ideal))x=near;
    }
    left=x+width;
    return {item,rail:origin,x:x/scale,back:true};
  });
}
function cabinetPlace(draft,item){
  for(const rail of draft.rails){
    if(!rail.capacityModules)continue;
    for(let x=0;x<=Math.min(rail.capacityModules,500)-item.spanModules;x++){
      if(cabinetMove(draft,item,rail,x))return true;
    }
  }
  return false;
}
export function cabinetArrange(draft){
  const movable=draft.items.filter(i=>!i.device.pin&&!i.device.locked&&i.spanModules>0);
  const groups=[...new Set(movable.map(i=>i.device.group||""))];
  for(const item of movable)item.railId=null;
  for(const group of groups){
    for(const item of movable.filter(i=>(i.device.group||"")===group))if(!cabinetPlace(draft,item))return false;
  }
  return true;
}
export function cabinetAdd(draft,code,options={}){
  const product=cabinetProduct(code);
  const existing=new Set(draft.items.map(item=>item.device.tag));
  let n=1;
  while(existing.has(product.prefix+"-"+String(n).padStart(2,"0")))n++;
  const tag=options.tag||product.prefix+"-"+String(n).padStart(2,"0");
  const width=options.width||product.width;
  const phase=product.multi?"3L":(["main","rcbo","breaker","rcd","contactor","monitor","master","psu"].includes(product.style)?"L1":"");
  const device={code,tag,phase,group:options.group||"",rating:options.rating||"",lineId:options.lineId||null,bus:product.rtu?"1":""};
  if(product.style==="spd")device.spdAuto=true;
  const item={unitId:options.unitId||"~"+(draft.items.length+1),title:options.title||product.label,device,spanModules:width,orientation:"horizontal"};
  if(product.barMm){
    delete item.spanModules;
    item.spanMm=product.barMm;
    let mount=draft.rails.find(r=>r.busMount);
    if(!mount){
      mount=cabinetBarMount(draft.rails.find(r=>r.capacityModules)?.capacityModules||0);
      if(mount.usableLengthMm<item.spanMm)return null;
      draft.rails.unshift(mount);
    }
    for(let mm=0;mm+item.spanMm<=Math.min(mount.usableLengthMm,2160);mm++){
      if(cabinetMove(draft,item,mount,mm/(mount.modulePitchMm||18)))break;
    }
    if(!item.railId)return null;
    item.positionMm=Math.round(item.positionMm);
  }else if(product.style==="clamp"){
    delete item.spanModules;
    item.railId=null;
  }else if(product.external&&!options.unitId){
    const slots=Math.max(12,width,draft.rails.find(r=>r.capacityModules)?.capacityModules||0);
    item.spanMm=width*18;
    delete item.spanModules;
    const available=draft.rails.filter(r=>r.externalRack);
    for(const rail of available){
      for(let x=0;x<=Math.min(96,cabinetSize(rail))-width;x++)if(cabinetMove(draft,item,rail,x))break;
      if(item.railId)break;
    }
    if(!item.railId){
      const id="~ext"+(available.length+1);
      draft.rails.push({id,label:cabWords.externalRack+" "+(available.length+1),externalRack:true,modulePitchMm:18,usableLengthMm:slots*18,orientation:"horizontal",keepouts:[]});
      item.railId=id;
      item.positionMm=0;
    }
  }else if(!cabinetPlace(draft,item))return null;
  draft.items.push(item);
  return item;
}
export function cabinetSummary(draft){
  const {space,reserve}=equipmentBoardPreviewSpace(draft);
  const din=space.totals.find(t=>t.unit==="modules");
  const capacity=din?.usable??0,used=din?.occupied??0,free=din?.free??0;
  const unknown=!!din&&din.free==null;
  const cooling=draft.board.design?.cooling??draft.board.thermal?.designReview?.enclosureComparison?.data?.thermalSlots;
  const spacing=Number.isInteger(cooling)&&cooling>0?cooling:0;
  const available=Math.max(0,free-spacing);
  const short=reserve.status==="fail"||spacing>free||reserve.rows.some(r=>r.scope==="board"&&r.unit==="modules"&&r.required>available);
  return {capacity,used,free,unknown,spacing,available,percent:capacity?Math.floor(available/capacity*100):0,short,rules:reserve.rows};
}
// Keep each pair of relay common contacts on one feed, regardless of
// drawing direction, wire order or a later edit to the source.
function cabinetRelayIssue(draft,wire,skip,id){
  if(!id||wire.from!==wire.to&&!draft.board.design.wires.some((w,i)=>i!==skip&&w.from===id&&w.to===id))return "";
  if(cabinetProduct(draft.items.find(i=>i.unitId===id)?.device.code).style!=="relay")return "invalid";
  const wires=draft.board.design.wires.filter((w,i)=>i!==skip&&(w.from===id||w.to===id));
  wires.push(wire);
  const {assignments}=cabinetConnections({...draft,board:{design:{wires}}});
  const links=wires.filter(w=>w.from===w.to);
  const pins=new Set();
  for(const w of links){
    const {from,to}=assignments.get(w);
    if(!/^L[123]$/.test(w.signal)||!w.fromPin||!w.toPin||from===to||![from,to].every(p=>/^K\d+_C$/.test(p?.name)))return "invalid";
    if(pins.has(from)||pins.has(to))return "incompatible";
    pins.add(from);
    pins.add(to);
    const feeds=wires.filter(c=>c.from!==c.to&&[from,to].includes(assignments.get(c)[c.from===id?"from":"to"]));
    const outputs=[from,to].map(p=>p.name.replace(/_C$/,"_NO"));
    const loads=wires.filter(c=>outputs.includes(assignments.get(c)[c.from===id?"from":"to"]?.name));
    const groups=new Set([w,...feeds,...loads].map(c=>c.lineId).filter(Boolean));
    if(feeds.length>1||feeds.some(c=>c.signal!==w.signal)||groups.size>1)return "incompatible";
  }
  return "";
}

export function cabinetWireIssue(draft,wire,skip=-1){
  const find=id=>draft.items.find(i=>i.unitId===id);
  if(!wire.from&&!wire.to||wire.from&&!find(wire.from)||wire.to&&!find(wire.to)||!wire.from&&!wire.start&&!wire.combTap||!wire.to&&!wire.end)return "invalid";
  const phase=wire.signal.match(/^L([123])$/);
  if(wire.clampId&&(!phase||cabinetProduct(find(wire.clampId)?.device.code).style!=="clamp"))return "ctConflict";
  if(phase&&Number(phase[1])>draft.board.design.phases)return "incompatible";
  for(const [id,pin,field] of [[wire.from,wire.start,"fromPin"],[wire.to,wire.end,"toPin"]]){
    const item=find(id);
    const style=cabinetProduct(item?.device.code).style;
    if(style==="clamp"&&(wire.signal!=="CT"||id!==wire.from||!["S1","S2"].includes(wire.start)))return "incompatible";
    const physical=wire[field]&&item?cabinetPorts(item,draft.rails.find(r=>r.id===item.railId)?.busMount).find(p=>p.key===wire[field]):null;
    if(wire[field]&&!physical)return "incompatible";
    if(physical&&draft.rails.some(r=>r.id===item.railId&&r.busMount)&&draft.board.design.wires.some((w,i)=>skip!==i&&
      (w.from===id&&w.fromPin===physical.key||w.to===id&&w.toPin===physical.key)))return "incompatible";
    const port=(physical?.name||pin||"").trim().toUpperCase().replace(/^\d+[:.]/,"");
    if(item?.device.code==="passNP"&&!["PE","N"].includes(wire.signal))return "incompatible";
    if(item?.device.code==="split3"&&port!==(phase?"L":wire.signal))return "incompatible";
    if(style==="phaseBlock"&&wire.signal!=="L1")return "incompatible";
    if(physical&&phase&&/^L[123]$/.test(port)&&port!==wire.signal)return "incompatible";
    if(phase&&item?.device.phase&&item.device.phase!=="3L"&&item.device.phase!==wire.signal&&
      ["breaker","rcbo","rcd","contactor","psu"].includes(style))return "incompatible";
    if(/^L[1-3]?$/.test(port)&&["N","PE"].includes(wire.signal))return "incompatible";
    if((wire.signal==="PE"&&(["breaker","main","rcbo","rcd","neutral","contactor","master"].includes(style)||port==="N"))||
      (wire.signal!=="PE"&&(style==="earth"||port==="PE"))||(wire.signal!=="N"&&style==="neutral")||
      (port==="N"&&wire.signal!=="N")||(wire.signal==="N"&&style==="breaker"))return "incompatible";
  }
  const same=(a,b)=>a.from===b.from&&a.to===b.to&&a.start===b.start&&a.end===b.end&&a.fromPin===b.fromPin&&a.toPin===b.toPin;
  if(draft.board.design.wires.some((w,i)=>skip!==i&&w.signal===wire.signal&&(w.cableId||null)===(wire.cableId||null)&&
    (same(w,wire)||same(w,{from:wire.to,to:wire.from,start:wire.end,end:wire.start,fromPin:wire.toPin,toPin:wire.fromPin}))))return "duplicated";
  return cabinetRelayIssue(draft,wire,skip,wire.from)||(wire.from===wire.to?"":cabinetRelayIssue(draft,wire,skip,wire.to));
}
