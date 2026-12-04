import test from "node:test";
import assert from "node:assert/strict";
import { splitCableAtJunction } from "../src/routing/junctions.js";

const data = await import("../src/routing/terminalData.js").catch(e => { if(e.code === "ERR_MODULE_NOT_FOUND" && e.url.endsWith("/terminalData.js")) return {}; throw e; });
const api = await import("../src/routing/terminals.js").catch(e => { if(e.code === "ERR_MODULE_NOT_FOUND" && e.url.endsWith("/terminals.js")) return {}; throw e; });
const call = (name, ...args) => { assert.equal(typeof api[name], "function", "нужен " + name); return api[name](...args); };
const end = (nodeId, portId, signal) => ({ nodeId, portId, signal });
const port = (id, signals = ["L", "N", "PE"]) => ({ id, label: id, kind: "power", signals: signals.map(signal => ({ signal, purpose: ({L:"phase",N:"neutral",PE:"earth"})[signal] || signal })) });
const node = (id, ports, kind = "port", xMm = 0) => ({ id, label: id, kind, schemeId: "1", position: { xMm, yMm: 0, zRef: "floor", offsetMm: 1000 }, ports });
function fixture() {
  const a = node("1", [port("1")]), box = node("2", [port("2"), port("3"), port("4")], "junction", 4000), b = node("3", [port("5")], "port", 10000);
  return { id: "1", routingVersion: 1, schemes: [{id:"1",name:"Fixture",width:1000,height:1000}], marks: [{id:"1"},{id:"2"}], counters: {},
    routingNodes: [a, box, b], routingTerminals: [], routingSegments: [], routingSettings: {}, routingProfiles: [], routingLedSections: [], routingReports: [], routingConstraints: [],
    routingLines: [{ id: "1", label: "QF1", system: "power", topology: "radial", source: {nodeId:"1",portId:"1"}, members: [{nodeId:"3",portId:"5"}], settings: {}, review: {} }],
    routingCables: [cable("1", "1", "1", "2", "2"), cable("2", "2", "3", "3", "5")] };
}
function cable(id, fromNode, fromPort, toNode, toPort, lineId = "1") {
  return { id, label: "C" + id, from: {nodeId:fromNode,portId:fromPort}, to: {nodeId:toNode,portId:toPort}, walk: [], status: "connected", allowance: {startAllowanceMm:10,endAllowanceMm:20}, review: {},
    profileSnapshot: {family:"cable",source:{document:"Fixture"},data:{cores:["1","2","3"].map(label => ({label,sectionMm2:1.5}))}},
    roles: [{lineId,coreMap: ["L","N","PE"].map((signal,i) => ({core:String(i+1),function:({L:"phase",N:"neutral",PE:"earth"})[signal],from:end(fromNode,fromPort,signal),to:end(toNode,toPort,signal)}))}] };
}
const terminal = (id = "1", signal = "L", ports = ["2","3"]) => ({ id, nodeId:"2", label:"X" + id, contacts:ports.map(portId => ({portId,signal})) });
function apply(project, result) {
  assert.deepEqual(result.problems, []); assert.ok(result.patch);
  const after = {...project};
  for(const [key, rows] of Object.entries(result.patch.put || {})) after[key] = [...(project[key] || []).filter(row => !rows.some(next => next.id === row.id)), ...rows];
  return after;
}
const codes = graph => graph.problems.map(p => p.code);

test("shape: две разные ссылки, числовые ID и непустой signal; данные не изменяются", () => {
  assert.equal(typeof data.routingTerminalRecordValid, "function");
  const input = terminal(), before = structuredClone(input);
  assert.equal(data.routingTerminalRecordValid(input), true);
  for(const bad of [{...input,contacts:[input.contacts[0]]},{...input,contacts:[input.contacts[0],input.contacts[0]]},{...input,nodeId:"-1"},{...input,contacts:[input.contacts[0],{portId:"3",signal:" "}]}]) assert.equal(data.routingTerminalRecordValid(bad), false);
  assert.deepEqual(input,before);
});

test("DSU: три контакта одной клеммы эквивалентны без ложных проводов и цикла", () => {
  const p = fixture(); p.routingTerminals=[terminal("1","L",["2","3","4"])]; const before=structuredClone(p);
  const graph=call("routingContactGraph",p), key = portId => call("routingContactKey",end("2",portId,"L"));
  assert.deepEqual(graph.problems,[]);
  assert.equal(graph.representatives.get(key("2")),graph.representatives.get(key("3")));
  assert.equal(graph.representatives.get(key("2")),graph.representatives.get(key("4")));
  assert.equal(graph.wires.length,6); assert.deepEqual(p,before);
});

test("совпадающая подпись и один корпус не соединяют независимые клеммы", () => {
  const p=fixture(); p.routingTerminals=[terminal("1","L"),{...terminal("2","N"),label:"X1"}];
  const graph=call("routingContactGraph",p), key=signal=>call("routingContactKey",end("2","2",signal));
  assert.notEqual(graph.representatives.get(key("L")),graph.representatives.get(key("N")));
  assert.deepEqual(graph.problems,[]);
});

test("чужой порт, не-junction и неизвестный signal не создают клемму", () => {
  const p=fixture(), before=structuredClone(p);
  for(const input of [{...terminal(),contacts:[{portId:"1",signal:"L"},{portId:"3",signal:"L"}]},{...terminal(),nodeId:"1"},{...terminal(),contacts:[{portId:"2",signal:"ghost"},{portId:"3",signal:"L"}]}]) {
    const result=call("routingTerminalPatch",p,input); assert.equal(result.patch,null); assert.ok(result.problems.length);
  }
  assert.deepEqual(p,before);
});

test("пересекающиеся записи клемм отклоняются, обновление собственной записи разрешено", () => {
  let p=fixture(); p=apply(p,call("routingTerminalPatch",p,terminal()));
  const bad=call("routingTerminalPatch",p,terminal("2","L",["3","4"]));
  assert.equal(bad.patch,null); assert.ok(bad.problems.some(p=>p.code==="terminalOverlap"));
  const renamed=apply(p,call("routingTerminalPatch",p,{...terminal(),label:"X-new"}));
  assert.equal(renamed.routingTerminals.length,1); assert.equal(renamed.routingTerminals[0].label,"X-new");
});

test("явное соединение L и N выявляет короткое соединение функций", () => {
  const p=fixture(); p.routingTerminals=[{...terminal(),contacts:[{portId:"2",signal:"L"},{portId:"3",signal:"N"}]}];
  assert.ok(codes(call("routingContactGraph",p)).includes("terminalFunctionConflict"));
  assert.equal(call("routingTerminalPatch",fixture(),p.routingTerminals[0]).patch,null);
});

test("две фазы QF обнаруживаются глобально до выбора линии", () => {
  const p=fixture(); p.routingNodes.push(node("4",[port("6")],"port"));
  p.routingLines.push({...p.routingLines[0],id:"2",label:"QF2",source:{nodeId:"4",portId:"6"}});
  p.routingCables.push(cable("3","4","6","2","4","2")); p.routingTerminals=[terminal("1","L",["2","3","4"])];
  const issues=call("routingTerminalProblems",p);
  assert.ok(issues.some(p=>p.code==="terminalSourceConflict" && p.refs.some(ref=>ref.collection==="routingLines"&&ref.id==="2")));
});

test("undeclared legacy signal остаётся неполным и не проводит", () => {
  const p=fixture(); p.routingNodes[0].ports[0].signals=[];
  const graph=call("routingContactGraph",p);
  assert.ok(graph.problems.some(p=>p.code==="terminalSignalMissing"&&p.severity==="incomplete"));
  assert.equal(graph.wires.filter(w=>w.cableId==="1").length,0);
});

test("reserve не проводит даже при полном coreMap", () => {
  const p=fixture();p.routingCables[0].status="reserve";
  assert.equal(call("routingContactGraph",p).wires.filter(w=>w.cableId==="1").length,0);
});

test("одна физическая жила не назначается второй роли или второму контакту", () => {
  const p=fixture(); p.routingLines.push({...p.routingLines[0],id:"2",system:"signal"});
  p.routingCables[0].roles.push({lineId:"2",coreMap:[{...structuredClone(p.routingCables[0].roles[0].coreMap[0])}]});
  const graph=call("routingContactGraph",p); assert.ok(codes(graph).includes("terminalCoreConflict"));
  const input={cableId:"1",lineId:"2",core:"1",function:"phase",from:end("1","1","L"),to:end("2","2","L")};
  const original=fixture(); original.routingLines=p.routingLines; original.routingCables[0].roles.push({lineId:"2",coreMap:[]});
  assert.equal(call("routingCableCorePatch",original,input).patch,null);
});

test("редактор дополняет ровно одну жилу и явно объявляет новые контакты", () => {
  const p=fixture(); const cable=p.routingCables[0];cable.roles[0].coreMap=[]; p.routingNodes[0].ports[0].signals=[];p.routingNodes[1].ports[0].signals=[];
  const before=structuredClone(p), input={cableId:"1",lineId:"1",core:"1",function:"phase",from:{...end("1","1","in"),purpose:"phase"},to:{...end("2","2","out"),purpose:"phase"}};
  const next=apply(p,call("routingCableCorePatch",p,input));
  assert.deepEqual(next.routingCables.find(c=>c.id==="1").roles[0].coreMap,[{core:"1",function:"phase",from:end("1","1","in"),to:end("2","2","out")}]);
  assert.deepEqual(next.routingNodes.find(n=>n.id==="1").ports[0].signals,[{signal:"in",purpose:"phase"}]);
  assert.deepEqual(next.routingCables.find(c=>c.id==="1").profileSnapshot,cable.profileSnapshot);
  assert.deepEqual(p,before);
});

test("редактор жил сохраняет независимые порты роли на общем силовом/сигнальном кабеле", () => {
  const p=fixture(); const c=p.routingCables[0];
  p.routingLines.push({...p.routingLines[0],id:"2",system:"signal"});
  p.routingNodes[0].ports.push(port("7",["DA"]));p.routingNodes[1].ports.push(port("8",["DA"]));
  c.roles[0].coreMap=c.roles[0].coreMap.slice(0,1);c.roles.push({lineId:"2",coreMap:[]});
  const next=apply(p,call("routingCableCorePatch",p,{cableId:"1",lineId:"2",core:"2",function:"da1",from:end("1","7","A"),to:end("2","8","B")}));
  const changed=next.routingCables.find(c=>c.id==="1");
  assert.deepEqual(changed.roles[0],c.roles[0]);assert.equal(changed.roles[1].coreMap[0].from.portId,"7");assert.equal(changed.roles[1].coreMap[0].to.portId,"8");assert.deepEqual(changed.from,c.from);
});

test("редактор не угадывает роль, конец кабеля или жилу вне паспорта", () => {
  const p=fixture(), input={cableId:"1",lineId:"1",core:"1",function:"phase",from:end("1","1","L"),to:end("2","2","L")}, before=structuredClone(p);
  for(const change of [{lineId:"999"},{core:"9"},{function:""},{from:end("3","5","L")},{from:end("1","999","L")}]) {
    assert.equal(call("routingCableCorePatch",p,{...input,...change}).patch,null);
  }
  assert.deepEqual(p,before);
});

test("разъединение меняет только выбранное окончание и создаёт уникальный изолированный контакт", () => {
  const p=fixture();p.routingCables[1].roles[0].coreMap.forEach(c=>c.from.portId="2");p.routingCables[1].from.portId="2";
  const before=structuredClone(p), next=apply(p,call("routingDisconnectContactPatch",p,{cableId:"2",lineId:"1",core:"2",side:"from"}));
  const changed=next.routingCables.find(c=>c.id==="2"), original=p.routingCables[1], mapping=changed.roles[0].coreMap[1];
  assert.notEqual(mapping.from.signal,"N"); assert.equal(mapping.from.portId,"2");
  assert.deepEqual({...changed,roles:original.roles},original);
  assert.deepEqual(changed.roles[0].coreMap[0],original.roles[0].coreMap[0]);assert.deepEqual(changed.roles[0].coreMap[2],original.roles[0].coreMap[2]);
  const graph=call("routingContactGraph",next), oldKey=call("routingContactKey",end("2","2","N")), newKey=call("routingContactKey",mapping.from);
  assert.notEqual(graph.representatives.get(oldKey),graph.representatives.get(newKey));
  assert.deepEqual(p,before);
  const twice=apply(next,call("routingDisconnectContactPatch",next,{cableId:"2",lineId:"1",core:"2",side:"from"}));
  assert.notEqual(twice.routingCables.find(c=>c.id==="2").roles[0].coreMap[1].from.signal,mapping.from.signal);
});

test("legacy без core разъединяется только явным индексом, неизвестный selector не мутирует", () => {
  const p=fixture();delete p.routingCables[0].roles[0].coreMap[0].core;
  const next=apply(p,call("routingDisconnectContactPatch",p,{cableId:"1",lineId:"1",coreIndex:0,side:"to"}));
  assert.equal(next.routingCables.find(c=>c.id==="1").roles[0].coreMap[0].core,undefined);
  for(const change of [{core:"not-existing"},{coreIndex:-1},{coreIndex:99},{coreIndex:0,side:"bad"}]) assert.equal(call("routingDisconnectContactPatch",p,{cableId:"1",lineId:"1",side:"to",...change}).patch,null);
});

test("реальный split затем disconnect сохраняет паспорта и оставляет две другие жилы соединёнными", () => {
  const p=fixture();p.routingNodes=[p.routingNodes[0],p.routingNodes[2]];p.routingCables=[cable("1","1","1","3","5")];
  p.routingSegments=[{id:"1",fromNodeId:"1",toNodeId:"3",locked:false}];p.routingCables[0].walk=[{segmentId:"1",reverse:false}];
  const result=splitCableAtJunction(p,{cableId:"1",occurrence:{walkIndex:0,segmentId:"1",alongMm:4000},junction:{label:"J",serviceAccess:{status:"unknown",location:"",note:""}},allowance:{incomingEndMm:20,outgoingStartMm:20}});
  assert.deepEqual(result.problems,[]);const right=result.project.routingCables.find(c=>c.id===result.cableIds[1]);
  const next=apply(result.project,call("routingDisconnectContactPatch",result.project,{cableId:right.id,lineId:"1",core:"2",side:"from"}));
  const after=next.routingCables.find(c=>c.id===right.id);
  assert.deepEqual(after.profileSnapshot,right.profileSnapshot);assert.deepEqual(after.roles[0].coreMap[0],right.roles[0].coreMap[0]);assert.deepEqual(after.roles[0].coreMap[2],right.roles[0].coreMap[2]);assert.notEqual(after.roles[0].coreMap[1].from.signal,right.roles[0].coreMap[1].from.signal);
});

test("нулевая потерянная ссылка сохраняет форму записи, но не проходит команду соединения", () => {
  const record={...terminal(),nodeId:"0"};assert.equal(data.routingTerminalRecordValid(record),true);assert.equal(call("routingTerminalPatch",fixture(),record).patch,null);
});

test("ключ конфликта адресует ID клеммы и переживает перенумерацию остальных объектов", () => {
  const p=fixture();p.routingTerminals=[{...terminal(),contacts:[{portId:"2",signal:"L"},{portId:"3",signal:"N"}]}];
  const first=call("routingTerminalProblems",p).find(p=>p.code==="terminalFunctionConflict");
  const next=structuredClone(p);const move=end=>{end.nodeId=String(Number(end.nodeId)+100);};
  next.routingNodes.forEach(n=>{n.id=String(Number(n.id)+100);});next.routingTerminals.forEach(move);next.routingLines.forEach(l=>{move(l.source);l.members.forEach(move);});next.routingCables.forEach(c=>{move(c.from);move(c.to);c.roles.forEach(r=>r.coreMap.forEach(m=>{move(m.from);move(m.to);}));});
  const second=call("routingTerminalProblems",next).find(p=>p.code==="terminalFunctionConflict");
  assert.equal(first.key,second.key);assert.equal(first.key,"routingTerminals:1:terminalFunctionConflict");
});

test("общий проводник LED не превращается в фазу AC по имени common", () => {
  const p=fixture();p.routingNodes.push(node("4",[port("6",["common"])],"powerSupply"));p.routingNodes[1].ports[2].signals=[{signal:"common",purpose:"common"}];
  p.routingLines.push({...p.routingLines[0],id:"2",system:"ledDc",source:{nodeId:"4",portId:"6"}});
  const dc=cable("3","4","6","2","4","2");dc.roles[0].coreMap=[{core:"1",function:"common",from:end("4","6","common"),to:end("2","4","common")}];p.routingCables.push(dc);
  p.routingTerminals=[{...terminal(),contacts:[{portId:"2",signal:"L"},{portId:"4",signal:"common"}]}];
  assert.ok(codes(call("routingContactGraph",p)).includes("terminalFunctionConflict"));
});

test("common классического механизма совместим с явной фазой", () => {
  const p=fixture();p.routingLines[0].topology="classic";p.routingNodes[1].ports[0].kind="twoWay";p.routingNodes[1].ports[0].signals=[{signal:"common",purpose:"common"}];p.routingCables=p.routingCables.slice(0,1);p.routingCables[0].roles[0].coreMap=p.routingCables[0].roles[0].coreMap.slice(0,1);p.routingCables[0].roles[0].coreMap[0].to.signal="common";
  assert.deepEqual(call("routingTerminalProblems",p),[]);
});

test("неактивный reserve не порождает электрические конфликты жил", () => {
  const p=fixture();p.routingCables[0].status="reserve";p.routingCables[0].roles[0].coreMap[1].core="1";p.routingCables[0].roles[0].coreMap[2].to.portId="999";
  assert.deepEqual(call("routingTerminalProblems",p),[]);
});

test("повреждённая запись клеммы и null внутри coreMap диагностируются без исключения", () => {
  for(const damage of [p=>p.routingTerminals=[null],p=>p.routingCables[0].roles[0].coreMap=[null],p=>p.routingNodes[0].ports[0].signals=[null]]) {
    const p=fixture();damage(p);const before=structuredClone(p);const graph=call("routingContactGraph",p);assert.ok(graph.problems.length);assert.deepEqual(p,before);
  }
});

test("явная клемма не замыкает два traveller классической схемы", () => {
  const p=fixture();p.routingCables=[];p.routingNodes[1].ports[0].signals=[{signal:"T1",purpose:"traveller1"},{signal:"T2",purpose:"traveller2"}];
  p.routingTerminals=[{...terminal(),contacts:[{portId:"2",signal:"T1"},{portId:"2",signal:"T2"}]}];
  assert.ok(codes(call("routingContactGraph",p)).includes("terminalFunctionConflict"));
});
