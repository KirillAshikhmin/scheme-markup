import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import { buildCalculationInput } from "../src/routing/calculations.js";
import { packProject, unpackProject } from "../src/projectFile.js";
const electrical = await import("../src/routing/electricalProject.js").catch(e => {
  if(e.code === "ERR_MODULE_NOT_FOUND" && e.url.endsWith("/routing/electricalProject.js")) return {};
  throw e;
});
function fixture() {
  const made=model.addScheme(model.createProject({name:"Электропроект"}),{name:"Этаж",width:1000,height:500});
  let project=made.project;const ids=[];
  for(const code of ["Щ","Т","Т","ПУ"]) {
    const added=model.addMark(project,{schemeId:made.scheme.id,typeId:project.markTypes.find(t=>t.code===code).id,points:[{x:0.1+ids.length*0.2,y:0.4}]});
    project=added.project;ids.push(added.mark.id);
  }
  const endpoint=i=>({label:"Точка "+i,schemeId:made.scheme.id,host:{markId:ids[i]},position:{xMm:i*2000,yMm:1000,zRef:"floor",offsetMm:1000}});
  return {project,ids,endpoint};
}
const load=(powerW,extra={})=>({powerW,voltageV:230,inputKind:"activeInput",network:"singlePhaseAC",cosPhi:1,simultaneity:1,status:"verified",source:"Паспорт производителя",connection:"L, N, PE",ip:"IP44",protocols:["dali","modbusRtu"],...extra});
test("Электрическая карточка хранит ноль, очищается явно и не меняет старую метку",()=>{
  assert.equal(typeof model.setMarkElectrical,"function");
  const {project,ids}=fixture(),before=structuredClone(project);
  const made=model.setMarkElectrical(project,ids[1],load(0));
  assert.deepEqual(made.problems,[]);assert.equal(made.changed,true);
  assert.equal(made.project.marks.find(m=>m.id===ids[1]).electrical.powerW,0);
  assert.deepEqual(project,before);
  const cleared=model.setMarkElectrical(made.project,ids[1],{});
  assert.equal(Object.hasOwn(cleared.project.marks.find(m=>m.id===ids[1]),"electrical"),false);
  for(const bad of [{powerW:-1},{voltageV:0},{cosPhi:1.2},{ip:"защищённый"},{protocols:["unknown-protocol"]},{status:"ready"},{status:"verified",powerW:20}]) {
    const result=model.setMarkElectrical(project,ids[1],bad);
    assert.equal(result.changed,false,JSON.stringify(bad));assert.equal(result.project,project);
  }
});
test("QF можно завести до трассировки; частичная нагрузка не становится полной",()=>{
  assert.equal(typeof electrical.electricalGroupPatch,"function");
  let {project,ids}=fixture();
  project=model.setMarkElectrical(project,ids[1],load(120)).project;
  const prepared=electrical.electricalGroupPatch(project,{designation:"QF1",sourceMarkId:ids[0],consumerMarkIds:[ids[1],ids[2]]});
  assert.deepEqual(prepared.problems,[]);
  project=model.applyRoutingPatch(project,prepared.patch).project;
  assert.equal(project.routingCables?.length||0,0);
  const row=electrical.electricalGroupRows(project)[0];
  assert.equal(row.knownPowerW,120);assert.equal(row.unknownCount,1);assert.equal(row.consumerCount,2);
  assert.equal(row.complete,false);
  const duplicate=electrical.electricalGroupPatch(project,{designation:"QF1",sourceMarkId:ids[0],consumerMarkIds:[ids[2]]});
  assert.ok(duplicate.problems.length);
  const removed=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{lineId:project.routingLines[0].id,remove:true}).patch).project;
  assert.equal(removed.routingLines.length,1);assert.equal(removed.routingLines[0].settings.powerGroup,undefined);
});
test("Расчёт берёт явную нагрузку метки, назначенный паспорт приоритетнее, правка меняет stamp",()=>{
  assert.equal(typeof model.setMarkElectrical,"function");
  const f=fixture();
  let project=model.setMarkElectrical(f.project,f.ids[1],load(120)).project;
  project=model.createRoutingLine(project,{label:"Свет",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const first=buildCalculationInput(project);
  assert.equal(first.input.lines[0].load.entries[0].snapshot.data.powerW,120);
  assert.equal(first.input.lines[0].load.entries[0].snapshot.source.document,"Паспорт производителя");
  const changed=model.setMarkElectrical(project,f.ids[1],load(150)).project;
  assert.notEqual(buildCalculationInput(changed).stamp,first.stamp);
  const node=changed.routingNodes[1];
  const applied=model.applyRoutingPatch(changed,{put:{routingNodes:[{...node,data:{loadSnapshot:{family:"load",data:{powerW:80},source:{document:"Назначенный паспорт"}}}}]}}).project;
  assert.equal(buildCalculationInput(applied).input.lines[0].load.entries[0].snapshot.data.powerW,80);
});
test("QF связность требует физического пути; резерв и совпавшая геометрия его не доказывают",()=>{
  assert.equal(typeof electrical.electricalProjectIssues,"function");
  const f=fixture();
  let project=model.createRoutingLine(f.project,{label:"Линия",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  project=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{lineId:"1",designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1],f.ids[2]]}).patch).project;
  const issues=electrical.electricalProjectIssues(project);
  assert.ok(issues.some(i=>i.code==="consumerPortMissing"&&i.refs.some(r=>r.collection==="marks"&&r.id===f.ids[2])),"потребитель без порта — незавершённость, а не разрыв");
  assert.equal(issues.some(i=>i.code==="groupDisconnected"&&i.refs.some(r=>r.collection==="marks"&&r.id===f.ids[1])),false);
  const reserved=model.applyRoutingPatch(project,{put:{routingCables:[{...project.routingCables[0],status:"reserve"}]}}).project;
  assert.ok(electrical.electricalProjectIssues(reserved).some(i=>i.code==="groupDisconnected"&&i.refs.some(r=>r.id===f.ids[1]&&r.collection==="marks")));
});
test("Привязки QF и I/O переписываются и переживают ZIP; чужой модуль отвергается",async()=>{
  assert.equal(typeof electrical.electricalPortBindingPatch,"function");
  const f=fixture();
  let project=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  project=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{lineId:"1",designation:"QF2",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  const binding={moduleMarkId:f.ids[3],direction:"output",channel:"2",terminal:"OUT2",source:"Схема модуля",status:"verified"};
  const patch=electrical.electricalPortBindingPatch(project,{nodeId:"1",portId:"1",binding});
  assert.deepEqual(patch.problems,[]);project=model.applyRoutingPatch(project,patch.patch).project;
  assert.ok(electrical.electricalPortBindingPatch(project,{nodeId:"1",portId:"1",binding:{...binding,moduleMarkId:"999"}}).problems.length);
  const moved=model.idsReplace(project,{marks:{[f.ids[0]]:"101",[f.ids[1]]:"102",[f.ids[3]]:"104"}}).project;
  assert.equal(moved.routingLines[0].settings.powerGroup.sourceMarkId,"101");
  assert.deepEqual(moved.routingLines[0].settings.powerGroup.consumerMarkIds,["102"]);
  assert.equal(moved.routingNodes[0].ports[0].ioBinding.moduleMarkId,"104");
  const reopened=(await unpackProject(await packProject(moved,new Map()))).project;
  assert.deepEqual(reopened.routingLines[0].settings.powerGroup,moved.routingLines[0].settings.powerGroup);
  assert.deepEqual(reopened.routingNodes[0].ports[0].ioBinding,moved.routingNodes[0].ports[0].ioBinding);
});
test("Два разных порта на одном выходе модуля требуют проверки, общий порт не конфликт",()=>{
  assert.equal(typeof electrical.electricalPortBindingPatch,"function");
  const f=fixture();let project=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const binding={moduleMarkId:f.ids[3],direction:"output",channel:"2",status:"draft"};
  for(const node of project.routingNodes) project=model.applyRoutingPatch(project,electrical.electricalPortBindingPatch(project,{nodeId:node.id,portId:node.ports[0].id,binding}).patch).project;
  assert.equal(electrical.electricalProjectIssues(project).filter(i=>i.code==="ioConflict").length,1);
});

test("Прокладка QF создаёт кабели в своей линии; ветвь сохраняет источник и добавляет потребителя",()=>{
  const f=fixture();
  let project=model.applyRoutingPatch(f.project,electrical.electricalGroupPatch(f.project,{designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  const made=model.createRoutingLine(project,{existingLineId:"1",label:"QF1.1",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]});
  assert.deepEqual(made.problems,[]);project=made.project;
  assert.equal(project.routingLines.length,1);
  assert.equal(project.routingCables[0].roles[0].lineId,"1");
  const source=structuredClone(project.routingLines[0].source);
  const branch=model.createRoutingLine(project,{existingLineId:"1",label:"QF1.2",system:"power",source:project.routingLines[0].members[0],recipients:[f.endpoint(2)]});
  assert.deepEqual(branch.problems,[]);
  assert.deepEqual(branch.project.routingLines[0].source,source);
  assert.equal(branch.project.routingLines.length,1);
  assert.deepEqual(branch.project.routingLines[0].settings.powerGroup.consumerMarkIds,[f.ids[1],f.ids[2]]);
  const unrelated=model.createRoutingLine(project,{existingLineId:"1",label:"Ошибка",system:"power",source:f.endpoint(3),recipients:[f.endpoint(2)]});
  assert.equal(unrelated.changed,false);
});
test("Фактический доступ узла согласован с LED, неизвестность не становится подтверждением",()=>{
  assert.equal(typeof electrical.electricalNodeAccessPatch,"function");
  const f=fixture();
  const node={label:"БП",kind:"powerSupply",schemeId:f.project.schemes[0].id,position:f.endpoint(0).position,ports:[],data:{ledConditions:{accessible:true,ambientC:25}}};
  let project=model.applyRoutingPatch(f.project,{put:{routingNodes:[node]}}).project;
  assert.equal(electrical.electricalAccessOf(project.routingNodes[0]).status,"accessible");
  project=model.applyRoutingPatch(project,electrical.electricalNodeAccessPatch(project,{nodeId:"1",access:{status:"restricted",location:"Люк",note:"Через мебель"}}).patch).project;
  assert.equal(project.routingNodes[0].data.ledConditions.accessible,undefined);
  assert.equal(project.routingNodes[0].data.ledConditions.ambientC,25);
  assert.equal(electrical.electricalAccessOf(project.routingNodes[0]).status,"restricted");
});

test("Ведомости QF, потребителей и узлов входят в тот же неизменяемый комплект PDF/CSV",async()=>{
  const {buildRoutingOutputSnapshot}=await import("../src/routing/presentation.js");
  const f=fixture();let project=model.setMarkElectrical(f.project,f.ids[1],load(120)).project;
  project=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  project=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{lineId:"1",designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  const snapshot=buildRoutingOutputSnapshot(project);
  const groups=snapshot.tables.find(t=>t.kind==="powerGroups");
  assert.ok(groups,"в комплекте отсутствует ведомость QF");
  assert.equal(groups.rows[0][3],120);
  assert.deepEqual(snapshot.sheets.find(s=>s.kind==="powerGroups").rows,groups.rows);
  assert.equal(snapshot.tables.find(t=>t.kind==="consumers").rows[0][2],230);
});
test("Карточка не раскрывает источник в публичной выдаче и отключается вместе с Кабелями",async()=>{
  const {viewLinkPack,viewLinkRead}=await import("../src/viewLink.js");
  const f=fixture();let project=model.setMarkElectrical(f.project,f.ids[1],load(120,{source:"PRIVATE_ELECTRICAL_SOURCE"})).project;
  project=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  const codec={compress:b=>b,decompress:b=>b};
  for(const includeRouting of [false,true]) {
    const packed=await viewLinkPack(project,{...codec,includeRouting});
    const opened=(await viewLinkRead(packed.text,codec)).project;
    assert.equal(JSON.stringify(opened).includes("PRIVATE_ELECTRICAL_SOURCE"),false);
    const card=opened.marks.find(m=>m.id===f.ids[1]).electrical;
    if(includeRouting)assert.equal(card.powerW,120);else assert.equal(card,undefined);
  }
});
test("Изменение нагрузки делает проверку назначений устаревшей",async()=>{
  const {buildRoutingReport,routingIssueState}=await import("../src/routing/checks.js");
  const f=fixture();let project=model.setMarkElectrical(f.project,f.ids[1],load(120)).project;
  project=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  project=model.applyRoutingPatch(project,electrical.electricalGroupPatch(project,{lineId:"1",designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  const report=buildRoutingReport(project,"topology");
  const changed=model.setMarkElectrical(project,f.ids[1],load(240)).project;
  assert.equal(routingIssueState(changed,report),"stale");
});

test("Новые кабели QF имеют разные обозначения, прежние не перенумеровываются",()=>{
  const f=fixture();
  const group=model.applyRoutingPatch(f.project,electrical.electricalGroupPatch(f.project,{designation:"QF7",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1],f.ids[2]]}).patch).project;
  const result=model.createRoutingLine(group,{existingLineId:group.routingLines[0].id,label:"QF7",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1),f.endpoint(2)]});
  assert.deepEqual(result.project.routingCables.map(c=>c.label),["QF7.1","QF7.2"]);
  const added=model.createRoutingLine(result.project,{existingLineId:group.routingLines[0].id,label:"QF7",system:"power",source:result.project.routingLines[0].source,recipients:[f.endpoint(3)]});
  assert.deepEqual(added.project.routingCables.map(c=>c.label),["QF7.1","QF7.2","QF7.3"]);
});
test("Редактор условий LED обновляет тот же фактический доступ узла",async()=>{
  const {routingLedCalculationPatch}=await import("../src/routing/model.js");
  let {project,endpoint}=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{label:"БП",kind:"powerSupply",schemeId:project.schemes[0].id,position:endpoint(0).position,ports:[],data:{serviceAccess:{status:"accessible",location:"Люк",note:""},ledConditions:{accessible:true}}}],routingLedSections:[{markId:"0",start:{alongMm:0},end:{alongMm:1000},feedNodeIds:[],profileSnapshot:{},channelMap:[]} ]}}).project;
  const prepared=routingLedCalculationPatch(project,{sectionId:project.routingLedSections[0].id,data:{},nodeConditions:[{nodeId:project.routingNodes[0].id,data:{accessible:false}}]});
  assert.deepEqual(prepared.problems,[]);
  const next=model.applyRoutingPatch(project,prepared.patch).project;
  assert.equal(electrical.electricalAccessOf(next.routingNodes[0]).status,"inaccessible");
  assert.equal(electrical.electricalAccessOf(next.routingNodes[0]).location,"Люк");
});

test("Неверная форма новых монтажных данных отвергается атомарно, повреждённый импорт диагностируется",()=>{
  const f=fixture();const routed=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  for(const item of [
    {put:{routingLines:[{...routed.routingLines[0],settings:{powerGroup:{designation:7,sourceMarkId:f.ids[0],consumerMarkIds:{}}}}]}},
    {put:{routingNodes:[{...routed.routingNodes[0],ports:[{...routed.routingNodes[0].ports[0],ioBinding:{moduleMarkId:f.ids[3],direction:"whatever",channel:"2",status:"draft"}}]}]}},
    {put:{routingNodes:[{...routed.routingNodes[0],data:{serviceAccess:{status:"sure"}}}]}}
  ])assert.equal(model.applyRoutingPatch(routed,item).changed,false);
  const imported={...routed,routingLines:[{...routed.routingLines[0],settings:{powerGroup:{designation:7,sourceMarkId:f.ids[0],consumerMarkIds:{}}}}]};
  assert.ok(electrical.electricalProjectIssues(imported).some(i=>i.code==="invalidGroup"));
});


test("трёхфазная карточка передаёт явное подтверждение симметрии без догадки",()=>{
  const f=fixture();
  const wired=model.createRoutingLine(f.project,{label:"Трёхфазная",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  for(const balanced of [undefined,false,true]) {
    const result=model.setMarkElectrical(wired,f.ids[1],load(3000,{network:"balancedThreePhaseAC",voltageV:400,balanced}));
    assert.deepEqual(result.problems,[]);
    const data=buildCalculationInput(result.project).input.lines[0].load.entries[0].snapshot.data;
    assert.equal(data.balanced,balanced);
  }
  assert.equal(model.setMarkElectrical(wired,f.ids[1],load(3000,{balanced:"true"})).changed,false);
});


test("пять ведомостей электропроекта проходят настоящий путь отрисовки монтажного PDF",async()=>{
  const {buildRoutingOutputSnapshot}=await import('../src/routing/presentation.js');
  const {exportRoutingPdf}=await import('../src/exporter.js');
  const f=fixture();
  let p=model.createRoutingLine(f.project,{label:'QF1',system:'power',source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  p=model.applyRoutingPatch(p,electrical.electricalGroupPatch(p,{lineId:'1',designation:'QF1',sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[1]]}).patch).project;
  p=model.setMarkElectrical(p,f.ids[1],load(120)).project;
  p=model.applyRoutingPatch(p,electrical.electricalPortBindingPatch(p,{nodeId:'1',portId:'1',binding:{moduleMarkId:f.ids[3],direction:'output',channel:'2',terminal:'OUT2',source:'Паспорт',status:'verified'}}).patch).project;
  p=model.applyRoutingPatch(p,{put:{routingNodes:[{label:'РК1',kind:'junction',schemeId:p.schemes[0].id,position:{xMm:1000,yMm:1000,zRef:'floor',offsetMm:2400},ports:[],data:{serviceAccess:{status:'accessible',location:'Люк'}}}]}}).project;
  const kinds=['powerGroups','consumers','junctions','ioBindings','electricalChecks'];
  const sheets=buildRoutingOutputSnapshot(p).sheets.filter(sheet=>kinds.includes(sheet.kind));
  assert.deepEqual([...new Set(sheets.map(sheet=>sheet.kind))].sort(),kinds.slice().sort());
  const painted=[],oldDocument=globalThis.document;
  globalThis.document={createElement(tag){assert.equal(tag,'canvas');const canvas={width:0,height:0};const context={fillRect(){},save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},strokeRect(){},measureText:value=>({width:String(value).length*9}),fillText:value=>painted.push(String(value)),getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4)})};canvas.getContext=()=>context;return canvas;}};
  try {
    const pdf=await exportRoutingPdf(p,sheets);
    assert.equal(pdf.type,'application/pdf');
    assert.equal(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0,8)),'%PDF-1.4');
    for(const value of ['QF1','РК1','OUT2','120'])assert.ok(painted.includes(value),value);
  }finally{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;}
});

test("вторичный потребитель за устройством узнаётся по фактической линии и не получает второй кабель от щита", () => {
  const f = fixture();
  let project = model.createRoutingLine(f.project, { label: "QF", system: "power", source: f.endpoint(0), recipients: [f.endpoint(1)] }).project;
  project = model.applyRoutingPatch(project, electrical.electricalGroupPatch(project, { lineId: "1", designation: "QF1", sourceMarkId: f.ids[0], consumerMarkIds: [f.ids[1], f.ids[3]] }).patch).project;
  const before = electrical.electricalProjectIssues(project);
  assert.ok(before.some(issue => issue.code === "consumerPortMissing" && issue.refs.some(ref => ref.collection === "marks" && ref.id === f.ids[3])),
    "без линии от устройства прямого порта нет");
  project = model.createRoutingLine(project, { label: "ТП ТМ → ТП", system: "power", source: f.endpoint(1), recipients: [f.endpoint(3)] }).project;
  const issues = electrical.electricalProjectIssues(project);
  assert.ok(issues.some(issue => issue.code === "consumerThroughDevice" && issue.refs.some(ref => ref.collection === "marks" && ref.id === f.ids[3])),
    "фактическая линия «устройство → потребитель» делает потребителя вторичным");
  assert.equal(issues.some(issue => issue.code === "consumerPortMissing" && issue.refs.some(ref => ref.collection === "marks" && ref.id === f.ids[3])), false);
  const row = electrical.electricalGroupRows(project)[0];
  assert.equal(row.consumerCount, 2, "потребитель не задвоен");
  const secondary = row.consumers.find(consumer => consumer.markId === f.ids[3]);
  assert.equal(secondary.supply?.fromMarkId, f.ids[1], "питание названо через устройство");
  assert.equal(row.consumers.filter(consumer => consumer.markId === f.ids[3]).length, 1, "нагрузка учитывается один раз");
});

function secondaryFixture(system) {
  const { project: seed, ids, endpoint } = fixture();
  let project = model.createRoutingLine(seed, { label: "QF", system: "power", source: endpoint(0), recipients: [endpoint(1)] }).project;
  project = model.applyRoutingPatch(project, electrical.electricalGroupPatch(project, {
    lineId: "1", designation: "QF1", sourceMarkId: ids[0], consumerMarkIds: [ids[1], ids[3]]
  }).patch).project;
  project = model.createRoutingLine(project, { label: "Выход", system, source: endpoint(1), recipients: [endpoint(3)] }).project;
  const device = project.marks.find(mark => mark.id === ids[1]);
  device.electrical = { controlledMarkIds: [ids[3]] };
  project.equipmentUnits = [{ id: "1", kind: "device", location: { markId: device.id } }];
  for (const [i, line] of project.routingLines.entries()) {
    const dc = line.system === "ledDc";
    const requiredSignals = dc ? ["+24V", "WW-", "CW-"] : ["L", "N", "PE"];
    const signals = requiredSignals.map(signal => ({ signal }));
    for (const end of [line.source, line.members[0]]) {
      const node = project.routingNodes.find(n => n.id === end.nodeId);
      if (node.host.markId === device.id) node.data = { equipmentUnitId: "1" };
      node.ports = [{ id: end.portId, kind: dc ? (end === line.source ? "dcOutput" : "dcInput") : "power", signals, requiredSignals }];
    }
    const cable = project.routingCables[i];
    cable.status = "connected";
    cable.roles = [{ lineId: line.id, coreMap: requiredSignals.map((signal, j) => ({
      core: String(j + 1), function: signal, from: { ...line.source, signal }, to: { ...line.members[0], signal }
    })) }];
    if (dc) project.equipmentFunctions = [{ id: "1", kind: "output", unitId: "1", markIds: [ids[3]],
      endpoints: requiredSignals.map(signal => ({ ...line.source, signal })) }];
  }
  return project;
}

for (const system of ["ledDc", "power"]) test("Проверка вторичной цепи по всем жилам до и после устройства " + system, () => {
  const open = project => electrical.electricalProjectIssues(project).some(issue => issue.code === "consumerThroughDevice");
  const project = secondaryFixture(system);
  assert.equal(open(project), false);
  assert.ok(electrical.electricalProjectIssues(project).some(issue => issue.code === "consumerUnverified"));
  for (const i of [0, 1]) {
    const broken = structuredClone(project);
    broken.routingCables[i].roles[0].coreMap.pop();
    assert.equal(open(broken), true);
  }
  const changed = structuredClone(project);
  const output = changed.routingLines[1].source;
  changed.routingNodes.find(node => node.id === output.nodeId).data.equipmentUnitId = "2";
  assert.equal(open(changed), true);
  const draft = structuredClone(project);
  draft.routingCables[1].status = "draft";
  assert.equal(open(draft), true);
});
