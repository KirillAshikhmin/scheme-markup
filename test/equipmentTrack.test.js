import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {equipmentSchedule} from '../src/equipmentRead.js';
import {volumeMarkPlacement} from '../src/volume/marks.js';
import {MODELS_LINES} from '../src/objectModels/lines.js';
const api=await import('../src/equipmentTrack.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentTrack.js'))return {};throw e;});
function fixture(){
 const s=model.addScheme(model.createProject(),{name:'Floor',width:1000,height:1000});
 let p=model.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=model.setPlanOrigin(p,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
 p=model.addMark(p,{schemeId:s.scheme.id,typeId:p.markTypes.find(t=>t.code==='ТР').id,kind:'line',points:[{x:0,y:0},{x:.32,y:0}]}).project;
 p=model.updateMark(p,p.marks[0].id,{heightAboveFloor:1000}).project;
 p=model.addEquipment(p,{name:'Rail'}).project;p=model.addEquipment(p,{name:'Spot'}).project;
 const rail=model.addEquipmentUnit(p,{label:'Rail',kind:'linearMaterial',equipmentId:'1',location:{markId:p.marks[0].id},measurement:{kind:'length',lengthSource:{kind:'railPath',markId:p.marks[0].id}},procurement:{mode:'separate',reserve:{kind:'lengthMm',value:0}},trackRail:{interface:'synthetic-48',voltageV:48}});assert.equal(rail.changed,true);p=rail.project;
 for(const alongMm of [200,1000,2000,3000]){const r=model.addEquipmentUnit(p,{label:'Spot',kind:'device',equipmentId:'2',procurement:{mode:'separate',reserve:{kind:'pieces',value:0}},trackMount:{railUnitId:rail.unit.id,alongMm,turnDeg:0,interface:'synthetic-48',voltageV:48}});assert.equal(r.changed,true);p=r.project;}
 return p;
}
function read(p){assert.equal(typeof api.equipmentTrackComposition,'function');return api.equipmentTrackComposition(p,p.marks[0].id);}
test('3200 mm track and four actual fixtures are separate quantities independent of decorative step',()=>{
 const p=fixture(),before=JSON.stringify(p),s=equipmentSchedule(p),r=read(p);
 assert.equal(s.quantities.find(row=>row.unit==='lengthMm').installed.known,3200);assert.equal(s.quantities.find(row=>row.unit==='piece').installed.known,4);assert.equal(r.fixtures.length,4);
 const key=p.markTypes.find(t=>t.code==='ТР').code,old=MODELS_LINES[key].stepMm;
 try{MODELS_LINES[key].stepMm=125;assert.equal(volumeMarkPlacement(p,p.marks[0]).repeat.frames.length,4);}finally{MODELS_LINES[key].stepMm=old;}
 assert.equal(JSON.stringify(p),before);
});
test('actual track positions are shared by plan geometry and volume',()=>{
 const p=fixture(),r=read(p),v=volumeMarkPlacement(p,p.marks[0]);
 assert.deepEqual(r.fixtures.map(row=>Math.round(row.at.x)),[200,1000,2000,3000]);
 assert.deepEqual(v.repeat.frames.map(row=>Math.round(row.at.x)),[200,1000,2000,3000]);
 assert.deepEqual(v.repeat.frames.map(row=>row.equipmentUnitId),r.fixtures.map(row=>row.unitId));
});
test('track turn and shortening preserve unit identities and report the fixture beyond the end',()=>{
 const p=fixture(),ids=p.equipmentUnits.map(row=>row.id),q=model.updateMark(p,p.marks[0].id,{points:[{x:0,y:0},{x:0,y:.25}]}).project,r=read(q);
 assert.deepEqual(q.equipmentUnits.map(row=>row.id),ids);assert.equal(r.fixtures.length,3);assert.ok(r.problems.some(row=>row.code==='trackBeyondEnd'&&row.refs.some(ref=>ref.id===ids[4])));
 assert.deepEqual(r.fixtures.map(row=>Math.round(row.at.y)),[200,1000,2000]);
 const schedule=equipmentSchedule(q);const outside=schedule.units.find(row=>row.id===ids[4]);assert.ok(outside.problemKeys.some(key=>key.includes('trackBeyondEnd')));assert.equal(outside.status,'partial');assert.equal(schedule.quantities.find(row=>row.unit==='piece').installed.known,4);
});
test('track compatibility distinguishes contradictory adapters and missing passport values',()=>{
 const p=fixture();p.equipmentUnits[1].trackMount.interface='different';p.equipmentUnits[2].trackMount.voltageV=null;
 const r=read(p);assert.ok(r.problems.some(row=>row.code==='trackIncompatible'));assert.ok(r.problems.some(row=>row.code==='trackCompatibilityUnknown'));
});
test('lost rail reference is rejected by commands and remapped through typed IDs',()=>{
 const p=fixture();assert.equal(model.updateEquipmentUnit(p,'2',{trackMount:{railUnitId:'999',alongMm:200}}).changed,false);
 const q=model.idsReplace(p,{equipmentUnits:{'1':'81','2':'82'}}).project;assert.equal(q.equipmentUnits[1].trackMount.railUnitId,'81');assert.equal(q.equipmentUnits[1].id,'82');
});
test('a legacy track retains illustrative repeats and produces no inferred physical fixtures',()=>{
 const p=fixture();delete p.equipmentUnits;
 const r=read(p);assert.equal(r.explicit,false);assert.equal(r.fixtures.length,0);assert.ok(volumeMarkPlacement(p,p.marks[0]).repeat.frames.length>0);assert.equal(equipmentSchedule(p).units.length,0);
});
