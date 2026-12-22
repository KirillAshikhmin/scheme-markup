import {cabinetProduct} from "./cabinetCatalog.js";

// The electrical net is always stored per conductor. A comb is its physical
// realization. Revalidate it against terminals and geometry on every redraw.
export function cabinetCombs(draft){
  const wires=draft.board.design?.wires||[],runs=[],extensions=[],invalid=new Set(wires.filter(w=>w.comb));
  const feeds=new Map();
  for(const w of wires){
    if(!w.to||!w.from||w.cableId||!/^L[123]$|^N$/.test(w.signal))continue;
    if(!feeds.has(w.to))feeds.set(w.to,[]);
    feeds.get(w.to).push(w);
  }
  function contact(item,phaseOnly=false){
    const product=cabinetProduct(item.device.code);
    const n=product.style==="breaker"?1:product.style==="rcbo"?2:0;
    const input=feeds.get(item.unitId);
    if(item.device.pins||input?.some(w=>w.toPin||w.clampId)||!n||item.spanModules!==n||input?.length!==n||item.startModule==null)return;
    const phase=input.find(w=>w.signal!=="N"),neutral=input.find(w=>w.signal==="N");
    if(!phase||n===2&&!neutral||item.device.phase&&item.device.phase!==phase.signal||Number(phase.signal[1])>draft.board.design.phases)return;
    if(input.some(w=>!draft.items.some(a=>a.unitId===w.from)))return;
    if(phaseOnly){
      if(neutral?.comb||phase.end&&phase.end!==phase.signal&&phase.end!=="L")return;
      return {item,wire:phase,key:JSON.stringify([phase.signal,phase.from,phase.fromPin,phase.start])};
    }
    if(input.some(w=>w.comb!==phase.comb||w.combSet!==phase.combSet))return;
    const pair=neutral?[phase,neutral]:[phase];
    return {item,phase:phase.signal,wires:pair,key:JSON.stringify([item.device.code,phase.comb,phase.combSet,...pair.map(w=>[w.from,w.fromPin,w.start===w.signal?"":w.start,w.end===w.signal?"":w.end])])};
  }
  function finish(rail,parts){
    if(parts.length<2)return;
    const list=parts.flatMap(p=>p.wires),head=list[0];
    const cycle=parts[0].phase!==parts[1].phase;
    if(cycle&&(parts.length<3||parts[0].phase!=="L1"))return;
    if(head.comb){
      if(wires.filter(w=>w.combSet===head.combSet).length!==list.length)return;
      for(const w of list)invalid.delete(w);
    }
    const pattern=list.slice(0,(cycle?3:1)*parts[0].wires.length).map(w=>w.signal).join("·");
    runs.push({rail,items:parts.map(p=>p.item),wires:list,kind:head.comb,pattern});
  }
  // Mixed rows are explicit. Their continuous spine spans module pitches,
  // while each tooth lands only on L. N retains its own independent feed.
  function phaseRows(rail,row,placed){
    let parts=[];
    function flush(){
      if(parts.length<2||new Set(parts.map(p=>p.item.device.code)).size<2)return;
      const items=parts.map(p=>p.item),list=parts.map(p=>p.wire),head=list[0];
      const teeth=items.map(i=>i.startModule-items[0].startModule);
      const run={rail,items,wires:list,teeth,pattern:head.signal};
      if(placed){
        if(!head.comb||wires.filter(w=>w.combSet===head.combSet).length!==list.length)return;
        for(const wire of list)invalid.delete(wire);
        runs.push({...run,kind:head.comb});
      }else if(!runs.some(r=>r.teeth&&r.wires.some(w=>list.includes(w)))){
        extensions.push(run);
      }
    }
    for(const item of row){
      const p=contact(item,true),last=parts.at(-1);
      if(last&&(!p||last.key!==p.key||last.item.startModule+last.item.spanModules!==item.startModule||
        placed&&(last.wire.combSet!==p.wire.combSet||last.wire.comb!==p.wire.comb))){
        flush();
        parts=[];
      }
      if(p)parts.push(p);
    }
    flush();
  }
  for(const rail of draft.rails){
    const row=draft.items.filter(i=>i.railId===rail.id).sort((a,b)=>a.startModule-b.startModule);
    let parts=[];
    for(const item of row){
      const p=contact(item),last=parts.at(-1),first=parts[0];
      if(last){
        const same=parts.length<2||parts[1].phase===first.phase;
        const repeat=p&&p.phase===first.phase&&same;
        const rotate=p&&first.phase==="L1"&&p.phase==="L"+(parts.length%3+1)&&(parts.length===1||!same);
        if(!p||last.key!==p.key||last.item.startModule+last.item.spanModules!==item.startModule||!repeat&&!rotate){
          finish(rail,parts);
          parts=[];
        }
      }
      if(p)parts.push(p);
    }
    finish(rail,parts);
    phaseRows(rail,row,true);
    phaseRows(rail,row,false);
  }
  return {runs,extensions,invalid:[...invalid]};
}
export function cabinetSetComb(draft,run,kind){
  const next=1+draft.board.design.wires.reduce((max,w)=>Math.max(max,w.combSet||0),0);
  for(const wire of run.wires){
    if(kind){wire.comb=kind;wire.combSet=next;}
    else{delete wire.comb;delete wire.combSet;}
  }
}
export function cabinetAutoComb(draft,kind="PIN"){
  for(const run of cabinetCombs(draft).runs)if(!run.kind&&run.wires.every(w=>w.auto))cabinetSetComb(draft,run,kind);
}
