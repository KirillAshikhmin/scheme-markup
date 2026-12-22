import {cabinetFits,cabinetSummary} from "./cabinet.js";
import {cabinetCombs,cabinetSetComb} from "./cabinetCombs.js";
import {cabinetConnections} from "./cabinetPorts.js";
import {cabinetLayout,cabinetPathPoints,cabinetCTTrace,cabPitch,cabLeft} from "./cabinetLayout.js";

// Compare unfiltered drawings in one scale. Count one physical feed per
// signal on a comb and individual cores up to the edge of the enclosure.
export function cabinetLength(draft,runs,assignments,segments){
  const {slots,width,height}=cabinetLayout(draft);
  const {wires,route:common}=draft.board.design;
  const skip=new Set(),edges=new Map(),clamps=new Map();
  for(const run of runs){
    const fed=new Set();
    for(const wire of run.wires){
      if(fed.has(wire.signal))skip.add(wire);
      fed.add(wire.signal);
    }
  }
  const label=w=>w.cableId?"K"+w.cableId:!w.from?w.start:w.end;
  for(const w of wires){
    if((!w.from||!w.to)&&!edges.has(label(w)))edges.set(label(w),edges.size);
    if(w.clampId){
      const s=slots.get(w.from||w.to),p=assignments.get(w)[w.from?"from":"to"];
      if(s&&p)clamps.set(w.clampId,{cx:s.x+p.x*s.w,cy:s.y+(p.side?s.h+23:-55)});
    }
  }
  let length=0;
  for(const [index,w] of wires.entries()){
    if(skip.has(w)||w.signal==="PATH")continue;
    const a=slots.get(w.from),b=slots.get(w.to),clip=clamps.get(w.from);
    const {from,to}=assignments.get(w);
    const route=w.route||common;
    const edgeX=cabLeft+((edges.get(label(w))||0)+.5)*(width-cabLeft*2)/Math.max(1,edges.size);
    let path;
    if(clip&&b&&to&&w.signal==="CT")path=cabinetCTTrace({clip,b,port:to,w,route,width});
    else if((a||b)&&(!w.from||a)&&(!w.to||b)){
      path=cabinetPathPoints({a,b,w,route,index,width,height,edgeX,from,to,rows:draft.rails.length,clamp:clamps.get(w.clampId)});
    }else continue;
    const span=cabPathLength(path.pts);
    length+=span;
    segments?.set(w,span*18/cabPitch);
  }
  return {length:Math.round(length*18/cabPitch),combs:runs.length,saved:skip.size,covered:runs.reduce((n,r)=>n+r.items.length,0)};
}

export function cabPathLength(pts){
  let length=0;
  for(let i=1;i<pts.length;i++)length+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
  return length;
}

export function cabinetEstimate(draft){
  const runs=cabinetCombs(draft).runs.filter(r=>r.kind);
  return cabinetLength(draft,runs,cabinetConnections(draft).assignments);
}

// Keep installed combs intact. Only propose the homogeneous runs accepted
// by the same checks as the manual comb dialogue. Never change a net.
export function cabinetOptimize(source,keepGaps=cabinetSummary(source).spacing>0){
  const next=structuredClone(source);
  const {items,rails,board}=next;
  const power=board.design.kind==="power";
  const before=cabinetEstimate(next);
  const installed=cabinetCombs(next);
  const fixed=new Set(installed.runs.filter(r=>r.kind).flatMap(r=>r.items));
  const feeds=new Set(board.design.wires.filter(w=>w.comb).map(w=>w.to));
  if(!board.design.wires.some(w=>w.signal!=="PATH"))return {next:null,before,after:before,moved:[]};
  const assigned=cabinetConnections(next).assignments;
  const railById=new Map(rails.map(r=>[r.id,r]));
  const slack=new Map();
  for(const r of cabinetSummary(source).rules)if(r.scope==="rail"){
    const free=r.unit==="modules"&&r.free!=null&&r.required!=null?r.free-r.required:0;
    slack.set(r.railId,Math.min(free,slack.get(r.railId)??Infinity));
  }
  const movable=items.filter(i=>i.spanModules>0&&i.startModule!=null&&railById.get(i.railId)?.capacityModules&&
    !i.device.pin&&!fixed.has(i)&&!feeds.has(i.unitId));
  // With a cooling allowance, preserve the occupied slots and do not move
  // an isolated part into a denser row when exchanging equal-width parts.
  const neighbors=i=>items.filter(j=>j!==i&&i.railId===j.railId&&
    (j.startModule+j.spanModules===i.startModule||i.startModule+i.spanModules===j.startModule)).length;
  const candidates=()=>{
    if(!power)return [];
    return cabinetCombs(next).runs.filter(r=>r.kind||r.wires.every(w=>!w.fromPin&&!w.toPin&&!w.route&&!w.type&&!w.section&&!w.clampId));
  };
  const measure=()=>cabinetLength(next,candidates(),assigned);
  // Prefer more replaced jumpers without paying for them in extra wire.
  // Never split an existing comb to improve the count.
  const better=(a,b)=>a.length<=before.length&&a.covered>=before.covered&&
    (a.saved>b.saved||a.saved===b.saved&&(a.length<b.length||a.length===b.length&&a.covered>b.covered));
  let best=measure();
  let budget=Math.min(3000,Math.ceil(500000/Math.max(1,board.design.wires.length)));
  const place=(i,rail,x)=>{i.railId=rail.id;i.startModule=x;};
  for(let pass=0;pass<2&&budget>0;pass++){
    let changed=false;
    for(const item of movable){
      const origin=railById.get(item.railId),start=item.startModule;
      let choice=null;
      for(const rail of rails){
        if(!rail.capacityModules||rail.mountingProfile!==origin.mountingProfile||rail.orientation!==origin.orientation||
          rail.modulePitchMm!==origin.modulePitchMm||rail.usableDepthMm!==origin.usableDepthMm)continue;
        const row=items.filter(i=>i!==item&&i.railId===rail.id);
        for(let x=0;x<=Math.min(rail.capacityModules,120)-item.spanModules&&budget>0;x++){
          if(rail===origin&&x===start)continue;
          const other=row.find(i=>i.startModule===x&&i.spanModules===item.spanModules);
          if(keepGaps&&(!other||neighbors(item)!==neighbors(other)))continue;
          if(other&&!movable.includes(other))continue;
          if(!other&&rail!==origin&&slack.get(rail.id)<item.spanModules)continue;
          if(!cabinetFits(next,item,rail,x,other?[other]:[]))continue;
          if(other&&!cabinetFits(next,other,origin,start,[item]))continue;
          budget--;
          place(item,rail,x);
          if(other)place(other,origin,start);
          const score=measure();
          if(better(score,best)){
            choice={rail,x,other};
            best=score;
          }
          place(item,origin,start);
          if(other)place(other,rail,x);
        }
      }
      if(choice){
        place(item,choice.rail,choice.x);
        if(choice.other)place(choice.other,origin,start);
        else if(choice.rail!==origin){
          if(slack.has(origin.id))slack.set(origin.id,slack.get(origin.id)+item.spanModules);
          if(slack.has(choice.rail.id))slack.set(choice.rail.id,slack.get(choice.rail.id)-item.spanModules);
        }
        changed=true;
      }
      if(!budget)break;
    }
    if(!changed)break;
  }
  // Resolve actual terminal sharing again once the proposed bars exist.
  for(const run of candidates())if(!run.kind)cabinetSetComb(next,run,"PIN");
  const after=cabinetEstimate(next);
  const valid=better(after,before)&&cabinetCombs(next).invalid.length<=installed.invalid.length;
  const moved=items.filter((i,k)=>i.railId!==source.items[k].railId||i.startModule!==source.items[k].startModule);
  return valid?{next,before,after,moved}:{next:null,before,after:before,moved:[]};
}
