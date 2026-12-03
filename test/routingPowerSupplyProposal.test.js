import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { routingInputStamp, routingProfilePatch } from '../src/routing/model.js';

function candidate() {
 const made=model.addScheme(model.createProject(),{name:'T11',width:100,height:100});
 const end=xMm=>({label:'Узел',schemeId:made.scheme.id,position:{xMm,yMm:0,zRef:'floor',offsetMm:0}});
 const p=model.createRoutingLine(made.project,{label:'Кабель',system:'ledDc',source:end(0),recipients:[end(1000)]}).project;
 const patch={put:{routingNodes:[{...p.routingNodes[0],position:{...p.routingNodes[0].position,xMm:100}}],routingCables:p.routingCables}};
 const preview={kind:'powerSupplyPlacement',calculation:{status:'complete'},powerSupplies:[],assignments:[],movableNodeIds:[]};
 const proposal={sourceStamp:routingInputStamp(p),status:'ready',patch,preview,requiredConfirmations:[],unrouted:[],diagnostics:[]};
 return {p,proposal};
}
function seal(proposal){return {...proposal,proposalStamp:routingInputStamp({sourceStamp:proposal.sourceStamp,patch:proposal.patch,requiredConfirmations:proposal.requiredConfirmations,preview:proposal.preview})};}

test('T11: дверь применения не принимает partial даже у заново запечатанного предложения',()=>{
 const {p,proposal}=candidate();proposal.preview.calculation.status='partial';const r=model.applyRoutingProposal(p,seal(proposal));
 assert.equal(r.changed,false,'неполный расчёт должен блокировать применение');assert.equal(r.project,p);assert.ok(r.problems.length);
});

test('T11: дверь применения сохраняет ручные узлы и фиксации независимо от seal',()=>{
 const {p,proposal}=candidate();p.routingNodes[0].kind='ledFeed';proposal.sourceStamp=routingInputStamp(p);
 const r=model.applyRoutingProposal(p,seal(proposal));assert.equal(r.changed,false,'нельзя перенести ручную подачу предложением БП');assert.equal(r.project,p);
});

test('T11: паспорт БП сохраняет введённые габариты без преобразований и догадок',()=>{
 const p=model.createProject(),r=routingProfilePatch(p,{family:'powerSupply',label:'Тест',data:{widthMm:100,heightMm:40,depthMm:60},source:{document:'Тест'}});
 assert.deepEqual(r.problems,[]);assert.equal(r.patch.put.routingProfiles[0].data.widthMm,100);
 assert.ok(routingProfilePatch(p,{family:'powerSupply',label:'Тест',data:{widthMm:-1}}).problems.length,'отрицательные габариты недопустимы');
});
