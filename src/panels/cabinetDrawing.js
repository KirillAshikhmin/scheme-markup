import {cabDryTwists} from "../twistedPairs.js";
import {strings} from "../strings.js";
import {cabinetSize,cabinetBlocked} from "../cabinet.js";
import {cabinetProduct} from "../cabinetCatalog.js";

import {cabinetCableData,cabinetCableCaption,cabinetWireWidth,cabinetSpdStatus} from "../cabinetWires.js";
import {cabinetCombs,cabinetCombPoles,cabinetCombTag} from "../cabinetCombs.js";

import {cabinetConnections,cabinetPairs,cabinetPorts} from "../cabinetPorts.js";

import {cabBusExits,cabBusPath,cabPitch,cabLeft,cabHeight,cabPinY,cabinetLayout,cabinetEdges,cabinetPathPoints,cabinetCTTrace} from "../cabinetLayout.js";
const cabInk="#18283c";
export const cabinetColors={L1:"#8f4927",L2:"#22252e",L3:"#68747d",N:"#1872d5",PE:"#168245","+24V":"#dc4539","+12V":"#c3252e",DC:"#c3252e",GND:"#37465a",A:"#f2b825",B:"#fffef6",COM:"#65778b",IN:"#a13d81",DA1:"#6e49c6",DA2:"#ab6dce",LAN:"#087fa9",CT:"#287373",switchedPhase:"#b55a34"};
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
    if(slot.bus){
      const size=Math.max(1,Math.min(6,step*.32));
      const through=code==="passNP"||code==="split3";
      if(!through)cabScrew(group,x,8,size*.85);
      else cabScrew(group,x+step*.26,y,size*.8);
      cabDot(group,x,y,size+1,"#eac98a","#815327");
      cabDot(group,x,y,size,"#42321e");
      cabDot(group,x,y+1,size*.72,"#201f1e");
      continue;
    }
    const r=module?Math.min(4,step*.3):Math.min(7,step*.32);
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
  if(style==="divider"){
    cabRect(g,1,0,w-2,cabHeight,"#607180",3,"#304353");
    for(const x of [4,w-8])cabRect(g,x,4,4,cabHeight-8,"#9fadb8",2);
    cabText(g,center,96,product.label,14,"white").setAttribute("transform","rotate(-90 "+center+" 92)");
    return;
  }
  if(bus){
    const split=product.code==="passNP"||product.code==="split3";
    const columns=split?ports.filter(p=>p.side):[null];
    for(const pin of columns){
      const pe=pin?pin.name.endsWith("PE"):style==="earth";
      const size=pin?w*pin.pitch:w,x=pin?w*pin.x-size/2:0;
      cabRect(g,x,0,size-1,40,pe?"#217850":pin?.name==="L"?"#914e2b":"#2464a7",3,"#445364");
      if(pe)cabRect(g,x+2,35,size-5,4,"#fadd33",1);
      cabRect(g,x+2,2,size-5,31,"url(#cab-brass)",2,"#87581c");
      if(pin)cabText(g,x+size*.28,23,pin.name,10,"#332410");
    }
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
      const poles=product.multi?4:2;
      for(let i=0;i<poles;i++){
        const width=w/poles,x=width*i;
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
  }else if(["terminal","neutral","earth","cross","busbar","phaseBlock"].includes(style)){
    const terminals=ports.filter(p=>p.side===1);
    const count=Math.max(1,terminals.length),size=w/count;
    for(let i=0;i<count;i++){
      const type=terminals[i]?.name||"";
      const x=i*size,fill=style==="phaseBlock"?"#c39272":type==="PE"?"#4ba36a":type==="N"?"#58a3d8":"#bac3ca";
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
// A shared A/B terminal may carry both the incoming and outgoing cable.
function cabStroke(g,d,stroke,size,options={}){
  return cabSvg(g,"path",{d,stroke,fill:"none","stroke-width":size,"stroke-linecap":"round","stroke-linejoin":"round",...options});
}
function cabDrawBus(parent,group,ctx){
  const {wires,index,active,dim,on}=ctx;
  const dry=cabDryTwists(ctx.draft,group[0]);
  const strands=dry?dry.map(pair=>pair.map(p=>group.find(w=>w.core===p.core))):
    [group.slice(0,2),group.slice(2)].filter(pair=>pair.length);
  const title=(dry?strings.cabinet.purchaseData+" · ":group[0].signal==="A"?"RS-485 · ":"")+group.map(w=>w.signal).join(" / ");
  const bus=cabSvg(parent,"g",{"data-bus":group.length,opacity:dim&&!on ? .16 : 1});
  cabAction(bus,"wire",index,title);
  const {a,b,pts}=cabBusPath(group,ctx);
  for(const w of group)ctx.paths.set(w,pts);
  const gauge=w=>Math.min(4,ctx.widths.get(w)*.92);
  const twist=Math.max(...group.map(gauge))*.68;
  const jacket=cabPath(pts),diameter=3+4*(strands.length-1)+twist*3;
  const shell=cabSvg(bus,"g",{"data-sheath":strands.length});
  cabStroke(shell,jacket,on?"#fff":"#243544",diameter+(on?4:1.6));
  cabStroke(shell,jacket,on?"#136abc":"#43617a",diameter);
  cabStroke(shell,jacket,on?"#419fe9":"#63879f",diameter*.68);
  cabStroke(shell,jacket,on?"#b6e2ff":"#a1becc",diameter*.18,{transform:"translate(-1 -1)"});
  for(const {sign,center,y,joint,pins} of [a,b]){
    if(y===joint[1])continue;
    const pos=w=>pins[group.indexOf(w)];
    const order=[...strands].sort((a,b)=>{
      const x=pair=>pair.filter(Boolean).reduce((sum,w)=>sum+pos(w)[0],0)/pair.filter(Boolean).length;
      return x(a)-x(b);
    });
    const y0=y+sign*4,turns=Math.abs(joint[1]-y0)>20?3:2;
    const step=(joint[1]-y0)/turns;
    for(const [i,duo] of strands.entries()){
      const present=duo.filter(Boolean);
      if(!present.length)continue;
      const pair=cabSvg(bus,"g",{"data-pair":dry?i+1:duo[0].signal==="A"?"AB":"DC"});
      const side=order.indexOf(duo)-(strands.length-1)/2;
      const direction=pos(present[0])[0]<=pos(present.at(-1))[0]?1:-1;
      const origin=(pos(present[0])[0]+pos(present.at(-1))[0])/2;
      const x0=origin*.32+(center+side*10)*.68;
      const x1=center+side*5;
      const path=(j,d,g)=>{
        const w=duo[j],lit=active===w;
        const color=dry?dry[i][j].hue:duo[0].signal==="A"?cabinetColor(w.signal):j?"#b9c9d4":"#ee616a";
        const width=gauge(w)+(lit ? .8 : 0);
        cabStroke(g,d,lit?"#1761bf":"#384452",width+(lit?1.5:.75));
        cabStroke(g,d,color,width);
        if(dry?.[i][j].white)cabStroke(g,d,"#fff",width,{"stroke-dasharray":"4 4","stroke-linecap":"butt"});
      };
      // Only a short fan-out is left straight at the actual screws.
      for(let j=0;j<2;j++){
        const strand=duo[j];
        if(!strand)continue;
        const [px,py]=pos(strand);
        const at=x0+(j?twist:-twist)*direction;
        const wire=cabSvg(pair,"g");
        cabAction(wire,"wire",wires.indexOf(strand),title+" · "+strand.signal);
        if(Math.abs(py-y)>30){
          // Return from an opposite-face terminal along the edge of its module.
          const key=pins===a.pins?"from":"to",slot=ctx.slots.get(strand[key]);
          const p=ctx.assignments.get(strand)[key];
          const sideX=slot.x+(p.x>.5?slot.w:0);
          const level=slot.y+(p.side?slot.h+7:-7);
          path(j,cabPath([[px,py],[px,level],[sideX,level],[sideX,y0],[at,y0]]),wire);
        }else path(j,"M"+px+" "+py+"C"+px+" "+y+" "+at+" "+(y0-sign*4)+" "+at+" "+y0,wire);
      }
      // At every half turn the two conductors exchange sides. Draw the
      // foreground stroke last so each wire passes over, then under.
      for(let t=0;t<turns;t++)for(const back of [0,1]){
        const j=(back+t)%2,dx=(back?twist:-twist)*direction;
        if(!duo[j])continue;
        const yy=y0+t*step,x=x0+(x1-x0)*t/turns;
        const piece=cabSvg(pair,"g",{"data-wire":wires.indexOf(duo[j]),"aria-label":title+" · "+duo[j].signal});
        path(j,"M"+(x+dx)+" "+yy+"c0 "+step*.42+" "+((x1-x0)/turns-2*dx)+" "+step*.58+" "+((x1-x0)/turns-2*dx)+" "+step,piece);
      }
    }
    const size=diameter+1;
    cabRect(shell,center-size/2,joint[1]-1.5,size,3,"#809daf",1,"#364959");
  }
}
function cabDrawClamp(svg,anchor,view,selected){
  const {item,cx,cy,down,primary}=anchor;
  const g=cabSvg(svg,"g",{transform:"translate("+cx+" "+cy+")","data-clamp":primary.signal,opacity:selected&&!anchor.on ? .5 : 1});
  cabAction(g,"unit",item.unitId,item.device.tag+" · "+item.title);
  if(!view.devices){
    cabDot(g,0,0,4,"#fff","#45566b");
    return;
  }
  cabRect(g,-14,-13,28,26,"#303a43",3,anchor.on?"#007bea":"#111b24");
  cabRect(g,-12,-11,15,22,"#465058",2,"#697479");
  cabRect(g,3,-11,10,22,"#21282f",1);
  cabRect(g,-16,-5,4,10,"#525c63",1,"#17212b");
  cabRect(g,13,-5,4,10,"#434e57",1,"#17212b");
  cabSvg(g,"path",{d:"M7 -7V5 M4 2L7 6L10 2",stroke:"#fff",fill:"none","stroke-width":1.6,transform:down?"":"rotate(180 7 0)"});
  cabText(g,-5,2,item.device.tag,6.6,"#fff",16);
}
export function cabinetDrawing(draft,view,project={}){
  const {items,rails,board}=draft,design=board.design;
  const {width,height,tops,slots}=cabinetLayout(draft);
  const edges=cabinetEdges(design,width),outputs=new Map();
  // Keep the enclosure origin, wire lengths and hit coordinates unchanged.
  const sides=new Set([...edges.values()].map(e=>e.top));
  const margin=182;
  const fullHeight=height+sides.size*margin;
  const svg=cabSvg(null,"svg",{viewBox:[0,sides.has(true)?-margin:0,width,fullHeight].join(" "),class:"cab-facade",xmlns:"http://www.w3.org/2000/svg"});
  const defs=cabSvg(svg,"defs");
  for(const [id,palette] of Object.entries({brass:["#f6d291","#c28a3e","#ffdf98","#ac7129","#e1b45c"],metal:["#8a99a6","#fafbfd","#b0bcc6","#7a8997"],plastic:["#e3e5e3","#ffffff","#e5e8e6","#c0c6c9"],case:["#f8f9fa","#dfe5e8","#b8c2ca"]})){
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
  });
  const wires=design?.wires||[],active=wires[view.wire],selected=view.unit;
  const widths=new Map(wires.map(w=>[w,cabinetWireWidth(w.section||(w.cableId?cabinetCableData(project,w).section:null))]));
  const paths=new Map();
  const chosen=id=>id&&(id===selected||view.units?.includes(id)||view.marked?.includes(id));
  const connections=cabinetConnections(draft),{data,assignments,uses}=connections;
  const contactsOnly=view.filter===strings.cabinet.dryContact;
  const bundled=!view.filter||contactsOnly||view.filter==="RS-485"||view.filter.startsWith("RS-485 · ");
  const busLines=bundled?cabinetPairs(draft,connections):new Map();
  const pairs=view.pairs===false?new Map():busLines;
  const clamps=new Map();
  for(const primary of wires){
    if(!primary.clampId)continue;
    const item=items.find(i=>i.unitId===primary.clampId);
    if(!item||cabinetProduct(item.device.code).style!=="clamp")continue;
    const key=primary.from?"from":"to",slot=slots.get(primary[key]),pin=assignments.get(primary)?.[key];
    if(!slot||!pin)continue;
    const cx=slot.x+pin.x*slot.w,cy=slot.y+(pin.side?slot.h+23:-55);
    const down=key==="from"?!!pin.side:!pin.side;
    clamps.set(item.unitId,{item,cx,cy,down,primary,on:active===primary||selected===item.unitId||active?.from===item.unitId});
  }
  const exits=cabBusExits(pairs,assignments,slots);
  const runs=cabinetCombs(draft).runs.filter(r=>r.kind);
  const allowComb=view.editCombs&&design?.kind==="power";
  const links=new Map(runs.flatMap(r=>r.wires.map(w=>[w,r])));
  const marked=new Set([...(view.indices||[]),...(view.trace||[])].map(i=>wires[i]));
  const lit=r=>r&&(r.wires.includes(active)||r.wires.some(w=>marked.has(w))||r.items.some(i=>chosen(i.unitId)));
  const clampFeed=clamps.get(selected)?.primary;
  const related=w=>w&&(marked.has(w)||w===active||w.clampId&&clamps.get(w.clampId)?.on||active?.clampId===w.from&&!!w.from||
    pairs.get(w)?.some(t=>t===active||marked.has(t)||chosen(t.from)||chosen(t.to))||lit(links.get(w))||chosen(w.from)||chosen(w.to)||
    active&&w.cableId&&w.cableId===active.cableId);
  const matches=w=>contactsOnly?!!cabDryTwists(draft,w):view.busOnly?view.busOnly.has(wires.indexOf(w)):!view.filter||w.signal===view.filter||view.filter==="RS-485"&&
    (w.signal==="A"||w.signal==="B"||busLines.get(w)?.[0].signal==="A");
  const connected=new Set([...marked].flatMap(w=>[w?.from,w?.to]));
  const dim=Boolean(selected||active||marked.size||view.marked?.length);
  const visible=wires.map((w,index)=>({w,index})).filter(({w})=>matches(w)&&view.wires);
  for(const {w,index} of visible){
    const edge=edges.get(w);
    if(edge&&(!outputs.has(edge)||w===active||marked.has(w)&&!related(wires[outputs.get(edge)])))outputs.set(edge,index);
  }
  const drawWire=({w,index})=>{
    const gauge=widths.get(w);
    const run=links.get(w);
    if(w.combTap||run&&run.wires.find(r=>!r.combTap&&r.signal===w.signal)!==w)return;
    const route=w.route||design.route;
    const a=slots.get(w.from),b=slots.get(w.to);
    const clip=clamps.get(w.from);
    if(clip&&b&&w.signal==="CT"){
      const port=assignments.get(w).to;
      if(!port)return;
      const {x,y,sign,plus,pts}=cabinetCTTrace({clip,b,port,w,route,width});
      paths.set(w,pts);
      const d=cabPath(pts);
      const on=related(w),color=plus?"#ed5a60":"#22252c";
      const g=cabSvg(svg,"g",{opacity:dim&&!on ? .18 : 1});
      cabAction(g,"wire",index,clip.item.device.tag+" · "+port.name);
      const stroke=gauge+(on?1:0);
      cabStroke(g,d,on?"#fff":"#dce4ec",stroke+1.5);
      cabStroke(g,d,color,stroke);
      cabStroke(g,d,"transparent",Math.max(10,stroke+2));
      const tip=cabSvg(tips,"g",{opacity:dim&&!on ? .2 : 1});
      cabAction(tip,"wire",index,port.key);
      cabStroke(tip,"M"+x+" "+y+"v"+(sign*17),color,stroke);
      cabDot(tip,x,y,stroke/2+.6,color,"#fff");
      return;
    }
    if(!a&&!b||!a&&w.from||!b&&w.to)return;
    const edge=edges.get(w);
    const group=pairs.get(w);
    if(group&&group.every(t=>(!t.from||slots.has(t.from))&&(!t.to||slots.has(t.to)))){
      if(w===group[0])cabDrawBus(buses,group,{draft,paths,widths,wires,assignments,exits,slots,...edge,rows:rails.length,index,width,height,route,active,dim,on:related(w)});
      return;
    }
    const {from,to}=assignments.get(w);
    const {pts,x1,y1,x2,y2,outA,outB}=cabinetPathPoints({a,b,w,route,index,width,height,...edge,from,to,rows:rails.length,clamp:clamps.get(w.clampId)});
    paths.set(w,pts);
    const d=cabPath(pts),on=related(w),color=cabinetColor(w.signal);
    const g=cabSvg(svg,"g",{opacity:dim&&!on ? .12 : 1});
    cabAction(g,"wire",index,[w.signal,w.label||"",w.start,"→",w.end].join(" "));
    const path=(stroke,size,extra={})=>cabSvg(g,"path",{d,fill:"none",stroke,"stroke-width":size,"stroke-linejoin":"round","stroke-linecap":"round",...extra});
    const stroke=gauge+(on?1.2:0);
    path(on?"#fff":"#20304466",stroke+(on?3.6:1.6));
    path(color,stroke,w.signal==="PATH"?{"stroke-dasharray":"6 6"}:{});
    if(w.signal==="PE")path("#f8ea36",stroke*.82,{"stroke-dasharray":(stroke+3)+" "+(stroke+6)});
    path("transparent",Math.max(10,stroke+2));
    for(const [slot,port,x,y,side] of [[a,from,x1,y1,outA],[b,to,x2,y2,outB]]){
      if(slot&&!port){
        cabDot(g,x,y,6,"#ffbf57","#854c1a");
        cabText(g,x,y+3,w.signal==="PATH"?"R":"?",9);
      }else if(slot){
        const tip=cabSvg(tips,"g",{opacity:dim&&!on ? .22 : 1});
        cabAction(tip,"wire",index,port.key+" · "+w.signal);
        cabSvg(tip,"path",{d:"M"+x+" "+y+"V"+(slot.y+(side?slot.h+4:-4)),stroke:color,"stroke-width":stroke});
        cabDot(tip,x,y,stroke/2+.7,color,"white");
      }else cabDot(g,x,y,on?5:3,color,"#fff");
    }
  };
  const tips=cabSvg(null,"g"),buses=cabSvg(null,"g");
  for(const pair of visible)if(!related(pair.w))drawWire(pair);
  for(const item of items){
    const slot=slots.get(item.unitId);
    if(!slot)continue;
    const {x,y,w}=slot;
    const on=chosen(item.unitId)||connected.has(item.unitId)||links.get(active)?.items.includes(item)||active&&[active.from,active.to].includes(item.unitId)||clampFeed&&[clampFeed.from,clampFeed.to].includes(item.unitId);
    const g=cabSvg(svg,"g",{transform:"translate("+(x+1)+" "+y+")",opacity:dim&&!on ? .58 : 1});
    if(view.devices){
      cabDeviceFace(g,item,w-2,slot.bus,data.get(item.unitId).ports);
      const status=cabinetSpdStatus(draft,item);
      if(status){
        const reserve=status==="spdReserve";
        cabRect(g,2,58,w-6,64,"#fff1c9",3,"#ae7017");
        cabText(g,w/2,95,strings.cabinet[reserve?status:"spdOpen"],Math.min(16,w/7), "#804a09",w-8);
      }
    }
    cabFacePorts(g,item,slot,data.get(item.unitId).ports,view.devices);
    const tag=item.device.tag;
    const label=cabSvg(g,"g");
    const overBus=view.pairs!==false&&view.wires&&(item.device.code==="distributor"||
      wires.some(t=>pairs.has(t)&&cabDryTwists(draft,t)&&[t.from,t.to].includes(item.unitId)));
    if(overBus)label.setAttribute("transform","translate(0 76)");
    if(view.wires&&runs.some(r=>r.items.includes(item)&&r.wires.some(matches)))label.setAttribute("transform","translate(0 -20)");
    const badgeWidth=item.device.code==="passNP"?Math.min(w/6-6,88):w-2;
    cabRect(label,(w-2-badgeWidth)/2,-27,badgeWidth,24,on?"#1761bf":"#f9fbfc",3,"#9baaba");
    cabText(label,w/2-1,-10,tag,Math.max(10,Math.min(16,(badgeWidth-3)/(.65*tag.length))),on?"#fff":cabInk,badgeWidth-2);
    if(item.device.phase)cabRect(label,2,-27,w-6,3,cabinetColor(item.device.phase));
    if(view.devices){
      cabAction(g,"unit",item.unitId,tag+" · "+item.title);
      cabRect(g,0,0,w-2,slot.h,"transparent",4,on?"#006cef":"none").setAttribute("stroke-width",4);
      if(item.device.locked){
        const lock=cabSvg(g,"g",{"pointer-events":"none",transform:"translate("+(w-20)+" 28)"});
        cabRect(lock,3,0,8,11,"none",4,"#153657").setAttribute("stroke-width",2);
        cabRect(lock,0,6,14,10,"#153657",2);
        cabDot(lock,7,10,1.5,"white");
      }
      if(allowComb&&cabinetCombPoles(item)&&!runs.some(r=>r.items.includes(item))){
        const plus=cabSvg(g,"g",{"data-comb-start":item.unitId,class:view.drawing||chosen(item.unitId)?"cab-show":""});
        cabSvg(plus,"title",{},strings.cabinet.combHint);
        cabDot(plus,w/2-1,-40,13,"#ffca65","#744008");
        cabText(plus,w/2-1,-33,"+",23,"#492a02");
      }
    }else cabAction(label,"unit",item.unitId,tag+" · "+item.title);
  }
  for(const pair of visible)if(related(pair.w))drawWire(pair);
  svg.append(tips,buses);
  for(const anchor of clamps.values())if(view.devices||view.wires&&(!view.filter||["CT",anchor.primary.signal].includes(view.filter)))cabDrawClamp(svg,anchor,view,dim);
  if(view.wires)for(const run of runs){
    const first=slots.get(run.items[0].unitId);
    if(!first||!run.wires.some(matches))continue;
    const count=run.teeth?run.teeth.at(-1)+1:run.wires.length;
    const on=lit(run),x=first.x+3,y=first.y-21,len=count*cabPitch-6;
    const bar=cabSvg(svg,"g",{opacity:dim&&!on ? .32 : 1});
    const label=strings.cabinet.comb+" "+run.kind+" · "+run.pattern;
    cabAction(bar,"wire",wires.indexOf(run.wires.find(matches)),label);
    bar.setAttribute("data-comb",run.kind);
    cabRect(bar,x,y,len,20,on?"#ffe298":"#ffcb71",3,on?"#1260c7":"#653a14").setAttribute("stroke-width",1.6);
    cabRect(bar,x+3,y+1,len-6,2,"#fff");
    if(!run.pattern.includes("·"))cabRect(bar,x+3,y+6,len-6,7,cabinetColor(run.pattern),1);
    for(const edge of [x,x+len-5])cabRect(bar,edge,y-1,5,22,"#405266",1);
    run.wires.forEach((wire,i)=>{
      const cx=first.x+((run.teeth?.[i]??i)+.5)*cabPitch;
      const tooth=cabSvg(bar,"g",{opacity:matches(wire)?1:.12});
      cabAction(tooth,"wire",wires.indexOf(wire),label+" · "+wire.signal);
      cabRect(tooth,cx-4,y+16,8,17,"#d18a3d",1,"#915220");
      if(run.kind==="FORK")cabRect(tooth,cx-2,y+23,4,10,"#dfe5e8");
      if(run.pattern.includes("·"))cabRect(tooth,cx-17,y+5,34,8,cabinetColor(wire.signal),2);
      cabRect(tooth,cx-15,y,30,33,"transparent");
    });
    const badge=run.open.length?strings.cabinet.combOpen:run.kind+" · "+run.pattern;
    const size=Math.min(len-(allowComb?36:14),badge.length*7+14);
    cabRect(bar,x+(len-size)/2,y+1,size,16,"#50311c",2);
    cabText(bar,x+len/2,y+13,badge,Math.min(11,(size-4)/(.59*badge.length)),run.open.length?"#ffd081":"#fff9e7",size-3);
    if(allowComb)for(const side of [-1,1]){
      const cx=side<0?x+8:x+len-8;
      const grip=cabSvg(bar,"g",{"data-comb-edge":side});
      cabSvg(grip,"title",{},strings.cabinet.combResize);
      cabRect(grip,cx-10,y-3,20,26,"#18558c",5,"white");
      cabSvg(grip,"path",{d:"M"+(cx-3*side)+" "+(y+5)+"l"+(5*side)+" 5l"+(-5*side)+" 5",stroke:"white",fill:"none","stroke-width":3});
    }
  }
  // Numbered outgoing sleeves give even a dense harness a separate target
  // for every cable. Its card lists the individual cores.
  const captions=new Map(),counts=new Map();
  for(const [w,edge] of edges){
    if(captions.has(edge))continue;
    const text=cabinetCableCaption(project,w);
    captions.set(edge,text);
    counts.set(text,(counts.get(text)||0)+1);
  }
  for(const [{key:label,edgeX:x,step,top},index] of outputs){
    const y=top?3:height-36;
    const w=wires[index],on=related(w);
    const title=captions.get(edges.get(w)),point=(w.from?w.end:w.start)?.split(" · ")[0];
    const branch=counts.get(title)>1&&point&&!title.includes(point);
    const caption=branch?(title.length+point.length>16?point+" · "+title:title+" · "+point):title;
    const g=cabSvg(svg,"g",{"data-sleeve":label});
    cabAction(g,"wire",index,[...new Set([w.cableId?label:"",caption,w.from?w.end:w.start].filter(Boolean))].join(" · "));
    const size=Math.min(step*.96,36);
    cabRect(g,x-size/2,y,size,28,on?"#1761bf":"#f5f8fa",3,"#81919e");
    const number=w.cableId||(w.from?label.split(" ")[0]:w.signal);
    const limit=step<22?24:size-1;
    const compact=String(number).length>3&&String(number).length<=6&&String(number).length*7>limit;
    const text=cabText(g,x,y+18,number,compact?10:11,on?"white":cabInk,compact?40:Math.max(23,size));
    if(compact){
      text.setAttribute("textLength",limit);
      text.setAttribute("lengthAdjust","spacingAndGlyphs");
    }
    if(step<22)text.setAttribute("transform","rotate(-90 "+x+" "+(y+14)+")");
    const stripe=on?"#1260bd":w.from?"#1b7c73":"#a35718";
    const ink=on?"white":"#18283c";
    const h=Math.min(23,step*.86),font=Math.min(15,h*.73);
    const length=Math.min(178,Math.max(58,caption.length*font*.61+20));
    const base=top?-10:height+10;
    cabStroke(g,"M"+x+" "+(top?y:y+28)+"V"+base,stripe,2);
    const tag=cabSvg(g,"g",{transform:"translate("+x+" "+base+") rotate(-65)"});
    const left=top?0:-length;
    cabRect(tag,left,-h/2,length,h,on?stripe:"#f8fafc",h*.17,stripe);
    cabRect(tag,top?0:-5,-h/2,5,h,stripe,2);
    const name=cabText(tag,left+length/2+(top?2:-2),font*.35,caption,font,ink,(length-12)*1.13);
    name.setAttribute("textLength",Math.min(length-13,name.textContent.length*font*.595));
    name.setAttribute("lengthAdjust","spacingAndGlyphs");
  }
  // Clone the actual faces. Strip interactive attributes so the preview
  // never becomes a second selection or a second hit target.
  function preview({moves,next,swap},bar,comb){
    const ghost=cabSvg(svg,"g",{"data-preview":swap?"swap":next?"free":"occupied","pointer-events":"none",opacity:.82});
    for(const {item:member,rail,x,back} of moves){
      const row=rails.indexOf(rail);
      if(row<0)continue;
      const source=svg.querySelector('[data-unit="'+member.unitId+'"]');
      const slot=slots.get(member.unitId)||{w:(member.spanModules??member.spanMm/(rail.modulePitchMm||18))*cabPitch,h:rail.busMount?40:cabHeight,bus:rail.busMount};
      const copy=source?source.cloneNode(true):cabSvg(null,"g"),left=cabLeft+x*cabPitch;
      if(!source){
        const ports=cabinetPorts(member,rail.busMount);
        cabDeviceFace(copy,member,slot.w-2,slot.bus,ports);
        cabFacePorts(copy,member,slot,ports,true);
      }
      if(!view.devices&&comb){
        cabDeviceFace(copy,member,slot.w-2,slot.bus,data.get(member.unitId).ports);
        cabFacePorts(copy,member,slot,data.get(member.unitId).ports,true);
      }
      for(const node of [copy,...copy.querySelectorAll("[tabindex],[data-pin],[data-comb-start]")]){
        for(const key of ["tabindex","role","data-unit","data-pin","data-comb-start"])node.removeAttribute(key);
      }
      copy.setAttribute("transform","translate("+(left+1)+" "+tops[row]+")");
      copy.setAttribute("opacity","1");
      ghost.append(copy);
      const color=back?"#df8600":next?"#00875d":"#dc263f";
      const outline=cabRect(ghost,left+1,tops[row]-2,slot.w-2,slot.h+4,color,4,color);
      outline.setAttribute("fill-opacity",next ? .13 : .32);
      outline.setAttribute("stroke-width",3);
    }
    if(bar&&comb){
      const first=comb.items[0],move=moves.find(m=>m.item===first);
      const row=rails.indexOf(move?.rail);
      if(row>=0){
        const copy=bar.cloneNode(true);
        for(const node of [copy,...copy.querySelectorAll("[data-wire],[data-comb-edge]")]){
          for(const key of ["tabindex","role","data-wire","data-comb","data-comb-edge"])node.removeAttribute(key);
        }
        copy.setAttribute("transform","translate("+((move.x-first.startModule)*cabPitch)+" "+(tops[row]-slots.get(first.unitId).y)+")");
        copy.setAttribute("opacity","1");
        ghost.append(copy);
      }
    }
    return ghost;
  }
  // Geometry is shared with the terminations. Existing leads and comb
  // overlays must not steal a drag started on the screw below them.
  const contacts=[];
  for(const [unitId,{ports,item}] of data){
    const slot=slots.get(unitId);
    if(!slot)continue;
    for(const pin of ports){
      const x=slot.x+pin.x*slot.w,y=slot.y+cabPinY(slot,pin);
      const r=Math.min(10,slot.w*pin.pitch*.49);
      contacts.push({unitId,pin,x,y,r});
      if(slot.bus&&view.devices){
        const pass=["passNP","split3"].includes(item.device.code);
        contacts.push({unitId,pin,x:pass?x+slot.w*pin.pitch*.26:x,y:pass?y:slot.y+8,r:Math.min(r,7)});
      }
    }
  }
  function contact(point,snap=false){
    let best,distance=Infinity;
    for(const p of contacts){
      const d=Math.hypot(p.x-point.x,p.y-point.y);
      if(d<distance&&d<=p.r+(snap?7:1)){best=p;distance=d;}
    }
    return best;
  }
  function mark(g,p,color){
    const ring=cabDot(g,p.x,p.y,p.r+1,"none",color);
    ring.setAttribute("stroke-width",3);
    ring.setAttribute("vector-effect","non-scaling-stroke");
  }
  const hover=cabSvg(svg,"g",{"pointer-events":"none"});
  let last;
  function highlight(pin){
    if(last===pin)return;
    last=pin;
    hover.replaceChildren();
    if(pin)mark(hover,pin,"#14b865");
    svg.classList.toggle("cab-pin",!!pin);
  }
  function lead(start,end,plan){
    const g=cabSvg(svg,"g",{"pointer-events":"none","data-preview":"link"});
    const edge=plan?.manual?.edge;
    const color=plan?.error?"#db2845":plan?.manual&&!edge?"#d47d12":"#11a15b";
    for(const side of ["top","bottom"]){
      const on=side===edge;
      const band=cabRect(g,14,side==="top"?2:height-44,width-28,42,on?"#19b58144":"#19b58119",5,"#11936c");
      band.setAttribute("stroke-dasharray","8 6");
      if(on)mark(g,{...end,r:9},color);
    }
    const draw=(pts,signal)=>{
      const d=cabPath(pts);
      cabStroke(g,d,"#203044",8);
      cabStroke(g,d,signal?cabinetColor(signal):color,5,{"stroke-dasharray":"10 4"});
    };
    if(plan?.extra){
      plan.extra.forEach((w,i)=>{
        const find=key=>data.get(w[key]).ports.find(p=>p.key===w[key+"Pin"]);
        const from=find("from"),to=find("to");
        const {pts}=cabinetPathPoints({a:slots.get(w.from),b:slots.get(w.to),w,route:design.route,
          index:wires.length+i,width,height,from,to,rows:rails.length});
        draw(pts,w.signal);
        for(const pin of [from,to])mark(g,contacts.find(p=>p.pin===pin),color);
      });
    }else{
      if(edge){
        const {pts}=cabinetPathPoints({a:slots.get(start.unitId),from:start.pin,w:plan.manual,
          route:design.route,index:wires.length,width,height,edgeX:end.x,top:edge==="top",rows:rails.length});
        draw(pts,plan.manual.signal);
      }else draw([[start.x,start.y],[end.x,end.y]]);
      mark(g,start,"#11a15b");
      if(end.pin)mark(g,end,color);
    }
    return g;
  }
  function rangeItem(p){
    return items.find(i=>{
      const s=slots.get(i.unitId);
      return s&&!s.bus&&p.x>=s.x&&p.x<s.x+s.w&&p.y>=s.y-55&&p.y<=s.y+s.h;
    });
  }
  function previewComb(plan){
    const g=cabSvg(svg,"g",{"pointer-events":"none","data-preview":"comb"});
    const color=plan.error?"#de2540":"#008c62",r=plan.run;
    for(const i of plan.items){
      const s=slots.get(i.unitId);
      if(!s)continue;
      // In a phase-only row the second module is the independent N terminal.
      const phaseOnly=r?.teeth&&i.spanModules===2;
      const frame=cabRect(g,s.x+1,s.y,(phaseOnly?cabPitch:s.w)-2,s.h,color,4,color);
      frame.setAttribute("fill-opacity",.14);
      frame.setAttribute("stroke-width",3);
    }
    if(r){
      for(const item of r.items){
        const {x,y,w}=slots.get(item.unitId),tag=cabinetCombTag(r,item);
        cabRect(g,x+1,y-48,w-2,24,"#086147",3,"white");
        cabText(g,x+w/2,y-31,tag,Math.max(10,Math.min(16,(w-5)/(.65*tag.length))),"white",w-4);
      }
      const s=slots.get(r.items[0].unitId);
      const width=(r.teeth?r.teeth.at(-1)+1:r.wires.length)*cabPitch;
      cabRect(g,s.x+1,s.y-23,width-2,23,"#30c894",5,"#004734");
      for(const [i,w] of r.wires.entries()){
        const x=s.x+((r.teeth?.[i]??i)+.5)*cabPitch;
        cabRect(g,x-4,s.y-6,8,19,"#ffc25e",2,"#7f4821");
        cabDot(g,x,s.y-13,6,cabinetColor(w.signal),"white");
      }
    }
    return g;
  }
  const path=paths.get(active);
  const group=pairs.get(active);
  if(view.edit&&path&&!view.bar&&!view.drawing&&!view.trace&&(!view.indices?.length||view.bundle)){
    const controls=cabSvg(svg,"g",{"data-wire":view.wire,class:"cab-handles"});
    for(const end of ["from","to"]){
      if(active.comb&&end==="to")continue;
      const pin=assignments.get(active)?.[end];
      const at=contacts.find(p=>p.unitId===active[end]&&p.pin===pin);
      if(!at)continue;
      const handle=cabDot(controls,at.x,at.y,Math.max(6,at.r+2),"#e2f5ff99","#005bd6");
      handle.setAttribute("stroke-width",3);
      handle.setAttribute("data-end",end);
      cabSvg(handle,"title",{},strings.cabinet.moveEnd);
    }
    if(!group||view.bundle)for(let k=1;k<path.length;k++){
      const a=path[k-1],b=path[k];
      if(Math.hypot(a[0]-b[0],a[1]-b[1])<13)continue;
      const horizontal=Math.abs(b[0]-a[0])>Math.abs(b[1]-a[1]);
      const segment=cabSvg(controls,"g",{"data-segment":k-1,style:"cursor:"+(horizontal?"ns":"ew")+"-resize"});
      const center=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      const mark=cabRect(segment,center[0]-(horizontal?9:5),center[1]-(horizontal?5:9),horizontal?18:10,horizontal?10:18,"white",4,"#005bd6");
      mark.setAttribute("stroke-width",2.5);
      cabSvg(segment,"title",{},strings.cabinet.bend);
    }
    if(!group||view.bundle)for(let i=1;i<path.length-2;i++){
      const [x,y]=path[i];
      if(x===path[i+1][0]&&y===path[i+1][1]){
        const bend=cabDot(controls,x,y,6,"#005bd6","white");
        bend.setAttribute("data-segment",i-1);
      }
    }
  }
  if(view.pin){
    const pin=contacts.find(p=>p.unitId===view.unit&&p.pin.key===view.pin);
    if(pin)mark(hover,pin,"#005bd6");
  }
  function previewPath(pts,ok=true){
    const g=cabSvg(svg,"g",{"pointer-events":"none","data-preview":"path"});
    cabStroke(g,cabPath(pts),"white",8);
    cabStroke(g,cabPath(pts),ok?"#00875d":"#dc263f",5,{"stroke-dasharray":"9 3"});
    return g;
  }
  function frame(a,b){
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),x2=Math.max(a.x,b.x),y2=Math.max(a.y,b.y);
    const face=cabRect(svg,x,y,x2-x,y2-y,"#278bff30",2,"#1260c7");
    face.setAttribute("pointer-events","none");
    const units=[...slots].filter(([,s])=>s.x<x2&&s.x+s.w>x&&s.y<y2&&s.y+s.h>y).map(([id])=>id);
    return {face,units};
  }
  return {svg,width,height:fullHeight,caseHeight:height,preview,connections,contact,highlight,lead,rangeItem,previewComb,slots,paths,previewPath,frame,busLines,contacts,comb:index=>links.get(wires[index]),locate(x,y){
    const row=tops.findIndex((t,i)=>y>=t-42&&y<t+(rails[i].busMount?62:232));
    return {rail:rails[row],x:Math.floor((x-cabLeft)/cabPitch)};
  }};
}
