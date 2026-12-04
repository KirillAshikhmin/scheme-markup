import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as planner from '../src/routing/planner.js';
import { routingLedHostStamp, routingCablePath } from '../src/routing/geometry.js';
import { buildCalculationInput, calculateLedSupply, buildLedSupplyReport, routingLedReportState } from '../src/routing/calculations.js';

// Three independent 2 m / 40 W strips; an 80 W source needs two units.
function fixture() {
 const made=model.addScheme(model.createProject(),{name:'T11',width:1000,height:1000});
 let p=model.setPlanScale(made.project,'1',{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=model.setPlanOrigin(p,'1',{at:{x:0,y:0},turn:0}).project;p=model.setSchemeWallHeight(p,'1',3000).project;
 const room=model.addRoom(p,{name:'T11'});p=model.addOutline(room.project,{schemeId:'1',roomId:room.room.id,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]}).project;
 const source={document:'Синтетический паспорт T11',revision:'1',page:'1'};
 const snap=(family,data)=>({family,label:'Тест '+family,revision:1,source,data});
 const position=(xMm,yMm)=>({xMm,yMm,zRef:'floor',offsetMm:0});
 const supply=snap('powerSupply',{componentKind:'supply',outputKind:'CV',outputVoltageV:24,ratedPowerW:80,ratedCurrentA:4,availablePowerW:80,availableCurrentA:4,powerReservePercent:0,ambientC:30,minimumAmbientC:0,maximumAmbientC:40,cooling:'free',control:'direct',accessible:true,outputProtection:'continuousLimit',currentLimitA:4,outputFaultEnergyA2s:50,dcProtectionConfirmed:true,inputKind:'activeOutput',inputVoltageV:230,efficiency:.8,powerFactor:1,inrushA:0,inrushMs:0,thirdHarmonicPercent:0,leakageMa:0,requiredRcdType:'A',widthMm:100,depthMm:60,heightMm:40});
 const ac=snap('cable',{execution:'Тест AC',ratedVoltageV:450,material:'Cu',insulation:'PVC',conductorShapeConfirmed:true,maximumTemperatureC:70,resistanceModelConfirmed:true,resistanceMinC:20,resistanceMaxC:90,soldered:false,conductorConditionsConfirmed:true,cores:['L','N','PE'].map(label=>({label,function:label,material:'Cu',sectionMm2:2.5,r20OhmKm:10,alphaPerC:.004,xOhmKm:0,temperatureC:70,faultTemperatureC:70}))});
 const dc=snap('cable',{execution:'Тест DC',material:'Cu',ratedVoltageV:300,maximumTemperatureC:70,dcConditionsConfirmed:true,dcMethod:'B2',dcAmbientMaxC:30,dcCircuitsMax:1,dcLoadedConductors:2,cores:['common','mono'].map(label=>({label,function:label,material:'Cu',sectionMm2:1.5,r20OhmKm:10,temperatureC:20,dcAmpacityA:10,shortCircuitWithstandA2s:100}))});
 const installation=snap('installation',{method:'B2',medium:'air',ambientC:30,arrangement:'bunched',circuits:1,sameType:true,equallyLoaded:true,spacingConditionConfirmed:true,confirmed:true,thermalInsulation:'none'});
 const electrical={earthing:'TN-S',u0V:230,frequencyHz:50,continuousDuty:true,sinusoidal:true,significantHigherHarmonics:false,purpose:'socket',building:'residential',dwellingHouse:false,bathroom:false,includesSockets:true,voltageOrigin:'buildingIntake',supplyLengthM:20,upstreamDropV:1.2,cmin:.95,zSourceROhm:.2,zSourceXOhm:0,faultCurrentMaxA:3000,leakageWaveform:'sine',source:'Синтетический ввод'};
 const protection=snap('protection',{kind:'rcbo',standard:'IEC61009-1',curve:'B',ratedA:16,ratedVoltageV:230,breakingCapacityA:6000,poles:2,deltaMa:30,rcdType:'A',delay:'general',calibrationC:30,conditionsConfirmed:true,I2tA2s:10000,energyDurationS:.1,energyMaxFaultA:3000,energyConditionsConfirmed:true});
 const nodes=[{id:'1',label:'Щит',kind:'port',schemeId:'1',position:position(500,500),ports:[{id:'1',label:'AC',kind:'power',signals:[]}]},{id:'2',label:'БП 1',kind:'powerSupply',schemeId:'1',position:position(1500,1500),ports:[{id:'2',label:'AC',kind:'acInput',signals:[]},{id:'3',label:'DC',kind:'dcOutput',signals:[]}],data:{powerSupplySnapshot:supply,ledConditions:{ambientC:30,cooling:'free',accessible:true}}}];
 const lines=[{id:'1',label:'AC',system:'power',topology:'star',source:{nodeId:'1',portId:'1'},members:[{nodeId:'2',portId:'2'}],settings:{mount:{zRef:'floor',offsetMm:0},electrical,protectionSnapshot:protection,loadSource:'equipment'},review:{}}];
 const segments=[{id:'1',fromNodeId:'1',toNodeId:'2',locked:false,installationProfileSnapshot:installation}];
 const cables=[{id:'1',label:'AC',from:lines[0].source,to:lines[0].members[0],walk:[{segmentId:'1',reverse:false}],roles:[{lineId:'1',coreMap:[]}],status:'connected',profileSnapshot:ac,allowance:{},review:{}}];
 const sections=[];
 for(let i=0;i<3;i++){
   const x=[2500,6000,6500][i],y=[2000,6500,3000][i];
   const marked=model.addMark(p,{schemeId:'1',typeId:p.markTypes.find(t=>t.code==='Л').id,kind:'line',points:[{x:x/10000,y:y/10000},{x:(x+2000)/10000,y:y/10000}]});p=model.updateMark(marked.project,marked.mark.id,{heightAboveFloor:0}).project;
   const id=String(i+3),portId=String(i+4),lineId=String(i+2),stamp=routingLedHostStamp(p,marked.mark.id),from={nodeId:'2',portId:'3'},to={nodeId:id,portId};
   nodes.push({id,label:'Подача '+(i+1),kind:'ledFeed',schemeId:'1',position:position(x,y),host:{markId:marked.mark.id,binding:'ledAlong'},ports:[{id:portId,label:'DC',kind:'dcInput',signals:[]}],data:{alongMm:0,hostGeometryStamp:stamp}});
   lines.push({id:lineId,label:'DC '+(i+1),system:'ledDc',topology:'star',source:from,members:[to],settings:{mount:{zRef:'floor',offsetMm:0}},review:{}});
   segments.push({id:lineId,fromNodeId:'2',toNodeId:id,locked:false,installationProfileSnapshot:installation});
   cables.push({id:lineId,label:'DC '+(i+1),from,to,walk:[{segmentId:lineId,reverse:false}],roles:[{lineId,coreMap:['common','mono'].map(label=>({core:label,function:label,from:{...from,signal:label},to:{...to,signal:label}}))}],status:'connected',profileSnapshot:dc,allowance:{},review:{}});
   sections.push({id:String(i+1),markId:marked.mark.id,start:{alongMm:0,hostGeometryStamp:stamp},end:{alongMm:2000,hostGeometryStamp:stamp},feedNodeIds:[id],powerSupplyNodeId:'2',channelMap:[],calculation:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:id,fraction:1}],source:'Один ввод'},profileSnapshot:snap('led',{mode:'mono',voltageV:24,powerBasis:'perChannelPower',channels:[{label:'mono',powerPerMeterW:20}],simultaneityMode:'allChannels',cutStepMm:100,maximumLengthM:5,allowedFeeds:'singleEnd',control:'direct',voltageDropPercent:10,internalModel:'documentedBound',internalModelConfirmed:true,internalDropV:.1,internalMaximumLengthM:5,internalMaximumCurrentA:5,internalFeedScheme:'singleEnd'})});
 }
 const constraints=[1500,6500].map((v,i)=>({id:String(i+1),label:'Место '+(i+1),kind:'equipmentZone',schemeId:'1',geometry:{pointsMm:[{x:v-500,y:v-500},{x:v+500,y:v-500},{x:v+500,y:v+500},{x:v-500,y:v+500}]},settings:{fullHeight:true,position:position(v,v),widthMm:500,depthMm:300,heightMm:200,ambientC:30,cooling:'free',accessible:true},confirmation:{}}));
 const result=model.applyRoutingPatch(p,{put:{routingNodes:nodes,routingLines:lines,routingSegments:segments,routingCables:cables,routingLedSections:sections,routingConstraints:constraints},settings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0,purchasePercent:0,systemDistanceMm:0}});assert.deepEqual(result.problems,[]);return result.project;
}

test('T11: два разрешённых места / три ленты: реальные AC/DC пути, полная нагрузка, отдельные БП',async()=>{
 assert.equal(typeof planner.proposePowerSupplyPlacement,'function','отсутствует публичное предложение БП');
 const p=fixture(),before=structuredClone(p),input=planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:2}}).input;
 const r=await planner.proposePowerSupplyPlacement(input);assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));assert.ok(r.variants.length>1,'нужны сравнимые варианты');
 assert.deepEqual(p,before);assert.equal(r.preview.calculation.status,'complete');
 assert.equal(r.preview.assignments.length,3);assert.equal(r.preview.powerSupplies.filter(s=>s.additional).length,1);
 assert.equal(r.preview.calculation.values.supplies.reduce((sum,s)=>sum+s.loadW,0),120);
 assert.ok(r.preview.routes.some(r=>r.system==='power'));assert.ok(r.preview.routes.some(r=>r.system==='ledDc'));
 const applied=model.applyRoutingProposal(p,r);assert.deepEqual(applied.problems,[]);assert.ok(applied.changed);
 for(const s of applied.project.routingLedSections){const original=p.routingLedSections.find(row=>row.id===s.id);assert.deepEqual({...s,powerSupplyNodeId:original.powerSupplyNodeId},original);}
 for(const n of p.routingNodes.filter(n=>n.kind==='ledFeed'))assert.deepEqual(applied.project.routingNodes.find(row=>row.id===n.id),n);
 for(const route of r.preview.routes)assert.ok(routingCablePath(applied.project,route.cableId).lengthMm>0);
 assert.equal(calculateLedSupply(buildCalculationInput(applied.project).input).status,'complete');
 assert.equal(model.applyRoutingProposal(applied.project,r).changed,false);
});

test('T11: исчерпание лимита не выдаёт найденный префикс за завершённое предложение',async()=>{
 const p=fixture();const r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:2}}).input,{maxCandidates:1});
 assert.equal(r.status,'resourceLimit');assert.equal(r.patch,null);assert.ok(r.diagnostics.length);
});

test('T11: дополнительные БП не накладываются на оставшийся существующий корпус',async()=>{
 const p=fixture(),r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:2}}).input);
 for(const variant of r.variants){const applied=model.applyRoutingProposal(p,variant);assert.deepEqual(applied.problems,[]);const nodes=applied.project.routingNodes.filter(n=>n.kind==='powerSupply');
   for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++)assert.ok(nodes[i].schemeId!==nodes[j].schemeId||Math.abs(nodes[i].position.xMm-nodes[j].position.xMm)>=100||Math.abs(nodes[i].position.yMm-nodes[j].position.yMm)>=60,'два корпуса занимают одно место');}
});

test('T11: явно выбранный отсутствующий паспорт не подменяется паспортом образца',async()=>{
 const p=fixture(),r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:2,profileIds:['999']}}).input);
 assert.equal(r.status,'blocked');assert.equal(r.patch,null);assert.ok(r.diagnostics.some(d=>d.code==='placementPassport'));
});

test('T11: паспорт120W выигрывает у двух60W; три30W дают90W/3,75A без потери соседних секций',async()=>{
 let p=fixture();p.routingLedSections.forEach(s=>s.profileSnapshot.data.channels[0].powerPerMeterW=15);p.routingNodes[1].data.powerSupplySnapshot.data.ratedPowerW=60;p.routingNodes[1].data.powerSupplySnapshot.data.availablePowerW=60;
 const sixty={...structuredClone(p.routingNodes[1].data.powerSupplySnapshot),id:'1',label:'60 W'},large={...structuredClone(sixty),id:'2',label:'120 W'};large.data.ratedPowerW=120;large.data.availablePowerW=120;large.data.ratedCurrentA=5;large.data.availableCurrentA=5;
 p=model.applyRoutingPatch(p,{put:{routingProfiles:[sixty,large]}}).project;
 const r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{sectionIds:['1'],powerSupplyPlacement:{templateNodeId:'2',maxAdditional:2,profileIds:['1','2']}}).input);
 assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));assert.equal(r.preview.cost[0],0);assert.equal(r.preview.powerSupplies.length,1);assert.equal(r.preview.powerSupplies[0].profileLabel,'120 W');assert.equal(r.preview.calculation.values.supplies[0].loadW,90);assert.equal(r.preview.calculation.values.supplies[0].requiredCurrentA,3.75);
});

test('T11: фиксация, отмена, stale и перенос сохраняют все ручные данные; partial остаётся отказом',async()=>{
 const p=fixture();p.routingLedSections[0].powerSupplyLocked=true;p.routingNodes[1].data.placementLocked=true;
 const before=structuredClone(p),input=planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1,movableNodeIds:['2']}}).input;
 const abort=new AbortController();const cancelled=await planner.proposePowerSupplyPlacement(input,{signal:abort.signal,onProgress:()=>abort.abort()});assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.patch,null);assert.deepEqual(p,before);
 const r=await planner.proposePowerSupplyPlacement(input);assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));
 const accepted=model.applyRoutingProposal(p,r);assert.deepEqual(accepted.problems,[]);assert.equal(accepted.project.routingLedSections[0].powerSupplyNodeId,'2');assert.deepEqual(accepted.project.routingNodes.find(n=>n.id==='2'),p.routingNodes[1]);
 const node=accepted.project.routingNodes.find(n=>n.id==='2'),report=buildLedSupplyReport(accepted.project);
 const moved=model.applyRoutingPatch(accepted.project,{put:{routingNodes:[{...node,position:{...node.position,xMm:node.position.xMm+100}}]}}).project;
 assert.equal(routingLedReportState(moved,report),'stale');assert.equal(model.applyRoutingProposal(moved,r).changed,false);
 const noInternal=structuredClone(p);delete noInternal.routingLedSections[0].profileSnapshot.data.internalModel;
 const incomplete=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(noInternal,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);assert.equal(incomplete.status,'ready');assert.equal(incomplete.preview.placementStatus,'draft');assert.equal(incomplete.preview.calculation.status,'partial');assert.ok(incomplete.preview.preliminaryChecks.some(c=>c.reason==='ledInternalModel'));const draft=model.applyRoutingProposal(noInternal,incomplete);assert.deepEqual(draft.problems,[]);assert.equal(buildLedSupplyReport(draft.project).issuedState,'draft');
});

test('T11: недоступная ближняя зона, нехватка габаритов и запрет маршрута дают адресные причины',async()=>{
 const p=fixture(),old=p.routingNodes[1];old.position={...p.routingConstraints[1].settings.position};old.data.powerSupplySnapshot.data.ratedPowerW=160;old.data.powerSupplySnapshot.data.availablePowerW=160;old.data.powerSupplySnapshot.data.ratedCurrentA=8;old.data.powerSupplySnapshot.data.availableCurrentA=8;
 p.routingConstraints[0].settings.accessible=false;
 let r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{movableNodeIds:['2']}}).input);assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));assert.ok(r.preview.powerSupplies.every(n=>n.zoneId==='2'));assert.ok(r.preview.rejections.some(d=>d.code==='placementConditions'));
 const unknown=structuredClone(p);unknown.routingConstraints[1].settings.accessible=null;r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(unknown).input);assert.equal(r.status,'blocked');assert.equal(r.patch,null);assert.ok(r.diagnostics.some(d=>d.refs.some(ref=>ref.id==='2')&&d.code==='placementConditions'));
 const tiny=structuredClone(p);tiny.routingConstraints[1].settings.widthMm=1;r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(tiny).input);assert.equal(r.status,'blocked');assert.ok(r.diagnostics.some(d=>d.code==='placementDimensions'));
 const noPath=model.applyRoutingPatch(p,{put:{routingConstraints:[{id:'3',kind:'forbiddenZone',schemeId:'1',geometry:{pointsMm:[{x:6000,y:6000},{x:7000,y:6000},{x:7000,y:7000},{x:6000,y:7000}]},settings:{fullHeight:true},confirmation:{}}]}}).project;r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(noPath).input);assert.equal(r.status,'blocked');assert.equal(r.patch,null);assert.ok(r.diagnostics.some(d=>['plannerNoPath','forbidden'].includes(d.code)));
});

test('T11: чужая неподключённая цепь и её старый отчёт не блокируют зависимый расчёт БП',async()=>{
 let p=fixture();const end=xMm=>({schemeId:'1',label:'Чужой узел',position:{xMm,yMm:9000,zRef:'floor',offsetMm:0}});
 p=model.createRoutingLine(p,{label:'Независимая незавершённая цепь',system:'power',source:end(8000),recipients:[end(9000)]}).project;
 p=model.applyRoutingPatch(p,{put:{routingCables:[{...p.routingCables.at(-1),walk:[]}]}}).project;
 const r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);
 assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));assert.equal(r.preview.calculation.status,'complete');assert.equal(r.preview.calculation.values.supplies.reduce((sum,s)=>sum+s.loadW,0),120);
});

test('T11: выбранный участок включает соседние нагрузки своего БП, отдельный незаполненный LED-черновик не блокирует',async()=>{
 let p=fixture();p=model.applyRoutingPatch(p,{put:{routingLedSections:[{...structuredClone(p.routingLedSections[0]),id:'4',powerSupplyNodeId:'0',feedNodeIds:[],profileSnapshot:{data:{}}}]}}).project;
 const r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{sectionIds:['1'],powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);
 assert.equal(r.status,'ready',JSON.stringify(r.diagnostics));assert.equal(r.preview.calculation.values.sections.length,3);assert.equal(r.preview.calculation.values.supplies.reduce((sum,s)=>sum+s.loadW,0),120);
 const accepted=model.applyRoutingProposal(p,r);assert.deepEqual(accepted.problems,[]);assert.deepEqual(accepted.project.routingLedSections.find(s=>s.id==='4'),p.routingLedSections.find(s=>s.id==='4'));
});

test('T11 D03: unknown напряжение, DC-защита или путь не прикрываются неизвестной внутренней моделью',async()=>{
 for(const corrupt of [p=>delete p.routingLedSections[0].profileSnapshot.data.voltageV,p=>delete p.routingNodes[1].data.powerSupplySnapshot.data.dcProtectionConfirmed,p=>p.routingCables[1].roles[0].coreMap=[]]){
   const p=fixture();delete p.routingLedSections[0].profileSnapshot.data.internalModel;corrupt(p);
   const r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);assert.equal(r.status,'blocked');assert.equal(r.patch,null);assert.ok(r.diagnostics.length);
 }
});

test('T11 D03: подделка проверенного расчёта или зоны не проходит авторитетный пересчёт на apply',async()=>{
 const p=fixture(),r=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);
 const {routingInputStamp}=await import('../src/routing/model.js');
 const altered=structuredClone(r);altered.patch.put.routingNodes.find(n=>n.kind==='powerSupply').data.powerSupplySnapshot.data.dcProtectionConfirmed=null;
 altered.proposalStamp=routingInputStamp({sourceStamp:altered.sourceStamp,patch:altered.patch,requiredConfirmations:altered.requiredConfirmations,preview:altered.preview});
 const denied=model.applyRoutingProposal(p,altered);assert.equal(denied.changed,false);assert.equal(denied.project,p);assert.ok(denied.problems.some(d=>d.code==='placementCalculation'));
 const forgedSite=structuredClone(r);forgedSite.preview.powerSupplies[0].zoneId='999';forgedSite.proposalStamp=routingInputStamp({sourceStamp:forgedSite.sourceStamp,patch:forgedSite.patch,requiredConfirmations:forgedSite.requiredConfirmations,preview:forgedSite.preview});assert.equal(model.applyRoutingProposal(p,forgedSite).changed,false);
});

test('T11: новый проход до размеров/подтверждения остаётся ожидающим, apply пересчитывает фактическую геометрию',async()=>{
 const p=model.addWall(fixture(),{schemeId:'1',aMm:{x:5000,y:0},bMm:{x:5000,y:10000},thicknessMm:200}).project;
 const first=await planner.proposePowerSupplyPlacement(planner.buildRoutingInput(p,{powerSupplyPlacement:{templateNodeId:'2',maxAdditional:1}}).input);
 assert.equal(first.status,'ready',JSON.stringify(first.diagnostics));assert.equal(first.preview.placementStatus,'pendingConfirmations');assert.ok(first.requiredConfirmations.length);assert.ok(first.preview.pendingGeometryProblems.length);
 assert.equal(model.applyRoutingProposal(p,first).changed,false);
 const confirmed={...first,confirmations:first.requiredConfirmations.map(c=>({constraintId:c.constraintId,confirmed:true,widthMm:50,heightMm:50}))};
 const applied=model.applyRoutingProposal(p,confirmed);assert.deepEqual(applied.problems,[]);assert.ok(applied.changed);assert.ok(applied.project.routingConstraints.filter(c=>c.kind==='passage').every(c=>c.confirmation.confirmed));
});

test('T11 D03: независимая лента другого допустимого БП входит в область только при выборе этого БП',async()=>{
 let p=fixture();const marked=model.addMark(p,{schemeId:'1',typeId:p.markTypes.find(t=>t.code==='Л').id,kind:'line',points:[{x:.7,y:.75},{x:.9,y:.75}]});p=model.updateMark(marked.project,marked.mark.id,{heightAboveFloor:0}).project;const foreignStamp=routingLedHostStamp(p,marked.mark.id),source=p.routingNodes[1];Object.assign(source.data.powerSupplySnapshot.data,{ratedPowerW:160,availablePowerW:160,ratedCurrentA:8,availableCurrentA:8});
 const foreign=structuredClone(source);foreign.id='6';foreign.label='Независимый БП';foreign.position=structuredClone(p.routingConstraints[1].settings.position);foreign.ports=[{...foreign.ports[0],id:'7'},{...foreign.ports[1],id:'8'}];p.routingNodes.push(foreign);
 const feed=structuredClone(p.routingNodes[2]);feed.id='7';feed.ports[0].id='9';feed.host.markId=marked.mark.id;feed.data.hostGeometryStamp=foreignStamp;feed.position={xMm:7000,yMm:7500,zRef:'floor',offsetMm:0};p.routingNodes.push(feed);
 const section=structuredClone(p.routingLedSections[0]);section.id='4';section.markId=marked.mark.id;section.start.hostGeometryStamp=foreignStamp;section.end.hostGeometryStamp=foreignStamp;section.powerSupplyNodeId='6';section.feedNodeIds=['7'];section.calculation.feedShares[0].nodeId='7';delete section.profileSnapshot.data.voltageV;p.routingLedSections.push(section);
 const acLine=structuredClone(p.routingLines[0]);acLine.id='5';acLine.members=[{nodeId:'6',portId:'7'}];p.routingLines.push(acLine);
 const dcLine=structuredClone(p.routingLines[1]);dcLine.id='6';dcLine.source={nodeId:'6',portId:'8'};dcLine.members=[{nodeId:'7',portId:'9'}];p.routingLines.push(dcLine);
 for(const [id,line,original] of [['5',acLine,p.routingCables[0]],['6',dcLine,p.routingCables[1]]]){
  const cable=structuredClone(original);cable.id=id;cable.from=line.source;cable.to=line.members[0];cable.walk=[{segmentId:id,reverse:false}];cable.roles=[{lineId:line.id,coreMap:original.roles[0].coreMap.map(m=>({...m,from:{...line.source,signal:m.from.signal},to:{...line.members[0],signal:m.to.signal}}))}];p.routingCables.push(cable);
  p.routingSegments.push({id,fromNodeId:cable.from.nodeId,toNodeId:cable.to.nodeId,locked:false,installationProfileSnapshot:structuredClone(p.routingSegments[0].installationProfileSnapshot)});
 }
 const input=()=>planner.buildRoutingInput(p,{sectionIds:['1','2','3']}).input;
 const result=await planner.proposePowerSupplyPlacement(input());assert.equal(result.status,'ready',JSON.stringify(result.diagnostics));assert.equal(result.preview.calculation.status,'complete');assert.deepEqual(result.preview.scopeSectionIds,['1','2','3']);assert.equal(result.preview.calculation.values.supplies[0].loadW,120);
 const accepted=model.applyRoutingProposal(p,result);assert.deepEqual(accepted.problems,[]);assert.deepEqual(accepted.project.routingLedSections.find(s=>s.id==='4'),section);assert.deepEqual(accepted.project.routingNodes.find(n=>n.id==='6'),foreign);
 // Only the foreign supply could now carry the remaining load. Its missing voltage is mandatory.
 Object.assign(source.data.powerSupplySnapshot.data,{ratedPowerW:40,availablePowerW:40});const blocked=await planner.proposePowerSupplyPlacement(input());assert.equal(blocked.status,'blocked');assert.equal(blocked.patch,null);
 section.profileSnapshot.data.voltageV=24;Object.assign(foreign.data.powerSupplySnapshot.data,{ratedPowerW:80,availablePowerW:80});
 assert.equal((await planner.proposePowerSupplyPlacement(input())).status,'blocked','40 W + 80 W cannot carry 120 W selected + 40 W existing load');
 Object.assign(foreign.data.powerSupplySnapshot.data,{ratedPowerW:120,availablePowerW:120});const shared=await planner.proposePowerSupplyPlacement(input());assert.equal(shared.status,'ready',JSON.stringify(shared.diagnostics));assert.equal(shared.preview.calculation.values.supplies.reduce((sum,s)=>sum+s.loadW,0),160);assert.deepEqual(shared.preview.scopeSectionIds,['1','2','3','4']);
 const joined=model.applyRoutingProposal(p,shared);assert.deepEqual(joined.problems,[]);assert.deepEqual(joined.project.routingLedSections.find(s=>s.id==='4'),section);
 // One shared AC protection now supplies both sources, even if the second DC source is not chosen.
 Object.assign(source.data.powerSupplySnapshot.data,{ratedPowerW:160,availablePowerW:160});p.routingLines[0].members.push(acLine.members[0]);p.routingCables.find(c=>c.id==='5').roles[0].lineId='1';p.routingLines=p.routingLines.filter(l=>l.id!=='5');
 const common=await planner.proposePowerSupplyPlacement(input());assert.equal(common.status,'ready',JSON.stringify(common.diagnostics));
 const unchangedSource=common.variants.find(v=>v.preview.assignments.every(a=>a.sectionId!=='4'));assert.ok(unchangedSource,'shared AC load does not force changing its independent DC assignment');assert.equal(unchangedSource.preview.calculation.values.supplies.reduce((sum,s)=>sum+s.loadW,0),160);assert.equal(unchangedSource.preview.calculation.values.sections.length,4);assert.deepEqual(model.applyRoutingProposal(p,unchangedSource).problems,[]);
 delete section.profileSnapshot.data.voltageV;const missingCommon=await planner.proposePowerSupplyPlacement(input());assert.equal(missingCommon.status,'blocked');assert.equal(missingCommon.patch,null);
});
