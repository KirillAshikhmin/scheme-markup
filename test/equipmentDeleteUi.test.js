import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {equipmentUiRemove} from '../src/panels/equipmentProject.js';
import {equipmentBoardUiRemove} from '../src/panels/equipmentBoards.js';
import {equipmentDriverUiRemove} from '../src/panels/equipmentElectrical.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
function unitProject(name){return model.addEquipmentUnit(model.createProject({name}),{label:name,kind:'device'}).project;}
const cases=[
 {name:'unit',make:unitProject,run:(api,p,options)=>equipmentUiRemove(api,p.equipmentUnits[0],model.deleteEquipmentUnit,options)},
 {name:'board',make:name=>{let p=unitProject(name);p.equipmentUnits[0].kind='enclosure';return model.applyEquipmentBoardPatch(p,{put:{equipmentBoards:[{label:name,enclosureUnitId:'1'}]}}).project;},run:(api,p,options)=>equipmentBoardUiRemove(api,'equipmentBoards',p.equipmentBoards[0],options)},
 {name:'driver assignment',make:name=>({...model.createProject({name}),...equipmentDriverFixture(),id:name,name}),run:(api,p,options)=>equipmentDriverUiRemove(api,p.driverBindings[0].id,'Assignment',options)},
];
for(const entry of cases)for(const mode of ['switch project','changed record','mutated record','readonly','cancel','accept'])test(entry.name+' delayed confirmation: '+mode,async()=>{
 const p=entry.make('A'),state={project:p,app:'edit',layout:'desktop'},commits=[],notices=[];let answer;
 const api={getState:()=>state,notify:(...args)=>notices.push(args)};
 const pending=entry.run(api,p,{confirm:()=>new Promise(resolve=>answer=resolve),commit:(before,after)=>commits.push({before,after})});
 assert.equal(typeof answer,'function');
 if(mode==='switch project')state.project=entry.make('B');
 if(mode==='changed record')state.project={...p,name:'Changed'};
 if(mode==='mutated record')p.equipmentUnits[0].label='Changed in place';
 if(mode==='readonly')state.app='view';
 const activeBefore=JSON.stringify(state.project);answer(mode!=='cancel');await pending;
 assert.equal(commits.length,mode==='accept'?1:0);
 if(mode==='accept')assert.equal(commits[0].before,p);
 else assert.equal(JSON.stringify(state.project),activeBefore);
});
