import {strings} from "./strings.js";

// Width is a planning allowance in modules. Off-rail devices get a footprint
// for the sketch only. A selected unit's allocation always takes precedence.
const cabLabels=strings.cabinet;
function cabinetBuildCatalog(){
  const rows=[];
  const add=(code,family,style,width,prefix,ports,make=cabLabels.brand,label=cabLabels.models[code]||code,options={})=>{
    rows.push({code,family,style,width,prefix,ports,make,label,...options});
  };
  const ac="L · N";
  const dc="V+ · GND";
  const modbus=dc+" · A · B";
  add("main","protection","main",2,"QF",ac);
  add("breaker","protection","breaker",1,"QF","1P · L");
  add("rcbo","protection","rcbo",2,"QF","1P+N · L · N");
  add("rcd","protection","rcd",2,"QD","2P · L · N");
  add("monitor","protection","monitor",2,"KV",ac);
  add("spd","protection","spd",2,"FV","1P+N · L · N · PE");
  add("spd3","protection","spd",4,"FV","L1 · L2 · L3 · N · PE",cabLabels.brand,cabLabels.models.spd+" 3P+N",{multi:true});
  add("fuse","protection","fuse",1,"FU","L");
  add("isolator","switching","main",2,"QS",ac);
  add("master","switching","master",1,"SA","COM · NO");
  add("contactor","switching","contactor",2,"KM","A1 · A2 · 1–2 · 3–4");
  add("pulse","switching","contactor",1,"K","A1 · A2 · NO");
  add("timer","switching","monitor",2,"KT",ac+" · NO");
  add("selector","switching","master",2,"QS","I · 0 · II");
  add("thermostat","switching","monitor",2,"RT","NTC · NO");
  add("meter","meters","meter",4,"PI",ac);
  add("ct","meters","ct",2,"TA","S1 · S2");
  for(const code of ["splitCT","KCT-6","KCT-24","ZEMCTK04-13"]){
    add(code,"meters","clamp",0,"TA","S1 + · S2 −",code==="splitCT"?cabLabels.brand:"Wiren Board",cabLabels.models[code]||code,
      {url:"https://wiki.wirenboard.com/wiki/WB-MAP6S_Modbus_Power_Meter"});
  }
  add("busbar","terminal","busbar",6,"X","L · N · PE");
  add("cross","terminal","cross",4,"X","L1 · L2 · L3 · N");
  add("neutral","terminal","neutral",3,"XN","N");
  add("earth","terminal","earth",3,"XPE","PE");
  add("phaseBlock","terminal","phaseBlock",4,"X","L");
  add("passNP","terminal","terminal",8,"XT","3 × N · 3 × PE",undefined,undefined,{barMm:144});
  add("split3","terminal","terminal",8,"XT","L · N · PE  1 → 3",undefined,undefined,{barMm:144});
  for(const signal of ["PE","N"])for(const count of [6,10,12,16,24]){
    const barMm=count===24?168:count*8+10;
    add("bar"+signal+count,"terminal",signal==="PE"?"earth":"neutral",Math.ceil(barMm/18),"X"+signal,signal,
        undefined,cabLabels.models[signal==="PE"?"earth":"neutral"]+" · "+cabLabels.brass+" "+count,{barMm,count});
  }
  add("terminal","terminal","terminal",1,"XT","1–2");
  add("divider","terminal","divider",1,"P","");
  add("distributor","terminal","terminal",4,"X",modbus);
  add("psu","supply","psu",4,"G","AC / 24 V DC");
  add("ups","supply","ups",8,"UPS","AC");
  add("router","network","router",8,"RT","WAN · LAN");
  add("lan","network","lan",5,"SW","RJ45");
  add("patch","network","lan",6,"PP","RJ45");
  add("converter","network","module",2,"GW","A · B");
  add("contact","io","terminal",1,"DI","IN · COM");
  add("server","hub","hub",6,"PLC","LAN");
  add("dimmer","light","relay",2,"DA","DIM");
  add("blank","other","blank",2,"U","");
  for(const [make,style,width,models] of [
    ["IEK","breaker",1,["ВА47-29","ВА47-100"]],["IEK","rcbo",2,["АВДТ32"]],["IEK","rcd",2,["ВД1-63"]],
    ["EKF","breaker",1,["ВА47-63","ВА47-63N"]],["EKF","rcbo",2,["АВДТ-63N"]],["ABB","rcbo",2,["DS201"]],["CHINT","breaker",1,["NXB-63"]],["CHINT","rcbo",2,["NXBLE-32"]],
    ["ABB","breaker",1,["S201"]],["ABB","rcd",2,["F202"]],["Schneider Electric","breaker",1,["Acti9 iC60N"]],
    ["УЗМ","monitor",2,["УЗМ-51М"]],["ABB","contactor",2,["ESB40"]],
    ["Mean Well","psu",3,["HDR-60-24","HDR-60-12"]],["Mean Well","psu",4,["HDR-100-24"]],
    ["КЭАЗ","breaker",1,["OptiDin BM63"]],["WAGO","terminal",1,["2002-1201","2002-1207"]],
    ["ОВЕН","server",6,["ПР200","ПЛК110"]],["Keenetic","router",10,["Giga"]],["MikroTik","router",7,["hEX"]]
  ]){
    const base=rows.find(r=>r.code===style);
    for(const model of models)add(make+" "+model,base.family,base.style,width,base.prefix,style==="psu"?"AC / DC":base.ports,make,model);
  }
  for(const [code,width,poles] of [["main",4,"4P"],["breaker",3,"3P"],["rcbo",4,"3P+N"],["rcd",4,"4P"],["isolator",4,"4P"],["contactor",4,"4P"]]){
    const base=rows.find(r=>r.code===code);
    add(code+"3",base.family,base.style,width,base.prefix,poles+" · L1 · L2 · L3"+(width===4?" · N":""),base.make,base.label+" "+poles,{multi:true});
  }
  add("sprut","hub","hub",6,"PLC","LAN · Zigbee · RS-485","Sprut.hub","Sprut.hub 2 DIN");
  add("sprutHub","hub","hub",5,"PLC","LAN · Zigbee","Sprut.hub","Sprut.hub",{external:true});
  for(const [model,width] of [["Wiren Board 8",6],["Wiren Board 8M",4],["Wiren Board 7",6],["Wiren Board 6",6]]){
    add(model,"hub","hub",width,"PLC",modbus+" · LAN","Wiren Board",model);
  }
  const wb=(family,style,width,models,ports=modbus,external=false,rtu=!external)=>{
    for(const code of models.split(" "))add(code,family,style,width,style==="relay"?"K":"U",ports,"Wiren Board",code,{external,rtu});
  };
  wb("relay","relay",6,"WB-MR6LV WB-MR6LV/S WB-MR6LV/I WB-MR6HV/I WB-MR6HV/S WB-MR6LV/L",modbus+" · K1–K6");
  wb("relay","relay",3,"WB-MR6C WB-MRPS6/S",modbus+" · K1–K6");
  add("WB-MR6C v.3","relay","relay",3,"K",modbus+" · K1–K6","Wiren Board","WB-MR6C v.3",{rtu:true});
  wb("relay","relay",2,"WB-MR6CU",modbus+" · K1–K6");
  wb("relay","relay",3,"WB-MR3LV WB-MR3LV/S WB-MR3LV/I WB-MRWL3",modbus+" · K1–K3");
  wb("relay","relay",3,"WB-MRWM2 WB-MRM2-mini WB-MRM2-mini/NO WB-MRM2-mini/NC",modbus+" · K1–K2",true);
  wb("meters","module",3,"WB-MAP6S WB-MAP3E WB-MAP3ET",modbus+" · CT");
  wb("meters","module",2,"WB-MAP3EV",modbus+" · 3L");
  wb("meters","module",6,"WB-MAP12E",modbus+" · CT");
  wb("meters","ct",2,"WB-CT309","CT",true);
  wb("io","module",2,"WB-MCM8",modbus+" · IN1–8 · COM");
  wb("io","module",2,"WB-MCM8HV WB-MDIO8 WB-MCM16",modbus+" · I/O");
  wb("io","module",2,"WB-MAO4 WB-MAO4-20mA",modbus+" · AO1–4");
  wb("io","module",3,"WB-MAI6",modbus+" · AI1–6");
  wb("io","module",2,"WB-MAI2-mini WB-MAI2-mini/CC WB-M1W2",modbus,true);
  wb("light","module",3,"WB-DALI3",modbus+" · DALI 1–3");
  wb("light","relay",2,"WB-LED",modbus+" · DIM");
  wb("light","relay",3,"WB-MDM3 WB-MDM2 WB-MRGBW-D",modbus+" · DIM");
  wb("light","relay",2,"WB-AMPLED","PWM",false,false);
  wb("water","module",3,"WB-MWAC");
  wb("sensor","module",3,"WB-MS WB-MSW WB-MSW4 WB-MSW4-TH WB-MSW4-NS8 WB-MSW4-CERT WB-MIR WB-VDIV",modbus,true);
  wb("sensor","module",3,"WB-MSW-ZIGBEE WB-MSW4-ZIGBEE WB-MSW4-ZIGBEE-CM1106 WB-MSW4-ZIGBEE-CERT","Zigbee",true);
  wb("network","module",2,"WB-MGE WB-MIO WB-MIO-E","RS-485 · WBIO",false,false);
  wb("network","module",2,"WB-USB485 WB-REF-DF-178A WB-REF-DF-ERC21 WB-REF-U WB-T120 WB-BUSHUB","RS-485",true);
  wb("supply","module",2,"WB-UPS",modbus);
  wb("extension","module",2,"WBIO-DI-WD-14 WBIO-DO-SSR-8 WBIO-DI-HVD-8","WBIO",false,false);
  wb("extension","module",3,"WBIO-DO-R10A-8 WBIO-DO-R10R-4 WBIO-DO-R1G-16 WBIO-DI-HVD-16 WBIO-AI-DV-12 WBIO-AI-DV-12/4-20 WBIO-AO-10V-8","WBIO",false,false);
  wb("extension","module",1,"WBE2R-R-ZWAVE-ZWAY WBC-4G WBC2-4G WBC2-4G-M WBE2R-R-ZIGBEE WBE2R-R-ZIGBEE-SH WBE2-DI-DR-3 WBE2-DO-R3A-1 WBE2-DO-R6C-1 WBE2-DO-SSR-2 WBE2-HDMI WBE2-I-1-WIRE WBE2-I-KNX WBE2-I-RS232 WBE2-I-RS232-ISO WBE2-I-RS485-ISO WBE2R-R-GPS WBE2-I-OPENTHERM WBE2-I-EBUS WBP-ACTIVE-POE WBMZ4-SUPERCAP WBMZ4-BATTERY WBMZ6-BATTERY WBMZ6-SUPERCAP","WB",true);
  add("monitor3","protection","monitor",3,"KV","L1 · L2 · L3 · N",cabLabels.brand,cabLabels.models.monitor+" 3P",{multi:true});
  cabinetMarket(add,rows,modbus);
  return rows;
}
export const cabinetCatalog=cabinetBuildCatalog();
export function cabinetProduct(code){
  return cabinetCatalog.find(item=>item.code===code)||cabinetCatalog.find(item=>item.code==="blank");
}
function cabinetNormal(value){
  return value.trim().toLowerCase().replace(/в[эе]лрок/g,"welrok").replace(/[‑–—]/g,"-").replace(/\s+/g," ");
}
export function cabinetParse(description){
  const items=[],unknown=[],ratings=[],groups=[];
  const settings={};
  let group="";
  for(const raw of description.split(/[\n,;]+/).filter(s=>s.trim())){
    const parts=raw.trim().match(/^([^:]{1,60}):\s*(.*)$/);
    if(parts)group=parts[1].trim();
    const line=cabinetNormal(parts?parts[2]:raw);
    if(!line)continue;
    const comb=line.match(/^греб[её]нк[аиу](?: (pin|fork))?$/);
    if(comb){settings.comb=(comb[1]||"PIN").toUpperCase();continue;}
    const phases=line.match(/^([123])\s*(?:фазы?|фазный|ф)$/);
    const layout=line.match(/^(\d+)\s*(?:ряд(?:а|ов)?\s+по|[хx×])\s*(\d+)\s*(?:модул(?:я|ей)|м)?$/);
    if(phases){settings.phases=Number(phases[1]);continue;}
    if(layout&&+layout[1]>=1&&+layout[1]<=32&&+layout[2]>=1&&+layout[2]<=96){
      settings.rows=Number(layout[1]);settings.width=Number(layout[2]);continue;
    }
    const suffix=line.match(/^(.+?)\s*(?:[×хx*]\s*|[ -]+)(\d+)\s*шт\.?$/);
    const entry=suffix?suffix[2]+" "+suffix[1]:line;
    const [,number,rawName]=entry.match(/^(?:(\d+)\s*(?:[xх×*]\s*|шт\.?\s*|\s+))?(.+)$/)||[];
    const count=Number(number||1);
    const [,name,rating]=rawName?.match(/^(.+?)\s+((?:[bcdвсд]\s*\d+|\d+\s*(?:а|a|ма|ma|вт|w)).*)$/iu)||[null,rawName,""];
    if(!name){unknown.push(raw);continue;}
    const exact=cabinetCatalog.find(p=>cabinetNormal(p.code)===rawName);
    const match=exact||cabinetCatalog.find(item=>[item.label,item.code,item.make+" "+item.label,...(cabLabels.aliases[item.code]||[])].some(label=>cabinetNormal(label)===name));
    if(!match||count<1||count+items.length>400)unknown.push(raw.trim());
    else for(let i=0;i<count;i++){items.push(match.code);groups.push(group);ratings.push(exact?"":rating.replace(/^([bcdвсд])/,m=>m.toUpperCase()).replace(/ма$/,"мА").replace(/а$/,"А"));}
  }
  return {items,unknown,ratings,settings,groups};
}

// Welrok model identifiers are the product codes in the manufacturer's
// Russian catalogue. Keep revisions separate even when fronts are alike.
function cabinetMarket(add,rows,modbus){
  function welrok(path,title,family,style,width,ports,settings={}){
    const code="Welrok "+title;
    const url="https://www.welrok.com/"+path;
    add(code,family,style,width,style==="meter"?"PI":style==="master"?"SA":family==="protection"?"KV":"U",ports,"Welrok",title,{url,...settings});
  }
  for(const slug of "u1 ui-1 ui-1-red d2-63-bk d2-63-tn d2-63-tn-red vi-63-bk d6-40 d6-50 d6-63 d6-40-red d6-50-red d6-63-red fs6-63 ms-63 d2-32 d2-32-red d2-40 d2-40-red d2-50 d2-50-red d2-63 d2-63-red vi-32 vi-32-red vi-40 vi-40-red ln-63 vi-50 vi-50-red vi-63 vi-63-red vip-32 vip-32-red vip-40 vip-40-red vip-50 vip-50-red vip-63 vip-63-red vip-63-bk vi6-63 d2w-63 ln-50 ln-40 ld6-63".split(" ")){
    const name=slug.toUpperCase().replace("-BK"," bk").replace("-RED"," red").replace("-TN"," TN");
    const large=/^(D6|VI6|LD6|FS6)-/.test(name);
    const style=name.startsWith("U")?"meter":name.startsWith("MS")?"master":"monitor";
    const hint=name.startsWith("LD6")?cabLabels.priority:name.startsWith("FS6")?cabLabels.switchPhase:cabLabels.models[style];
    welrok("relay/welrok-"+slug,name,style==="meter"?"meters":style==="master"?"switching":"protection",style,large?6:2,
      hint+" · "+(large?"L1 L2 L3 N":"L N"),{multi:large});
  }
  for(const name of ["da","li","bon","bor","2ch"]){
    welrok("thermostat/welrok-"+name,name,"thermo","thermostat",2,cabLabels.thermoLabel);
  }
  for(const plus of [false,true]){
    welrok("sistema-zashchity-ot-protechek/modul-welrok-base"+(plus?"p":""),plus?"Base+ · ABV":"Base · ABV","water","module",9,cabLabels.adapter,{rtu:plus});
  }
  for(const label of ["СКПВ220В-DIN","СКПВ12В-DIN"])add("Neptun "+label,"water","module",6,"K",cabLabels.waterLabel,"Neptun",label);
  for(const [make,style,width,models] of [
    ["IEK","breaker",1,"ВА47-60|ВА47-29М|ВА47-60М"],["IEK","rcbo",2,"АВДТ32М|АВДТ34"],["IEK","rcd",2,"ВД1-63S|ВД1-63 тип A"],["IEK","contactor",2,"КМ20-20|КМ25-20|КМ40-20"],
    ["EKF","breaker",1,"ВА47-60|ВА47-100"],["EKF","rcbo",2,"АД-12|АД-32|АВДТ-63"],["EKF","rcd",2,"ВД-100|ВД-63"],["EKF","contactor",2,"КМ-25|КМ-40"],
    ["CHINT","breaker",1,"NB1-63|NBH8-40|NXB-63H"],["CHINT","rcbo",2,"NB1L-63|NXBLE-63"],["CHINT","rcd",2,"NL1-63|NXL-63"],["CHINT","contactor",2,"NCH8-25|NCH8-40"],
    ["ABB","breaker",1,"SH201L|S201M|S201L"],["ABB","rcbo",2,"DS201M|DSH941R"],["ABB","rcd",2,"FH202|F202 A"],["ABB","contactor",2,"ESB20|ESB25|ESB63"],
    ["Schneider Electric","breaker",1,"Easy9 EZ9F|Acti9 iK60N|Multi9 C60N"],["Schneider Electric","rcd",2,"Easy9 EZ9R|Acti9 iID"],["Schneider Electric","rcbo",2,"Easy9 EZ9D|Acti9 iDPN Vigi"],["Schneider Electric","contactor",2,"Acti9 iCT"],
    ["Systeme Electric","breaker",1,"City9|Basic9"],["Legrand","breaker",1,"RX³|TX³|DX³"],["Hager","breaker",1,"MCN|MBN"],["Hager","rcd",2,"CDA240D"],
    ["КЭАЗ","breaker",1,"ВА47-29|OptiDin BM63-1"],["TDM Electric","breaker",1,"ВА47-29|ВА47-63"],["TDM Electric","rcbo",2,"АВДТ32"],["DEKraft","breaker",1,"ВА-101|ВА-103"],["ЭРА","breaker",1,"ВА47-29"],
    ["Новатек-Электро","monitor",2,"РН-106|РН-113|РН-116|РН-263t"],["Меандр","monitor",2,"УЗМ-51М|УЗМ-50Ц"],["ZUBR","monitor",2,"D2-40|D2-50|D2-63|D63t"],["DigiTOP","monitor",2,"V-protector 40A|V-protector 63A"],
    ["Энергомера","meter",5,"CE101|CE102"],["Меркурий","meter",5,"201|206"],["Mean Well","psu",2,"HDR-30-12|HDR-30-24|HDR-15-24"],["Mean Well","psu",6,"HDR-150-24|NDR-120-24|NDR-240-24"],
    ["WAGO","terminal",1,"2002-1301|2002-1401|2003-7641|2002-1207 PE"],["Phoenix Contact","terminal",1,"PT 2,5|PT 2,5-PE|UT 4"],["Клемсан","terminal",1,"AVK 2.5|AVK 4"],
    ["MikroTik","router",9,"hAP ax²|hEX S"],["Keenetic","router",9,"Viva|Ultra|Extra"],["TP-Link","lan",8,"TL-SG108|TL-SG108PE"],["D-Link","lan",8,"DGS-1008A"],
    ["ОВЕН","hub",6,"ПР102|ПЛК200"],["ОВЕН","converter",2,"ПР-ИП485"],["Bolid","blank",6,"С2000-КДЛ"]
  ]){
    const base=rows.find(p=>p.code===style);
    for(const label of models.split("|"))add(make+" "+label,base?.family||"hub",style,width,base?.prefix||"U",base?.ports||(style==="hub"?modbus:label),make,label,{external:["router","lan","blank"].includes(style)});
  }
}
