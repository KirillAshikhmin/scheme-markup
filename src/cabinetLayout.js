import {cabinetSize,cabinetPosition} from "./cabinet.js";

export const cabPitch=44;
const cabRow=274;
export const cabLeft=98;
export const cabHeight=184;
export function cabPinY(slot,pin){
  return slot.bus?17:pin.side?slot.h-12:12;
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

export function cabinetPathPoints({a,b,w,route,index,width,height,edgeX,from,to,rows,clamp}){
  const order=["L1","L2","L3","N","PE","A","B","DC","GND","COM","IN"].indexOf(w.signal);
  const offset=order<0?(index%5-2)*5:[-9,0,9,10,15,-9,9,-14,14,-7,7][order];
  const pin=(slot,port)=>slot.x+(port?port.x*slot.w:8+(index%4)*4);
  const x1=a?pin(a,from):edgeX+offset*.32,x2=b?pin(b,to):edgeX+offset*.32;
  const portY=(slot,p,side)=>slot.y+(p?cabPinY(slot,p):side?slot.h+5:-5);
  const y1=a?portY(a,from,1):25,y2=b?portY(b,to,0):height-34;
  const outA=from?.side??1,outB=to?.side??0;
  const channel=(slot,side)=>side?slot.y+slot.h+19+index%8*4:slot.y-38-index%8*4;
  const yA=a?channel(a,outA):45;
  const yB=b?channel(b,outB):height-50;
  const left=route==="left"||route==="duct"&&(x1+x2<width);
  const side=left?37+index%11*4:width-37-index%11*4;
  const sameGap=(a?a.row+outA:0)===(b?b.row+outB:rows);
  const pts=clamp&&!a?[[x1,y1],[x1,clamp.cy-19],[x2,clamp.cy-19],[x2,y2]]:
    clamp&&a?[[x1,y1],[x1,clamp.cy+(outA?24:-24)],[side,clamp.cy+(outA?24:-24)],[side,yB],[x2,yB],[x2,y2]]:
    route==="direct"?[[x1,y1],[x2,y2]]:sameGap&&route==="duct"?[[x1,y1],[x1,yA],[x2,yA],[x2,y2]]:[[x1,y1],[x1,yA],[side,yA],[side,yB],[x2,yB],[x2,y2]];
  return {pts,x1,y1,x2,y2,outA,outB};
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
  return {x,y,sign,plus,pts};
}
