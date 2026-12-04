import test from 'node:test';
import assert from 'node:assert/strict';
import { routingMovePath } from '../src/routing/model.js';
const data=await import('../src/equipmentData.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentData.js'))return {};throw e;});
const api=await import('../src/equipmentProject.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentProject.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:(project,id)=>project.marks.some(mark=>mark.id===id&&!mark.virtual)};
const unit=(id='1',extra={})=>({id,label:'Unit '+id,kind:'device',equipmentId:'1',location:{markId:'1'},measurement:{kind:'piece'},procurement:{mode:'separate',reserve:{kind:'pieces',value:0}},...extra});
const fn=(id='1',extra={})=>({id,label:'Channel '+id,kind:'output',unitId:'1',channelKey:id,endpoints:[],markIds:[],...extra});
function fixture(){return {id:'test',equipment:[{id:'1',name:'Model'},{id:'2',name:'Other'}],marks:[{id:'1',schemeId:'1'},{id:'2',schemeId:'1',virtual:true},{id:'3',schemeId:'2'}],schemeObjects:[{id:'1',schemeId:'1'}],routingNodes:[{id:'1',host:{markId:'1'},ports:[{id:'1',signals:[{signal:'out'}]}]},{id:'2',host:{markId:'2'},ports:[{id:'2',signals:[{signal:'virtual'}]}]}],routingLedSections:[{id:'1',markId:'1'}],placements:[],counters:{equipmentUnits:1},equipmentUnits:[unit()],equipmentFunctions:[],equipmentKits:[],equipmentSelections:[]};}
const codes=p=>call('equipmentProjectProblems',p,context).map(issue=>issue.code);
function apply(p,result){assert.ok(result.patch,JSON.stringify(result.problems));const q=structuredClone(p);for(const [kind,ids] of Object.entries(result.patch.remove||{}))q[kind]=(q[kind]||[]).filter(row=>!ids.includes(row.id));for(const [kind,rows] of Object.entries(result.patch.put||{}))q[kind]=[...(q[kind]||[]).filter(row=>!rows.some(next=>next.id===row.id)),...rows];return q;}

test('shape: explicit quantities, one location and optional stable identity; invalid branches rejected',()=>{
  assert.equal(typeof data.equipmentRecordValid,'function');
  const valid=unit('1',{key:'stable-unit'});assert.equal(data.equipmentRecordValid('equipmentUnits',valid),true);
  for(const row of [{...valid,key:''},{...valid,id:'01'},{...valid,location:{markId:'1',routingNodeId:'1'}},{...valid,measurement:{kind:'length',lengthMm:NaN}},{...valid,procurement:{mode:'separate',reserve:{kind:'pieces',value:.5}}},{...valid,evidence:{status:'verified',source:''}}])assert.equal(data.equipmentRecordValid('equipmentUnits',row),false);
  assert.equal(data.equipmentRecordValid('equipmentUnits',unit('1',{kind:'linearMaterial',measurement:{kind:'length',lengthMm:0}})),true);
  assert.equal(data.equipmentRecordValid('equipmentFunctions',fn()),true);
  assert.equal(data.equipmentRecordValid('equipmentKits',{id:'1',label:'Kit',members:[{unitId:'1',includedInDelivery:true}],procurementMode:'kit'}),true);
  assert.equal(data.equipmentRecordValid('equipmentSelections',{id:'1',label:'Need',requiredKind:'device',requiredQuantity:{unit:'piece',value:2},candidateEquipmentIds:[],fulfilledUnitIds:[]}),true);
});
test('owners remap unit, function, kit, selection and geometry references while signals and keys remain literal',()=>{
  assert.ok(Array.isArray(data.EQUIPMENT_ID_OWNERS));
  const records={equipmentUnits:unit('1',{key:'immutable',measurement:{kind:'length',lengthSource:{kind:'ledSections',sectionIds:['1']}}}),equipmentFunctions:fn('1',{markIds:['1'],endpoints:[{nodeId:'1',portId:'1',signal:'1'}]}),equipmentKits:{id:'1',label:'Kit',equipmentId:'1',members:[{unitId:'1',includedInDelivery:true}],procurementMode:'kit'},equipmentSelections:{id:'1',label:'Need',requiredKind:'device',requiredQuantity:{unit:'piece',value:1},candidateEquipmentIds:['1'],selectedEquipmentId:'1',fulfilledUnitIds:['1']}};
  const target={equipment:'11',marks:'21',routingNodes:'31',routingPorts:'41',equipmentUnits:'51',routingLedSections:'61'};
  for(const owner of data.EQUIPMENT_ID_OWNERS){let row=records[owner.key];for(const [path,kind] of Object.entries(owner.refs||{}))row=routingMovePath(row,[path],kind,(k,id)=>target[k]||id);for(const [path,kind] of Object.entries(owner.lists||{}))row=routingMovePath(row,[path,'*'],kind,(k,id)=>target[k]||id);for(const [path,kind] of Object.entries(owner.paths||{}))row=routingMovePath(row,path.split('.'),kind,(k,id)=>target[k]||id);records[owner.key]=row;}
  assert.equal(records.equipmentUnits.equipmentId,'11');assert.equal(records.equipmentUnits.location.markId,'21');assert.equal(records.equipmentUnits.key,'immutable');assert.deepEqual(records.equipmentUnits.measurement.lengthSource.sectionIds,['61']);
  assert.equal(records.equipmentFunctions.unitId,'51');assert.deepEqual(records.equipmentFunctions.endpoints,[{nodeId:'31',portId:'41',signal:'1'}]);assert.equal(records.equipmentKits.members[0].unitId,'51');assert.deepEqual(records.equipmentSelections.fulfilledUnitIds,['51']);assert.deepEqual(records.equipmentSelections.candidateEquipmentIds,['11']);
});
test('physical callback is mandatory and authoritative, with no mutation or assumed physical fallback',()=>{
  const p=fixture(),before=structuredClone(p);
  assert.equal(call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('2')]}},{}).patch,null);
  assert.ok(call('buildEquipmentSchedule',p,{},{}).problems.some(x=>x.code==='contextMissing'));
  const denied={isPhysicalMark:()=>false};assert.ok(call('equipmentProjectProblems',p,denied).some(x=>x.code==='virtualLocation'));
  assert.deepEqual(p,before);
});
test('virtual marks may represent functions but cannot host physical units or routing endpoints',()=>{
  const p=fixture();p.equipmentFunctions=[fn('1',{markIds:['2']})];assert.equal(codes(p).includes('virtualLocation'),false);
  for(const draft of [{put:{equipmentUnits:[unit('2',{location:{markId:'2'}})]}},{put:{equipmentFunctions:[fn('2',{endpoints:[{nodeId:'2',portId:'2',signal:'virtual'}]})]}}])assert.equal(call('equipmentPreparePatch',p,draft,context).patch,null);
});
test('placement linking preserves legacy metadata and links, and does not manufacture another unit',()=>{
  const p=fixture();p.equipmentFunctions=[fn()];p.placements=[{id:'1',equipmentId:'1',markId:'3',links:['1','2'],note:'keep',metadata:{nested:[1,2]}}];const before=structuredClone(p);
  const r=call('equipmentPreparePatch',p,{placementBindings:[{placementId:'1',unitId:'1',functionId:'1',bindingRole:'function'}]},context),q=apply(p,r);
  assert.deepEqual(q.placements[0],{...p.placements[0],unitId:'1',functionId:'1',bindingRole:'function'});assert.equal(q.equipmentUnits.length,1);assert.deepEqual(p,before);
});
test('atomic patch rejects a function belonging to another unit and never modifies counters',()=>{
  const p=fixture();p.equipmentUnits.push(unit('2'));p.equipmentFunctions=[fn('1',{unitId:'2'})];p.placements=[{id:'1',equipmentId:'1',markId:'1',links:[]}];const before=structuredClone(p);
  const r=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('3')]},placementBindings:[{placementId:'1',unitId:'1',functionId:'1',bindingRole:'function'}]},context);
  assert.equal(r.patch,null);assert.ok(r.problems.some(x=>x.code==='functionOwnerMismatch'));assert.deepEqual(p,before);
});
test('foreign endpoint ownership and undeclared signals are diagnosed and rejected for a new function',()=>{
  const p=fixture();for(const endpoint of [{nodeId:'1',portId:'2',signal:'virtual'},{nodeId:'1',portId:'1',signal:'ghost'},{nodeId:'9',portId:'9'}]){
    const r=call('equipmentPreparePatch',p,{put:{equipmentFunctions:[fn('1',{endpoints:[endpoint]})]}},context);assert.equal(r.patch,null);assert.ok(r.problems.some(x=>['endpointOwnerMismatch','signalMissing','referenceMissing'].includes(x.code)));
  }
});
test('unit model change must agree atomically with placements without losing either metadata',()=>{
  const p=fixture();p.equipmentUnits[0].metadata={keep:true};p.placements=[{id:'1',equipmentId:'1',markId:'1',links:['3'],unitId:'1',bindingRole:'location',memo:'keep'}];
  const invalid=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('1',{equipmentId:'2'})]}},context);assert.equal(invalid.patch,null);assert.ok(invalid.problems.some(x=>x.code==='placementModelConflict'));
  const changed=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('1',{equipmentId:'2'})]},placementBindings:[{placementId:'1',unitId:'1',bindingRole:'location'}]},context);
  const q=apply(p,changed);assert.equal(q.placements[0].equipmentId,'2');assert.equal(q.placements[0].memo,'keep');assert.deepEqual(q.placements[0].links,['3']);assert.deepEqual(q.equipmentUnits[0].metadata,{keep:true});
});
test('a draft unit without model/location is allowed but remains explicitly incomplete',()=>{
  const p=fixture(),draft=unit('2');delete draft.equipmentId;delete draft.location;
  const r=call('equipmentPreparePatch',p,{put:{equipmentUnits:[draft]}},context);assert.ok(r.patch);const q=apply(p,r);
  const row=call('buildEquipmentSchedule',q,{},context).units.find(x=>x.id==='2');assert.equal(row.quantity.installed,1);assert.equal(row.status,'partial');assert.ok(codes(q).includes('unitModelMissing'));assert.ok(codes(q).includes('unitLocationMissing'));
});
test('no-op and stale patches preserve JSON, counters and stable entity identity',()=>{
  const p=fixture();p.equipmentUnits[0].key='stable';const before=structuredClone(p),stamp=call('equipmentProjectStamp',p);
  assert.equal(call('equipmentPreparePatch',p,{put:{equipmentUnits:[structuredClone(p.equipmentUnits[0])]}},{...context,expectedStamp:stamp}).patch,null);
  const stale=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('2')]}},{...context,expectedStamp:'old'});assert.equal(stale.patch,null);assert.ok(stale.problems.some(x=>x.code==='stale'));
  const identity=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('1',{key:'different'})]}},context);assert.equal(identity.patch,null);assert.ok(identity.problems.some(x=>x.code==='identityConflict'));assert.deepEqual(p,before);
});
test('unrelated existing errors do not prevent adding a different valid unit or repairing them',()=>{
  const p=fixture();p.equipmentFunctions=[fn('1',{unitId:'99'})];
  const added=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('2')]}},context);assert.ok(added.patch);
  const fixed=call('equipmentPreparePatch',p,{put:{equipmentFunctions:[fn('1',{unitId:'1'})]}},context);assert.ok(fixed.patch);assert.equal(codes(apply(p,fixed)).includes('referenceMissing'),false);
});
test('deleting a used unit requires explicit dependency changes; unlinking never deletes the unit',()=>{
  const p=fixture();p.equipmentFunctions=[fn()];p.placements=[{id:'1',equipmentId:'1',markId:'1',links:['3'],unitId:'1',functionId:'1',bindingRole:'function'}];
  assert.equal(call('equipmentPreparePatch',p,{remove:{equipmentUnits:['1']}},context).patch,null);
  const unlinked=apply(p,call('equipmentPreparePatch',p,{placementBindings:[{placementId:'1',unitId:null}]},context));assert.equal(unlinked.equipmentUnits.length,1);assert.equal(unlinked.placements[0].unitId,undefined);assert.deepEqual(unlinked.placements[0].links,['3']);
  const removed=call('equipmentPreparePatch',p,{remove:{equipmentUnits:['1'],equipmentFunctions:['1']},placementBindings:[{placementId:'1',unitId:null}]},context);assert.ok(removed.patch);
});
test('duplicate record ids, repeated stable identities and malformed patch collections fail atomically',()=>{
  const p=fixture();for(const input of [{put:{equipmentUnits:[unit('2'),unit('2')]}},{put:{equipmentUnits:[unit('2',{key:'same'}),unit('3',{key:'same'})]}},{put:{marks:[{id:'4'}]}},{placementBindings:[{placementId:'99',unitId:'1'}]}])assert.equal(call('equipmentPreparePatch',p,input,context).patch,null);
});
test('problem contract is addressable, namespace-stable and readonly',()=>{
  const p=fixture();p.equipmentFunctions=[fn('1',{unitId:'99'})];const before=structuredClone(p),issues=call('equipmentProjectProblems',p,context),issue=issues.find(x=>x.code==='referenceMissing');
  assert.ok(issue);assert.equal(issue.messageKey,'equipmentProject.problems.referenceMissing');assert.ok(issue.key);assert.equal(typeof issue.args,'object');assert.ok(issue.refs.some(x=>x.collection==='equipmentFunctions'&&x.id==='1'));assert.ok(issue.refs.some(x=>x.collection==='equipmentUnits'&&x.id==='99'));assert.deepEqual(p,before);
});

test('binding without a selected unit model does not erase the legacy equipment assignment',()=>{
  const p=fixture();delete p.equipmentUnits[0].equipmentId;p.placements=[{id:'1',equipmentId:'2',markId:'1',links:[],memo:'keep'}];const before=structuredClone(p);
  const r=call('equipmentPreparePatch',p,{placementBindings:[{placementId:'1',unitId:'1'}]},context);assert.equal(r.patch,null);assert.ok(r.problems.some(x=>x.code==='placementModelConflict'));assert.deepEqual(p,before);
});
test('partial record updates preserve extension metadata on matched endpoints and kit members',()=>{
  const p=fixture();p.equipmentFunctions=[fn('1',{endpoints:[{nodeId:'1',portId:'1',signal:'out',metadata:{pin:'A'}}]})];p.equipmentKits=[{id:'1',label:'Kit',equipmentId:'2',procurementMode:'components',members:[{unitId:'1',includedInDelivery:false,metadata:{tag:'keep'}}]}];
  const r=call('equipmentPreparePatch',p,{put:{equipmentFunctions:[{id:'1',label:'Renamed',endpoints:[{nodeId:'1',portId:'1',signal:'out'}]}],equipmentKits:[{id:'1',members:[{unitId:'1',includedInDelivery:true}]}]}},context),q=apply(p,r);
  assert.deepEqual(q.equipmentFunctions[0].endpoints[0].metadata,{pin:'A'});assert.deepEqual(q.equipmentKits[0].members[0].metadata,{tag:'keep'});
});
test('malformed imported rows produce problems without crashing or mutating unrelated valid data',()=>{
  const p=fixture();p.equipmentUnits.push({});p.equipmentFunctions=[null,fn('1',{endpoints:[null]})];p.equipmentSelections=[{id:'1',label:'Bad',requiredKind:'device',candidateEquipmentIds:17,fulfilledUnitIds:[],requiredQuantity:null}];const before=structuredClone(p);
  const result=call('buildEquipmentSchedule',p,{},context);assert.ok(result.problems.some(x=>x.code==='recordInvalid'));assert.deepEqual(p,before);
});
test('unknown physical callback result is incomplete and cannot authorize a new physical location',()=>{
  const p=fixture(),unknown={isPhysicalMark:()=>undefined};
  const r=call('equipmentPreparePatch',p,{put:{equipmentUnits:[unit('2')]}},unknown);assert.equal(r.patch,null);assert.ok(r.problems.some(x=>x.code==='contextMissing'));
});
test('one stable problem key aggregates all missing endpoints instead of hiding one reference',()=>{
  const p=fixture();p.equipmentFunctions=[fn('1',{endpoints:[{nodeId:'8',portId:'8'},{nodeId:'9',portId:'9'}]})];const problems=call('equipmentProjectProblems',p,context);
  assert.equal(new Set(problems.map(x=>x.key)).size,problems.length);
  const issue=problems.find(x=>x.code==='referenceMissing');assert.ok(issue.refs.some(x=>x.collection==='routingNodes'&&x.id==='8'));assert.ok(issue.refs.some(x=>x.collection==='routingNodes'&&x.id==='9'));
});
