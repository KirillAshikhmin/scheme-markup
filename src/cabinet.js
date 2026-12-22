import {equipmentBoardPreviewSpace} from "./equipmentBoards.js";
import {strings} from "./strings.js";
import {cabinetProduct} from "./cabinetCatalog.js";

import {cabinetPorts} from "./cabinetPorts.js";

const cabWords=strings.cabinet;
export function cabinetNew(kind,label,rows=4,width=24,phases=1,reserve=25){
  const draft={board:{label,design:{kind,phases,route:"duct",wires:[]},reserve:[{scope:"board",kind:"percent",value:reserve,rounding:"ceil"}]},rails:[],items:[]};
  for(let i=0;i<rows;i++)cabinetAddRow(draft,width);
  return draft;
}
export function cabinetBuiltInBars(draft){
  const modules=draft.rails.find(r=>r.capacityModules)?.capacityModules;
  if(!modules||modules<6||draft.rails.some(r=>r.busMount))return false;
  const rail={id:"~bars",busMount:true,label:cabWords.builtIn,modulePitchMm:18,usableLengthMm:modules*18,orientation:"horizontal",keepouts:[]};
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
  return structuredClone({board,rails:rows("equipmentBoardRails"),items});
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
  let at=x;
  for(const member of members){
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
  const movable=draft.items.filter(i=>!i.device.pin&&i.spanModules>0);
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
  const item={unitId:options.unitId||"~"+(draft.items.length+1),title:options.title||product.label,device,spanModules:width,orientation:"horizontal"};
  if(product.style==="clamp"){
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
export function cabinetWireIssue(draft,wire,skip=-1){
  const find=id=>draft.items.find(i=>i.unitId===id);
  if(wire.from===wire.to||wire.from&&!find(wire.from)||wire.to&&!find(wire.to)||!wire.from&&!wire.start||!wire.to&&!wire.end)return "invalid";
  const phase=wire.signal.match(/^L([123])$/);
  if(wire.clampId&&(!phase||cabinetProduct(find(wire.clampId)?.device.code).style!=="clamp"))return "ctConflict";
  if(phase&&Number(phase[1])>draft.board.design.phases)return "incompatible";
  for(const [id,pin] of [[wire.from,wire.start],[wire.to,wire.end]]){
    const item=find(id);
    const style=cabinetProduct(item?.device.code).style;
    if(style==="clamp"&&(wire.signal!=="CT"||id!==wire.from||!["S1","S2"].includes(wire.start)))return "incompatible";
    const field=id===wire.from?"fromPin":"toPin";
    const physical=wire[field]&&item?cabinetPorts(item,draft.rails.find(r=>r.id===item.railId)?.busMount).find(p=>p.key===wire[field]):null;
    if(wire[field]&&!physical)return "incompatible";
    const port=(physical?.name||pin||"").trim().toUpperCase().replace(/^\d+:/,"");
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
  return "";
}
