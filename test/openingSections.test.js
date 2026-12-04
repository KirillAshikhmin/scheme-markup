import test from "node:test";
test("controlled section is a separate typed sensor reference and survives a profile edit",()=>{
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 const w=m.addWall(a.project,{schemeId:a.scheme.id,aMm:{x:0,y:0},bMm:{x:3000,y:0},thicknessMm:200});
 const o=m.addOpening(w.project,{wallId:w.wall.id,kind:"window",atMm:500,widthMm:1000,heightMm:1500,heightAboveFloorMm:800});
 let p=m.setOpeningSections(o.project,o.opening.id,[{bounds:{u0:0,u1:1,v0:0,v1:1},operation:"turn",hinge:"start",swing:"left",source:"manual"}]).project;
 const aMark=m.addMark(p,{schemeId:a.scheme.id,typeId:p.markTypes.find(t=>t.code==="Р").id,points:[{x:.1,y:.1}]});p=aMark.project;
 const section=p.openingSections[0].id;
 const result=m.setMarkOpeningSection(p,aMark.mark.id,o.opening.id,section);assert.equal(result.changed,true);
 assert.equal(m.findMark(result.project,aMark.mark.id).device.sectionId,section);
 const changed=m.setMarkDevice(result.project,aMark.mark.id,{kind:"virtualSwitch"}).project;
 assert.equal(m.findMark(changed,aMark.mark.id).device.sectionId,section);
 assert.equal(m.setMarkOpeningSection(p,aMark.mark.id,o.opening.id,"999").changed,false);
});

import assert from "node:assert/strict";
import * as os from "../src/openingSections.js";
import * as m from "../src/model.js";
import {benchFlat} from "../tools/bench/scenes.mjs";
import {volumeClimateGeometry,volumeScene} from "../src/volume.js";
import {buildHomeSpec} from "../src/sim/home.js";
import {createSimEngine} from "../src/sim/engine.js";
const rows=()=>[
 {label:"Fixed left",bounds:{u0:0,u1:1/3,v0:0,v1:1},operation:"fixed",source:"manual"},
 {label:"Operable",bounds:{u0:1/3,u1:2/3,v0:0,v1:1},operation:"turn",hinge:"start",swing:"left",source:"manual"},
 {label:"Fixed right",bounds:{u0:2/3,u1:1,v0:0,v1:1},operation:"fixed",source:"manual"}];
function fixture(){const b=benchFlat();return {...b,opening:b.project.openings.find(x=>x.kind==="window")};}
test("sections use explicit operation and aperture bounds; three panes are not three leaves",()=>{
 const sections=rows().map((r,i)=>({...r,id:String(i+1)}));
 const g=os.resolveOpeningSections({id:"1",atMm:100,widthMm:3000,heightMm:1500,heightAboveFloorMm:800},sections);
 assert.equal(g.openableAreaMm2,1500000);assert.equal(g.sections.length,3);
 assert.equal(g.sections[1].fromMm,1100);assert.equal(g.sections[1].toMm,2100);
 assert.equal(g.sections[1].bottomMm,800);assert.equal(g.sections[1].topMm,2300);
 assert.equal(os.openingSectionsValid(sections),true);
 assert.equal(os.openingSectionsValid([...sections,{...sections[1],id:"4"}]),false);
 assert.equal(os.openingSectionsValid([{...sections[0],operation:"guess"}]),false);
});
test("section edit allocates stable IDs only on save, reorder retains identity and prevents deleting controlled leaf",()=>{
 const {project,opening}=fixture(),before=JSON.stringify(project);
 const invalid=m.setOpeningSections(project,opening.id,[{...rows()[0],operation:""}]);assert.equal(invalid.project,project);assert.equal(JSON.stringify(project),before);
 const r=m.setOpeningSections(project,opening.id,rows());assert.equal(r.changed,true);
 const sections=r.project.openingSections;
 const reversed=m.setOpeningSections(r.project,opening.id,[...sections].reverse());
 assert.deepEqual(new Set(reversed.project.openingSections.map(x=>x.id)),new Set(sections.map(x=>x.id)));
 const q={...r.project,marks:[...r.project.marks,{id:"999",device:{doorId:opening.id,sectionId:sections[1].id}}]};
 const removed=m.setOpeningSections(q,opening.id,sections.filter(x=>x.id!==sections[1].id));
 assert.equal(removed.changed,false);assert.ok(removed.problems.some(x=>x.code==="openingSectionUsed"));
});
test("climate and volume use the same explicit operable section instead of legacy first pane",()=>{
 const {project,opening,schemeId}=fixture();
 const r=m.setOpeningSections(project,opening.id,rows()),sections=r.project.openingSections;
 const g=volumeClimateGeometry(r.project),way=g.ways.find(x=>x.id===opening.id);
 assert.ok(Math.abs(way.ventMm2-opening.widthMm*opening.heightMm/3)<0.001);
 assert.equal(way.sections.filter(x=>x.operation!=="fixed").length,1);
 const scene=volumeScene(r.project,schemeId,{roofOff:true,openDoorIds:new Set([opening.id])});
 const sash=scene.faces.filter(f=>f.sectionId===sections[1].id);
 assert.ok(sash.length>0);assert.equal(scene.faces.filter(f=>f.sectionId===sections[0].id&&f.movable).length,0);
});
test("section events and legacy whole opening events preserve contact semantics; fixed stays shut",()=>{
 const {project,opening}=fixture();
 let q=m.setOpeningSections(project,opening.id,rows().map((row,i)=>i===2?{...row,operation:"turn",hinge:"end",swing:"left"}:row)).project;
 const section=q.openingSections[1];
 const t=q.markTypes.find(x=>x.code==="ДО");
 const a=m.addMark(q,{schemeId:project.schemes[0].id,typeId:t.id,kind:"point",points:[{x:0.1,y:0.1}]});
 q={...a.project,marks:a.project.marks.map(x=>x.id===a.mark.id?{...x,device:{kind:"contact",doorId:opening.id,sectionId:section.id}}:x)};
 // Retain the actual contact profile rather than assuming a simulation kind.
 const original=m.markDeviceOf(a.project,a.mark.id);
 q={...q,marks:q.marks.map(x=>x.id===a.mark.id?{...x,device:{...original,doorId:opening.id,sectionId:section.id}}:x)};
 const home=buildHomeSpec(q);assert.ok(home.openingSections?.length===3);
 const engine=createSimEngine({emit:()=>{}});engine.load(home);engine.start({});
 engine.act({kind:"door",openingId:opening.id,sectionId:q.openingSections[0].id,open:true});
 assert.notEqual(engine.value(a.mark.id,0,"ContactSensorState"),"CONTACT_NOT_DETECTED");
 engine.act({kind:"door",openingId:opening.id,sectionId:section.id,open:true});
 assert.equal(engine.value(a.mark.id,0,"ContactSensorState"),"CONTACT_NOT_DETECTED");
 engine.load(home);
 engine.act({kind:"door",openingId:opening.id,sectionId:q.openingSections[2].id,open:true});
 assert.equal(engine.value(a.mark.id,0,"ContactSensorState"),"CONTACT_NOT_DETECTED","reload retains the existing open movable section");
 engine.act({kind:"door",openingId:opening.id,open:false});
 assert.equal(engine.value(a.mark.id,0,"ContactSensorState"),"CONTACT_DETECTED");
 engine.stop();
});
