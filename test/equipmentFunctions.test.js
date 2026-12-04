import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentConnections.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentConnections.js'))return {};throw e;});
const data=await import('../src/equipmentConnectionData.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentConnectionData.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:(p,id)=>p.marks.some(m=>m.id===id&&!m.virtual)};
const snapshot=powerW=>({family:'load',data:{inputKind:'activeInput',network:'singlePhaseAC',powerW,voltageV:230,cosPhi:1,simultaneity:1},source:{document:'Synthetic source',status:'verified'}});
function fixture(){return {id:'p',marks:[{id:'1'},{id:'2'}],equipment:[{id:'1',name:'Model'}],placements:[],equipmentUnits:['1','2'].map(id=>({id,key:'u'+id,label:id,kind:'device',equipmentId:'1',location:{routingNodeId:id},electrical:{inputBasis:'passport',inputSnapshot:snapshot(Number(id)*10)}})),equipmentFunctions:[{id:'1',label:'Output',kind:'output',unitId:'1',channelKey:'A',markIds:[],endpoints:[{nodeId:'1',portId:'1'}]},{id:'2',label:'Input',kind:'input',unitId:'2',markIds:[],endpoints:[{nodeId:'2',portId:'2'}]}],routingNodes:['1','2'].map(id=>({id,kind:'port',host:{markId:id},data:{equipmentUnitId:id},position:{xMm:0,yMm:0,zRef:'floor',offsetMm:1000},ports:[{id,kind:'power',signals:[{signal:'L',purpose:'phase'}],requiredSignals:['L']}]})),routingLines:[],routingCables:[],routingTerminals:[],routingLedSections:[],driverBindings:[]};}
const binding=(extra={})=>({id:'1',key:'binding-key',outputFunctionId:'1',target:{kind:'inputFunction',functionId:'2'},evidence:{status:'verified',source:'Fixture'},...extra});

test('binding tagged union and electrical passports reject mixed targets, guessed booleans and invalid ranges',()=>{
  assert.equal(typeof data.equipmentDriverBindingValid,'function');assert.equal(data.equipmentDriverBindingValid(binding()),true);
  for(const row of [binding({target:{kind:'inputFunction',functionId:'2',markId:'1'}}),binding({target:{kind:'markPort',markId:'1',nodeId:'1'}}),binding({target:{kind:'ledChannel',ledSectionId:'1',channel:''}}),binding({lineId:'01'})])assert.equal(data.equipmentDriverBindingValid(row),false);
  assert.equal(typeof data.equipmentUnitElectricalValid,'function');assert.equal(data.equipmentUnitElectricalValid({inputBasis:'passport',inputSnapshot:snapshot(0)}),true);
  assert.equal(data.equipmentUnitElectricalValid({inputBasis:'outputs',driverSnapshot:{family:'powerSupply',data:{outputKind:'CV',channelsIndependent:'true'},source:{document:'F'}}}),false);
  assert.equal(data.equipmentUnitElectricalValid({inputBasis:'outputs',driverSnapshot:{family:'powerSupply',data:{outputKind:'CC',minimumOutputVoltageV:45,maximumOutputVoltageV:30},source:{document:'F'}}}),false);
  assert.equal(typeof data.equipmentFunctionElectricalValid,'function');assert.equal(data.equipmentFunctionElectricalValid({snapshot:{family:'driverChannel',data:{fanout:'series',outputKind:'CC',outputCurrentA:.35,minimumOutputVoltageV:30,maximumOutputVoltageV:45},source:{document:'F'}}}),true);
});
test('binding patch has one atomic put, keeps key/metadata, supports no-op/remove and rejects stale',()=>{
  const p=fixture(),before=structuredClone(p);const made=call('equipmentDriverBindingPatch',p,binding({note:{keep:true}}),context);assert.ok(made.patch);assert.deepEqual(p,before);
  const q={...p,driverBindings:made.patch.put.driverBindings};const noOp=call('equipmentDriverBindingPatch',q,q.driverBindings[0],context);assert.equal(noOp.patch,null);assert.deepEqual(noOp.problems,[]);
  const renamed=call('equipmentDriverBindingPatch',q,{...binding(),evidence:{status:'owner',source:'New source'}},context);assert.deepEqual(renamed.patch.put.driverBindings[0].note,{keep:true});assert.equal(renamed.patch.put.driverBindings[0].key,'binding-key');
  assert.equal(call('equipmentDriverBindingPatch',q,binding({key:'other'}),context).patch,null);
  assert.equal(call('equipmentDriverBindingPatch',q,binding(),{...context,expectedStamp:'old'}).patch,null);
  assert.deepEqual(call('equipmentDriverBindingPatch',q,{id:'1',remove:true},context).patch.remove.driverBindings,['1']);
});
test('foreign output ownership, virtual physical endpoints and wrong target host are diagnosed',()=>{
  const p=fixture();p.marks[1].virtual=true;
  for(const row of [binding({outputFunctionId:'2'}),binding({target:{kind:'markPort',markId:'1',nodeId:'2',portId:'2'}}),binding()])assert.equal(call('equipmentDriverBindingPatch',p,row,context).patch,null);
  delete p.marks[1].virtual;p.equipmentFunctions[0].unitId='99';assert.equal(call('equipmentDriverBindingPatch',p,binding(),context).patch,null);
});
test('missing physical callback cannot authorize a binding',()=>{
  assert.equal(call('equipmentDriverBindingPatch',fixture(),binding(),{}).patch,null);
});
test('two hosts with identical unit input passports represent one load, not two copies',()=>{
  const p=fixture();p.routingNodes.push({...structuredClone(p.routingNodes[0]),id:'3',ports:[{id:'3',kind:'power',signals:[]}]});for(const node of p.routingNodes.filter(n=>n.data.equipmentUnitId==='1'))node.data={...node.data,loadSnapshot:snapshot(10),loadQuantity:1};
  const before=structuredClone(p),row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,10);assert.equal(row.quantity,1);assert.equal(row.key,'equipmentUnits:1');assert.equal(row.ambiguous,false);assert.deepEqual(p,before);
});
test('unit passport conflicts and legacy quantity other than one stay ambiguous instead of picking a host',()=>{
  const p=fixture();p.routingNodes[0].data.loadSnapshot=snapshot(12);let row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,null);assert.equal(row.ambiguous,true);assert.equal(row.quantity,null);
  p.routingNodes[0].data.loadSnapshot=snapshot(10);p.routingNodes[0].data.loadQuantity=2;row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,null);assert.equal(row.ambiguous,true);
});
test('function rename preserves binding identity, deleting its function leaves an addressable lost reference',()=>{
  const p=fixture();p.driverBindings=[binding()];p.equipmentFunctions[0].label='New channel name';p.equipmentFunctions[0].channelKey='renamed';const before=structuredClone(p);
  const found=call('equipmentConnectionProblems',p,context);assert.equal(found.some(x=>x.code==='bindingReferenceMissing'),false);assert.deepEqual(p,before);
  p.equipmentFunctions=p.equipmentFunctions.filter(f=>f.id!=='1');const lost=call('equipmentConnectionProblems',p,context);assert.ok(lost.some(x=>x.code==='bindingReferenceMissing'&&x.refs.some(r=>r.collection==='driverBindings'&&r.id==='1')));
});

test('a declared LED channel can be assigned before its incomplete physical channel map is filled',()=>{
  const p=fixture();p.routingLedSections=[{id:'1',markId:'2',feedNodeIds:['2'],channelMap:[],profileSnapshot:{family:'led',data:{mode:'mono',channels:[{label:'mono'}]},source:{document:'F'}}}];
  const r=call('equipmentDriverBindingPatch',p,binding({target:{kind:'ledChannel',ledSectionId:'1',channel:'mono'}}),context);assert.ok(r.patch);assert.deepEqual(p.driverBindings,[]);
  assert.equal(call('equipmentDriverBindingPatch',p,binding({target:{kind:'ledChannel',ledSectionId:'1',channel:'r'}}),context).patch,null);
});
test('an unrelated old error does not block a valid binding; a new assignment conversion cycle does',()=>{
  const p=fixture();p.equipmentUnits.push({id:'9',kind:'device',label:'Old draft',electrical:{inputBasis:'wrong'}});assert.ok(call('equipmentDriverBindingPatch',p,binding(),context).patch);
  const q=fixture();q.equipmentFunctions.push({id:'3',unitId:'1',kind:'input',label:'Input',endpoints:[],markIds:[]},{id:'4',unitId:'2',kind:'output',label:'Output',endpoints:[],markIds:[]});q.driverBindings=[binding()];
  const cycle=call('equipmentDriverBindingPatch',q,binding({id:'2',key:'second',outputFunctionId:'4',target:{kind:'inputFunction',functionId:'3'}}),context);assert.equal(cycle.patch,null);assert.ok(cycle.problems.some(row=>row.code==='conversionCycle'));
});

test('optional channel-map function references use physical endpoints and signals, not labels',()=>{
  const p=fixture();p.equipmentFunctions[0].endpoints[0].signal='L';p.routingLedSections=[{id:'1',markId:'2',channelMap:[{nodeId:'1',portId:'1',signal:'L',channel:'mono',functionId:'1'}]}];
  p.equipmentFunctions[0].label='Renamed';p.equipmentFunctions[0].channelKey='arbitrary-label';assert.equal(call('equipmentConnectionProblems',p,context).some(row=>row.refs.some(ref=>ref.collection==='routingLedSections')),false);
  p.routingLedSections[0].channelMap[0].portId='2';assert.ok(call('equipmentConnectionProblems',p,context).some(row=>row.code==='bindingOwnerMismatch'&&row.refs.some(ref=>ref.collection==='routingLedSections'&&ref.id==='1')));
});
test('optional I/O function references diagnose wrong module/kind and keep unknown semantic mapping incomplete',()=>{
  const p=fixture();const port=p.routingNodes[1].ports[0];port.ioBinding={moduleMarkId:'1',direction:'output',channel:'7',equipmentFunctionId:'1'};
  let issues=call('equipmentConnectionProblems',p,context);assert.ok(issues.some(row=>row.code==='bindingSignalUnknown'));assert.equal(issues.some(row=>row.code==='bindingOwnerMismatch'),false);
  port.ioBinding.moduleMarkId='2';assert.ok(call('equipmentConnectionProblems',p,context).some(row=>row.code==='bindingOwnerMismatch'));
  port.ioBinding.moduleMarkId='1';port.ioBinding.direction='input';assert.ok(call('equipmentConnectionProblems',p,context).some(row=>row.code==='bindingRoleMismatch'));
});

test('typed own-load callback is authoritative for explicit unit hosts and exposes passport conflicts',()=>{
  const p=fixture();p.routingNodes[0].data.loadSnapshot=snapshot(10);const before=structuredClone(p);const seen=[];
  const conflict=call('equipmentUnitLoad',p,'1',{...context,readNodeLoad:(current,node)=>{assert.equal(current,p);seen.push(node.id);return {snapshot:snapshot(12),quantity:1,missing:[],ambiguous:false};}});
  assert.deepEqual(seen,['1']);assert.equal(conflict.powerW,null);assert.equal(conflict.quantity,null);assert.equal(conflict.ambiguous,true);assert.deepEqual(p,before);
  const agreed=call('equipmentUnitLoad',p,'1',{...context,readNodeLoad:()=>({snapshot:snapshot(10),quantity:1,missing:['electrical.controlledLoadUnknown']})});assert.equal(agreed.powerW,10);assert.ok(agreed.missing.includes('electrical.controlledLoadUnknown'));
});
test('one graphical board mark does not make every unowned node a host of each unit',()=>{
  const p=fixture();p.equipmentUnits[0].location={markId:'1'};delete p.routingNodes[0].data.equipmentUnitId;p.routingNodes[0].data.loadSnapshot=snapshot(99);
  const row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,10);assert.equal(row.ambiguous,false);
});

test('unit input power uses explicit active input/output basis and never treats current-mode watts as an input',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.inputSnapshot=snapshot(80);p.equipmentUnits[0].electrical.inputSnapshot.data.inputKind='activeOutput';p.equipmentUnits[0].electrical.inputSnapshot.data.efficiency=.8;
  assert.equal(call('equipmentUnitLoad',p,'1',context).powerW,100);
  p.equipmentUnits[0].electrical.inputSnapshot.data.inputKind='current';const current=call('equipmentUnitLoad',p,'1',context);assert.equal(current.powerW,null);assert.ok(current.missing.includes('inputSnapshot.powerW'));
  delete p.equipmentUnits[0].electrical.inputSnapshot.data.inputKind;assert.equal(call('equipmentUnitLoad',p,'1',context).powerW,null);
});

test('an explicitly unknown host quantity is not replaced with the physical-unit count',()=>{
  const p=fixture();const row=call('equipmentUnitLoad',p,'1',{...context,readNodeLoad:()=>({snapshot:snapshot(10),quantity:null,missing:['quantity']})});assert.equal(row.powerW,null);assert.equal(row.quantity,null);assert.equal(row.ambiguous,true);
});
