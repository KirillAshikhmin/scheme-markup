import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as routing from "../src/routing/model.js";
import { buildCalculationInput } from "../src/routing/calculations.js";
function fixture(){
 const made=model.addScheme(model.createProject({name:"Паспорта"}),{name:"Этаж",width:1000,height:500});
 const ep=x=>({schemeId:made.scheme.id,label:"Точка",position:{xMm:x,yMm:0,zRef:"floor",offsetMm:1000}});
 return model.createRoutingLine(made.project,{label:"Цепь",system:"power",source:ep(0),recipients:[ep(1000)]}).project;
}
function commit(project,prepared){assert.deepEqual(prepared.problems,[]);const applied=model.applyRoutingPatch(project,prepared.patch);assert.deepEqual(applied.problems,[]);assert.equal(applied.changed,true);return applied.project;}
const source={document:"Синтетический паспорт",revision:"A",page:"1",url:""};
test("T08: собственные редакции паспортов и назначения неизменяемы до явного переназначения",()=>{
 assert.equal(typeof routing.routingProfilePatch,"function","нужна команда собственного паспорта");
 assert.equal(typeof routing.routingProfileAssignmentPatch,"function");
 let p=fixture(),initial=p,original=structuredClone(p);
 p=commit(p,routing.routingProfilePatch(p,{label:"Кабель",family:"cable",source,data:{execution:"X",material:"Cu",cores:[{label:"1",sectionMm2:1.5}]}}));
 assert.deepEqual(initial,original);assert.equal(p.routingProfiles[0].revision,1);
 p=commit(p,routing.routingProfileAssignmentPatch(p,{profileId:"1",target:{collection:"routingCables",id:"1"}}));
 const assigned=structuredClone(p.routingCables[0].profileSnapshot),before=p;
 p=commit(p,routing.routingProfilePatch(p,{...p.routingProfiles[0],data:{...p.routingProfiles[0].data,cores:[{label:"1",sectionMm2:2.5}]}}));
 assert.equal(p.routingProfiles[0].revision,2);assert.deepEqual(p.routingCables[0].profileSnapshot,assigned);assert.deepEqual(before.routingProfiles[0].data.cores,[{label:"1",sectionMm2:1.5}]);
 p=commit(p,routing.routingProfileAssignmentPatch(p,{profileId:"1",target:{collection:"routingCables",id:"1"}}));
 assert.equal(p.routingCables[0].profileSnapshot.revision,2);assert.equal(p.routingCables[0].profileSnapshot.data.cores[0].sectionMm2,2.5);
 assert.equal(routing.routingProfileAssignmentPatch(p,{profileId:"1",target:{collection:"routingLines",id:"1"}}).problems.length,1);
 assert.equal(routing.routingProfilePatch(p,{label:"Неверный",family:"load",source,data:{cosPhi:1.2}}).problems.length,1);
});

test("T08: ручная нагрузка заменяет оборудование, резерв и имитация не создают расчётную нагрузку",()=>{
 let p=fixture();
 p=commit(p,routing.routingProfilePatch(p,{label:"Нагрузка",family:"load",source,data:{inputKind:"activeInput",network:"singlePhaseAC",powerW:2300,voltageV:230,cosPhi:1}}));
 p=commit(p,routing.routingProfileAssignmentPatch(p,{profileId:"1",target:{collection:"routingNodes",id:"2"}}));
 let built=buildCalculationInput(p);
 assert.equal(built.input.lines[0].load?.source,"equipment","нужен явный источник и список паспортных нагрузок");
 assert.equal(built.input.lines[0].load.entries.length,1);assert.equal(built.input.lines[0].load.entries[0].snapshot.data.powerW,2300);
 p.simulation={powerW:0,brightness:0};assert.equal(buildCalculationInput(p).stamp,built.stamp);
 p=commit(p,routing.routingProfileAssignmentPatch(p,{profileId:"1",target:{collection:"routingLines",id:"1"}}));
 built=buildCalculationInput(p);assert.equal(built.input.lines[0].load.source,"circuitOverride");assert.equal(built.input.lines[0].load.entries.length,1);assert.equal(built.input.lines[0].load.entries[0].snapshot.data.powerW,2300);
 delete p.routingLines[0].settings.loadOverrideSnapshot;built=buildCalculationInput(p);assert.deepEqual(built.input.lines[0].load.entries,[]);assert.equal(built.input.lines[0].load.missing[0],"loadOverrideSnapshot");
 p.routingLines[0].settings.loadSource="equipment";p.routingCables[0].status="reserve";built=buildCalculationInput(p);assert.deepEqual(built.input.lines[0].load.entries,[]);
 p.routingLines[0].settings.loadSource="circuitOverride";p.routingLines[0].settings.loadOverrideSnapshot=p.routingProfiles[0];built=buildCalculationInput(p);assert.deepEqual(built.input.lines[0].load.entries,[],"суммарная нагрузка тоже не оживляет резерв");
});

test("T08: назначенные паспорта сохраняют данные, но гасят удалённые типизированные ссылки",()=>{
 let p=fixture();
 const targets=[['load','routingNodes','2','data.loadSnapshot'],['powerSupply','routingNodes','1','data.powerSupplySnapshot'],['installation','routingSegments','1','installationProfileSnapshot'],['load','routingLines','1','settings.loadOverrideSnapshot'],['protection','routingLines','1','settings.protectionSnapshot']];
 for(const [family,collection,id] of targets){p=commit(p,routing.routingProfilePatch(p,{label:family,family,source,data:{notes:"сохранить"}}));p=commit(p,routing.routingProfileAssignmentPatch(p,{profileId:p.routingProfiles.at(-1).id,target:{collection,id}}));}
 const removed=model.applyRoutingPatch(p,{remove:{routingProfiles:p.routingProfiles.map(row=>row.id)}});assert.equal(removed.changed,true);
 const read=(project,col,id,path)=>path.split('.').reduce((obj,key)=>obj[key],project[col].find(row=>row.id===id));
 for(const [,collection,id,path] of targets){assert.equal(read(removed.project,collection,id,path).id,"0",path);assert.equal(read(removed.project,collection,id,path).data.notes,"сохранить");}
 for(const [,collection,id,path] of targets){const snap=read(p,collection,id,path);snap.equipmentId="7";snap.data.equipmentId="8";}
 const mapped=routing.routingMapReferences(p,(kind,id)=>kind==="routingProfiles"?"90":kind==="equipment"?"80":id);
 for(const [,collection,id,path] of targets){const snap=read(mapped,collection,id,path);assert.equal(snap.equipmentId,"80",path);assert.equal(snap.data.equipmentId,"80",path);}
 p.routingCables[0].profileSnapshot={data:{equipmentId:"8"}};
 p.routingLedSections=[{id:"1",profileSnapshot:{data:{equipmentId:"8"}}}];
 p.routingLines[0].settings.dali={profileSnapshot:{data:{equipmentId:"8"}}};p.routingLines[0].settings.modbus={profileSnapshot:{data:{equipmentId:"8"}}};
 const more=routing.routingMapReferences(p,(kind,id)=>kind==="equipment"?"80":id);
 assert.equal(more.routingCables[0].profileSnapshot.data.equipmentId,"80");assert.equal(more.routingLedSections[0].profileSnapshot.data.equipmentId,"80");
 assert.equal(more.routingLines[0].settings.dali.profileSnapshot.data.equipmentId,"80");assert.equal(more.routingLines[0].settings.modbus.profileSnapshot.data.equipmentId,"80");
 for(const [,collection,id,path] of targets)assert.equal(read(mapped,collection,id,path).id,"90",path);
});
