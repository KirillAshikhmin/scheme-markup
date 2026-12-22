import test from "node:test";
import assert from "node:assert/strict";
import {createProject,applyCabinetDesign,idsReplace} from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";
import {viewLinkStrip} from "../src/viewLink.js";
import {cabinetNew,cabinetAdd,cabinetBuiltInBars,cabinetRead,cabinetMove,cabinetArrange,cabinetSummary,cabinetWireIssue} from "../src/cabinet.js";
import {cabinetCatalog,cabinetParse} from "../src/cabinetCatalog.js";
import {routingPathOnly} from "../src/routing/model.js";
import {cabinetPreview,cabinetGenerate,cabinetCableData,cabinetProjectLines} from "../src/cabinetWires.js";
import {strings} from "../src/strings.js";
import {cabinetEdges,cabinetPathPoints,cabBusPath,cabBusExits,cabinetLayout} from "../src/cabinetLayout.js";
const words=strings.cabinet;
test("Старое размещение без модели сохраняет координаты, архив и публичная ссылка не получают догадок",async()=>{
 const p=createProject("Test");
 const d=cabinetNew("power","Щ",2,12);
 cabinetAdd(d,"breaker");
 const r=applyCabinetDesign(p,d);
 assert.ok(r.changed);
 const a=r.project;
 delete a.equipmentBoards[0].design;
 delete a.equipmentBoardAllocations[0].device;
 const b=(await unpackProject(await packProject(a,new Map()))).project;
 assert.deepEqual(b.equipmentBoards,a.equipmentBoards);
 const draft=cabinetRead(b,r.boardId);
 assert.equal(draft.items[0].startModule,0);
 assert.equal(draft.items[0].device.code,"blank");
 assert.equal(draft.board.design,undefined);
 assert.ok(!b.equipmentBoardAllocations[0].device);
});
test("Силовая автосборка по списку, 3 фазы, отдельный PE, повторное открытие и удаление из ссылки",async()=>{
 const p=createProject("Test");
 const {draft}=cabinetPreview(p,cabinetNew("power","Щ",3,24,3),{description:words.demoPower,wires:true});
 const wires=draft.board.design.wires;
 assert.deepEqual(draft.items.filter(i=>i.device.code==="rcbo").map(i=>i.device.phase),["L1","L2","L3","L1","L2","L3"]);
 assert.ok(wires.some(w=>w.signal==="L3"));
 assert.ok(wires.filter(w=>w.signal==="PE").every(w=>!w.to||w.to===draft.items[2].unitId));
 assert.equal(cabinetWireIssue(draft,{from:draft.items[0].unitId,to:null,signal:"PE",end:"N"}),"incompatible");
 const r=applyCabinetDesign(p,draft);
 assert.ok(r.changed);
 assert.equal(p.equipmentBoards?.length||0,0);
 const b=(await unpackProject(await packProject(r.project,new Map()))).project;
 assert.deepEqual(b.equipmentBoards,r.project.equipmentBoards);
 assert.ok(!JSON.stringify(b.equipmentBoards).includes("~"));
 assert.equal(viewLinkStrip(b).equipmentBoards,undefined);
 const d=cabinetRead(b,r.boardId);
 const old=d.items[0].unitId;
 assert.ok(cabinetMove(d,d.items[0],d.rails[2],4));
 const moved=applyCabinetDesign(b,d);
 assert.equal(moved.project.equipmentBoardAllocations[0].unitId,old);
 assert.equal(moved.project.equipmentBoardAllocations[0].startModule,4);
 assert.deepEqual(moved.project.equipmentBoards,b.equipmentBoards);
});
test("Перенос ID меняет оба конца провода, линию аппарата, роль и кабель",()=>{
 const d=cabinetNew("low","X");
 const a=cabinetAdd(d,"sprut"),b=cabinetAdd(d,"WB-MCM8");
 b.device.lineId="4";b.device.extraLineIds=["4"];
 d.board.design.wires=[{from:a.unitId,to:b.unitId,signal:"A",cableId:"8",lineId:"4"}];
 const r=applyCabinetDesign(createProject("Test"),d);
 const [x,y]=r.project.equipmentBoardAllocations.map(i=>i.unitId);
 const q=idsReplace(r.project,{equipmentUnits:{[x]:"51",[y]:"52"},routingCables:{"8":"81"},routingLines:{"4":"41"}}).project;
 assert.deepEqual(q.equipmentBoards[0].design.wires[0],{from:"51",to:"52",signal:"A",cableId:"81",lineId:"41"});
 assert.equal(q.equipmentBoardAllocations[1].device.lineId,"41");
 assert.deepEqual(q.equipmentBoardAllocations[1].device.extraLineIds,["41"]);
});
test("Слаботочная магистраль проходит через модули, ручной провод сохраняется",()=>{
 const {draft}=cabinetPreview({},cabinetNew("low","X"),{description:words.demoLow,wires:true});
 const wires=draft.board.design.wires;
 assert.equal(wires.filter(w=>w.signal==="A").length,4);
 assert.equal(wires.filter(w=>w.from===draft.items[0].unitId&&w.signal==="A").length,1);
 wires[0].auto=false;
 cabinetGenerate({},draft);
 assert.equal(draft.board.design.wires.length,wires.length);
 assert.ok(draft.board.design.wires.includes(wires[0]));
 assert.ok(cabinetParse("X-unknown").unknown.length);
 assert.equal(new Set(cabinetCatalog.map(r=>r.code)).size,cabinetCatalog.length);
});
test("Резерв, запретные зоны, фиксированные аппараты и групповой перенос",()=>{
 const d=cabinetNew("power","X",2,6);
 d.rails[0].keepouts=[{unit:"mm",start:0,end:36}];
 const a=cabinetAdd(d,"rcbo",{group:"A"}),b=cabinetAdd(d,"rcbo",{group:"A"});
 assert.equal(a.startModule,2);
 assert.equal(cabinetSummary(d).free,6);
 assert.equal(cabinetMove(d,b,d.rails[0],0),false);
 assert.equal(cabinetMove(d,a,d.rails[1],3,true),false);
 assert.ok(cabinetMove(d,a,d.rails[1],0,true));
 assert.equal(b.startModule,2);
 b.device.pin=true;
 assert.ok(cabinetArrange(d));
 assert.equal(b.railId,d.rails[1].id);
 assert.equal(cabinetPreview({},d,{description:"99 WB-MCM8"}).error,words.noRoom);
 assert.equal(d.items.length,2);
});

test("Автосборка учитывает только указанные номиналы, ограничивает фазы и количество входов",()=>{
 const built=cabinetPreview({},cabinetNew("power","A",3,24,2),{description:"2 дифавтомата С16 30 мА, автомат",base:true,wires:true});
 assert.equal(built.draft.items[2].device.rating,"С16 30 мА");
 assert.equal(built.draft.items[4].device.rating,"");
 const wires=built.draft.board.design.wires;
 assert.ok(wires.some(w=>w.signal==="L2"));
 assert.ok(!wires.some(w=>w.signal==="L3"));
 assert.equal(cabinetWireIssue(built.draft,{...wires[0],signal:"L3"}),"incompatible");
 const {draft}=cabinetPreview({},cabinetNew("low","A"),{description:"2 WB-MCM8, 9 сухой контакт",base:true,wires:true});
 const inputs=draft.items.filter(i=>i.device.code==="WB-MCM8");
 assert.ok(draft.board.design.wires.some(w=>w.to===inputs[1].unitId&&w.end==="IN1"));
 assert.ok(!draft.board.design.wires.some(w=>w.end==="IN9"));
});

test("Щит не принимает чужие ветви той же группы. N и PE проходят через клеммы, фаза приходит на заданный канал",()=>{
 const draft=cabinetNew("low","A");
 cabinetAdd(draft,"ups");
 const relay=cabinetAdd(draft,"WB-MR3LV/S",{unitId:"11"});
 const terminal=cabinetAdd(draft,"terminal",{lineId:"77"});
 const cable=(id,to)=>({id,from:{nodeId:"1"},to:{nodeId:to,portId:"5"},roles:[{lineId:"77",coreMap:[{function:"L",to:{signal:"L-in"}},{function:"N"},{function:"PE"}]}]});
 const p={routingNodes:[{id:"1",label:"A",data:{equipmentUnitId:"10"}},{id:"2",data:{equipmentUnitId:"11"}},{id:"3"}],
   routingCables:[cable("1","2"),cable("2","3")],routingLines:[{id:"77",label:"QF",system:"power",source:{nodeId:"1"}}],
   equipmentFunctions:[{unitId:"11",channelKey:"K3",endpoints:[{nodeId:"2",portId:"5",signal:"L-in"}]}]};
 cabinetGenerate(p,draft);
 const links=draft.board.design.wires;
 assert.equal(links.length,3);
 assert.ok(links.every(w=>w.cableId==="1"&&w.from===null));
 assert.ok(links.some(w=>w.signal==="L1"&&w.to===relay.unitId&&w.end==="K3"));
 assert.equal(links.filter(w=>w.to===terminal.unitId).length,2);
});
function cabinetReserveFixture(){
 const route=(id,lineId,status)=>({id,status,from:{nodeId:"1"},to:{nodeId:"2"},
   roles:[{lineId,coreMap:[{function:"IN",core:"1"}]}]});
 const reservation={kind:"routeReservation",procurement:"none"};
 const p={
   routingNodes:[{id:"1",data:{equipmentUnitId:"10"}},{id:"2",label:"Точка"}],
   routingCables:[{...route("1","11","reserve"),routingReservation:reservation},
     route("2","12","connected"),route("3","12","reserve"),route("4","13","reserve")],
   routingLines:["11","12","13","14"].map(id=>({id,label:id,system:"signal",source:{nodeId:"1"}}))
 };
 const d=cabinetNew("low","A");
 d.board.enclosureUnitId="10";
 const block=cabinetAdd(d,"distributor",{unitId:"21"});
 return {p,d,block};
}
test("Пустые пути не получают аппаратов или связей, рабочие ветви и линии без трассы сохраняются",()=>{
 const {p,d}=cabinetReserveFixture();
 const {draft}=cabinetPreview(p,d,{lines:true,wires:true});
 assert.deepEqual(draft.items.slice(1).map(i=>i.device.lineId),["12","14"]);
 assert.deepEqual(draft.board.design.wires.map(w=>[w.cableId,w.signal]),[["2","IN"]]);
 const xt=cabinetAdd(d,"terminal",{lineId:"11"});
 p.routingNodes[0].data.equipmentUnitId=xt.unitId;
 [p.routingCables[0].from,p.routingCables[0].to]=[p.routingCables[0].to,p.routingCables[0].from];
 cabinetGenerate(p,d);
 assert.deepEqual(d.board.design.wires.filter(w=>w.cableId).map(w=>w.cableId),["2"]);
});
test("При ручной привязке доступен физический запас кабеля, а пустые пути не предлагаются",()=>{
 const {p}=cabinetReserveFixture();
 const ids=keep=>cabinetProjectLines(p,routingPathOnly,keep).map(l=>l.id);
 assert.deepEqual(ids(),["12","13","14"]);
 assert.deepEqual(ids(["11"]),["11","12","13","14"]);
 p.routingCables[0].status="connected";
 assert.deepEqual(ids(),["11","12","13","14"]);
 assert.deepEqual(cabinetProjectLines(p).map(l=>l.id),["11","12","14"]);
});
test("Старые автоматические PATH резерва не появляются в щите при открытии. Ручные и рабочие связи остаются",()=>{
 const {p,d,block}=cabinetReserveFixture();
 d.board.id="1";
 const path={from:block.unitId,to:null,signal:"PATH",start:words.reservePath,end:"A",cableId:"1",auto:true};
 const keep=[{...path,auto:false},{...path,cableId:"2"},{...path,signal:"A",cableId:"4",auto:false},
   {...path,signal:"GND",cableId:"2"},{...path,cableId:null,auto:false}];
 d.board.design.wires=[path,...keep,{...path,from:null,to:block.unitId,cableId:"3"}];
 p.equipmentBoards=[d.board];
 const initial=structuredClone(p);
 const draft=cabinetRead(p,"1");
 assert.deepEqual(draft.board.design.wires,keep);
 assert.deepEqual(p,initial);
});
test("Внешние кабели и ручные соединения остаются различимы, сечение берётся с нужной жилы",()=>{
 const p={routingCables:[{id:"2",profileSnapshot:{label:"Cu",data:{cores:[{label:"1",sectionMm2:1.5},{label:"2",sectionMm2:2.5}]}}}]};
 const info=cabinetCableData(p,{cableId:"2",core:"2"});
 assert.equal(info.type,"Cu");
 assert.equal(info.section,2.5);
 const d=cabinetNew("power","A");
 const a=cabinetAdd(d,"breaker"),b=cabinetAdd(d,"terminal");
 d.board.design.wires.push({from:a.unitId,to:b.unitId,start:"L",end:"L",signal:"L1"});
 assert.equal(cabinetWireIssue(d,{from:b.unitId,to:a.unitId,start:"L",end:"L",signal:"L1",cableId:null}),"duplicated");
});


test("Размер и группы из описания применяются только в предпросмотре пустого корпуса",()=>{
 const source=cabinetNew("power","A",2,12);
 const result=cabinetPreview({},source,{description:"3 фазы, 4 ряда по 24\nСвет: 2 автомата C10\nКухня: дифавтомат 3 шт.",base:true,wires:true,arrange:true});
 assert.equal(result.draft.rails.length,4);
 assert.equal(result.draft.rails[0].capacityModules,24);
 assert.equal(result.draft.board.design.phases,3);
 assert.deepEqual(result.draft.items.slice(2).map(i=>i.device.group),["Свет","Свет","Кухня","Кухня","Кухня"]);
 assert.equal(source.rails.length,2);
 assert.equal(cabinetPreview({},result.draft,{description:"2 ряда по 12"}).error,words.changeFirst);
});
test("Локальный резерв рейки не компенсируется свободными местами других рядов",()=>{
 const draft=cabinetNew("low","A",3,24);
 draft.board.reserve=[{scope:"rail",railId:draft.rails[0].id,kind:"modules",value:22}];
 cabinetAdd(draft,"WB-MCM8");
 assert.equal(cabinetSummary(draft).short,false);
 cabinetAdd(draft,"terminal");
 assert.equal(cabinetSummary(draft).short,true);
});
import {cabinetPairs,cabinetPorts,cabinetConnections} from "../src/cabinetPorts.js";
import {cabinetCombs,cabinetSetComb} from "../src/cabinetCombs.js";


test("Гребёнка сохраняет зубья, разрывается при переносе и не объединяет разные источники",async()=>{
 const {draft}=cabinetPreview({},cabinetNew("power","Test",3,16),{description:"3 автомата, 2 дифавтомата, гребёнка FORK",base:true,wires:true});
 const runs=cabinetCombs(draft).runs;
 assert.deepEqual(runs.map(r=>[r.kind,r.items.length,r.pattern,r.wires.length]),[["FORK",3,"L1",3],["FORK",2,"L1·N",4]]);
 cabinetSetComb(draft,runs[0],"PIN");
 const result=applyCabinetDesign(createProject(),draft);
 assert.ok(result.changed);
 const {project}=await unpackProject(await packProject(result.project,new Map()));
 const next=cabinetRead(project,result.boardId);
 assert.equal(cabinetCombs(next).runs[0].kind,"PIN");
 const member=next.items[3];
 assert.ok(cabinetMove(next,member,next.rails[2],0));
 assert.equal(cabinetCombs(next).invalid.length,3);
 assert.equal(cabinetCombs(next).runs.length,1);
 runs[0].wires[0].from=draft.items[0].unitId;
 assert.equal(cabinetCombs(draft).invalid.length,3);
});
test("Чередование фаз на одной гребёнке сохраняет отдельные сигналы",()=>{
 const built=cabinetPreview({},cabinetNew("power","Test",2,24,3),{description:"6 автоматов",base:true,wires:true,comb:true});
 assert.equal(cabinetCombs(built.draft).runs[0].pattern,"L1·L2·L3");
});
test("Клеммы MAP6S, MCM8 и MR3LV/S привязаны к сторонам и физическому порядку",()=>{
 const d=cabinetNew("low","A");
 const map=cabinetAdd(d,"WB-MAP6S"),relay=cabinetAdd(d,"WB-MR3LV/S"),input=cabinetAdd(d,"WB-MCM8");
 const names=(item,side)=>cabinetPorts(item).filter(p=>p.side===side).map(p=>p.name);
 assert.deepEqual(names(map,0),["PE","N","L","1−","1+","2−","2+","3−","3+"]);
 assert.deepEqual(names(map,1),["V+","GND","A","B","6+","6−","5+","5−","4+","4−"]);
 assert.deepEqual(names(input,1),["V+","GND","A","B","iGND","IN8","iGND","IN7"]);
 assert.deepEqual(names(relay,0),["K1_NO","K1_C","K2_NO","K2_C","K3_NO","K3_C"]);
 const w=d.board.design.wires;
 w.push({from:map.unitId,to:relay.unitId,signal:"A",start:"A",end:"A"},
 {from:null,to:map.unitId,signal:"CT",end:"CT1 S1"},{from:null,to:relay.unitId,signal:"L1",end:"K3 L-in"},
 {from:input.unitId,to:null,signal:"IN",start:"IN7"},{from:null,to:map.unitId,signal:"missing"});
 const {assignments:a}=cabinetConnections(d);
 assert.equal(a.get(w[0]).from.side,1);
 assert.equal(a.get(w[0]).to.side,1);
 assert.equal(a.get(w[1]).to.name,"1+");
 assert.equal(a.get(w[2]).to.name,"K3_C");
 assert.equal(a.get(w[3]).from.index,7);
 assert.equal(a.get(w[4]).to,null);
 assert.notEqual(a.get(w[0]).from.x,.5);
});
test("Назначение клеммы вручную переживает запись, неизвестный вывод не подменяется центром",async()=>{
 const d=cabinetNew("power","A");
 const unit=cabinetAdd(d,"Welrok D2W-63");
 const wire={from:null,to:unit.unitId,start:"N",end:"N",signal:"N",toPin:"↑2 3:N"};
 assert.equal(cabinetWireIssue(d,wire),"");
 assert.equal(cabinetWireIssue(d,{...wire,toPin:"↑1 1:L"}),"incompatible");
 d.board.design.wires.push(wire);
 const r=applyCabinetDesign(createProject(),d);
 const {project}=await unpackProject(await packProject(r.project,new Map()));
 const opened=cabinetRead(project,r.boardId);
 const [read]=opened.board.design.wires;
 assert.equal(cabinetConnections(opened).assignments.get(read).to.x,.75);
 opened.items[0].device.pins=["N L","L"];
 assert.equal(cabinetConnections(opened).assignments.get(read).to,null);
});
test("Шины, выносные устройства и тепловой зазор не завышают резерв DIN",()=>{
 const d=cabinetNew("power","Board",1,12,1,25);
 assert.ok(cabinetBuiltInBars(d));
 assert.ok(cabinetAdd(d,"WB-MSW4"));
 assert.ok(cabinetAdd(d,"Welrok D2W-63"));
 assert.equal(d.rails.length,3);
 d.board.design.cooling=8;
 assert.equal(cabinetSummary(d).available,2);
 assert.equal(cabinetSummary(d).rules[0].required,3);
 assert.ok(cabinetSummary(d).short);
 const r=applyCabinetDesign(createProject(),d);
 assert.ok(r.changed);
 assert.equal(cabinetSummary(cabinetRead(r.project,r.boardId)).free,10);
});
test("Щитовые модели Welrok и поиск по русскому названию без ложного номинала",()=>{
 const models=cabinetCatalog.filter(p=>p.make==="Welrok");
 assert.equal(new Set(models.map(p=>p.url)).size,models.length);
 assert.ok(!models.some(p=>/^(az|oz|PR|pt|pro|rtp)/.test(p.label)));
 assert.deepEqual(models.filter(p=>p.family==="thermo").map(p=>p.label),["da","li","bon","bor","2ch"]);
 assert.ok(models.every(p=>p.url.startsWith("https://www.welrok.com/")));
 assert.deepEqual(cabinetParse("Вэлрок D2W-63, Welrok VI-50 red").items,["Welrok D2W-63","Welrok VI-50 red"]);
 assert.equal(cabinetParse("Вэлрок D2W-63").ratings[0],"");
 for(const p of cabinetCatalog){
   const array=cabinetPorts({device:{code:p.code},spanModules:p.width});
   assert.ok(array.every(pin=>pin.x>0&&pin.x<1));
   assert.equal(new Set(array.map(pin=>pin.key)).size,array.length);
 }
});

test("Две пары Modbus группируются только по совпадающим маршрутам, концам и кабелям",()=>{
 const built=cabinetPreview({},cabinetNew("low","A"),{description:"2 WB-MCM8",base:true,busSupply:true,wires:true});
 const d=built.draft;
 const {wires}=d.board.design;
 const a=wires.find(w=>w.signal==="A"&&w.from===d.items[2].unitId);
 const bundles=cabinetPairs(d);
 assert.deepEqual(bundles.get(a).map(w=>w.signal),["A","B","DC","GND"]);
 const dc=bundles.get(a)[2];
 dc.route="left";
 assert.equal(cabinetPairs(d).get(a).length,2);
 dc.route="duct";
 dc.cableId="81";
 assert.equal(cabinetPairs(d).get(a).length,2);
 bundles.get(a)[1].cableId="82";
 assert.ok(!cabinetPairs(d).has(a));
 const split=cabinetPreview({},d,{busSupply:false,wires:true}).draft;
 assert.ok([...cabinetPairs(split).values()].every(g=>g.length===2));
 assert.equal(split.board.design.wires.filter(w=>w.signal==="DC"&&w.from===split.items[1].unitId).length,3);
});

test("Цельная фазная гребёнка через АВДТ пропускает N и сохраняет шаг до последнего автомата",async()=>{
 const d=cabinetNew("power","Test",1,12);
 const src=cabinetAdd(d,"Welrok D2W-63"),n=cabinetAdd(d,"neutral");
 const links=d.board.design.wires;
 for(const code of ["EKF ВА47-63N","EKF ВА47-63N","EKF ВА47-63N","EKF АВДТ-63N","IEK ВА47-29"]){
   const item=cabinetAdd(d,code);
   links.push({from:src.unitId,to:item.unitId,start:"L1",end:"L1",signal:"L1"});
   if(code.includes("АВДТ"))links.push({from:n.unitId,to:item.unitId,start:"N",end:"N",signal:"N"});
 }
 const original=cabinetCombs(d).runs[0];
 cabinetSetComb(d,original,"PIN");
 const mixed=cabinetCombs(d).extensions[0];
 assert.deepEqual(mixed.teeth,[0,1,2,3,5]);
 cabinetSetComb(d,mixed,"PIN");
 assert.ok(!links[4].comb);
 const result=applyCabinetDesign(createProject(),d);
 assert.ok(result.changed);
 const {project}=await unpackProject(await packProject(result.project,new Map()));
 const next=cabinetRead(project,result.boardId);
 const {runs,invalid}=cabinetCombs(next);
 assert.equal(runs.length,1);
 assert.equal(invalid.length,0);
 assert.equal(runs[0].kind,"PIN");
 assert.deepEqual(runs[0].teeth,[0,1,2,3,5]);
 const {uses,assignments}=cabinetConnections(next);
 const feeds=runs[0].wires.map(w=>assignments.get(w).from);
 assert.equal(new Set(feeds).size,1);
 assert.equal(uses.get(feeds[0]),1);
 assert.equal(assignments.get(next.board.design.wires[4]).to.name,"N");
 cabinetSetComb(d,mixed,"");
 links.pop();
 const old=cabinetCombs(d).extensions[0];
 assert.deepEqual(old.teeth,[0,1,2,3]);
 cabinetSetComb(d,old,"FORK");
 assert.equal(cabinetCombs(d).runs[0].kind,"FORK");
 for(const patch of [{from:n.unitId},{signal:"L2"},{toPin:"↑2 N"},{end:"N"}]){
   const broken=structuredClone(next);
   Object.assign(broken.board.design.wires[3],patch);
   assert.equal(cabinetCombs(broken).invalid.length,5);
 }
});

import {cabinetClamp} from "../src/cabinetWires.js";
test("Разъёмные ТТ сидят на фазе без расхода DIN и адресуют разные пары WB-MAP6S",async()=>{
 const {draft:d}=cabinetPreview({},cabinetNew("power","Test",2,18),{description:"WB-MAP6S, 5 автоматов, 6 разъёмных ТТ",base:true,wires:true});
 const ct=d.items.filter(i=>i.device.code==="splitCT");
 assert.equal(ct.length,6);
 const map=d.items.find(i=>i.device.code==="WB-MAP6S");
 const wires=d.board.design.wires;
 assert.deepEqual(wires.filter(w=>w.to===map.unitId&&w.signal!=="CT").map(w=>w.signal).sort(),["L1","N","PE"]);
 assert.equal(cabinetSummary(d).used,d.items.reduce((n,i)=>n+(i.spanModules||0),0));
 const {assignments}=cabinetConnections(d);
 for(const [index,item] of ct.entries()){
   assert.ok(item.railId==null&&item.spanModules==null);
   const primary=wires.filter(w=>w.clampId===item.unitId);
   assert.equal(primary.length,1);
   assert.equal(primary[0].signal,"L1");
   const leads=wires.filter(w=>w.from===item.unitId);
   assert.deepEqual(leads.map(w=>assignments.get(w).to.name),[index+1+"+",index+1+"−"]);
   assert.ok(leads.every(w=>assignments.get(w).to.side===(index<3?0:1)));
 }
 const result=applyCabinetDesign(createProject(),d);
 assert.ok(result.changed);
 const {project}=await unpackProject(await packProject(result.project,new Map()));
 const id=result.ids.get(ct[0].unitId);
 const shifted=idsReplace(project,{equipmentUnits:{[id]:"91"}}).project;
 const next=cabinetRead(shifted,result.boardId);
 assert.ok(next.board.design.wires.some(w=>w.clampId==="91"));
 const before=structuredClone(d);
 assert.equal(cabinetClamp(d,ct[0],wires.find(w=>w.signal==="N"),map,1),"ctConflict");
 assert.ok(cabinetClamp(d,ct[0],wires.find(w=>w.clampId===ct[0].unitId),map,2));
 assert.deepEqual(d,before);
});
test("Перемычка двух общих клемм реле сохраняет разные выводы и исключает второй подвод",async()=>{
 const d=cabinetNew("power","Щ"),relay=cabinetAdd(d,"WB-MR3LV/S").unitId;
 const a=cabinetAdd(d,"rcbo").unitId,b=cabinetAdd(d,"rcbo").unitId;
 const w={from:relay,to:relay,fromPin:"↑5 K2_C",toPin:"↑8 K3_C",signal:"L1",start:"L1",end:"L1",auto:false};
 const feed={from:a,to:relay,end:"K2 L-in",signal:"L1",lineId:"1",auto:false};
 d.board.design.wires.push(feed,{...feed,from:b,end:"K1_C"});
 for(const patch of [{toPin:w.fromPin},{fromPin:"↑1 K1_NO"},{toPin:""},{signal:"N"},{toPin:"↑2 K1_C"}])
   assert.ok(cabinetWireIssue(d,{...w,...patch}));
 assert.equal(cabinetWireIssue(d,w),"");
 d.board.design.wires.push(w);
 assert.equal(cabinetWireIssue(d,w,2),"");
 assert.equal(cabinetWireIssue(d,{...feed,from:b,end:"K3_C"}),"incompatible");
 assert.equal(cabinetWireIssue(d,{...feed,signal:"L2"},0),"incompatible");
 const load={from:relay,to:null,start:"K3",end:"X",signal:"switchedPhase",lineId:"3"};
 assert.equal(cabinetWireIssue(d,load),"incompatible");
 assert.equal(cabinetWireIssue(d,{...load,lineId:"1"}),"");
 delete feed.lineId;
 assert.ok(cabinetWireIssue(d,{...w,fromPin:w.toPin,toPin:w.fromPin}));
 const {project}=await unpackProject(await packProject(applyCabinetDesign(createProject(),d).project,new Map()));
 const restored=cabinetRead(project,project.equipmentBoards[0].id);
 cabinetGenerate(project,restored);
 const jumper=restored.board.design.wires.find(c=>c.from===c.to);
 const pins=cabinetConnections(restored).assignments.get(jumper);
 assert.equal(pins.from.key,w.fromPin);
 assert.equal(pins.to.key,w.toPin);
});
test("Перегородка — обычный аппарат без клемм. Монтажные провода сохраняют сечения при повторной сборке",()=>{
 const d=cabinetNew("power","A",2,12);
 const part=cabinetAdd(d,"divider");
 assert.deepEqual(cabinetParse("перегородка").items,["divider"]);
 assert.equal(part.spanModules,1);
 assert.deepEqual(cabinetPorts(part),[]);
 assert.ok(cabinetMove(d,part,d.rails[1],6));
 cabinetAdd(d,"busbar");cabinetAdd(d,"rcbo");
 cabinetGenerate({},d);
 const wire=d.board.design.wires.find(w=>w.from&&w.to);
 Object.assign(wire,{type:"Cu",section:"10",sectionNote:"test"});
 cabinetGenerate({},d);
 assert.deepEqual(d.board.design.wires.find(w=>w.from===wire.from&&w.to===wire.to&&w.signal===wire.signal),wire);
 assert.ok(!d.board.design.wires.some(w=>w.from===part.unitId||w.to===part.unitId));
});
test("Верхние выходы, нижний ввод и одна общая бирка у пар RS-485",()=>{
 const d=cabinetNew("low","A",2,12),part=cabinetAdd(d,"WB-MCM8").unitId;
 const {design}=d.board;
 design.inEdge="bottom";design.outEdge="top";
 const bus=["A","B"].map(signal=>({from:part,to:null,signal,start:signal,end:"X",cableId:"8",edge:"bottom"}));
 const input={from:null,to:part,start:"feed",end:"V+",signal:"DC"};
 const output={from:part,to:null,start:"IN1",end:"room",signal:"IN"};
 design.wires=[input,output,...bus];
 const ctx=cabinetLayout(d),edges=cabinetEdges(design,ctx.width);
 assert.equal(edges.get(bus[0]),edges.get(bus[1]));
 assert.equal(edges.get(bus[0]).step*2,edges.get(output).step);
 assert.equal(cabinetEdges({wires:[input,output]},500).get(output).top,false);
 const {assignments}=cabinetConnections(d);
 for(const w of [input,output]){
   const {pts}=cabinetPathPoints({...ctx,...edges.get(w),...assignments.get(w),a:ctx.slots.get(w.from),b:ctx.slots.get(w.to),w,rows:2,route:"duct",index:0});
   if(w===input)assert.equal(pts[0][1],ctx.height-34);
   else assert.equal(pts.at(-1)[1],25);
 }
 const exits=cabBusExits(new Map(bus.map(w=>[w,bus])),assignments,ctx.slots);
 const path=cabBusPath(bus,{...ctx,...edges.get(bus[0]),exits,assignments,route:"duct",index:0});
 assert.equal(path.b.y,ctx.height-32);
 assert.ok(path.b.joint[1]<path.b.y);
});

test("Латунные шины над первой DIN после повторного открытия, зажимы и резерв",async()=>{
 const p=createProject("Test"),initial=applyCabinetDesign(p,cabinetNew("power","Щ",2,24));
 const d=cabinetRead(initial.project,initial.boardId);
 const main=cabinetAdd(d,"main"),x=cabinetAdd(d,"phaseBlock");
 const a=cabinetAdd(d,"barPE24"),b=cabinetAdd(d,"barPE24"),n=cabinetAdd(d,"barN10");
 const rcbo=cabinetAdd(d,"rcbo");
 assert.equal(cabinetAdd(d,"barN6"),null);
 assert.equal(cabinetSummary(d).used,8);
 assert.equal(cabinetPorts(a,true).length,24);
 assert.equal(cabinetPorts(n,true).length,10);
 assert.ok(!cabinetMove(d,a,d.rails[1],0));
 cabinetGenerate({},d);
 const ws=d.board.design.wires;
 assert.ok(ws.some(w=>w.from===main.unitId&&w.to===n.unitId&&w.signal==="N"));
 assert.ok(ws.some(w=>w.from===x.unitId&&w.to===rcbo.unitId&&w.signal==="L1"));
 assert.ok(ws.some(w=>w.from===n.unitId&&w.to===rcbo.unitId&&w.signal==="N"));
 assert.ok(ws.some(w=>w.signal==="N"&&w.from===rcbo.unitId&&!w.to));
 const jumper={from:a.unitId,to:b.unitId,start:"PE",end:"PE",signal:"PE",fromPin:"↓1 PE",toPin:"↓1 PE"};
 ws.push(jumper);
 const {assignments,uses}=cabinetConnections(d);
 assert.ok(ws.filter(w=>w.signal==="PE"&&w!==jumper).every(w=>(assignments.get(w).from||assignments.get(w).to).index>0));
 assert.ok([...uses.values()].every(count=>count===1));
 assert.equal(cabinetWireIssue(d,{...jumper,to:null,end:"out",toPin:null}),"incompatible");
 assert.equal(cabinetWireIssue(d,{...jumper,signal:"N"}),"incompatible");
 const result=applyCabinetDesign(initial.project,d);
 assert.ok(result.changed);
 const read=cabinetRead((await unpackProject(await packProject(result.project,new Map()))).project,initial.boardId);
 assert.ok(read.rails[0].busMount);
 assert.equal(cabinetSummary(read).used,8);
 assert.ok([...cabinetConnections(read).uses.values()].every(count=>count===1));
});
test("Отдельные шины PE и N не дублируются в однофазной базе",()=>{
 const d=cabinetNew("power","A",2,24);
 const {draft}=cabinetPreview({},d,{base:true,description:"barN10, barPE24, 2 дифавтомата",wires:true});
 assert.ok(!draft.items.some(i=>i.device.code==="busbar"));
 assert.ok(draft.items.some(i=>i.device.code==="phaseBlock"));
 const {assignments}=cabinetConnections(draft);
 assert.ok([...assignments.values()].every(row=>!Object.values(row).includes(null)));
});
test("Переполнение колодки оставляет явный неподключённый вывод, не делит зажим",()=>{
 const d=cabinetNew("power","A",1,12),id=cabinetAdd(d,"barPE6").unitId;
 const wires=d.board.design.wires;
 for(let i=0;i<7;i++)wires.push({from:id,to:null,start:"PE",end:"OUT"+i,signal:"PE"});
 const {uses,assignments}=cabinetConnections(d);
 assert.equal(uses.size,6);
 assert.equal(assignments.get(wires[6]).from,null);
});
test("Проходные секции приводов, вход и выход попарно без общей нейтрали",()=>{
 const d=cabinetNew("low","A",1,24);
 const relay=cabinetAdd(d,"WB-MR3LV/S"),xt=cabinetAdd(d,"passNP",{lineId:"1"});
 const p={routingNodes:[],routingCables:[],routingLines:[{id:"1",system:"power",label:"Q"}]};
 for(let i=1;i<=3;i++){
   const nodeId=String(i);
   p.routingNodes.push({id:nodeId,label:"Реле "+i+" в щите",data:{equipmentUnitId:relay.unitId}});
   for(const to of [true,false]){
     const a={nodeId},b={nodeId:"99"};
     p.routingCables.push({id:String(p.routingCables.length+1),from:to?b:a,to:to?a:b,roles:[{lineId:"1",coreMap:["N","PE"].map(signal=>({function:signal}))}]});
   }
 }
 cabinetGenerate(p,d);
 const {assignments,uses}=cabinetConnections(d);
 assert.equal(uses.size,12);
 for(const [w,pins] of assignments){
   const side=w.from?"from":"to";
   assert.equal(w[side],xt.unitId);
   assert.equal(pins[side].name,Math.ceil(Number(w.cableId)/2)+"."+w.signal);
   assert.equal(pins[side].side,Number(!w.from));
 }
 assert.equal(cabinetWireIssue(d,{from:xt.unitId,to:null,end:"out",signal:"N",fromPin:"↑5 2.PE"}),"incompatible");
});

import {cabinetWireWidth,cabinetConnectSpd,cabinetSpdStatus} from "../src/cabinetWires.js";
test("Сечение отдельной жилы и ручная правка меняют толщину проводника",()=>{
 const p={routingCables:[{id:"2",profileSnapshot:{data:{cores:[{label:"1",sectionMm2:1.5},{label:"2",sectionMm2:10}]}}}]};
 const widths=[.2,.5,.75,1.5,2.5,4,6,10].map(cabinetWireWidth);
 assert.ok(widths.every((v,i)=>!i||widths[i-1]<v));
 const width=w=>cabinetWireWidth(cabinetCableData(p,{cableId:"2",...w}).section);
 assert.equal(width({core:"1"}),widths[3]);
 assert.equal(width({core:"2"}),widths[7]);
 assert.equal(width({core:"2",section:"2,5 мм²"}),widths[4]);
 assert.equal(width({}),cabinetWireWidth(null));
 assert.ok(cabinetWireWidth("100000")<=10);
});
test("УЗИП подключён отдельной ветвью от ввода и PE, без последовательного разрыва нагрузки",async()=>{
 for(const phases of [1,3]){
  const source=cabinetNew("power","Test",2,24,phases);
  const {draft:d}=cabinetPreview({},source,{description:"УЗИП, автомат C10",base:true,wires:true});
  const [main,bars,spd,qf]=d.items;
  assert.equal(spd.device.code,phases===3?"spd3":"spd");
  const links=d.board.design.wires.filter(w=>w.to===spd.unitId);
  assert.deepEqual(links.map(w=>w.signal),phases===1?["L1","N","PE"]:["L1","L2","L3","N","PE"]);
  const {assignments}=cabinetConnections(d);
  for(const w of links){
   assert.equal(w.from,w.signal==="PE"?bars.unitId:main.unitId);
   assert.equal(assignments.get(w).from.side,1);
   assert.equal(assignments.get(w).to.name,phases===1&&w.signal==="L1"?"L":w.signal);
  }
  assert.ok(d.board.design.wires.some(w=>w.from===bars.unitId&&w.to===qf.unitId));
  assert.ok(!d.board.design.wires.some(w=>w.from===spd.unitId));
  assert.equal(cabinetSpdStatus(d,spd),"");
  links[0].section="6";
  const before=structuredClone(d.board.design.wires);
  cabinetGenerate({},d);
  assert.deepEqual(d.board.design.wires,before);
  const saved=applyCabinetDesign(createProject(),d);
  assert.ok(saved.changed);
  const opened=cabinetRead((await unpackProject(await packProject(saved.project,new Map()))).project,saved.boardId);
  assert.equal(opened.items[2].device.spdAuto,true);
  assert.equal(cabinetSpdStatus(opened,opened.items[2]),"");
 }
});
test("Резерв УЗИП, неоднозначный ввод, отсутствующий PE и ручное питание не получают выдуманных связей",()=>{
 const d=cabinetNew("power","Test",2,24);
 const main=cabinetAdd(d,"main"),spd=cabinetAdd(d,"spd");
 const connected=()=>d.board.design.wires.filter(w=>w.to===spd.unitId);
 cabinetGenerate({},d);
 assert.equal(connected().length,0);
 assert.equal(cabinetSpdStatus(d,spd),"spdMissing");
 const bars=cabinetAdd(d,"busbar");
 delete spd.device.spdAuto;
 cabinetGenerate({},d);
 assert.equal(cabinetSpdStatus(d,spd),"spdReserve");
 assert.equal(connected().length,0);
 spd.device.spdAuto=true;
 spd.device.pins=["L N",""];
 cabinetConnectSpd(d,spd);
 assert.equal(connected().length,0);
 delete spd.device.pins;
 cabinetAdd(d,"main");
 cabinetGenerate({},d);
 assert.equal(connected().length,0);
 d.items.pop();
 const manual={from:bars.unitId,to:spd.unitId,signal:"L1",start:"L",end:"L"};
 d.board.design.wires.push(manual);
 cabinetGenerate({},d);
 assert.deepEqual(connected(),[manual]);
 assert.equal(cabinetSpdStatus(d,spd),"spdPartial");
 manual.from=main.unitId;
 cabinetConnectSpd(d,spd);
 assert.equal(connected().length,3);
 assert.equal(connected()[0],manual);
});

import {cabinetCableCaption} from "../src/cabinetWires.js";
test("Подпись на границе берёт назначение ветви, а на вводе показывает источник",()=>{
 const p={routingLines:[{id:"8",label:"QF-04 · Потребители"}],routingCables:[{id:"7",label:"К-007 · QF-04 · Духовой шкаф"},{id:"9",label:"К-009 · QF-04 · Автоматика"}]};
 const w={from:"1",to:null,lineId:"8",cableId:"7",end:"Р1"};
 assert.equal(cabinetCableCaption(p,w),"Духовой шкаф");
 assert.equal(cabinetCableCaption(p,{...w,cableId:"9",from:null,to:"1",start:"Щ1"}),"Щ1 → Автоматика");
 assert.equal(cabinetCableCaption(p,{...w,cableId:"12"}),"Потребители");
 assert.equal(cabinetCableCaption(p,{from:null,to:"1",start:"Ввод L1"}),"Ввод L1");
 assert.equal(cabinetCableCaption(p,{from:"1",to:null,end:"КУП-1",label:"Длинное примечание"}),"КУП-1");
});
test("Общий подвод к трём каналам реле даёт три перемычки, независимые NO и отдельные зажимы N и PE",()=>{
 const d=cabinetNew("low","A",2,24);
 const relay=cabinetAdd(d,"WB-MR3LV/S"),xt=cabinetAdd(d,"split3",{lineId:"1"});
 const node={id:"1",kind:"junction",label:"XT",data:{equipmentUnitId:relay.unitId},ports:["0","1","2","3"].map(id=>({id}))};
 const p={routingNodes:[node],routingCables:[],routingLines:[{id:"1",system:"power",label:"Q"}],routingTerminals:[],equipmentFunctions:[]};
 for(const signal of ["L","N","PE"]){
   p.routingTerminals.push({nodeId:"1",contacts:node.ports.map(({id})=>({portId:id,signal:signal==="L"&&id!=="0"?"Lin":signal})).reverse()});
 }
 for(const {id} of node.ports){
   const here={nodeId:"1",portId:id},there={nodeId:"9"+id};
   const input=id==="0",side=input?"to":"from";
   p.routingNodes.push({id:there.nodeId,label:"X"+id});
   if(!input)for(const [kind,signal,key] of [["input","Lin"," L-in"],["control","Lout",""]]){
     p.equipmentFunctions.push({unitId:relay.unitId,kind,channelKey:"K"+id+key,endpoints:[{...here,signal}]});
   }
   const coreMap=["L","N","PE"].map((signal,i)=>({core:String(i+1),function:!input&&!i?"switchedPhase":signal,[side]:{...here,signal:!input&&!i?"Lout":signal}}));
   p.routingCables.push({id,from:input?there:here,to:input?here:there,status:"connected",roles:[{lineId:"1",coreMap}]});
 }
 cabinetGenerate(p,d);
 const {assignments,uses}=cabinetConnections(d),wires=d.board.design.wires;
 assert.equal(wires.length,15);
 assert.ok([...uses.values()].every(count=>count===1));
 assert.equal(uses.size,18);
 assert.ok(wires.filter(w=>!w.from).every(w=>w.to===xt.unitId));
 for(const [w,pins] of assignments){
   if(!w.cableId)assert.equal(pins.to.name,"K"+w.start[0]+"_C");
   if(w.signal==="switchedPhase")assert.equal(pins.from.name,"K"+w.cableId+"_NO");
   if(w.from&&["N","PE"].includes(w.signal))assert.equal(pins.from.name,w.cableId+":"+w.signal);
 }
 p.routingTerminals.shift();
 cabinetGenerate(p,d);
 assert.ok(!d.board.design.wires.some(w=>w.to===relay.unitId),"без записанного распределения фазы перемычек нет");
});
