import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentConnections.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentConnections.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:(p,id)=>p.marks.some(m=>m.id===id&&!m.virtual)};
const snap=(family,data)=>({family,data,source:{document:'Synthetic verified passport',status:'verified'}});
const load=w=>snap('load',{inputKind:'activeInput',network:'dc',supplyKind:'CV',powerW:w,voltageV:24,simultaneity:1});
function fixture(){
  const source={nodeId:'1',portId:'1'},end=id=>({nodeId:id,portId:id});
  const units=['1','2','3'].map(id=>({id,key:'u'+id,label:id,kind:'device',equipmentId:'1',location:{routingNodeId:id},electrical:id==='1'?{inputBasis:'outputs',inputSnapshot:snap('load',{inputKind:'activeOutput',network:'singlePhaseAC',voltageV:230,cosPhi:1,simultaneity:1}),driverSnapshot:snap('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:200,ratedCurrentA:10,efficiency:.8,channelCount:1,channelsIndependent:true})}:{inputBasis:'passport',inputSnapshot:load(id==='2'?80:40)}}));
  const functions=[{id:'1',label:'Output',kind:'output',unitId:'1',channelKey:'main',markIds:[],endpoints:[source],electrical:{snapshot:snap('driverChannel',{outputKind:'CV',voltageV:24,ratedPowerW:200,ratedCurrentA:10,fanout:'parallel',simultaneity:1})}},...['2','3'].map(id=>({id,label:'Input'+id,kind:'input',unitId:id,markIds:[],endpoints:[end(id)],electrical:{snapshot:load(id==='2'?80:40)}}))];
  const nodes=['1','2','3'].map(id=>({id,kind:id==='1'?'powerSupply':'port',host:{markId:id},data:{equipmentUnitId:id},position:{xMm:Number(id)*1000,yMm:0,zRef:'floor',offsetMm:1000},ports:[{id,kind:id==='1'?'dcOutput':'dcInput',signals:[{signal:'+',purpose:'positive'},{signal:'-',purpose:'negative'}],requiredSignals:['+','-']}]}));
  const cables=['2','3'].map((id,i)=>({id:String(i+1),status:'connected',from:source,to:end(id),walk:[],roles:[{lineId:'1',coreMap:['+','-'].map((signal,j)=>({core:String(j+1),function:signal==='+'?'positive':'negative',from:{...source,signal},to:{...end(id),signal}}))}]}));
  return {id:'fixture',equipment:[{id:'1',name:'Model'}],marks:['1','2','3'].map(id=>({id})),placements:[],equipmentUnits:units,equipmentFunctions:functions,routingNodes:nodes,routingLines:[{id:'1',system:'ledDc',topology:'tree',source,members:[end('2'),end('3')],settings:{contactModelVersion:1}}],routingCables:cables,routingTerminals:[],routingLedSections:[],driverBindings:['2','3'].map((id,i)=>({id:String(i+1),outputFunctionId:'1',lineId:'1',target:{kind:'inputFunction',functionId:id},evidence:{status:'verified',source:'Fixture'}}))};
}

test('CV 80+40W at explicit efficiency .8 produces one 150W input with both conductors connected',()=>{
  const p=fixture(),before=structuredClone(p),report=call('equipmentDriverReport',p,'1',context);assert.equal(report.powerW,120);assert.equal(report.inputPowerW,150);assert.equal(report.compatibility.status,'pass');assert.equal(report.topology.status,'complete');
  const row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,150);assert.equal(row.quantity,1);assert.equal(row.snapshot.data.powerW,150);assert.equal(row.snapshot.data.inputKind,'activeInput');assert.deepEqual(p,before);
});
test('selected input rows exclude exactly covered downstream units and never add 150+80+40',()=>{
  const p=fixture(),r=call('equipmentInputLoadRows',p,{unitIds:['1','2','3','1']},context);assert.equal(r.powerW,150);assert.deepEqual(r.rows.map(x=>x.unitId),['1']);assert.deepEqual(r.coveredTargets.map(x=>x.unitId).sort(),['2','3']);
});
test('an assigned load without physical cable still has known demand, but no complete topology',()=>{
  const p=fixture();p.routingCables=[];const r=call('equipmentDriverReport',p,'1',context);assert.equal(r.inputPowerW,150);assert.notEqual(r.topology.status,'complete');assert.notEqual(r.status,'pass');
});
test('a broken return conductor, reserve wire and unknown requiredSignals never pass connectivity',()=>{
  for(const change of [p=>p.routingCables[0].roles[0].coreMap.pop(),p=>p.routingCables[0].status='reserve',p=>delete p.routingNodes[1].ports[0].requiredSignals]){const p=fixture();change(p);const r=call('equipmentDriverReport',p,'1',context);assert.notEqual(r.topology.status,'complete');}
});
test('global foreign source conflict is blocking before an explicitly selected line',()=>{
  const p=fixture();const foreign=structuredClone(p.routingNodes[0]);foreign.id='9';foreign.ports[0].id='9';delete foreign.data.equipmentUnitId;p.routingNodes.push(foreign);
  p.routingLines.push({...structuredClone(p.routingLines[0]),id:'9',source:{nodeId:'9',portId:'9'}});const c=structuredClone(p.routingCables[0]);c.id='9';c.from={nodeId:'9',portId:'9'};c.roles[0].lineId='9';for(const core of c.roles[0].coreMap)core.from={...c.from,signal:core.from.signal};p.routingCables.push(c);
  const r=call('equipmentDriverReport',p,'1',context);assert.notEqual(r.topology.status,'complete');assert.ok(r.problems.some(x=>x.code==='terminalSourceConflict'));
});
test('known overload fails; missing fanout, limits or channel inventory remains incomplete',()=>{
  const p=fixture();p.equipmentFunctions[0].electrical.snapshot.data.ratedPowerW=100;assert.equal(call('equipmentDriverReport',p,'1',context).compatibility.status,'fail');
  for(const change of [p=>delete p.equipmentFunctions[0].electrical.snapshot.data.fanout,p=>delete p.equipmentFunctions[0].electrical.snapshot.data.ratedCurrentA,p=>delete p.equipmentUnits[0].electrical.driverSnapshot.data.channelCount]){const q=fixture();change(q);assert.equal(call('equipmentDriverReport',q,'1',context).compatibility.status,'incomplete');}
});
test('duplicate target assignment stays ambiguous and does not subtract guessed downstream rows',()=>{
  const p=fixture();p.driverBindings.push({...structuredClone(p.driverBindings[0]),id:'3'});const r=call('equipmentInputLoadRows',p,{unitIds:['1','2','3']},context);assert.equal(r.powerW,null);assert.equal(r.ambiguous,true);assert.deepEqual(r.coveredTargets,[]);assert.ok(r.rows.some(row=>row.unitId==='2'));
});
test('target adapter power is consumed as supplied, missing adapter is not replaced by a geometry guess',()=>{
  const p=fixture();p.driverBindings=p.driverBindings.slice(0,1);p.driverBindings[0].target={kind:'markPort',markId:'2',nodeId:'2',portId:'2'};
  const supplied={...context,readTargetLoad:()=>({snapshot:load(999),powerW:123,missing:[],unitId:'2',key:'equipmentUnits:2'})};const r=call('equipmentDriverReport',p,'1',supplied);assert.equal(r.powerW,123);assert.equal(r.inputPowerW,153.75);
  const absent=call('equipmentDriverReport',p,'1',context);assert.equal(absent.powerW,null);assert.notEqual(absent.compatibility.status,'pass');
});
test('ambiguous target and conversion cycles stay incomplete instead of selecting the first passport',()=>{
  const p=fixture();p.driverBindings=p.driverBindings.slice(0,1);p.driverBindings[0].target={kind:'markPort',markId:'2',nodeId:'2',portId:'2'};
  const r=call('equipmentDriverReport',p,'1',{...context,readTargetLoad:()=>({snapshot:load(80),powerW:80,missing:[],ambiguous:true})});assert.equal(r.inputPowerW,null);assert.notEqual(r.compatibility.status,'pass');
  const q=fixture();q.equipmentFunctions.push({id:'4',label:'Self input',kind:'input',unitId:'1',markIds:[],endpoints:[{nodeId:'1',portId:'1'}]});q.driverBindings[0].target={kind:'inputFunction',functionId:'4'};assert.equal(call('equipmentUnitLoad',q,'1',context).powerW,null);
});

test('a passport input still covers its explicit unique downstream unit assignments once',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.inputBasis='passport';p.equipmentUnits[0].electrical.inputSnapshot=snap('load',{inputKind:'activeInput',network:'singlePhaseAC',powerW:150,voltageV:230,cosPhi:1,simultaneity:1});
  const r=call('equipmentInputLoadRows',p,{unitIds:['1','2','3']},context);assert.equal(r.powerW,150);assert.deepEqual(r.rows.map(row=>row.unitId),['1']);
});
test('alias targets and multiple input functions cannot silently double count or claim whole-unit coverage',()=>{
  const p=fixture();p.driverBindings.push({id:'3',outputFunctionId:'1',lineId:'1',target:{kind:'markPort',markId:'2',nodeId:'2',portId:'2'},evidence:{status:'verified',source:'F'}});
  const adapter={...context,readTargetLoad:()=>({snapshot:load(80),powerW:80,missing:[],unitId:'2',key:'equipmentUnits:2'})};let r=call('equipmentDriverReport',p,'1',adapter);assert.equal(r.inputPowerW,null);assert.equal(r.ambiguous,true);assert.deepEqual(r.coveredTargets,[]);
  const q=fixture();q.equipmentFunctions.push({...structuredClone(q.equipmentFunctions[1]),id:'4'});r=call('equipmentInputLoadRows',q,{unitIds:['1','2','3']},context);assert.equal(r.powerW,null);assert.equal(r.ambiguous,true);assert.deepEqual(r.coveredTargets,[]);
});
test('derived input and legacy hosts compare electrical fields and quantity in both public readers',()=>{
  for(const change of [p=>p.routingNodes[0].data.loadSnapshot=snap('load',{inputKind:'activeInput',network:'dc',powerW:150,voltageV:24,cosPhi:1,simultaneity:1}),p=>p.routingNodes[0].data.loadQuantity=2]){
    const p=fixture();change(p);const row=call('equipmentUnitLoad',p,'1',context),report=call('equipmentDriverReport',p,'1',context);assert.equal(row.powerW,null);assert.equal(row.ambiguous,true);assert.equal(report.inputPowerW,null);assert.equal(report.ambiguous,true);
  }
});
test('one declared DC contact and incomplete path cannot produce a complete unit-load result',()=>{
  const p=fixture();p.routingNodes[1].ports[0].requiredSignals=['+'];assert.notEqual(call('equipmentDriverReport',p,'1',context).topology.status,'complete');
  const q=fixture();q.routingCables=[];const row=call('equipmentUnitLoad',q,'1',context);assert.equal(row.powerW,150);assert.ok(row.missing.length>0);
});
test('malformed imported passport sources are diagnostic data rather than runtime exceptions',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.driverSnapshot.source.document=42;
  const report=call('equipmentDriverReport',p,'1',context);assert.notEqual(report.compatibility.status,'pass');assert.ok(report.problems.some(row=>row.code==='recordInvalid'));
});

test('direct two-wire paths to CC loads do not prove a series circuit inside the devices',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.driverSnapshot=snap('powerSupply',{outputKind:'CC',outputCurrentA:.35,minimumOutputVoltageV:30,maximumOutputVoltageV:45,ratedPowerW:20,ratedCurrentA:.35,efficiency:.8,channelCount:1,channelsIndependent:true});
  p.equipmentFunctions[0].electrical.snapshot=snap('driverChannel',{outputKind:'CC',outputCurrentA:.35,minimumOutputVoltageV:30,maximumOutputVoltageV:45,ratedPowerW:20,ratedCurrentA:.35,fanout:'series',simultaneity:1});
  for(const id of ['2','3']){const snapshot=snap('load',{inputKind:'current',network:'dc',supplyKind:'CC',currentA:.35,minimumVoltageV:18,maximumVoltageV:21,simultaneity:1});p.equipmentUnits.find(row=>row.id===id).electrical.inputSnapshot=snapshot;p.equipmentFunctions.find(row=>row.id===id).electrical.snapshot=snapshot;}
  const report=call('equipmentDriverReport',p,'1',context);assert.equal(report.compatibility.status,'pass');assert.notEqual(report.topology.status,'complete');assert.notEqual(report.status,'pass');assert.ok(report.problems.some(row=>row.code==='ccContinuityUnknown'));
});
test('an unverified driver input passport keeps the complete report partial despite known 150 W',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.inputSnapshot.source.status='draft';const report=call('equipmentDriverReport',p,'1',context);assert.equal(report.inputPowerW,150);assert.notEqual(report.status,'pass');assert.ok(report.missing.includes('inputSnapshot.source'));
});

test('derived input agrees with an equivalent legacy active-output passport through the common watt reader',()=>{
  const p=fixture();p.routingNodes[0].data.loadSnapshot=snap('load',{inputKind:'activeOutput',network:'singlePhaseAC',powerW:120,efficiency:.8,voltageV:230,cosPhi:1,simultaneity:1});
  const row=call('equipmentUnitLoad',p,'1',context);assert.equal(row.powerW,150);assert.equal(row.ambiguous,false);
});
