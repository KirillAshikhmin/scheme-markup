import {strings} from "./strings.js";
import {cabinetCombs} from "./cabinetCombs.js";
import {cabinetProduct} from "./cabinetCatalog.js";

// Rows are read from the front, from left to right. A dot leaves the
// manufacturer's empty position. It is never a landing point.
export const cabTwistedWire=strings.cabinet.wireTypes[5];
const cabRtu="V+ GND A B";
const cabInputs=" IN0 iGND IN1 iGND IN2 iGND IN3 iGND";
const cabSix=" IN0 IN1 IN2 IN3 IN4 IN5 IN6 iGND";
const cabMains="PE N L3 L2 L1";
function cabSequence(n,start=1,prefix=""){
  return Array.from({length:n},(_,i)=>prefix+(i+start)).join(" ");
}
function cabRelay(n,changeover){
  return Array.from({length:n},(_,i)=>["NO","C",changeover?"NC":"."].map(t=>t==="."?t:"K"+(i+1)+"_"+t).join(" ")).join(n===6?"  ":" ");
}
const cabPinMap=new Map();
function cabMap(codes,top,bottom=""){
  for(const key of codes.split(","))cabPinMap.set(key,[top,bottom]);
}
cabMap("phaseBlock","L",cabSequence(8).split(" ").map(i=>i+":L").join(" "));
cabMap("passNP","1.N 2.N 3.N 1.PE 2.PE 3.PE","1.N 2.N 3.N 1.PE 2.PE 3.PE");
cabMap("Welrok D2W-63","1:L 3:N","2:L .");
cabMap("WB-MAP6S","PE N L . 1− 1+ 2− 2+ 3− 3+",cabRtu+" . 6+ 6− 5+ 5− 4+ 4−");
cabMap("WB-MAP3E",cabMains,cabRtu+" . 1+ 1− 2+ 2− 3+ 3−");
cabMap("WB-MAP3ET",cabMains,cabRtu+" . . . . . . . .");
cabMap("WB-MAP3EV","N L3 L2 L1",cabRtu+" . . . .");
cabMap("WB-MAP12E",cabMains+" . . . 3− 3+ 2− 2+ 1− 1+ 6− 6+ 5− 5+ 4− 4+",cabRtu+" . . . . . . . . 12+ 12− 11+ 11− 10+ 10− 9+ 9− 8+ 8− 7+ 7−");
cabMap("WB-MCM8","IN1 IN2 IN3 iGND IN4 IN5 IN6 iGND",cabRtu+" iGND IN8 iGND IN7");
cabMap("WB-MCM8HV","IN1 IN2 IN3 IN4 IN5 IN6",cabRtu+" N IN8 IN7");
cabMap("WB-DALI3","L N DA1+ DA1− DA2+ DA2− DA3+ DA3−",cabRtu+" "+cabSequence(7,1,"IN")+" iGND");
cabMap("WB-MR3LV/S",cabRelay(3,false),cabRtu+cabInputs);
cabMap("WB-MR3LV,WB-MR3LV/I",cabRelay(3,true),cabRtu+cabInputs);
for(const suffix of ["/S","/I","/L",""]){
  const upper=cabRelay(6,suffix!=="/S").replace(" K4_NO"," . K4_NO");
  const lower=cabRtu+" . . "+cabRtu+" . . ";
  cabMap("WB-MR6LV"+suffix,upper,lower+cabSix);
  cabMap("WB-MR6HV"+suffix,upper,lower+"IN0 IN1 IN2 IN3 IN4 IN5 IN6 N");
}
cabMap("WB-MRWL3","K1_NO K1_C K2_NO K2_C K3_NO K3_C",cabRtu+cabInputs);
cabMap("WB-MR6C","K1 K2 K3 COM1 COM2 K4 K5 K6",cabRtu+cabSix);
cabMap("WB-MR6C v.3","K1 K2 K3 C1 N C2 K4 K5 K6",cabRtu+cabSix);
cabMap("WB-MR6CU","K1 K2 K3 K4 K5 K6",cabRtu+" C1 C2");
cabMap("WB-MRPS6/S","GND V+ . . K1_NO K1_C K2_NO K2_C K3_NO K3_C","GND A B . K6_C K6_NO K5_C K5_NO K4_C K4_NO");
cabMap("WB-MDM3","L N O1 O2 O3",cabRtu+" IN1 IN2 IN3 iGND IN4 IN5 IN6 iGND");
cabMap("WB-MWAC","V+ GND P1 P2 F1 F2 F3 iGND F4 F5 F6 Vout",cabRtu+" K1_C K1_NC K1_NO K2_C K2_NC K2_NO");
cabMap("WB-MAI6","iGND N1 P1 iGND N2 P2 iGND N3 P3 iGND N4 P4",cabRtu+" 5V P6 N6 iGND 5V P5 N5 iGND");
cabMap("WB-MAO4,WB-MAO4-20mA","GND AO1 GND AO2 GND AO3 GND AO4",cabRtu+" IN1 IN2 IN3 iGND");
cabMap("WB-LED","+ 1 2 3 4 −",cabRtu+" IN1 IN2 IN3 IN4");
cabMap("WB-AMPLED","+ 1 2 3 4 −","− − IN1 IN2 IN3 IN4");
cabMap("WB-MIO","","V+ GND "+cabRtu);
cabMap("WB-MGE",". LAN . . GND V+","Vout GND A1 B1 Vout GND A2 B2");
cabMap("WB-UPS","Vin GND Vout B A GND");
cabMap("WBIO-DI-WD-14",cabSequence(8),"iGND COM 14 13 12 11 10 9");
cabMap("WBIO-DI-HVD-8","1 2 3 4 N1 N1","8 7 6 5 N2 N2");
cabMap("WBIO-DI-HVD-16",cabSequence(8)+" N1","16 15 14 13 12 11 10 9 N2");
cabMap("WBIO-DO-R1G-16",cabSequence(8)+" COM1","COM2 16 15 14 13 12 11 10 9");
cabMap("WBIO-DO-R10R-4","NO1 NC1 L1 L1 . NO2 NC2 L2 L2","L4 L4 NC4 NO4 . L3 L3 NC3 NO3");
for(const [key,gap] of [["WBIO-DO-R10A-8",". "],["WBIO-DO-SSR-8",""]])cabMap(key,gap+"C1 NO1 C2 NO2 C3 NO3 C4 NO4",gap+"NO8 C8 NO7 C7 NO6 C6 NO5 C5");
cabMap("sprut","GND V+ V+ . LAN1 . . LAN2 . . . . USB1 USB2 . . O11 O12 O13 O21 O22 O23",". . . . . . . . . . . . AI1 AI2 AI3 AI4 W1 W2 5V GND A1 B1 A2 B2 Vout");
cabMap("Wiren Board 8,Wiren Board 7,Wiren Board 6","GND V+ V+ . LAN1 . LAN2 . USB1 USB2 . O11 O12 O13 O21 O22 O23 O31 O32 O33 O41 O42 O43",". . . . . . AI1 AI2 AI3 AI4 . . 5V GND W1 W2 Vout GND A1 B1 Vout GND A2 B2");
cabMap("Wiren Board 8M","LAN1 LAN2","AI1 AI2 AI3 AI4 5V GND W1 W2 V+ GND A1 B1 V+ GND A2 B2");

export function cabinetPinTemplate(code){return cabPinMap.has(code);}
export function cabinetPinRows(item,bus=false){
  const {code,pins}=item.device;
  if(pins)return pins;
  if(cabPinMap.has(code))return cabPinMap.get(code);
  if(/^Welrok (VI-|VIP-|D2-|U1|UI-1)/.test(code))return ["1:L 3:N",code.includes(" TN")?"2:L 4:N":"2:L ."];
  if(/^Welrok (D6|VI6|FS6|LD6)-/.test(code))return ["L1 . L2 . L3 N","L1 . L2 . L3 ."];
  if(/^Welrok LN-/.test(code))return ["L N","L N"];
  if(/^Welrok MS-/.test(code))return ["L N","L IN"];
  if(/^Welrok (2ch|bon|bor|li|da)$/.test(code))return ["1 2 3 4 5","6 7 8 9 10"];
  const p=cabinetProduct(code),style=p.style;
  const poles=p.multi?"L1 L2 L3"+(style==="breaker"?"":" N"):style==="breaker"||style==="fuse"?"L":"L N";
  const repeat=(label,count)=>Array(Math.max(1,Math.min(48,count))).fill(label).join(" ");
  const count=Math.floor(item.spanModules*2||item.spanMm/7.5||2);
  if(style==="earth"||style==="neutral"){
    if(p.count)return ["",repeat(p.ports,p.count)];
    const row=repeat(style==="earth"?"PE":"N",bus?Math.floor(item.spanMm/10):count);
    return bus?["",row]:[row,row];
  }
  if(style==="busbar"||style==="cross"){
    const phase=style==="cross"?"L1 L2 L3":"L";
    return [phase+" N PE",repeat(phase,Math.ceil(count/3))+" "+repeat("N",Math.ceil(count/3))+" "+repeat("PE",Math.floor(count/3))];
  }
  if(code==="distributor")return ["A1 B1 GND V+ A2 B2 GND V+","A1 B1 GND V+ A2 B2 GND V+"];
  if(style==="terminal"){
    const row=count>=3?"L N PE":"1 2";
    return [row,row];
  }
  if(["main","breaker","rcbo","rcd","fuse","meter"].includes(style))return [poles,poles];
  if(style==="psu")return ["V+ GND","L N"];
  if(style==="monitor")return [poles,"L NO COM"];
  if(style==="contactor")return [poles+" A1",poles+" A2"];
  if(style==="master")return ["COM","NO"];
  if(style==="spd")return [poles,"PE"];
  if(style==="clamp")return ["","S1 S2"];
  if(style==="ct")return ["","S1 S2"];
  if(style==="lan"||style==="router")return ["AC",cabSequence(style==="lan"?8:5,1,"LAN")];
  if(style==="ups")return ["L N PE","L N PE AC AC"];
  if(p.family==="water")return p.rtu?["","A B GND"]:["",""];
  if(code==="contact")return ["","IN COM"];
  if(p.rtu)return ["",cabRtu];
  if(style==="hub")return ["LAN V+ GND","A1 B1 A2 B2"];
  if(code==="patch")return [cabSequence(8,1,"LAN"),cabSequence(8,1,"LAN")];
  if(code==="converter")return ["LAN",cabRtu];
  if(code==="server")return ["LAN AC",""];
  if(code==="dimmer")return ["L N","O1 O2"];
  return ["",""];
}
export function cabinetPorts(item,bus=false){
  const rows=cabinetPinRows(item,bus),code=item.device.code;
  const model=cabPinMap.has(code)&&!item.device.pins;
  const result=[];
  for(const [side,row] of rows.entries()){
    if(!row.trim())continue;
    const tokens=row.trim().split(/\s+/).slice(0,64);
    for(const [index,name] of tokens.entries()){
      if(name===".")continue;
      let x=(index+.5)/tokens.length;
      const module=/^WB|^Wiren/.test(code)||code==="sprut";
      if(module)x=.055+x*.89;
      if(model&&code==="WB-MAP6S"){
        x=(side?[17,23,29,35,0,56,62,68,74,80,86]:[16,30,43,0,57,63,69,75,81,87])[index]/100;
      }
      if(model&&code==="WB-DALI3"&&!side)x=[.14,.28,.41,.5,.59,.68,.77,.86][index];
      if(model&&code==="WB-MAP3E"&&!side)x=.08+x*.84;
      const key=(side?"↓":"↑")+(index+1)+" "+name;
      result.push({name,key,side,index,x,pitch:(module ? .89 : 1)/tokens.length});
    }
  }
  return result;
}
function cabPinAlias(item,wire,end){
  const {signal}=wire;
  const addr=String(wire[end==="from"?"start":"end"]||signal);
  const code=item.device.code;
  const ct=addr.match(/^CT(\d+) S([12])$/);
  if(ct)return ct[1]+(ct[2]==="1"?"+":"−");
  const channel=addr.match(/^K(\d+)(?: L-in|_C)?$/);
  if(channel)return "K"+channel[1]+(addr.endsWith("_C")||addr.endsWith(" L-in")?"_C":"_NO");
  const dali=addr.match(/DALI-(\d+) DA(\d)/);
  if(dali)return "DA"+dali[1]+(dali[2]==="1"?"+":"−");
  if(signal==="COM"&&code==="WB-MCM8")return "iGND";
  if(code==="distributor"){
    const num=addr.match(/(?:485-|^[AB])([12])/)?.[1];
    if(/^[AB]$/.test(signal))return signal+(num||"1");
    if(signal==="GND"||signal==="+24V")return (signal==="GND"?"GND":"V+")+(num||"");
  }
  if(code==="terminal"||code==="passNP"){
    const group=addr.match(/(\d+) [^·]*· (COM|IN\d+|N|PE)/);
    if(group)return group[1]+"."+group[2];
  }
  if(["+24V","+12V","DC"].includes(signal))return code==="WB-UPS"?"Vin":"V+";
  if(signal==="LAN"&&["LAN","RJ45"].includes(addr))return "LAN";
  if(/^L[1-3]$/.test(signal)&&addr===signal&&!cabinetProduct(code).multi&&!code.startsWith("WB-MAP3"))return "L";
  return addr;
}
// Return an unassigned end when no matching pin exists. Do not invent a
// central terminal for unknown models or obsolete explicit bindings.
export function cabinetConnections(draft){
  const data=new Map(),assignments=new Map(),uses=new Map();
  for(const item of draft.items){
    const bus=draft.rails.find(r=>r.id===item.railId)?.busMount;
    data.set(item.unitId,{item,ports:cabinetPorts(item,bus),bus});
  }
  // A comb has one physical feed per signal, shared by its logical branches.
  const taps=new Map();
  if(draft.board.design?.wires?.some(w=>w.comb)){
    for(const run of cabinetCombs(draft).runs)if(run.kind){
      const signals=new Map();
      for(const wire of run.wires){
        if(!signals.has(wire.signal))signals.set(wire.signal,{});
        taps.set(wire,signals.get(wire.signal));
      }
    }
  }
  // Reserve named screws before allocating unpinned conductors, regardless
  // of whether the manual lead was added before or after automatic ones.
  const reserved=new Set();
  for(const wire of draft.board.design?.wires||[])for(const end of ["from","to"]){
    const part=data.get(wire[end]);
    if((part?.bus||part?.item.device.code==="phaseBlock")&&wire[end+"Pin"])reserved.add(part.ports.find(p=>p.key===wire[end+"Pin"]));
  }
  for(const wire of draft.board.design?.wires||[]){
    const ends={};
    for(const end of ["from","to"]){
      const entry=data.get(wire[end]);
      if(!entry||wire.signal==="PATH")continue;
      const {item,ports}=entry,explicit=wire[end+"Pin"];
      const tap=end==="from"&&taps.get(wire);
      if(tap?.pin){ends.from=tap.pin;continue;}
      const alias=cabPinAlias(item,wire,end),addr=wire[end==="from"?"start":"end"];
      const match=name=>ports.filter(p=>p.name===name||p.name.endsWith(":"+name));
      let found=match(addr);
      if(!found.length)found=match(alias);
      if(!found.length&&item.device.code==="distributor")found=match(alias.replace(/[12]$/,""));
      if(!found.length&&alias==="LAN")found=ports.filter(p=>p.name.startsWith("LAN"));
      if(!found.length&&wire.signal==="NO")found=match(end==="from"?"NO":"A1");
      if(!found.length&&item.device.code==="terminal")found=match(wire.signal);
      const side=Number((end==="from")!==(item.device.code==="passNP"));
      const preferred=found.filter(p=>p.side===side);
      if(preferred.length)found=preferred;
      if(explicit)found=ports.filter(p=>p.key===explicit);
      else if(entry.bus||item.device.code==="phaseBlock")found=found.filter(p=>!uses.has(p)&&!reserved.has(p));
      const pin=found.sort((a,b)=>(uses.get(a)||0)-(uses.get(b)||0))[0];
      if(pin)uses.set(pin,(uses.get(pin)||0)+1);
      ends[end]=pin||null;
      if(tap)tap.pin=pin;
    }
    assignments.set(wire,ends);
  }
  return {data,assignments,uses};
}

// Bundle only conductors following the same route, on the same faces and
// in the same project cable. Never invent a power pair on a data-only bus.
export function cabinetPairs(draft,connections=cabinetConnections(draft)){
  const groups=new Map();
  const bundles=new Map();
  function bank(id,pin){
    if(!pin)return 0;
    const channel=pin.name.match(/^(?:A|B|GND|V\+)(\d+)$/i);
    if(channel)return Number(channel[1]);
    return connections.data.get(id).ports.filter(p=>p.side===pin.side&&p.name===pin.name&&p.index<=pin.index).length;
  }
  const design=draft.board.design;
  for(const w of design?.wires||[]){
    if(!["A","B","DC","+24V","+12V","GND"].includes(w.signal))continue;
    const {from,to}=connections.assignments.get(w);
    if(w.from&&!from||w.to&&!to||(!w.from||!w.to)&&!w.cableId)continue;
    const key=JSON.stringify([w.from,w.to,w.cableId,w.route||design.route,from?.side,to?.side,bank(w.from,from),bank(w.to,to)]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(w);
  }
  for(const wires of groups.values()){
    const single=signals=>{
      const list=wires.filter(w=>signals.includes(w.signal));
      return list.length===1?list[0]:null;
    };
    const a=single(["A"]),b=single(["B"]),dc=single(["+24V","+12V","DC"]);
    const gnd=single(["GND"]);
    const power=dc&&gnd;
    const group=a&&b?(power?[a,b,dc,gnd]:[a,b]):
      power&&dc.type===cabTwistedWire&&dc.type===gnd.type?[dc,gnd]:[];
    if(!group.length)continue;
    for(const wire of group)bundles.set(wire,group);
  }
  return bundles;
}
