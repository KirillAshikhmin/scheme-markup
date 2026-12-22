import {cabinetProduct} from "./cabinetCatalog.js";
import {cabinetPinChoices,cabinetPorts} from "./cabinetPins.js";

export function cabinetCombPoles(item){
  if(item?.startModule==null||item.device.pins||item.device.phase==="3L")return 0;
  const style=cabinetProduct(item.device.code).style;
  const n=style==="breaker"?1:style==="rcbo"?2:0;
  return item.spanModules===n?n:0;
}
export function cabinetCombTag(run,item){
  return item.device.tag+(run?.teeth&&item.spanModules===2?" (L)":"");
}
// The electrical net is always stored per conductor. A comb is its physical
// realization. Revalidate it against terminals and geometry on every redraw.
export function cabinetCombs(draft){
  const wires=draft.board.design?.wires||[],runs=[],extensions=[],invalid=new Set(wires.filter(w=>w.comb));
  const feeds=new Map(),sources=new Map();
  for(const w of wires){
    if(!w.to||!w.from&&!w.combTap||w.cableId||w.toPin?.startsWith("↓")||!/^L[123]$|^N$/.test(w.signal))continue;
    if(w.comb&&w.from)sources.set(w.combSet+"/"+w.signal,w);
    if(!feeds.has(w.to))feeds.set(w.to,[]);
    feeds.get(w.to).push(w);
  }
  // A named screw and a legacy signal-only address can denote the same
  // output. Never infer that equivalence from an arbitrary free bus terminal.
  const ports=new Map(),keys=new Map();
  function key(w){
    const src=w.combTap?sources.get(w.combSet+"/"+w.signal)||w:w;
    if(keys.has(src))return keys.get(src);
    const {from,fromPin,start,signal}=src;
    const result=[from,fromPin,start&&start!==signal?start:""];
    if(from&&(fromPin||result[2])){
      const item=draft.items.find(i=>i.unitId===from);
      if(item){
        if(!ports.has(item))ports.set(item,cabinetPorts(item,draft.rails.find(r=>r.id===item.railId)?.busMount));
        const choices=wire=>cabinetPinChoices(item,ports.get(item),wire,"from");
        const actual=choices(src),implicit=choices({signal,start:signal});
        if(actual.length===1&&implicit.length===1&&actual[0]===implicit[0]){
          result[1]=undefined;
          result[2]="";
        }
      }
    }
    keys.set(src,result);
    return result;
  }
  function contact(item,phaseOnly=false){
    const n=cabinetCombPoles(item);
    const input=feeds.get(item.unitId);
    if(!n||!input||input.length!==n&&!(phaseOnly&&n===2&&input.length===1))return;
    if(input.some(w=>w.clampId||w.toPin&&w.toPin!==(w.signal==="N"?"↑2 N":"↑1 L")||
      w.end&&w.end!==w.signal&&!(w.signal!=="N"&&w.end==="L")))return;
    const phase=input.find(w=>w.signal!=="N"),neutral=input.find(w=>w.signal==="N");
    if(!phase||n===2&&!neutral&&(!phaseOnly||input.length>1)||item.device.phase&&item.device.phase!==phase.signal||Number(phase.signal[1])>draft.board.design.phases)return;
    if(input.some(w=>!w.combTap&&!draft.items.some(a=>a.unitId===w.from)))return;
    if(phaseOnly){
      if(neutral?.comb)return;
      return {item,wire:phase,key:JSON.stringify([phase.signal,...key(phase)])};
    }
    if(input.some(w=>w.comb!==phase.comb||w.combSet!==phase.combSet))return;
    const pair=neutral?[phase,neutral]:[phase];
    // On an installed 3-phase comb L1, L2 and L3 use different screws.
    // Compare each repeated phase with its own feeder, including during wiring.
    if(phase.comb&&JSON.stringify(key(phase))!==JSON.stringify(key(sources.get(phase.combSet+"/"+phase.signal)||phase)))return;
    return {item,phase:phase.signal,wires:pair,key:JSON.stringify([item.device.code,phase.comb,phase.combSet,phase.comb?null:key(phase),neutral&&key(neutral)])};
  }
  function finish(rail,parts){
    if(parts.length<2)return;
    const list=parts.flatMap(p=>p.wires),head=list[0];
    const cycle=parts[0].phase!==parts[1].phase;
    if(cycle&&(parts.length<3||parts[0].phase!=="L1"))return;
    if(head.comb){
      if(wires.filter(w=>w.combSet===head.combSet).length!==list.length)return;
      if(new Set(list.filter(w=>w.from&&w.signal!=="N").map(w=>w.from)).size>1)return;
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
  for(const r of runs)if(r.kind)r.open=[...new Set(r.wires.filter(w=>!sources.has(w.combSet+"/"+w.signal)).map(w=>w.signal))];
  return {runs,extensions,invalid:[...invalid]};
}
export function cabinetSetComb(draft,run,kind){
  const next=1+draft.board.design.wires.reduce((max,w)=>Math.max(max,w.combSet||0),0);
  if(!kind&&run.wires.some(w=>w.combTap))draft.board.design.wires=draft.board.design.wires.filter(w=>!w.combTap||!run.wires.includes(w));
  for(const wire of run.wires){
    if(kind){wire.comb=kind;wire.combSet=next;}
    else{delete wire.comb;delete wire.combSet;}
  }
}
export function cabinetAutoComb(draft,kind="PIN"){
  for(const run of cabinetCombs(draft).runs)if(!run.kind&&run.wires.every(w=>w.auto))cabinetSetComb(draft,run,kind);
}

export function cabinetCombTap({to,signal,comb,combSet}){
  return {from:null,to,signal,end:signal,combTap:true,comb,combSet,auto:false};
}

// A drag changes a bounded interval, never the maximal compatible run.
// Real conductors stay on their screws. A tooth without its own feed is
// represented only by a tap and never becomes an external cable.
export function cabinetCombPlan(draft,anchor,target,original,kind="PIN"){
  let items=[anchor];
  const fail=error=>({error,items});
  if(!target||target.railId!==anchor.railId)return fail("combRow");
  const row=draft.items.filter(i=>i.railId===anchor.railId).sort((a,b)=>a.startModule-b.startModule);
  let a=row.indexOf(anchor),b=row.indexOf(target);
  if(a<0||b<0)return fail("combRow");
  if(a>b)[a,b]=[b,a];
  const before=cabinetCombs(draft);
  const old=original?.wires[0].combSet;
  const sets=new Set(old?[old]:[]);
  if(original)kind=original.kind;
  for(const run of before.runs){
    if(!run.kind||run.rail.id!==anchor.railId||run.wires[0].combSet===old)continue;
    const left=row.indexOf(run.items[0]),right=row.indexOf(run.items.at(-1));
    if(left>b||right<a)continue;
    if(run.kind!==kind)return fail("combConflict");
    a=Math.min(a,left);
    b=Math.max(b,right);
    sets.add(run.wires[0].combSet);
  }
  items=row.slice(a,b+1);
  if(items.some((item,i)=>!cabinetCombPoles(item)||i&&row[a+i-1].startModule+row[a+i-1].spanModules!==item.startModule))return fail("combRow");
  const same=before.runs.find(r=>r.kind&&sets.size===1&&sets.has(r.wires[0].combSet)&&r.items.length===items.length&&r.items[0]===items[0]);
  if(same)return {items,run:same,unchanged:true,index:draft.board.design.wires.indexOf(same.wires[0])};
  const next=structuredClone(draft),design=next.board.design;
  const clear=design.wires.filter(w=>sets.has(w.combSet));
  const multi=items.length>1;
  if(!multi&&!old)return fail("combRow");
  const neutral=items.every(item=>cabinetCombPoles(item)===2&&item.device.code===anchor.device.code);
  if(multi&&!neutral&&clear.some(w=>w.signal==="N"))return fail("combConflict");
  cabinetSetComb(next,{wires:clear},"");
  if(!multi)return {next,items,index:-1};
  const ids=new Set(items.map(i=>i.unitId)),selected=[];
  for(const item of items){
    const inputs=design.wires.filter(w=>w.to===item.unitId&&/^L[123]$|^N$/.test(w.signal));
    const signals=[item.device.phase||"L1"];
    if(neutral)signals.push("N");
    for(const signal of signals){
      const matches=inputs.filter(w=>signal==="N"?w.signal==="N":w.signal!=="N");
      const wire=matches[0];
      if(matches.length>1||wire&&(!wire.from||ids.has(wire.from)||wire.cableId||wire.clampId||wire.comb||wire.signal!==signal))return fail("combConflict");
      if(design.wires.some(w=>w.from===item.unitId&&w.fromPin===(signal==="N"?"↑2 N":"↑1 L")))return fail("combConflict");
      const link=wire||cabinetCombTap({to:item.unitId,signal});
      if(!wire)design.wires.push(link);
      link.auto=false;
      selected.push(link);
    }
  }
  cabinetSetComb(next,{wires:selected},kind);
  const run=cabinetCombs(next).runs.find(r=>r.kind&&r.wires.includes(selected[0]));
  if(!run||original&&run.pattern!==original.pattern)return fail("combConflict");
  return {next,items,run,index:design.wires.indexOf(selected[0])};
}

// Connecting an unused tooth supplies that conductor of the entire comb.
export function cabinetCombFeed(draft,wire){
  const runs=cabinetCombs(draft).runs.filter(r=>r.kind);
  // A drag may start on the comb itself. Store the feed in source → tap order.
  const sourceOnComb=()=>wire.fromPin?.startsWith("↑")&&runs.some(r=>r.wires.some(w=>w.to===wire.from&&wire.fromPin===(w.signal==="N"?"↑2 N":"↑1 L")));
  if(sourceOnComb()){
    Object.assign(wire,{from:wire.to,to:wire.from,fromPin:wire.toPin,toPin:wire.fromPin,start:wire.end,end:wire.start});
  }
  const run=runs.find(r=>r.items.some(i=>i.unitId===wire.to)&&r.wires.some(w=>(w.signal==="N")===(wire.signal==="N")));
  if(!run)return -1;
  if(sourceOnComb())return -2;
  const tap=run.wires.find(w=>w.to===wire.to&&w.signal===wire.signal);
  if(wire.toPin?.startsWith("↓"))return -1;
  if(!tap||wire.toPin&&wire.toPin!==(wire.signal==="N"?"↑2 N":"↑1 L"))return -2;
  if(!tap.combTap||!run.open.includes(wire.signal)||!wire.from||wire.cableId||run.items.some(i=>i.unitId===wire.from))return -2;
  if(wire.end&&wire.end!==wire.signal&&!(wire.signal!=="N"&&wire.end==="L"))return -2;
  if(wire.signal!=="N"&&run.wires.some(w=>w.signal!=="N"&&w.from&&w.from!==wire.from))return -2;
  wire.comb=tap.comb;
  wire.combSet=tap.combSet;
  return draft.board.design.wires.indexOf(tap);
}
