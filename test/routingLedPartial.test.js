import test from 'node:test';
import assert from 'node:assert/strict';
import * as calc from '../src/routing/calculations.js';

const names={mono:['mono'],cct:['cw','ww'],rgb:['r','g','b'],rgbw:['r','g','b','w'],rgbcct:['r','g','b','cw','ww']};
function partialFixture(mode='cct'){
 const channels=names[mode],source={document:'Независимый синтетический паспорт T10',revision:'1',page:'1'};
 const snap=(family,data)=>({family,source,data});
 const from={nodeId:'1',portId:'1'},to={nodeId:'2',portId:'2'};
 const cable={id:'1',label:'DC',status:'connected',from,to,roles:[{lineId:'1',coreMap:['common',...channels].map(functionName=>({core:functionName,function:functionName,from:{...from,signal:functionName},to:{...to,signal:functionName}}))}],walk:[{segmentId:'1',reverse:false}],routeMm:10000,allowanceResolved:Object.fromEntries(['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm','purchasePercent'].map(k=>[k,{value:0,source:'project'}])),profileSnapshot:snap('cable',{execution:'Тест DC',material:'Cu',ratedVoltageV:300,maximumTemperatureC:70,dcConditionsConfirmed:true,dcMethod:'B2',dcAmbientMaxC:30,dcCircuitsMax:1,dcLoadedConductors:channels.length+1,cores:['common',...channels].map(label=>({label,function:label,material:'Cu',sectionMm2:1.5,r20OhmKm:10,temperatureC:20,dcAmpacityA:10,shortCircuitWithstandA2s:100}))})};
 return {version:1,selection:{},cables:[cable],lines:[{id:'1',label:'DC',system:'ledDc',source:from,members:[to],settings:{}}],nodes:[{id:'1',label:'БП',kind:'powerSupply',ports:[{id:'1',kind:'dcOutput'}],data:{powerSupplySnapshot:snap('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:240,ratedCurrentA:10,availablePowerW:240,availableCurrentA:10,powerReservePercent:0,ambientC:30,minimumAmbientC:0,maximumAmbientC:40,cooling:'free',control:'direct',accessible:true,outputProtection:'continuousLimit',currentLimitA:10,outputFaultEnergyA2s:50,dcProtectionConfirmed:true,inputKind:'activeOutput',inputVoltageV:230,efficiency:0.8,powerFactor:1,inrushA:0,inrushMs:0}),ledConditions:{ambientC:30,cooling:'free',accessible:true}}},{id:'2',label:'Ввод',kind:'ledFeed',ports:[{id:'2',kind:'dcInput'}],data:{alongMm:0}}],segments:[{id:'1',installationProfileSnapshot:snap('installation',{method:'B2',ambientC:30,circuits:1,confirmed:true})}],sections:[{id:'1',markId:'1',start:{alongMm:0},end:{alongMm:5000},feedNodeIds:['2'],powerSupplyNodeId:'1',channelMap:[],calculation:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:'2',fraction:1}]},geometry:{lengthMm:5000,feedPoints:[{nodeId:'2',alongMm:0}],problems:[]},profileSnapshot:snap('led',{mode,voltageV:24,powerBasis:'perChannelPower',channels:channels.map(label=>({label,powerPerMeterW:4.8})),simultaneityMode:'allChannels',cutStepMm:100,maximumLengthM:5,allowedFeeds:'singleEnd',control:'direct',voltageDropPercent:5})}],settings:{},geometryProblems:[]};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);

test('T10: рез/предельная длина/схема не исправляют ручные вводы, внутренняя модель отдельна',()=>{
 const input=partialFixture(),section=input.sections[0],data=section.profileSnapshot.data;
 Object.assign(data,{internalModel:'documentedBound',internalModelConfirmed:true,internalDropV:.1,internalMaximumLengthM:5,internalMaximumCurrentA:2,internalFeedScheme:'singleEnd'});
 let r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledInternalModel').status,'pass');assert.equal(r.values.sections[0].internalVerified,true);
 section.start.alongMm=50;data.maximumLengthM=4;data.allowedFeeds='bothEnds';const before=structuredClone(input);r=calc.calculateLedSupply(input);
 for(const reason of ['ledCutStep','ledMaximumLength','ledFeedScheme'])assert.equal(r.checks.find(c=>c.reason===reason).status,'fail',reason);assert.equal(r.status,'invalid');assert.deepEqual(input,before);
 delete data.internalModel;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledInternalModel').status,'incomplete');
});

test('T10: неизвестные/NaN/отрицательные входы адресны; объединение выходов БП запрещено',()=>{
 const input=partialFixture();input.sections[0].profileSnapshot.data.channels[0].powerPerMeterW=NaN;
 let r=calc.calculateLedSupply(input);assert.equal(r.status,'invalid');assert.ok(r.checks.some(c=>c.reason==='invalidInput'&&c.refs.some(ref=>ref.collection==='routingLedSections')));
 input.sections[0].profileSnapshot.data.channels[0].powerPerMeterW=4.8;
 const second=structuredClone(input.nodes[0]);second.id='3';second.ports[0].id='3';input.nodes.push(second);
 const cable=structuredClone(input.cables[0]);cable.id='2';cable.from={nodeId:'3',portId:'3'};cable.roles[0].coreMap.forEach(m=>m.from={...cable.from,signal:m.function});input.cables.push(cable);
 r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledParallelSupplies').status,'fail');
});

test('T10: явный LED-снимок переносится общей моделью, ZIP/merge/удаление и stale по реальным входам',async()=>{
 assert.equal(typeof calc.buildLedSupplyReport,'function','нужен явный снимок LED');
 const model=await import('../src/model.js'),{routingLedHostStamp}=await import('../src/routing/geometry.js'),{routingLedCalculationPatch}=await import('../src/routing/model.js');
 const made=model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000});let p=model.setPlanScale(made.project,made.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;p=model.setPlanOrigin(p,made.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const added=model.addMark(p,{schemeId:made.scheme.id,typeId:p.markTypes.find(t=>t.code==='Л').id,kind:'line',points:[{x:0,y:0},{x:.5,y:0}]});p=model.updateMark(added.project,added.mark.id,{heightAboveFloor:1000}).project;const stamp=routingLedHostStamp(p,added.mark.id),position={xMm:0,yMm:0,zRef:'floor',offsetMm:1000};
 p=model.setRoutingLedFeeds(p,{markId:added.mark.id,start:{alongMm:0,hostGeometryStamp:stamp},end:{alongMm:5000,hostGeometryStamp:stamp},feeds:[{alongMm:0,hostGeometryStamp:stamp,position}],powerSupply:{label:'БП',schemeId:made.scheme.id,position:{...position,xMm:-1000}},controller:null,profileSnapshot:partialFixture().sections[0].profileSnapshot,channelMap:[]}).project;
 const section=p.routingLedSections[0],feed=section.feedNodeIds[0],supply=p.routingNodes.find(n=>n.kind==='powerSupply');
 p=model.applyRoutingPatch(p,routingLedCalculationPatch(p,{sectionId:section.id,data:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:feed,fraction:1}]}}).patch).project;
 p=model.createRoutingLine(p,{label:'DC',system:'ledDc',source:{nodeId:supply.id,portId:supply.ports[1].id},recipients:[{nodeId:feed,portId:p.routingNodes.find(n=>n.id===feed).ports[0].id}]}).project;
 const profile={id:'1',label:'DC',family:'protection',revision:1,data:{currentKind:'DC'},source:{document:'Тест'}};p=model.applyRoutingPatch(p,{put:{routingProfiles:[profile],routingCables:[{...p.routingCables[0],dcProtectionSnapshot:profile}]}}).project;
 const report=calc.buildLedSupplyReport(p,{sectionIds:[section.id]},undefined,{createdAt:'2026-12-03T12:00:00Z'});p=model.applyRoutingPatch(p,{put:{routingReports:[report]}}).project;assert.equal(calc.routingLedReportState(p,p.routingReports[0]),'current');
 const moved=model.idsReplace(p,{routingNodes:{[supply.id]:'91',[feed]:'92'},routingPorts:{[supply.ports[1].id]:'81'},routingLedSections:{[section.id]:'71'},routingCables:{'1':'61'},routingProfiles:{'1':'51'}}).project;
 const snap=moved.routingReports[0].inputSnapshot;assert.equal(snap.sections[0].id,'71');assert.equal(snap.sections[0].calculation.feedShares[0].nodeId,'92');assert.equal(snap.cables[0].id,'61');assert.equal(snap.cables[0].dcProtectionSnapshot.id,'51');assert.deepEqual(snap.selection.sectionIds,['71']);assert.equal(moved.routingReports[0].results.calculation.values.sections[0].ref.id,'71');assert.equal(calc.routingLedReportState(moved,moved.routingReports[0]),'stale');
 const {packProject,unpackProject}=await import('../src/projectFile.js'),opened=(await unpackProject(await packProject(p,new Map()))).project;assert.deepEqual(opened.routingReports,p.routingReports);assert.equal(calc.routingLedReportState(opened,opened.routingReports[0]),'current');
 const changed=model.applyRoutingPatch(p,{put:{routingNodes:[{...supply,position:{...supply.position,xMm:-2000}}]}}).project;assert.equal(calc.routingLedReportState(changed,changed.routingReports[0]),'stale');assert.equal(calc.routingLedReportState(p,p.routingReports[0]),'current');
 const {mergeProjects}=await import('../src/merge.js');const theirs=structuredClone(p);theirs.routingNodes[0].label='Другой БП';const merged=mergeProjects(p,theirs,null,{winner:'ours'}).project;for(const s of merged.routingLedSections)assert.ok(merged.routingNodes.some(n=>n.id===s.calculation.feedShares[0].nodeId));
 const removed=model.applyRoutingPatch(p,{remove:{routingNodes:[feed],routingProfiles:['1']}}).project;assert.equal(removed.routingLedSections[0].calculation.feedShares[0].nodeId,'0');assert.equal(removed.routingReports[0].inputSnapshot.sections[0].calculation.feedShares[0].nodeId,'0');assert.equal(removed.routingCables[0].dcProtectionSnapshot.id,'0');assert.equal(removed.routingReports[0].inputSnapshot.cables[0].dcProtectionSnapshot.id,'0');
});

test('T10: отсутствующий вход и неизвестный режим не падают; геометрическая проблема не даёт complete',()=>{
 assert.equal(calc.calculateLedSupply().status,'partial');
 const input=partialFixture();input.sections[0].profileSnapshot.data.mode='__proto__';assert.equal(calc.calculateLedSupply(input).status,'partial');
 input.sections[0].profileSnapshot.data.mode='cct';input.geometryProblems=[{code:'hostStale',refs:[{collection:'routingCables',id:'1'}]}];assert.ok(calc.calculateLedSupply(input).checks.some(c=>c.reason==='geometryRequired'));
});

test('T10: явно неверная доля единственного feed не заменяется единицей',()=>{const input=partialFixture();input.sections[0].calculation.feedShares[0].fraction=.5;const r=calc.calculateLedSupply(input);assert.equal(r.status,'invalid');assert.equal(r.values.sections[0].feeds[0].channels[0].currentA,null);});

test('T10: арифметическое переполнение не попадает в результат как Infinity; неизвестный режим не даёт нулевую нагрузку',()=>{
 const input=partialFixture();input.sections[0].profileSnapshot.data.channels.forEach(c=>c.powerPerMeterW=Number.MAX_VALUE);let r=calc.calculateLedSupply(input);assert.equal(r.status,'invalid');
 const inspect=value=>{if(typeof value==='number')assert.ok(Number.isFinite(value));else if(value&&typeof value==='object')Object.values(value).forEach(inspect);};inspect(r);
 input.sections[0].profileSnapshot.data.mode='unknown';r=calc.calculateLedSupply(input);assert.equal(r.values.sections[0].powerW,null);assert.equal(r.values.sections[0].commonCurrentA,null);
});
