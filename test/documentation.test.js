import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {documentationRows,documentationSheetFilter,documentationSheetStats} from "../src/documentation.js";
import {electricalScheduleTable,toCsv} from "../src/tables.js";
function fixture(){
 const s=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 let p=m.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
 for(const [i,e] of [{protocols:["power","dali"],voltageV:230,currentKind:"ac",purpose:"Desk light",modelName:"Lamp",modelStatus:"selected"},{protocols:["ethernet"]},{},{nature:"virtual"}].entries()){
  const a=m.addMark(p,{schemeId:s.scheme.id,typeId:p.markTypes.find(t=>t.code==="Л").id,points:[{x:.1+i*.1,y:.3}]});
  p=m.setMarkElectrical(a.project,a.mark.id,e).project;
 }
 return {p,sid:s.scheme.id,ids:p.marks.map(x=>x.id)};
}
test("sheet membership is typed, mixed points appear on both sheets and unknowns stay explicit",()=>{
 const {p,ids}=fixture(),before=JSON.stringify(p);
 assert.deepEqual([...documentationSheetFilter(p,null,"power").markIds],[ids[0]]);
 assert.deepEqual([...documentationSheetFilter(p,null,"lowCurrent").markIds],[ids[0],ids[1]]);
 assert.deepEqual([...documentationSheetFilter(p,{markIds:new Set([ids[1]])},"lowCurrent").markIds],[ids[1]]);
 const dc={...p,marks:p.marks.map(m=>m.id===ids[2]?{...m,electrical:{nature:"physical",network:"dc",voltageV:24,powerW:20}}:m)};
 assert.ok(documentationSheetFilter(dc,null,"power").markIds.has(ids[2]));
 assert.equal(documentationSheetStats(p).unknown,1);assert.equal(JSON.stringify(p),before);
});
test("one schedule uses linked dimensions, independent input, QF and model status without parsing text",()=>{
 const {p,sid,ids}=fixture();
 const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"tv",atMm:{x:2000,y:3000},widthMm:1200,depthMm:100,heightMm:800,heightAboveFloorMm:600});
 let q=m.setMarkObject(a.project,ids[0],a.schemeObject.id).project;
 q=m.setEntityMounting(q,{kind:"mark",id:ids[0]},{connectionPoints:[{reference:"floor",position:{xMm:2000,yMm:3000,zMm:700},source:"measured"}]}).project;
 q={...q,routingLines:[{id:"1",system:"power",settings:{powerGroup:{designation:"QF4",sourceMarkId:ids[1],consumerMarkIds:[ids[0]]}}}]};
 const before=JSON.stringify(q),rows=documentationRows(q),row=rows.find(r=>r.markId===ids[0]);
 assert.equal(rows.length,3);assert.equal(row.geometry.body.sizeMm.x,1200);assert.equal(row.geometry.centerMm,1000);assert.equal(row.geometry.connectionPoints[0].pointMm.z,700);
 assert.deepEqual(row.qf,["QF4"]);assert.equal(row.electrical.modelStatus,"selected");
 const csv=toCsv(electricalScheduleTable(q,null));assert.match(csv,/1200/);assert.match(csv,/700/);assert.match(csv,/QF4/);assert.match(csv,/Desk light/);assert.match(csv,/Lamp/);
 assert.equal(JSON.stringify(q),before);
});
