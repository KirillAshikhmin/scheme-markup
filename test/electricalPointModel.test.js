import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as electrical from "../src/routing/electricalProject.js";
import { buildCalculationInput } from "../src/routing/calculations.js";
import { electricalProjectTables } from "../src/routing/presentation.js";
import { packProject, unpackProject } from "../src/projectFile.js";

function typedFixture() {
  const added=model.addScheme(model.createProject(),{name:"Этаж",width:1000,height:600});
  let project=added.project;const ids=[];
  for(const code of ["Щ","В","Т","ПУ"]) {
    const result=model.addMark(project,{schemeId:added.scheme.id,typeId:project.markTypes.find(t=>t.code===code).id,points:[{x:.1+ids.length*.2,y:.5}]});
    project=result.project;ids.push(result.mark.id);
  }
  const endpoint=i=>({label:"Точка "+i,host:{markId:ids[i]},schemeId:added.scheme.id,position:{xMm:i*2000,yMm:1000,zRef:"floor",offsetMm:1000}});
  return {project,ids,endpoint};
}
const ownLoad=(powerW,extra={})=>({powerW,voltageV:230,inputKind:"activeInput",network:"singlePhaseAC",currentKind:"ac",cosPhi:1,simultaneity:1,status:"verified",source:"Паспорт",...extra});
function set(project,id,value) {
  const result=model.setMarkElectrical(project,id,value);assert.deepEqual(result.problems,[]);return result.project;
}
function group(project,ids) {
  const prepared=electrical.electricalGroupPatch(project,{designation:"QF1",sourceMarkId:ids[0],consumerMarkIds:[ids[1],ids[2]]});
  assert.deepEqual(prepared.problems,[]);return model.applyRoutingPatch(project,prepared.patch).project;
}

test("типизированная карточка различает происхождение данных, подбор модели и собственную мощность",()=>{
  const f=typedFixture(),before=structuredClone(f.project);
  const project=set(f.project,f.ids[1],ownLoad(2,{nature:"physical",role:"control",purpose:"Терморегулятор пола",status:"owner",modelName:"Терморегулятор",modelStatus:"proposed",sourceUrl:"https://example.org/passport",powerBasis:"passport",controlledPowerW:3500,controlledLoadState:"linked",controlledMarkIds:[f.ids[2]]}));
  const data=project.marks.find(m=>m.id===f.ids[1]).electrical;
  assert.equal(data.powerW,2);assert.equal(data.controlledPowerW,3500);assert.equal(data.status,"owner");assert.equal(data.modelStatus,"proposed");
  assert.deepEqual(f.project,before);
  for(const bad of [{sourceUrl:"javascript:alert(1)"},{currentKind:"other"},{nature:"logical"},{modelStatus:"ready"},{controlledMarkIds:[f.ids[1]]},{controlledMarkIds:["999"]}]) {
    assert.equal(model.setMarkElectrical(f.project,f.ids[1],bad).changed,false,JSON.stringify(bad));
  }
});

test("терморегулятор и пол учитываются один раз, предел управления не прибавляется",()=>{
  const f=typedFixture();
  let project=set(f.project,f.ids[1],ownLoad(2,{role:"control",controlledPowerW:3500,controlledLoadState:"linked",controlledMarkIds:[f.ids[2]]}));
  project=set(project,f.ids[2],ownLoad(1000,{role:"consumer"}));project=group(project,f.ids);
  const row=electrical.electricalGroupRows(project)[0];
  assert.equal(row.knownPowerW,1002);assert.equal(row.complete,true);
  const tables=electricalProjectTables(project);
  assert.equal(tables.find(t=>t.kind==="powerGroups").rows[0][3],1002);
});

test("неизвестная и потерянная управляемая нагрузка не становится полной группой",()=>{
  const f=typedFixture();
  let project=set(f.project,f.ids[1],ownLoad(2,{role:"control",controlledLoadState:"unknown",controlledPowerW:3500}));
  project=set(project,f.ids[2],ownLoad(1000));project=group(project,f.ids);
  assert.equal(electrical.electricalGroupRows(project)[0].complete,false);
  assert.ok(electrical.electricalProjectIssues(project).some(i=>i.code==="controlledLoadUnknown"));
  project=set(project,f.ids[1],ownLoad(2,{role:"control",controlledLoadState:"none",controlledPowerW:3500}));
  assert.equal(electrical.electricalGroupRows(project)[0].complete,true,"предел не доказывает наличие подключённой нагрузки");
});

test("проектная мощность выбирается явно, отсутствие не подменяется паспортной",()=>{
  const f=typedFixture();
  let project=set(f.project,f.ids[1],ownLoad(200,{designPowerW:120,powerBasis:"design"}));
  project=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  assert.equal(buildCalculationInput(project).input.lines[0].load.entries[0].snapshot.data.powerW,120);
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,120);
  project=set(project,f.ids[1],ownLoad(200,{powerBasis:"design"}));
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,null);
  project=set(project,f.ids[1],ownLoad(200,{designPowerW:120}));
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,null,"две величины требуют выбора");
});

test("виртуальная точка исключается из физического назначения, явное nature независимо от симуляции",()=>{
  const f=typedFixture();
  let project=model.setMarkDevice(f.project,f.ids[3],{kind:"virtualSwitch"}).project;
  assert.equal(electrical.electricalMarkIsPhysical(project,f.ids[3]),false);
  assert.ok(electrical.electricalGroupPatch(project,{designation:"QF1",sourceMarkId:f.ids[0],consumerMarkIds:[f.ids[3]]}).problems.length);
  project=set(project,f.ids[3],ownLoad(1,{nature:"physical"}));
  assert.equal(electrical.electricalMarkIsPhysical(project,f.ids[3]),true);
  project=set(project,f.ids[1],{nature:"virtual"});
  assert.equal(electrical.electricalMarkIsPhysical(project,f.ids[1]),false);
});

test("противоречащие род тока и сеть не поступают в расчёт как подтверждённая нагрузка",()=>{
  const f=typedFixture();
  let project=set(f.project,f.ids[1],ownLoad(100,{currentKind:"dc"}));
  project=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const input=buildCalculationInput(project).input.lines[0].load;
  assert.ok(input.missing.some(field=>field.includes("currentKind")));
  assert.ok(electrical.electricalProjectIssues(project).some(i=>i.code==="currentKindConflict"));
});

test("ссылки управляемой нагрузки и модели переживают перенос ID и ZIP",async()=>{
  const f=typedFixture();
  const created=model.addEquipment(f.project,{name:"Модель",vendor:"Производитель"});
  let project=set(created.project,f.ids[1],ownLoad(2,{modelEquipmentId:created.equipment.id,modelStatus:"selected",controlledLoadState:"linked",controlledMarkIds:[f.ids[2]]}));
  project=model.idsReplace(project,{marks:{[f.ids[1]]:"201",[f.ids[2]]:"202"},equipment:{[created.equipment.id]:"301"}}).project;
  const data=project.marks.find(m=>m.id==="201").electrical;
  assert.equal(data.modelEquipmentId,"301");assert.deepEqual(data.controlledMarkIds,["202"]);
  const reopened=(await unpackProject(await packProject(project,new Map()))).project;
  assert.deepEqual(reopened.marks.find(m=>m.id==="201").electrical,data);
});

test("карточка, QF, ведомость и CLI читают одну входную мощность",async()=>{
  const {objectMarks}=await import("../tools/schemeData.mjs");
  const f=typedFixture();let project=set(f.project,f.ids[1],ownLoad(200,{powerBasis:"design",designPowerW:120}));
  project=set(project,f.ids[2],ownLoad(0));project=group(project,f.ids);
  const label=model.labelOf(project,f.ids[1]);
  const table=electricalProjectTables(project).find(t=>t.kind==="consumers");
  assert.equal(table.rows.find(row=>row[0]===label)[3],120);
  assert.equal(objectMarks(project).find(row=>row.id===f.ids[1]).electrical.inputPowerW,120);
  assert.equal(electrical.electricalGroupRows(project)[0].knownPowerW,120);
  const made=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]});
  const nodes=made.project.routingNodes.map(node=>node.host?.markId===f.ids[1]?{...node,data:{loadSnapshot:{family:"load",source:{document:"Паспорт"},data:{powerW:80,inputKind:"activeInput",voltageV:230,network:"singlePhaseAC",cosPhi:1,simultaneity:1}},loadQuantity:2}}:node);
  project={...made.project,routingNodes:nodes};
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,160);
  assert.equal(electricalProjectTables(project).find(t=>t.kind==="consumers").rows.find(row=>row[0]===label)[3],160);
});

test("виртуальные точки сохраняют старую проводку с замечанием, новые подключения запрещены",async()=>{
  const {routingDeviceEndpoint}=await import("../src/routing/connections.js");
  const f=typedFixture();
  let project=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const node=project.routingNodes.find(n=>n.host?.markId===f.ids[1]);
  project=set(project,f.ids[1],{nature:"virtual",powerW:1,inputKind:"activeInput"});
  assert.equal(project.routingCables.length,1);
  assert.ok(electrical.electricalProjectIssues(project).some(issue=>issue.code==="virtualPhysicalAssignment"&&issue.refs.some(ref=>ref.collection==="marks"&&ref.id===f.ids[1])));
  assert.equal(routingDeviceEndpoint(project,f.ids[1],1000),null);
  assert.equal(model.createRoutingLine(project,{label:"Ещё",system:"signal",source:f.endpoint(0),recipients:[f.endpoint(1)]}).changed,false);
  assert.ok(electrical.electricalPortBindingPatch(project,{nodeId:node.id,portId:node.ports[0].id,binding:{moduleMarkId:f.ids[1],direction:"input",channel:"1",status:"draft"}}).problems.length);
  assert.equal(electricalProjectTables(project).find(t=>t.kind==="consumers"),undefined);
});

test("публичная проекция оставляет смысл данных без источников и внутренних ссылок",async()=>{
  const {viewLinkPack,viewLinkRead}=await import("../src/viewLink.js");
  const f=typedFixture();
  const project=set(f.project,f.ids[1],ownLoad(200,{designPowerW:120,powerBasis:"design",role:"control",modelName:"Терморегулятор",modelStatus:"proposed",controlledLoadState:"linked",controlledMarkIds:[f.ids[2]],source:"PRIVATE_SOURCE",sourceUrl:"https://example.org/PRIVATE_URL"}));
  const codec={compress:b=>b,decompress:b=>b};
  const packed=await viewLinkPack(project,{...codec,includeRouting:true});
  const opened=(await viewLinkRead(packed.text,codec)).project;
  const value=opened.marks.find(mark=>mark.id===f.ids[1]).electrical;
  assert.equal(value.powerBasis,"design");assert.equal(value.designPowerW,120);assert.equal(value.modelStatus,"proposed");
  assert.equal(value.controlledMarkIds,undefined);
  assert.equal(JSON.stringify(opened).includes("PRIVATE_"),false);
});

test("физическая ведомость не считает виртуальные кнопки, логические связи остаются",async()=>{
  const {marksTable,equipmentTable}=await import("../src/tables.js");
  const f=typedFixture();let project=model.setMarkDevice(f.project,f.ids[1],{kind:"virtualSwitch"}).project;
  const item=model.addEquipment(project,{name:"Физическая кнопка"});project=item.project;
  project=model.addPlacement(project,{equipmentId:item.equipment.id,markId:f.ids[1]}).project;
  assert.equal(marksTable(project).totalCount,3);
  assert.equal(equipmentTable(project).totalCount,0);
  assert.equal(project.placements.length,1,"старое назначение сохранено для явного исправления");
});

test("удаление управляемого потребителя или модели сохраняет решение с адресуемой диагностикой",()=>{
  const f=typedFixture();const item=model.addEquipment(f.project,{name:"Модель"});
  let project=set(item.project,f.ids[1],ownLoad(2,{role:"control",controlledLoadState:"linked",controlledMarkIds:[f.ids[2]],modelEquipmentId:item.equipment.id}));
  project=model.deleteMark(project,f.ids[2]).project;
  assert.throws(()=>model.deleteEquipment(project,item.equipment.id),error=>error.code==="equipmentInUse");
  project={...project,equipment:project.equipment.filter(row=>row.id!==item.equipment.id)}; // A missing model in an imported copy remains diagnosable.
  assert.deepEqual(project.marks.find(m=>m.id===f.ids[1]).electrical.controlledMarkIds,[f.ids[2]]);
  assert.ok(electrical.electricalProjectIssues(project).some(i=>i.code==="controlledLoadMissing"&&i.refs[0].id===f.ids[1]));
  assert.ok(electrical.electricalProjectIssues(project).some(i=>i.code==="modelMissing"&&i.refs[0].id===f.ids[1]));
});

test("слияние независимых добавлений переносит вложенные электрические ссылки",async()=>{
  const {mergeProjects}=await import("../src/merge.js");
  const f=typedFixture(),base=f.project,typeId=base.marks[2].typeId,schemeId=base.schemes[0].id;
  let ours=model.addMark(base,{schemeId,typeId,points:[{x:.7,y:.4}]}).project;
  ours=model.addEquipment(ours,{name:"Первая модель"}).project;
  const second=model.addMark(structuredClone(base),{schemeId,typeId,points:[{x:.8,y:.4}]});
  const item=model.addEquipment(second.project,{name:"Вторая модель"});
  const theirs=set(item.project,f.ids[1],ownLoad(2,{controlledLoadState:"linked",controlledMarkIds:[second.mark.id],modelEquipmentId:item.equipment.id}));
  const merged=mergeProjects(ours,theirs,base).project;
  const value=merged.marks.find(m=>m.id===f.ids[1]).electrical;
  assert.equal(merged.marks.find(m=>m.id===value.controlledMarkIds[0]).points[0].x,.8);
  assert.equal(merged.equipment.find(e=>e.id===value.modelEquipmentId).name,"Вторая модель");
});

test("проверка соединений устаревает при превращении физического профиля в виртуальный без electrical",async()=>{
  const {buildRoutingReport,routingIssueState}=await import("../src/routing/checks.js");
  const f=typedFixture();
  const project=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const report=buildRoutingReport(project,"topology");
  const changed=model.setMarkDevice(project,f.ids[1],{kind:"virtualSwitch"}).project;
  assert.equal(routingIssueState(changed,report),"stale");
});

test("электрические данные требуют новый формат; старые проекты и скрытая выдача остаются прежними",async()=>{
  const {viewLinkPack,viewLinkRead}=await import("../src/viewLink.js");
  const f=typedFixture(),legacy=model.projectFormatVersion(f.project);
  let project=set(f.project,f.ids[1],ownLoad(200,{powerBasis:"design",designPowerW:120}));
  assert.equal(model.projectFormatVersion(project),12);
  assert.equal(project.formatVersion,12);
  const reopened=(await unpackProject(await packProject(project,new Map()))).project;
  assert.equal(reopened.formatVersion,12);
  assert.deepEqual(reopened.marks,project.marks);
  const codec={compress:b=>b,decompress:b=>b};
  for(const includeRouting of [true,false]){
    const packed=await viewLinkPack(project,{...codec,includeRouting});
    const publicProject=(await viewLinkRead(packed.text,codec)).project;
    assert.equal(publicProject.formatVersion,includeRouting?12:legacy);
  }
  project=model.createRoutingLine(project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  assert.equal(project.formatVersion,12);
  project=model.applyRoutingPatch(project,{settings:{...project.routingSettings,systemDistanceMm:50}}).project;
  assert.equal(project.formatVersion,12);
  project=set(project,f.ids[1],{});
  assert.equal(model.projectFormatVersion(project),11);
  assert.equal(model.projectFormatVersion(f.project),legacy);
});

test("все представления используют один паспорт и quantity метки, в том числе с другого узла",async()=>{
  const {buildRoutingReport,routingIssueState}=await import("../src/routing/checks.js");
  const f=typedFixture();let project=set(f.project,f.ids[1],ownLoad(2));
  for(const label of ["Первая","Вторая"])project=model.createRoutingLine(project,{label,system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const nodes=project.routingNodes.filter(node=>node.host?.markId===f.ids[1]);
  const passport=powerW=>({family:"load",source:{document:"Паспорт"},data:{powerW,inputKind:"activeInput",voltageV:230,network:"singlePhaseAC",cosPhi:1,simultaneity:1}});
  project={...project,routingNodes:project.routingNodes.map(node=>node.id===nodes[1].id?{...node,data:{loadSnapshot:passport(80),loadQuantity:2}}:node)};
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,160);
  const input=buildCalculationInput(project).input.lines[0].load;
  assert.equal(input.entries[0].snapshot.data.powerW,80);assert.equal(input.entries[0].quantity,2);
  project={...project,routingNodes:project.routingNodes.map(node=>node.id===nodes[0].id?{...node,data:{loadSnapshot:passport(120),loadQuantity:1}}:node)};
  assert.equal(electrical.electricalPointRow(project,f.ids[1]).inputPowerW,null);
  assert.ok(buildCalculationInput(project).input.lines[0].load.missing.some(field=>field.includes("loadAmbiguous")));
  project={...project,routingNodes:project.routingNodes.map(node=>nodes.some(n=>n.id===node.id)?{...node,data:{loadSnapshot:passport(80),loadQuantity:1}}:node)};
  const report=buildRoutingReport(project,"topology");
  const changed={...project,routingNodes:project.routingNodes.map(node=>node.id===nodes[1].id?{...node,data:{...node.data,loadQuantity:2}}:node)};
  assert.equal(routingIssueState(changed,report),"stale");
});

test("подмена host во входе существующего узла не позволяет подключить виртуальную точку",()=>{
  const f=typedFixture();
  let project=model.createRoutingLine(f.project,{label:"Питание",system:"power",source:f.endpoint(0),recipients:[f.endpoint(1)]}).project;
  const node=project.routingNodes.find(n=>n.host?.markId===f.ids[1]);
  project=set(project,f.ids[1],{nature:"virtual"});
  const result=model.createRoutingLine(project,{label:"Обход",system:"power",source:f.endpoint(0),recipients:[{nodeId:node.id,portId:node.ports[0].id,host:{markId:f.ids[0]}}]});
  assert.equal(result.changed,false);assert.equal(result.project,project);assert.equal(project.routingCables.length,1);
});

test("публичная ведомость без кабелей сохраняет явную физическую природу точки",async()=>{
  const {viewLinkPack,viewLinkRead}=await import("../src/viewLink.js");
  const {marksTable}=await import("../src/tables.js");
  const f=typedFixture(),codec={compress:b=>b,decompress:b=>b};
  for(const [kind,nature] of [["switchRelay","virtual"],["virtualSwitch","physical"]]){
    let project=model.setMarkDevice(f.project,f.ids[1],{kind}).project;
    project=set(project,f.ids[1],{nature,source:"PRIVATE_SOURCE",powerW:123});
    const before=marksTable(project).totalCount;
    const packed=await viewLinkPack(project,{...codec,includeRouting:false});
    const publicProject=(await viewLinkRead(packed.text,codec)).project;
    assert.equal(marksTable(publicProject).totalCount,before);
    assert.deepEqual(publicProject.marks.find(m=>m.id===f.ids[1]).electrical,{nature});
    assert.equal(publicProject.formatVersion,12);
    assert.equal(JSON.stringify(publicProject).includes("PRIVATE_SOURCE"),false);
  }
});
