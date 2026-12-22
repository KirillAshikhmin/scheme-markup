import {strings} from "../strings.js";
import {cabinetSize,cabinetPosition,cabinetBlocked} from "../cabinet.js";
import {cabinetProduct} from "../cabinetCatalog.js";

import {cabinetCombs} from "../cabinetCombs.js";

import {cabinetConnections,cabinetPairs} from "../cabinetPorts.js";

const cabPitch=44;
const cabRow=274;
const cabLeft=98;
const cabHeight=184;
const cabInk="#18283c";
export const cabinetColors={L1:"#8f4927",L2:"#22252e",L3:"#68747d",N:"#1872d5",PE:"#168245","+24V":"#dc4539","+12V":"#c3252e",DC:"#c3252e",GND:"#37465a",A:"#df7623",B:"#1a988a",COM:"#65778b",IN:"#a13d81",DA1:"#6e49c6",DA2:"#ab6dce",LAN:"#087fa9",CT:"#287373",switchedPhase:"#b55a34"};
export function cabinetColor(signal){
  return Object.hasOwn(cabinetColors,signal)?cabinetColors[signal]:"#8d59ac";
}
function cabSvg(parent,tag,attributes={},text){
  const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  if(text!=null)node.textContent=text;
  if(parent)parent.append(node);
  return node;
}
function cabRect(g,x,y,width,height,fill,rx=0,stroke="none"){
  return cabSvg(g,"rect",{x,y,width,height,rx,fill,stroke});
}
function cabDot(g,cx,cy,r,fill,stroke="none"){
  return cabSvg(g,"circle",{cx,cy,r,fill,stroke});
}
function cabText(g,x,y,text,size=13,color=cabInk,limit=500){
  const label=String(text);
  const max=Math.floor(limit/(size*.57));
  return cabSvg(g,"text",{x,y,"font-size":size,fill:color,"font-weight":650,"text-anchor":"middle"},label.length>max?label.slice(0,Math.max(1,max-1))+"…":label);
}
function cabScrew(g,x,y,r=6){
  cabDot(g,x,y,r+1.6,"#53606c");
  cabDot(g,x,y,r,"url(#cab-metal)");
  cabSvg(g,"path",{d:"M"+(x-r*.65)+" "+(y+r*.6)+"l"+(r*1.3)+" "+(-r*1.2),stroke:"#485464","stroke-width":1.8});
}
function cabPinY(slot,pin){
  return slot.bus?17:pin.side?slot.h-12:12;
}
function cabFacePorts(g,item,slot,ports,visible){
  const w=slot.w,code=item.device.code;
  const module=/^WB|^Wiren/.test(code)&&code!=="WB-CT309"||code==="sprut";
  const dark=code==="sprut";
  const palette={"V+":"#df3230","GND":"#20252a","iGND":"#25252b",A:"#f6da18",B:"#fafafa",PE:"#068b45",N:"#23afe4",L:"#a95335"};
  for(const pin of ports){
    const x=pin.x*w-1,y=cabPinY(slot,pin),step=w*pin.pitch;
    const label=pin.name;
    const group=cabSvg(g,"g",{"data-pin":pin.key});
    cabSvg(group,"title",{},item.device.tag+" · "+pin.key);
    if(!visible){cabDot(group,x,y,3.8,"#f9fafb","#718597");continue;}
    const r=slot.bus?6:module?Math.min(4,step*.3):Math.min(7,step*.32);
    if(module){
      const size=code==="WB-MAP6S"&&pin.index<3&&!pin.side?16:step;
      cabRect(group,x-size/2,y-9,size,18,"#50a56c",1,"#356d47");
      const fill=Object.hasOwn(palette,label)?palette[label]:label.endsWith("+")?"#eee":label.endsWith("−")?"#333":"#267752";
      cabRect(group,x-size/2,y+(pin.side?-10:6),size,4,fill);
      if(label==="PE")cabRect(group,x-3,y+6,6,4,"#ffe031");
    }
    if(label.startsWith("LAN")){
      const width=Math.min(step-2,24);
      cabRect(group,x-width/2,y-8,width,16,"#152432",1,"#a4a8aa");
      for(let i=1;i<8;i++)cabRect(group,x-width/2+i*width/8,y-7,1,3,"#d4b14e");
    }else cabScrew(group,x,y,r);
    if(slot.bus)continue;
    let short=label.replace(/^IN(\d)/,"$1").replace(/^DA(\d)/,"$1").replace(/^K(\d)_/,"$1").replace(/^LAN/,"E");
    const rotate=short.length>=3&&step<20;
    const pos=y+(pin.side?-18:22);
    const text=cabText(group,x,pos,short,Math.min(module?8:10,rotate?7:step*.6),dark?"white":cabInk,Math.max(30,step+3));
    if(rotate)text.setAttribute("transform","rotate(-60 "+x+" "+(pos-3)+")");
  }
}
function cabSmartFace(g,item,w){
  const code=item.device.code,c=w/2,dark=code==="sprut";
  const ink=dark?"white":"#232e37";
  cabRect(g,0,0,w,cabHeight,dark?"#171721":"#f5f4ec",4,"#81868a");
  cabRect(g,4,47,w-8,90,dark?"#090913":"#fff",6,dark?"#2b2b32":"#dfddd3");
  if(dark){
    cabDot(g,19,64,5,"#f5f6ff");
    cabText(g,c,97,"sprut.hub 2 din",17,ink,w-16);
    for(const x of [25,58])cabDot(g,x,166,10,"#bf9e54","#8c7535");
    return;
  }
  cabDot(g,16,62,9,"#72be69");
  cabText(g,16,65,"wb",9,"white");
  const map=code==="WB-MAP6S";
  const heading=map?"Energy Meter":code==="WB-MCM8"?"Pulse Counter":code==="WB-DALI3"?"DALI-2":code.includes("MR")?"Relay":"Wiren Board";
  cabText(g,c+9,65,heading,Math.min(10,(w-32)/(.6*heading.length)),ink,w-30);
  cabText(g,c,87,cabinetProduct(code).label,Math.min(14,(w-10)/(.64*code.length)),ink,w-8);
  if(map){
    cabText(g,c,100,"N    L1",8,"#db6243");
    cabSvg(g,"path",{d:"M58 103v22M73 103v22M44 108H80q7 2 0 7H44",fill:"none",stroke:ink,"stroke-width":1.5});
    cabText(g,30,114,"1− 1+",8);
    cabText(g,c,134,"LOAD",7,"#da5b3e");
  }else{
    for(let i=0;i<Math.min(8,Math.floor(w/11)-1);i++)cabDot(g,12+i*11,105,2.4,i?"#8e9497":"#68bc64");
    cabText(g,c,125,cabinetProduct(code).rtu?"Modbus RTU":cabinetProduct(code).ports,9,"#45556b",w-8);
  }
}
function cabDeviceFace(g,item,w,bus,ports){
  const product=cabinetProduct(item.device.code);
  const style=product.style,center=w/2,units=Math.max(1,Math.round(w/cabPitch));
  const module=["module","hub","relay","psu"].includes(style);
  const breaker=["breaker","rcbo","rcd","main","master","fuse"].includes(style);
  const brand=product.make===strings.cabinet.brand?"":product.make;
  const rating=item.device.rating||product.ports;
  if(bus){
    const pe=style==="earth";
    cabRect(g,0,0,w,40,pe?"#2d9163":"#357dce",4,"#526678");
    if(pe)cabRect(g,3,33,w-6,5,"#fbd841",2);
    cabRect(g,4,5,w-8,26,"#d8ad67",2,"#9d692a");
    return;
  }
  if((/^WB|^Wiren/.test(product.code)&&style!=="ct")||product.code==="sprut")return cabSmartFace(g,item,w);
  cabRect(g,0,0,w,cabHeight,"url(#cab-plastic)",4,"#77818a");
  g=cabSvg(g,"g",{transform:"translate(0 26)"});
  cabRect(g,2,4,w,130,"#1e2c3b42",5);
  cabRect(g,0,0,w,132,"url(#cab-plastic)",4,"#77818a");
  if(breaker||["monitor","meter","thermostat","contactor","spd"].includes(style)){
    for(let i=0;i<units;i++){
      if(i)cabRect(g,w*i/units,0,.8,132,"#aeb7bd");
    }
    cabRect(g,1,24,w-2,84,"#f8f8f3",2,"#adb6bb");
    if(breaker&&["EKF","IEK"].includes(brand)){
      const iek=brand==="IEK",off=item.device.off;
      cabRect(g,2,26,w-4,14,iek?"#f5cb40":"white");
      if(!iek)cabRect(g,4,27,9,10,"#aa2933");
      cabText(g,center+(iek?0:4),37,brand,11,"#2b363f");
      cabText(g,center,49,product.label,8,"#434950",w-4);
      cabRect(g,4,53,8,4,off?"#1b9075":"#ab3741",1);
      cabText(g,center,68,rating.split(" ")[0],13,cabInk,w-5);
      if(style==="rcbo"){
        cabDot(g,w-12,54,8,"#c0c3b9","#777c76");
        cabText(g,w-12,58,"T",10);
      }
      cabRect(g,5,71,w-10,32,"#657077",3);
      if(units>1)cabRect(g,center-5,71,10,32,"#edf0e9");
      cabRect(g,1,off?90:70,w-2,14,iek?"#f3bc22":"#727675",3,iek?"#bc8c13":"#42494b");
      cabText(g,center,off?85:98,off?"O":"I",11,"white");
      return;
    }
    if(brand==="Welrok"){
      if(product.label.includes(" bk"))cabRect(g,0,20,w,91,"#242632",4);
      cabRect(g,3,25,w-6,80,"#edf0f2",4);
      cabRect(g,8,29,w-16,26,product.label.includes(" bk")?"#22252b":"#bdc9d5",3);
      cabText(g,center,49,item.device.display||(product.multi?"–––    –––    –––":"– – –"),21,product.label.includes("red")?"#f53920":"#fff",w-16);
      for(const [x,y,t] of [[-17,66,"−"],[17,66,"+"],[-17,84,"≡"],[17,84,"⏻"]]){
        cabRect(g,center+x-11,y-7,22,14,"#d7dcdf",5,"#859096");
        cabText(g,center+x,y+4,t,11,"#5a666f");
      }
      for(const y of [63,78])cabDot(g,center,y,3,y===63?"#2696e2":"#59b963");
      cabText(g,center,102,brand+" "+product.label,9,"#545e63",w-4);
      return;
    }
    cabRect(g,2,25,w-4,4,style==="rcbo"?"#269098":style==="main"?"#bc443b":"#3267a5");
    cabText(g,center,43,brand||product.label,w<60?9:12,cabInk,w-5);
    if(breaker){
      const diff=style==="rcd"||style==="rcbo";
      const size=diff?Math.max(20,w*.49):w-14;
      cabRect(g,6,51,size,38,"#243343",4);
      cabRect(g,8,item.device.off?65:55,size-4,22,style==="main"?"#c54537":"#495562",3,"#1c2430");
      for(let y=59;y<73;y+=4)cabRect(g,11,y+(item.device.off?10:0),size-10,1,"#aab6c1");
      if(diff){
        cabDot(g,w-19,66,10,"#edb738","#b18b27");
        cabText(g,w-19,70,"T",12);
        cabRect(g,w-25,82,12,5,"#c14b37",1);
      }
      cabText(g,center,102,rating.split(" · ")[0],w<60?10:12,cabInk,w-5);
    }else if(style==="spd"){
      for(let i=0;i<units;i++){
        const width=w/units,x=width*i;
        cabRect(g,x+3,48,width-6,55,"#e8e8e1",2,"#aeb3ae");
        cabRect(g,x+width*.3,54,width*.4,9,"#478b67",1);
        cabText(g,x+width/2,91,"ϟ",23,"#d47129");
      }
    }else if(style==="contactor"){
      cabRect(g,center-10,53,20,20,"#3d495b",2);
      cabRect(g,center-5,56,10,9,"#df693b",1);
      cabText(g,center,97,"A1  A2",11,cabInk,w-4);
    }else{
      cabRect(g,6,48,w-12,32,"#24323a",3);
      cabText(g,center,70,style==="meter"?"kW·h":"– – –",17,"#90d5bb",w-14);
      for(const x of [center-12,center+12])cabDot(g,x,94,5,"#566471");
    }
  }else if(module){
    const dark=style==="hub";
    cabRect(g,2,18,w-4,96,dark?"#273747":"#fafbf8",3,"#9ba6af");

    if(style==="psu"){
      for(let x=10;x<w-10;x+=8)for(const y of [24,92])cabRect(g,x,y,3,14,"#7f8e98",1);
      cabText(g,center,56,brand||"AC / DC",13,cabInk,w-10);
      cabText(g,center,78,item.device.rating||product.label,16,"#225b99",w-8);
    }else{
      const ink=dark?"white":cabInk;
      cabRect(g,4,23,w-8,5,dark?"#52b8ef":"#f2b734");
      cabText(g,center,45,brand||product.label,11,ink,w-6);
      cabText(g,center,65,product.label,Math.min(16,w/7),ink,w-6);
      for(let i=0;i<Math.min(8,Math.floor(w/14));i++)cabDot(g,12+i*12,77,2.7,i===0?"#58a877":"#88949d");
      if(dark){
        for(let x=w-38;x>Math.max(18,w-100);x-=33){
          cabRect(g,x,85,27,25,"#b6bfc7",2);
          cabRect(g,x+3,89,21,16,"#172435",1);
          for(let l=0;l<7;l++)cabRect(g,x+5+l*2.5,90,1,4,"#eeb648");
        }
      }else cabText(g,center,99,product.ports.split(" · ").slice(-2).join(" "),11,"#526274",w-6);
    }
  }else if(["terminal","neutral","earth","cross","busbar"].includes(style)){
    const terminals=ports.filter(p=>p.side===1);
    const count=Math.max(1,terminals.length),size=w/count;
    for(let i=0;i<count;i++){
      const type=terminals[i]?.name||"";
      const x=i*size,fill=type==="PE"?"#4ba36a":type==="N"?"#58a3d8":"#bac3ca";
      cabRect(g,x,0,size-1,132,fill,2,"#737f89");
      if(type==="PE")cabRect(g,x+2,1,4,130,"#f8de49");
      for(const y of [17,103])cabRect(g,x+size*.22,y,size*.56,12,"#73838e",2);
      cabRect(g,x+1,54,size-3,23,"#f9f8ef",1);
      cabText(g,x+size/2,69,i+1,Math.min(11,size*.67));
    }
  }else if(style==="ct"){
    cabDot(g,center,66,Math.min(52,center-3),"#354452");
    cabDot(g,center,66,Math.min(28,center*.52),"#86949f","#2b3541");
    cabText(g,center,71,"CT",15,"white");
  }else{
    cabRect(g,0,1,w,130,style==="router"?"#f7f9fa":"#273642",6,"#707d87");
    const color=style==="router"?cabInk:"white";
    cabText(g,center,39,item.title,16,color,w-16);
    if(style==="lan"||style==="router"){
      const n=style==="lan"?8:5,size=Math.min((w-12)/n,40);
      for(let i=0;i<n;i++){
        const x=center-size*n/2+i*size;
        cabRect(g,x+2,67,size-4,27,i===0&&style==="router"?"#2284c4":"#0b141f",2,"#8897a7");
        cabDot(g,x+7,63,2,"#5ab478");
        cabText(g,x+size/2,109,i+1,11,color);
      }
    }else if(style==="ups"){
      cabRect(g,14,54,76,41,"#152638",3,"#788995");
      cabText(g,52,81,"UPS",16,"#7cd6bd");
      for(let x=108;x<w-12;x+=8)cabRect(g,x,53,4,42,"#12202d",2);
    }else cabText(g,center,79,item.device.rating,13,color,w-10);
  }
}
function cabPath(points){
  let d="M"+points[0].join(" ");
  for(let i=1;i<points.length-1;i++){
    const [x,y]=points[i],a=points[i-1],b=points[i+1];
    const radius=Math.min(9,Math.hypot(a[0]-x,a[1]-y)/2,Math.hypot(b[0]-x,b[1]-y)/2);
    const near=p=>[x+Math.sign(p[0]-x)*radius,y+Math.sign(p[1]-y)*radius].join(" ");
    d+="L"+near(a)+"Q"+x+" "+y+" "+near(b);
  }
  return d+"L"+points.at(-1).join(" ");
}
function cabAction(g,key,value,title){
  g.setAttribute("data-"+key,value);
  g.setAttribute("role","button");
  g.setAttribute("aria-label",title);
  g.setAttribute("tabindex","0");
  cabSvg(g,"title",{},title);
}
function cabDrawBus(parent,group,ctx){
  const {wires,assignments,slots,edgeX,index,width,height,route,active,dim,on}=ctx;
  const first=group[0],ends=assignments.get(first);
  const title="RS-485 · "+group.map(w=>w.signal).join(" / ");
  const bus=cabSvg(parent,"g",{"data-bus":group.length,opacity:dim&&!on ? .19 : 1});
  cabAction(bus,"wire",index,title);
  const lead=(key,edge)=>{
    const slot=slots.get(first[key]),side=slot?ends[key].side:key==="from"?1:0;
    const sign=side?1:-1;
    const pins=group.map((wire,i)=>{
      const pin=assignments.get(wire)[key];
      return slot?[slot.x+pin.x*slot.w,slot.y+cabPinY(slot,pin)]:[edgeX+(i-(group.length-1)/2)*6,edge];
    });
    const split=slot&&slot.w>=80&&side&&group.some(w=>ctx.uses.get(assignments.get(w)[key])>1);
    const center=pins.reduce((sum,p)=>sum+p[0],0)/pins.length+(split?(key==="from"?10:-10):0);
    const y=slot?slot.y+(side?slot.h:0):edge;
    const base=slot&&slot.row===0&&!side?34:slot?30:22;
    const joint=[center,y+sign*base];
    const bend=[center,y+sign*(base+9+index%4*4)];
    return {pins,sign,center,y,joint,bend,gap:slot?slot.row+side:key==="from"?0:Infinity};
  };
  const a=lead("from",23),b=lead("to",height-32);
  const left=route==="left"||route==="duct"&&a.center+b.center<width;
  const guide=left?41+index%5*7:width-41-index%5*7;
  const level=Math.abs(a.bend[1]-b.bend[1])<8||a.gap===b.gap;
  const pts=route==="direct"?[a.joint,b.joint]:level&&route==="duct"?
    [a.joint,a.bend,[b.center,a.bend[1]],b.joint]:
    [a.joint,a.bend,[guide,a.bend[1]],[guide,b.bend[1]],b.bend,b.joint];
  const stroke=(g,d,color,size,options={})=>cabSvg(g,"path",{d,stroke:color,fill:"none","stroke-width":size,"stroke-linecap":"round","stroke-linejoin":"round",...options});
  const jacket=cabPath(pts);
  const diameter=group.length===4?10:7;
  stroke(bus,jacket,on?"#fff":"#101c30",diameter+3);
  stroke(bus,jacket,on?"#18628c":"#356983",diameter);
  stroke(bus,jacket,"#91ccdb",2,{"stroke-dasharray":"14 5"});
  for(const end of [a,b]){
    const {sign,center,y,joint,pins}=end;
    const order=pins[0][0]<pins[2]?.[0]?-1:1;
    const y0=y+sign*5;
    const delta=(joint[1]-y0)/5;
    for(let i=0;i<group.length;i+=2){
      const x=center+(group.length===4?(i?-1:1)*order*5:0);
      const bundle=group.slice(i,i+2);
      const lines=bundle.map(w=>{
        const wire=cabSvg(bus,"g",{"data-pair":i===0?"AB":"DC"});
        cabAction(wire,"wire",wires.indexOf(w),title+" · "+w.signal);
        return d=>{
          stroke(wire,d,w===active?"#fff":"#18263d",4.4);
          stroke(wire,d,cabinetColor(w.signal),3);
        };
      });
      for(let j=0;j<2;j++){
        const [px,py]=pins[i+j];
        const at=x+(j?2.45:-2.45);
        lines[j]("M"+px+" "+py+"C"+px+" "+y+" "+at+" "+(y0-sign*3)+" "+at+" "+y0);
      }
      for(let t=0;t<5;t++)for(const back of [0,1]){
        const j=(back+t)%2,dx=back?2.45:-2.45;
        const yy=y0+t*delta;
        const curve="M"+(x+dx)+" "+yy+"c0 "+delta*.43+" "+(-2*dx)+" "+delta*.57+" "+(-2*dx)+" "+delta;
        // A separate group at each crossing alternates which strand is on top.
        const piece=cabSvg(bus,"g");
        const strand=bundle[j];
        cabAction(piece,"wire",wires.indexOf(strand),title+" · "+strand.signal);
        stroke(piece,curve,strand===active?"#fff":"#1c2934",4.4);
        stroke(piece,curve,cabinetColor(strand.signal),3);
      }
    }
    const size=group.length===4?19:11;
    cabRect(bus,center-size/2,joint[1]-3,size,6,"#233e59",2,"#b7d5e0");
  }
}
export function cabinetDrawing(draft,view){
  const {items,rails,board}=draft,design=board.design;
  const width=Math.max(8,Math.min(120,Math.ceil(Math.max(...rails.map(cabinetSize),1))))*cabPitch+cabLeft*2;
  const tops=[];
  let height=rails.length?105:cabRow+105;
  for(const rail of rails){
    tops.push(height-3-(rail.busMount?28:0));
    height+=rail.busMount?104:cabRow;
  }
  const svg=cabSvg(null,"svg",{viewBox:"0 0 "+width+" "+height,class:"cab-facade",xmlns:"http://www.w3.org/2000/svg"});
  const defs=cabSvg(svg,"defs");
  for(const [id,palette] of Object.entries({metal:["#8a99a6","#fafbfd","#b0bcc6","#7a8997"],plastic:["#e3e5e3","#ffffff","#e5e8e6","#c0c6c9"],case:["#f8f9fa","#dfe5e8","#b8c2ca"]})){
    const gradient=cabSvg(defs,"linearGradient",{id:"cab-"+id,x2:0,y2:1});
    palette.forEach((color,i)=>cabSvg(gradient,"stop",{offset:i/(palette.length-1),"stop-color":color}));
  }
  cabRect(svg,1,1,width-2,height-2,"url(#cab-case)",16,"#909fae");
  cabRect(svg,19,19,width-38,height-38,"#ced6dc",7,"#919fac");
  for(const x of [11,width-11])for(const y of [11,height-11])cabScrew(svg,x,y,5);
  for(const x of [31,width-82]){
    cabRect(svg,x,42,51,height-84,"#b2bdc7",3,"#8d9ba8");
    for(let y=53;y<height-50;y+=14)cabRect(svg,x+3,y,45,6,"#d4dce1",1);
  }
  const slots=new Map();
  rails.forEach((rail,row)=>{
    const y=tops[row],size=Math.min(120,cabinetSize(rail)),w=size*cabPitch;
    if(!size)return;
    const r=cabSvg(svg,"g",{"data-rail":rail.id});
    if(rail.busMount){
      cabRect(r,cabLeft-8,y+7,w+16,27,"#354250",4);
      for(const x of [cabLeft+22,cabLeft+w-22])cabScrew(r,x,y+20);
    }else{
    cabRect(r,cabLeft,y-8,w,cabHeight+16,"#bfc9d0",4,"#a5b1bb");
    if(!rail.externalRack)cabRect(r,cabLeft,y+64,w,56,"url(#cab-metal)",1,"#8f9ba4");
    if(rail.capacityModules){
      for(let n=0;n<size;n++){
        const x=cabLeft+n*cabPitch;
        cabRect(r,x+10,y+86,24,12,"#82909d",6,"#eef1f4");
        cabText(r,x+22,y+29,n+1,14,"#677786");
        cabRect(r,x,y+11,1,162,"#8797a655");
      }
    }
    for(const block of cabinetBlocked(rail))cabRect(r,cabLeft+block.x*cabPitch,y-6,block.width*cabPitch,196,"#56616b",2);
    cabRect(svg,cabLeft,y-72,width-2*cabLeft,39,"#adb9c4",4,"#92a0a9");
    for(let x=cabLeft+4;x<width-cabLeft-6;x+=12)cabRect(svg,x,y-70,6,35,"#c7cfd5",1);
    cabText(svg,55,y+97,rail.externalRack?"EXT":"R"+rails.slice(0,row+1).filter(r=>!r.busMount&&!r.externalRack).length,17,"#455468");
    }
    for(const item of items.filter(i=>i.railId===rail.id)){
      const pos=cabinetPosition(item,rail);
      if(!Number.isFinite(pos.x)||!(pos.width>0)||pos.width>120)continue;
      slots.set(item.unitId,{x:cabLeft+pos.x*cabPitch,y,w:pos.width*cabPitch,row,bus:rail.busMount,h:rail.busMount?40:cabHeight});
    }
  });
  const wires=design?.wires||[],active=wires[view.wire],selected=view.unit;
  const connections=cabinetConnections(draft),{data,assignments,uses}=connections;
  const pairs=!view.filter&&view.pairs!==false?cabinetPairs(draft,connections):new Map();
  const runs=cabinetCombs(draft).runs.filter(r=>r.kind);
  const links=new Map(runs.flatMap(r=>r.wires.map(w=>[w,r])));
  const lit=r=>r&&(r.wires.includes(active)||r.items.some(i=>i.unitId===selected));
  const related=w=>w&&(w===active||pairs.get(w)?.includes(active)||lit(links.get(w))||!!selected&&[w.from,w.to].includes(selected)||active&&w.cableId&&w.cableId===active.cableId);
  const matches=w=>!view.filter||w.signal===view.filter;
  const dim=Boolean(selected||active);
  const visible=wires.map((w,index)=>({w,index})).filter(({w})=>matches(w)&&view.wires);
  const edges=new Map(),outputs=new Map();
  for(const {w,index} of visible){
    for(const key of ["from","to"]){
      if(w[key]!=null)continue;
      const label=w.cableId?"K"+w.cableId:(key==="from"?w.start:w.end);
      if(!edges.has(label))edges.set(label,edges.size);
      if(key==="to"&&!outputs.has(label))outputs.set(label,index);
    }
  }
  const drawWire=({w,index})=>{
    const run=links.get(w);
    if(run&&run.wires.find(r=>r.signal===w.signal)!==w)return;
    const route=w.route||design.route;
    const a=slots.get(w.from),b=slots.get(w.to);
    if(!a&&!b||!a&&w.from||!b&&w.to)return;
    const label=w.cableId?"K"+w.cableId:!a?w.start:w.end;
    const step=(width-cabLeft*2)/Math.max(1,edges.size);
    const edgeX=cabLeft+(edges.get(label)+.5)*step;
    const group=pairs.get(w);
    if(group){
      if(w===group[0])cabDrawBus(buses,group,{wires,assignments,uses,slots,edgeX,index,width,height,route,active,dim,on:related(w)});
      return;
    }
    const order=["L1","L2","L3","N","PE","A","B","DC","GND","COM","IN"].indexOf(w.signal);
    const offset=order<0?(index%5-2)*5:[-9,0,9,10,15,-9,9,-14,14,-7,7][order];
    const {from,to}=assignments.get(w);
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
    const sameGap=(a?a.row+outA:0)===(b?b.row+outB:rails.length);
    const pts=route==="direct"?[[x1,y1],[x2,y2]]:sameGap&&route==="duct"?[[x1,y1],[x1,yA],[x2,yA],[x2,y2]]:[[x1,y1],[x1,yA],[side,yA],[side,yB],[x2,yB],[x2,y2]];
    const d=cabPath(pts),on=related(w),color=cabinetColor(w.signal);
    const g=cabSvg(svg,"g",{opacity:dim&&!on ? .12 : 1});
    cabAction(g,"wire",index,[w.signal,w.label||"",w.start,"→",w.end].join(" "));
    const path=(stroke,size,extra={})=>cabSvg(g,"path",{d,fill:"none",stroke,"stroke-width":size,"stroke-linejoin":"round","stroke-linecap":"round",...extra});
    path(on?"#fff":"#20304466",on?10:5.7);
    path(color,on?6:3.6,w.signal==="PATH"?{"stroke-dasharray":"6 6"}:{});
    if(w.signal==="PE")path("#f8ea36",on?5:3,{"stroke-dasharray":"7 9"});
    path("transparent",10);
    for(const [slot,port,x,y,side] of [[a,from,x1,y1,outA],[b,to,x2,y2,outB]]){
      if(slot&&!port){
        cabDot(g,x,y,6,"#ffbf57","#854c1a");
        cabText(g,x,y+3,w.signal==="PATH"?"R":"?",9);
      }else if(slot){
        const tip=cabSvg(tips,"g",{opacity:dim&&!on ? .22 : 1});
        cabAction(tip,"wire",index,port.key+" · "+w.signal);
        cabSvg(tip,"path",{d:"M"+x+" "+y+"V"+(slot.y+(side?slot.h+4:-4)),stroke:color,"stroke-width":on?4:2.6});
        cabDot(tip,x,y,on?4:2.6,color,"white");
      }else cabDot(g,x,y,on?5:3,color,"#fff");
    }
  };
  const tips=cabSvg(null,"g"),buses=cabSvg(null,"g");
  for(const pair of visible)if(!related(pair.w))drawWire(pair);
  for(const item of items){
    const slot=slots.get(item.unitId);
    if(!slot)continue;
    const {x,y,w}=slot;
    const on=item.unitId===selected||links.get(active)?.items.includes(item)||active&&[active.from,active.to].includes(item.unitId);
    const g=cabSvg(svg,"g",{transform:"translate("+(x+1)+" "+y+")",opacity:dim&&!on ? .58 : 1});
    if(view.devices)cabDeviceFace(g,item,w-2,slot.bus,data.get(item.unitId).ports);
    cabFacePorts(g,item,slot,data.get(item.unitId).ports,view.devices);
    const tag=item.device.tag;
    const label=cabSvg(g,"g");
    const overBus=item.device.code==="distributor"&&view.pairs!==false&&view.wires;
    if(overBus)label.setAttribute("transform","translate(0 76)");
    cabRect(label,0,-27,w-2,24,on?"#1761bf":"#f9fbfc",3,"#9baaba");
    cabText(label,w/2-1,-10,tag,Math.max(10,Math.min(16,(w-5)/(.65*tag.length))),on?"#fff":cabInk,w-4);
    if(item.device.phase)cabRect(label,2,-27,w-6,3,cabinetColor(item.device.phase));
    if(view.devices){
      cabAction(g,"unit",item.unitId,tag+" · "+item.title);
      cabRect(g,0,0,w-2,slot.h,"transparent",4,on?"#006cef":"none").setAttribute("stroke-width",4);
    }else cabAction(label,"unit",item.unitId,tag+" · "+item.title);
  }
  for(const pair of visible)if(related(pair.w))drawWire(pair);
  svg.append(tips,buses);
  if(view.wires)for(const run of runs){
    const first=slots.get(run.items[0].unitId);
    if(!first||!run.wires.some(matches))continue;
    const on=lit(run),x=first.x+3,y=first.y-4,len=run.wires.length*cabPitch-6;
    const bar=cabSvg(svg,"g",{opacity:dim&&!on ? .32 : 1});
    const label=strings.cabinet.comb+" "+run.kind+" · "+run.pattern;
    cabAction(bar,"wire",wires.indexOf(run.wires.find(matches)),label);
    bar.setAttribute("data-comb",run.kind);
    cabRect(bar,x,y,len,10,on?"#fff0bf":"#eee8d8",2,on?"#1260c7":"#997249");
    for(const edge of [x,x+len-5])cabRect(bar,edge,y-1,5,12,"#405266",1);
    run.wires.forEach((wire,i)=>{
      const cx=first.x+(i+.5)*cabPitch;
      const tooth=cabSvg(bar,"g",{opacity:matches(wire)?1:.12});
      cabAction(tooth,"wire",wires.indexOf(wire),label+" · "+wire.signal);
      cabRect(tooth,cx-5,y+7,10,10,"#c8853d",1,"#965724");
      if(run.kind==="FORK")cabRect(tooth,cx-2,y+11,4,7,"#dfe5e8");
      cabRect(tooth,cx-17,y+2,34,5,cabinetColor(wire.signal),2);
      cabRect(tooth,cx-18,y,36,19,"transparent");
    });
  }
  // Numbered outgoing sleeves give even a dense harness a separate target
  // for every cable. Its card lists the individual cores.
  for(const [label,index] of outputs){
    const step=(width-cabLeft*2)/Math.max(1,edges.size);
    const x=cabLeft+(edges.get(label)+.5)*step;
    const w=wires[index],on=related(w);
    const g=cabSvg(svg,"g");
    cabAction(g,"wire",index,label+" · "+(w.label||w.end));
    const size=Math.max(14,Math.min(step-1,36));
    cabRect(g,x-size/2,height-36,size,28,on?"#1761bf":"#f5f8fa",3,"#81919e");
    const number=w.cableId||label.split(" ")[0];
    const text=cabText(g,x,height-18,number,11,on?"white":cabInk,Math.max(23,size));
    if(step<22)text.setAttribute("transform","rotate(-90 "+x+" "+(height-22)+")");
  }
  return {svg,width,height,locate(x,y){
    const row=tops.findIndex((t,i)=>y>=t-42&&y<t+(rails[i].busMount?62:232));
    return {rail:rails[row],x:Math.floor((x-cabLeft)/cabPitch)};
  }};
}
