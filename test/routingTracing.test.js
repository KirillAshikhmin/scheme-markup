import test from "node:test";
import assert from "node:assert/strict";
const api = await import("../src/routing/tracing.js").catch(e => { if(e.code === "ERR_MODULE_NOT_FOUND" && e.url.endsWith("/tracing.js")) return {}; throw e; });
const terminals = await import("../src/routing/terminals.js").catch(e => { if(e.code === "ERR_MODULE_NOT_FOUND" && e.url.endsWith("/terminals.js")) return {}; throw e; });
function trace(p,input={}) { assert.equal(typeof api.routingTraceToSource,"function");return api.routingTraceToSource(p,{markId:"2",lineId:"1",...input}); }
const functions={L:"phase",N:"neutral",PE:"earth"};
const port=(id,requiredSignals)=>({id,label:id,kind:"power",signals:Object.entries(functions).map(([signal,purpose])=>({signal,purpose})),...(requiredSignals?{requiredSignals}: {})});
const end=(nodeId,portId,signal)=>({nodeId,portId,signal});
function cable(id,fromNode,fromPort,toNode,toPort,lineId="1") {return {id,label:id,status:"connected",from:{nodeId:fromNode,portId:fromPort},to:{nodeId:toNode,portId:toPort},walk:[{segmentId:"1",reverse:false}],allowance:{},review:{},roles:[{lineId,coreMap:Object.keys(functions).map((signal,i)=>({core:String(i+1),function:functions[signal],from:end(fromNode,fromPort,signal),to:end(toNode,toPort,signal)}))}]};}
function fixture() {return {id:"1",marks:[{id:"1"},{id:"2"}],routingNodes:[
  {id:"1",label:"Source",kind:"port",host:{markId:"1"},ports:[port("1")]},
  {id:"2",label:"J",kind:"junction",ports:[port("2"),port("3"),port("4")]},
  {id:"3",label:"Load",kind:"port",host:{markId:"2"},ports:[port("5",["L","N","PE"])]},
],routingLines:[{id:"1",label:"QF1",system:"power",topology:"radial",source:{nodeId:"1",portId:"1"},members:[{nodeId:"3",portId:"5"}],settings:{},review:{}}],
 routingCables:[cable("1","1","1","2","2"),cable("2","2","3","3","5")],routingTerminals:Object.keys(functions).map((signal,i)=>({id:String(i+1),nodeId:"2",label:"X"+i,contacts:[{portId:"2",signal},{portId:"3",signal}]}))};}
const wireIds=steps=>steps.filter(s=>s.kind==="cable").map(s=>s.cableId);

test("путь потребитель → кабель → клемма → кабель → источник, проект неизменён",()=>{
  const p=fixture(),before=structuredClone(p),result=trace(p,{signal:"L"});
  assert.equal(result.status,"complete");assert.equal(result.source.nodeId,"1");
  assert.deepEqual(wireIds(result.steps),["2","1"]);
  assert.deepEqual(result.steps.filter(s=>s.kind==="terminal").map(s=>s.terminalId),["1"]);
  assert.equal(result.conductors[0].source.signal,"L");assert.deepEqual(p,before);
});

test("без signal подтверждаются все явно обязательные жилы",()=>{
  const result=trace(fixture());assert.equal(result.status,"complete");assert.deepEqual(result.conductors.map(c=>c.signal),["L","N","PE"]);assert.ok(result.conductors.every(c=>c.status==="complete"));assert.deepEqual(new Set(result.cableIds),new Set(["1","2"]));
});

test("обрыв N при целой фазе не подтверждает питание, конкретная фаза остаётся прослеживаемой",()=>{
  const p=fixture();p.routingTerminals=p.routingTerminals.filter(t=>t.id!=="2");
  const result=trace(p);assert.equal(result.status,"partial");assert.equal(result.conductors.find(c=>c.signal==="N").status,"partial");assert.ok(result.breaks.some(b=>b.signal==="N"));assert.equal(trace(p,{signal:"L"}).status,"complete");
});

test("отсутствие или пустой requiredSignals не подменяется одной фазой",()=>{
  for(const required of [undefined,[]]) {const p=fixture();p.routingNodes[2].ports[0].requiredSignals=required;assert.equal(trace(p).status,"partial");assert.equal(trace(p,{signal:"L"}).status,"complete");}
});

test("неизвестный signal и необъявленный legacy контакт остаются partial",()=>{
  const p=fixture();assert.equal(trace(p,{signal:"ghost"}).status,"partial");p.routingNodes[1].ports[0].signals=p.routingNodes[1].ports[0].signals.filter(s=>s.signal!=="L");assert.equal(trace(p,{signal:"L"}).status,"partial");
});

test("несколько портов требуют выбора, чужой portId не принимается",()=>{
  const p=fixture();p.routingNodes[2].ports.push(port("6",["L"]));p.routingLines[0].members.push({nodeId:"3",portId:"6"});
  const result=trace(p);assert.equal(result.status,"ambiguous");assert.deepEqual(result.portChoices.map(p=>p.portId),["5","6"]);assert.equal(result.steps.length,0);
  assert.equal(trace(p,{portId:"5",signal:"L"}).status,"complete");assert.equal(trace(p,{portId:"1"}).status,"invalid");
});

test("третий контакт клеммы и ответвление не образуют ложный цикл",()=>{
  const p=fixture();p.routingTerminals[0].contacts.push({portId:"4",signal:"L"});p.routingNodes.push({id:"4",kind:"port",ports:[port("6")]});const branch=cable("3","2","4","4","6");branch.roles[0].coreMap=branch.roles[0].coreMap.slice(0,1);p.routingCables.push(branch);
  assert.equal(trace(p,{signal:"L"}).status,"complete");
});

test("два источника не прячутся отбором lineId",()=>{
  const p=fixture();p.routingNodes.push({id:"4",kind:"port",ports:[port("6")]});p.routingLines.push({...p.routingLines[0],id:"2",source:{nodeId:"4",portId:"6"}});p.routingCables.push(cable("3","4","6","2","4","2"));p.routingTerminals[0].contacts.push({portId:"4",signal:"L"});
  const result=trace(p,{signal:"L"});assert.notEqual(result.status,"complete");assert.ok(result.problems.some(p=>p.code==="terminalSourceConflict"));
});

test("reserve и совпадающая геометрия чужой роли не проводят",()=>{
  const p=fixture();p.routingCables[0].status="reserve";const other=structuredClone(p.routingCables[0]);other.id="3";other.status="connected";other.roles[0].lineId="2";p.routingCables.push(other);p.routingLines.push({...p.routingLines[0],id:"2",source:{nodeId:"1",portId:"1"}});
  assert.equal(trace(p,{signal:"L"}).status,"partial");assert.ok(!wireIds(trace(p,{signal:"L"}).steps).includes("3"));
});

test("физическое обратное направление не меняет порядок прослеживания потребитель → источник",()=>{
  const p=fixture();const c=p.routingCables[0];[c.from,c.to]=[c.to,c.from];c.roles[0].coreMap.forEach(row=>{[row.from,row.to]=[row.to,row.from];});c.walk[0].reverse=true;
  const result=trace(p,{signal:"L"});assert.equal(result.status,"complete");assert.deepEqual(wireIds(result.steps),["2","1"]);assert.equal(result.steps.filter(s=>s.kind==="cable")[1].reverse,false);
});

test("параллельный кабель и настоящий цикл не выбирают короткий путь как правильный",()=>{
  const p=fixture(),extra=structuredClone(p.routingCables[0]);extra.id="3";p.routingCables.push(extra);
  const result=trace(p,{signal:"L"});assert.equal(result.status,"ambiguous");assert.ok(result.ambiguities.length);assert.equal(result.steps.length,0);
});

test("пустой coreMap показывает только физическую последовательность с partial",()=>{
  const p=fixture();p.routingTerminals=[];p.routingCables[1].from.portId="2";p.routingCables.forEach(c=>c.roles[0].coreMap=[]);
  const result=trace(p,{signal:"L"});assert.equal(result.status,"partial");assert.equal(result.steps.length,0);assert.deepEqual(wireIds(result.physicalSteps),["2","1"]);
});

test("разъединение одного окончания N оставляет L и PE и весь исходный проект",()=>{
  const p=fixture();p.routingTerminals=[];p.routingCables[1].from.portId="2";p.routingCables[1].roles[0].coreMap.forEach(c=>c.from.portId="2");const before=structuredClone(p);
  assert.equal(trace(p).status,"complete");assert.equal(typeof terminals.routingDisconnectContactPatch,"function");
  const result=terminals.routingDisconnectContactPatch(p,{cableId:"2",lineId:"1",core:"2",side:"from"});assert.deepEqual(result.problems,[]);
  const after={...p};for(const [key,rows] of Object.entries(result.patch.put)) after[key]=p[key].map(row=>rows.find(n=>n.id===row.id)||row);
  assert.equal(trace(after).status,"partial");assert.equal(trace(after,{signal:"L"}).status,"complete");assert.equal(trace(after,{signal:"PE"}).status,"complete");assert.deepEqual(p,before);
});

test("classic без состояний не соединяет traveller и не обещает безусловное питание",()=>{
  const p=fixture();p.routingLines[0].topology="classic";p.routingNodes[1].ports[0].kind="twoWay";p.routingNodes[1].ports[0].signals=[{signal:"common"},{signal:"traveller1"},{signal:"traveller2"}];p.routingTerminals=[];
  p.routingCables[0].roles[0].coreMap=[{core:"1",function:"phase",from:end("1","1","L"),to:end("2","2","common")}];
  p.routingCables[1].from.portId="2";p.routingCables[1].roles[0].coreMap=[{core:"1",function:"phase",from:end("2","2","traveller1"),to:end("3","5","L")}];
  const result=trace(p,{signal:"L"});assert.equal(result.status,"partial");assert.equal(result.conditional,true);assert.ok(!wireIds(result.steps).includes("1"));assert.ok(result.problems.some(p=>p.code==="traceConditional"));
});

test("legacy без имени физической жилы не получает полную проверку назначения",()=>{
  const p=fixture();delete p.routingCables[0].roles[0].coreMap[0].core;
  const result=trace(p,{signal:"L"});assert.equal(result.status,"partial");assert.deepEqual(wireIds(result.steps),["2","1"]);
});
