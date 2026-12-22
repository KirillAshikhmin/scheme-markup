import {cabinetSize,cabinetPosition} from "./cabinet.js";

export const cabPitch=44;
const cabRow=274;
export const cabLeft=98;
export const cabHeight=184;
export function cabPinY(slot,pin){
  return slot.bus?(pin.side?25:8):pin.side?slot.h-12:12;
}
export function cabinetLayout({items,rails}){
  const width=Math.max(8,Math.min(120,Math.ceil(Math.max(...rails.map(cabinetSize),1))))*cabPitch+cabLeft*2;
  const tops=[];
  let height=rails.length?105:cabRow+105;
  for(const rail of rails){
    tops.push(height-3-(rail.busMount?28:0));
    height+=rail.busMount?104:cabRow;
  }
  const slots=new Map();
  rails.forEach((rail,row)=>{
    if(!cabinetSize(rail))return;
    const y=tops[row];
    for(const item of items.filter(i=>i.railId===rail.id)){
      const pos=cabinetPosition(item,rail);
      if(!Number.isFinite(pos.x)||!(pos.width>0)||pos.width>120)continue;
      slots.set(item.unitId,{x:cabLeft+pos.x*cabPitch,y,w:pos.width*cabPitch,row,bus:rail.busMount,h:rail.busMount?40:cabHeight});
    }
  });
  return {width,height,tops,slots};
}

// A sleeve belongs to one physical cable, independently of core count.
// Preserve the same coordinates when a layer or a signal is hidden.
export function cabinetEdges(design,width){
  const ends=new Map(),groups=[new Map(),new Map()];
  for(const w of design?.wires||[]){
    if(w.combTap||w.from&&w.to)continue;
    const top=(w.edge||(w.from?design.outEdge:design.inEdge)||(!w.from?"top":"bottom"))==="top";
    const side=groups[+top],key=w.cableId?"K"+w.cableId:w.from?w.end:w.start;
    if(!side.has(key))side.set(key,{top,key,order:side.size});
    ends.set(w,side.get(key));
  }
  for(const side of groups)for(const edge of side.values()){
    edge.step=(width-2*cabLeft)/side.size;
    edge.edgeX=cabLeft+(edge.order+.5)*edge.step;
  }
  return ends;
}

export function cabinetPathPoints({a,b,w,route,index,width,height,edgeX,top=!a,from,to,rows,clamp}){
  const order=["L1","L2","L3","N","PE","A","B","DC","GND","COM","IN"].indexOf(w.signal);
  const offset=order<0?(index%5-2)*5:[-9,0,9,10,15,-9,9,-14,14,-7,7][order];
  const pin=(slot,port)=>slot.x+(port?port.x*slot.w:8+(index%4)*4);
  const x1=a?pin(a,from):edgeX+offset*.32,x2=b?pin(b,to):edgeX+offset*.32;
  const portY=(slot,p,side)=>slot.y+(p?cabPinY(slot,p):side?slot.h+5:-5);
  const edgeY=top?25:height-34;
  const y1=a?portY(a,from,1):edgeY,y2=b?portY(b,to,0):edgeY;
  const outA=from?.side??1,outB=to?.side??0;
  const channel=(slot,side)=>side?slot.y+slot.h+19+index%8*4:slot.bus?slot.y-35-index%4*3:slot.y-38-index%8*4;
  const lane=top?45:height-50;
  const yA=a?channel(a,outA):lane;
  const yB=b?channel(b,outB):lane;
  const left=route==="left"||route==="duct"&&(x1+x2<width);
  const side=left?37+index%11*4:width-37-index%11*4;
  const gap=top?0:rows;
  const sameGap=(a?a.row+outA:gap)===(b?b.row+outB:gap);
  const pts=clamp&&!a?[[x1,y1],[x1,clamp.cy-19],[x2,clamp.cy-19],[x2,y2]]:
    clamp&&a?[[x1,y1],[x1,clamp.cy+(outA?24:-24)],[side,clamp.cy+(outA?24:-24)],[side,yB],[x2,yB],[x2,y2]]:
    route==="direct"?[[x1,y1],[x2,y2]]:sameGap&&route==="duct"?[[x1,y1],[x1,yA],[x2,yA],[x2,y2]]:[[x1,y1],[x1,yA],[side,yA],[side,yB],[x2,yB],[x2,y2]];
  return {pts:cabManualPath(w,pts),x1,y1,x2,y2,outA,outB};
}

export function cabinetCTTrace({clip,b,port,w,route,width}){
  const plus=w.start==="S1",sign=port.side?1:-1;
  const x=b.x+b.w*port.x,y=b.y+cabPinY(b,port);
  const left=route==="left"||route==="duct"&&clip.cx+x<width;
  const rail=left?49:width-49;
  const flank=left?-1:1;
  const s=plus?1:-1;
  const inlet=[clip.cx+flank*14,clip.cy+s*2.6];
  const lane=b.y+(port.side?b.h+40:-48)+s*2.6;
  const trunk=rail+flank*s*2.6;
  const pts=route==="direct"?[inlet,[x,y]]:[inlet,[trunk,inlet[1]],[trunk,lane],[x,lane],[x,y]];
  return {x,y,sign,plus,pts:cabManualPath(w,pts)};
}

// Give each jacket an exit ordered by the opposite end of the run.
export function cabBusExits(pairs,assignments,slots){
  const pins=new Map(),offsets=new Map();
  let lane=0,jumper=0;
  for(const group of new Set(pairs.values())){
    const w=group[0],ends=assignments.get(w);
    const offset={from:0,to:0};
    if(/^(COM|IN\d*)$/.test(w.signal))offset.lane=w.cableId?lane++:jumper++;
    offsets.set(w,offset);
    for(const key of ["from","to"]){
      const pin=ends[key],opposite=key==="from"?"to":"from";
      if(!pin)continue;
      const slot=slots.get(w[opposite]);
      const x=slot?slot.x+ends[opposite].x*slot.w:Infinity;
      if(!pins.has(pin))pins.set(pin,[]);
      pins.get(pin).push({x,key,offset});
    }
  }
  for(const ends of pins.values()){
    ends.sort((a,b)=>a.x-b.x);
    ends.forEach(({offset,key},i)=>{offset[key]=(i-(ends.length-1)/2)*20;});
  }
  return offsets;
}
export function cabBusPath(group,{assignments,slots,edgeX,index,width,height,route,exits,top=!group[0].from,rows=Infinity}){
  const first=group[0],wide=group.length>=4;
  const lane=exits.get(first).lane;
  const edge=top?23:height-32;
  const lead=key=>{
    const slot=slots.get(first[key]);
    // A contact cable may fan out across multiple modules and both faces.
    const bottom=group.filter(w=>assignments.get(w)[key]?.side).length;
    const side=slot?Number(bottom*2>group.length):top?1:0;
    const sign=side?1:-1;
    const pins=group.map((wire,i)=>{
      const pin=assignments.get(wire)[key],part=slots.get(wire[key]);
      return part?[part.x+pin.x*part.w,part.y+cabPinY(part,pin)]:[edgeX+(i-(group.length-1)/2)*Math.min(5,24/group.length),edge];
    });
    const center=pins.reduce((sum,p)=>sum+p[0],0)/pins.length+exits.get(first)[key];
    const y=slot?slot.y+(side?slot.h:0):edge;
    const base=slot?31:lane!=null?0:21;
    const joint=[center,y+sign*base];
    const gap=lane==null?base+(wide?18:8):slot?37+(lane%4)*11:13+(lane%5)*12;
    const bend=[center,y+sign*gap];
    return {pins,sign,center,y,joint,bend,gap:slot?slot.row+side:top?0:rows};
  };
  const a=lead("from"),b=lead("to");
  const left=route==="left"||route==="duct"&&a.center+b.center<width;
  const side=lane==null?41+index%5*7:17+(lane%6)*13;
  const guide=left?side:width-side;
  const level=Math.abs(a.bend[1]-b.bend[1])<8||a.gap===b.gap;
  const pts=route==="direct"?[a.joint,b.joint]:level&&route==="duct"?
    [a.joint,a.bend,[b.center,a.bend[1]],b.joint]:
    [a.joint,a.bend,[guide,a.bend[1]],[guide,b.bend[1]],b.bend,b.joint];
  return {a,b,pts:cabManualPath(first,pts)};
}

// Only interior vertices are persisted. A moved terminal remains attached
// to the same channel, independently of zoom, filters and cable index.
function cabManualPath(w,pts){
  if(!w.bends?.length)return pts;
  const inner=w.bends.map(point=>[...point]);
  const start=pts[0],end=pts.at(-1);
  if(inner.length===1)return [start,...inner,end];
  const axis=w.signal==="CT"?1:0;
  inner[0][axis]=start[axis];
  inner.at(-1)[0]=end[0];
  return [start,...inner,end];
}

export function cabinetBend(points,segment,point,insert=false){
  const pts=points.map(p=>[...p]);
  const a=pts[segment],b=pts[segment+1];
  if(!a||!b)return null;
  const axis=Math.abs(b[0]-a[0])>Math.abs(b[1]-a[1])?1:0;
  const coord=p=>[Math.round(p[0]),Math.round(p[1])];
  if(insert){
    const c=coord(point);
    c[axis]=a[axis];
    // Two coincident vertices let either half be moved independently.
    pts.splice(segment+1,0,c,[...c]);
  }else{
    const v=Math.round(point[axis]);
    if(segment===0)pts.unshift([...a],[...a]);
    if(segment===points.length-2)pts.push([...b],[...b]);
    if(segment===0)pts[1][1-axis]=a[1-axis]+(b[1-axis]-a[1-axis])*.2;
    if(segment===points.length-2)pts.at(-2)[1-axis]=b[1-axis]+(a[1-axis]-b[1-axis])*.2;
    if(segment===0)a[1-axis]=pts[1][1-axis];
    if(segment===points.length-2)b[1-axis]=pts.at(-2)[1-axis];
    a[axis]=b[axis]=v;
  }
  return pts.length<=130?pts.slice(1,-1):null;
}
