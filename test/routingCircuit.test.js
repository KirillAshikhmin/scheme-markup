import test from 'node:test';
import assert from 'node:assert/strict';
import * as calculations from '../src/routing/calculations.js';
import {routingRuleSet} from '../src/routing/rules.js';
import * as model from '../src/model.js';

const rules=routingRuleSet();
function inputFor(data={}) {
  const load={inputKind:'activeInput',network:'singlePhaseAC',powerW:2300,voltageV:230,cosPhi:1,simultaneity:1,thirdHarmonicPercent:0,inrushA:0,inrushMs:0,leakageMa:0,requiredRcdType:'A',...data};
  return {version:1,selection:{},cables:[{id:'1',label:'Кабель',status:'connected',from:{nodeId:'1'},to:{nodeId:'2'},roles:[{lineId:'1',coreMap:[]}],walk:[],routeMm:10000,allowanceResolved:Object.fromEntries(['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm','purchasePercent'].map(k=>[k,{value:0,source:'project'}]))}],lines:[{id:'1',label:'Цепь',system:'power',topology:'star',source:{nodeId:'1'},members:[{nodeId:'2'}],settings:{},load:{source:'equipment',entries:[{nodeId:'2',quantity:1,snapshot:{family:'load',data:load}}],missing:[]}}],nodes:[],segments:[],sections:[],settings:{},geometryProblems:[]};
}

test('T09: ток 1P/симметричной3P, входная/полезная мощность и явный паспортный ток',()=>{
  assert.equal(typeof calculations.calculateCircuit,'function','нужен публичный расчёт цепи');
  const one=calculations.calculateCircuit(inputFor(),rules);
  assert.equal(one.values.loadA,10);
  assert.equal(calculations.calculateCircuit(inputFor({efficiency:0.5}),rules).values.loadA,10,'входная мощность не делится на КПД повторно');
  assert.equal(calculations.calculateCircuit(inputFor({inputKind:'activeOutput',efficiency:0.8}),rules).values.loadA,12.5);
  const three=calculations.calculateCircuit(inputFor({network:'balancedThreePhaseAC',balanced:true,powerW:13856.406460551018,voltageV:400,cosPhi:1}),rules);
  assert.ok(Math.abs(three.values.loadA-20)<1e-10);
  assert.equal(calculations.calculateCircuit(inputFor({inputKind:'current',currentA:7}),rules).values.loadA,7);
  assert.equal(one.status,'partial','ток без защиты не делает цепь полной');
});

function fullInput(){
 const input=inputFor(),c=input.cables[0];
 const source={document:'Синтетический независимый паспорт',revision:'1',page:'1'};
 c.walk=[{segmentId:'1',reverse:false},{segmentId:'2',reverse:false}];c.routeMm=20000;
 c.path={spans:[{segmentId:'1',lengthMm:10000},{segmentId:'2',lengthMm:10000}],problems:[]};
 c.profileSnapshot={family:'cable',source,data:{execution:'Тест 3×2,5',ratedVoltageV:450,material:'Cu',insulation:'PVC',conductorShapeConfirmed:true,maximumTemperatureC:70,resistanceModelConfirmed:true,resistanceMinC:20,resistanceMaxC:90,soldered:false,conductorConditionsConfirmed:true,cores:['L','N','PE'].map(label=>({label,function:label,material:'Cu',sectionMm2:2.5,r20OhmKm:10,alphaPerC:0.004,xOhmKm:0,temperatureC:70,faultTemperatureC:70}))}};
 input.segments=[1,2].map(id=>({id:String(id),installationProfileSnapshot:{family:'installation',source,data:{method:'B2',medium:'air',ambientC:id===1?30:40,arrangement:'bunched',circuits:id===1?1:2,sameType:true,equallyLoaded:true,spacingConditionConfirmed:true,confirmed:true,thermalInsulation:'none'}}}));
 input.lines[0].settings={electrical:{earthing:'TN-S',u0V:230,frequencyHz:50,continuousDuty:true,sinusoidal:true,significantHigherHarmonics:false,purpose:'socket',building:'residential',dwellingHouse:false,bathroom:false,includesSockets:true,voltageOrigin:'buildingIntake',supplyLengthM:20,upstreamDropV:1.2,cmin:0.95,zSourceROhm:0.2,zSourceXOhm:0,faultCurrentMaxA:3000,leakageWaveform:'sine',source:'Синтетические условия ввода'},protectionSnapshot:{family:'protection',source,data:{kind:'rcbo',standard:'IEC61009-1',curve:'B',ratedA:16,ratedVoltageV:230,breakingCapacityA:6000,poles:2,deltaMa:30,rcdType:'A',delay:'general',calibrationC:30,conditionsConfirmed:true,I2tA2s:10000,energyDurationS:0.1,energyMaxFaultA:3000,energyConditionsConfirmed:true}}};
 return input;
}

test('T09: худший участок Iz и перегрузка с явной атрибуцией и таблицами',()=>{
 const input=fullInput(),r=calculations.calculateCircuit(input,rules),line=r.values.lines[0];
 assert.ok(Math.abs(line.ampacityA-16.008)<1e-9,'23 A × 0,87 × 0,8 = 16,008 A');
 const overload=r.checks.find(c=>c.ruleId==='overload'&&c.inputs.some(i=>i.name==='Ib'));assert.equal(overload.status,'pass');assert.equal(overload.value,10);
 assert.ok(r.checks.some(c=>c.ruleId==='ampacity'&&c.inputs.some(i=>i.name==='table'&&i.value==='B.52.2')));
 for(const c of r.checks){assert.ok(c.ruleId);assert.ok(c.source);assert.ok(c.version);assert.ok(c.reason);assert.ok(Array.isArray(c.inputs));assert.ok(c.applicability);}
 const before=structuredClone(input);calculations.calculateCircuit(input,rules);assert.deepEqual(input,before);
});

test('T09: ток общей питающей ветви складывается по электрическим связям и фазорам',()=>{
 const input=fullInput(),line=input.lines[0],first=line.load.entries[0];
 first.snapshot.data.powerW=2300;first.snapshot.data.cosPhi=1;
 const second=structuredClone(first);second.nodeId='3';second.snapshot.data.powerW=1380;second.snapshot.data.cosPhi=0.6;
 line.load.entries.push(second);line.members.push({nodeId:'3'});
 const cable=structuredClone(input.cables[0]);cable.id='2';cable.from={nodeId:'2'};cable.to={nodeId:'3'};input.cables.push(cable);
 const result=calculations.calculateCircuit(input,rules);
 assert.ok(Math.abs(result.values.loadA-17.88854381999832)<1e-9,'(10+j0)+(6+j8) = 16+j8 A');
 const currents=result.values.lines[0].coreCurrents;
 assert.ok(Math.abs(currents.find(c=>c.ref.id==='1'&&c.core==='L').currentA-17.88854381999832)<1e-9);
 assert.ok(Math.abs(currents.find(c=>c.ref.id==='2'&&c.core==='L').currentA-10)<1e-9);
});

test('T09: подбор выбирает минимальный проверенный паспорт и объясняет отказы без экстраполяции r',()=>{
 assert.equal(typeof calculations.suggestElectricalCharacteristics,'function');
 const input=fullInput(),cable=structuredClone(input.cables[0].profileSnapshot),protection=structuredClone(input.lines[0].settings.protectionSnapshot);
 const small=structuredClone(cable);small.label='1,5';small.data.cores.forEach(c=>{c.sectionMm2=1.5;c.r20OhmKm=15;});
 const large=structuredClone(cable);large.label='4';large.data.cores.forEach(c=>{c.sectionMm2=4;c.r20OhmKm=7;});
 const ten=structuredClone(protection);ten.data.ratedA=10;
 input.candidates={cables:[large,small,cable],protections:[protection,ten]};
 const before=structuredClone(input),r=calculations.suggestElectricalCharacteristics(input,rules);
 assert.equal(r.status,'complete');assert.equal(r.selected.characteristics.phaseSectionMm2,2.5);assert.equal(r.selected.characteristics.ratedA,10);
 assert.ok(r.variants.some(v=>v.status==='invalid'&&v.reasons.some(c=>c.ruleId==='minimumSection')));assert.deepEqual(input,before);
 input.candidates.cables=[small];const none=calculations.suggestElectricalCharacteristics(input,rules);assert.equal(none.selected,null);assert.ok(none.reasons.length);
});

test('T09: электрический снимок переносит типизированные входы/выходы общей моделью и сохраняет stale/Undo',async()=>{
 const made=model.addScheme(model.createProject({name:'Расчётный снимок'}),{name:'Этаж',width:1000,height:500});
 const endpoint=x=>({schemeId:made.scheme.id,label:'Узел',position:{xMm:x,yMm:0,zRef:'floor',offsetMm:1000}});
 let p=model.createRoutingLine(made.project,{label:'Цепь',system:'power',source:endpoint(0),recipients:[endpoint(1000)]}).project;
 p.routingSettings={startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0,purchasePercent:0};
 p.routingNodes[1].data={loadSnapshot:{id:'1',family:'load',revision:1,data:{inputKind:'activeInput',network:'singlePhaseAC',voltageV:230,powerW:2300,cosPhi:1,simultaneity:1},source:{document:'Тест'}}};
 p.routingProfiles=[{...p.routingNodes[1].data.loadSnapshot,label:'Нагрузка'}];p.counters['#routingProfiles']=1;
 const report=calculations.buildElectricalReport(p,{lineIds:['1']},rules,{createdAt:'2026-12-03T12:00:00Z'});
 const saved=model.applyRoutingPatch(p,{put:{routingReports:[report]}});assert.deepEqual(saved.problems,[]);p=saved.project;
 assert.equal(calculations.routingElectricalReportState(p,p.routingReports[0],rules),'current');
 const moved=model.idsReplace(p,{routingNodes:{'1':'91','2':'92'},routingPorts:{'1':'81','2':'82'},routingCables:{'1':'71'},routingLines:{'1':'61'},routingSegments:{'1':'51'},routingProfiles:{'1':'31'}}).project;
 const snapshot=moved.routingReports[0].inputSnapshot;
 assert.equal(snapshot.cables[0].id,'71');assert.equal(snapshot.cables[0].from.nodeId,'91');assert.equal(snapshot.cables[0].walk[0].segmentId,'51');assert.equal(snapshot.cables[0].path.spans[0].segmentId,'51');
 assert.equal(snapshot.lines[0].load.entries[0].nodeId,'92');assert.equal(snapshot.lines[0].load.entries[0].snapshot.id,'31');assert.equal(snapshot.lines[0].source.portId,'81');assert.equal(snapshot.nodes[0].ports[0].id,'81');assert.deepEqual(snapshot.selection.lineIds,['61']);
 assert.equal(moved.routingReports[0].results.calculation.values.lines[0].ref.id,'61');assert.ok(moved.routingReports[0].results.calculation.checks.some(c=>c.refs.some(ref=>ref.collection==='routingCables'&&ref.id==='71')));
 assert.equal(calculations.routingElectricalReportState(moved,moved.routingReports[0],rules),'stale');
 const changed=model.applyRoutingPatch(p,{put:{routingNodes:[{...p.routingNodes[0],position:{...p.routingNodes[0].position,xMm:100}}]}}).project;
 assert.equal(calculations.routingElectricalReportState(changed,changed.routingReports[0],rules),'stale');assert.equal(calculations.routingElectricalReportState(p,p.routingReports[0],rules),'current');
 const {packProject,unpackProject}=await import('../src/projectFile.js');const packed=await packProject(p,new Map());const reopened=await unpackProject(packed);assert.deepEqual(reopened.project.routingReports,p.routingReports);
});

test('T09: полностью заданная симметричная 3P цепь завершается; несимметрия остаётся частичной',()=>{
 const input=fullInput(),data=input.lines[0].load.entries[0].snapshot.data,p=input.lines[0].settings.protectionSnapshot.data;
 Object.assign(data,{network:'balancedThreePhaseAC',balanced:true,voltageV:400,powerW:5542.562584220407,cosPhi:0.8});
 const base=input.cables[0].profileSnapshot.data.cores[0];input.cables[0].profileSnapshot.data.cores=['L1','L2','L3','N','PE'].map(label=>({...base,label,function:label}));Object.assign(p,{ratedA:10,ratedVoltageV:400,poles:4});
 const r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'complete',JSON.stringify(r.missing));assert.ok(Math.abs(r.values.loadA-10)<1e-9);assert.ok(Math.abs(r.values.lines[0].voltageDropV-3.325537550532244)<1e-9);
 data.balanced=false;assert.equal(calculations.calculateCircuit(input,rules).status,'partial');assert.equal(calculations.calculateCircuit(input,rules).values.loadA,null);
});

test('T09: NaN/Infinity и отрицательные физические величины дают invalid, не JSON с нечислами',()=>{
 const input=fullInput();input.lines[0].settings.electrical.zSourceROhm=NaN;
 const r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'invalid');assert.ok(r.checks.some(c=>c.status==='fail'&&c.reason==='invalidInput'));
 input.lines[0].settings.electrical.zSourceROhm=-0.1;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
});

test('T09: указанное число нагруженных жил выбирает соответствующую таблицу, неподдержанное не зелёное',()=>{
 const input=fullInput();input.cables[0].profileSnapshot.data.loadedConductors=3;
 const r=calculations.calculateCircuit(input,rules);assert.ok(Math.abs(r.values.lines[0].ampacityA-13.92)<1e-10,'20 A × 0,87 × 0,8 для трёх нагруженных');
 input.cables[0].profileSnapshot.data.loadedConductors=4;assert.notEqual(calculations.calculateCircuit(input,rules).status,'complete');
});

test('T09: один резерв не становится проверенной активной электрической цепью',()=>{
 const input=fullInput();input.cables[0].status='reserve';input.lines[0].load={source:'circuitOverride',entries:[],missing:[],inactiveReason:'noConnectedCable'};
 const r=calculations.calculateCircuit(input,rules);assert.equal(r.values.loadA,0);assert.equal(r.status,'partial');assert.ok(r.checks.some(c=>c.reason==='reserveNoLoad'&&c.status==='notApplicable'));
});
