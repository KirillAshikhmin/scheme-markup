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


test('T09: полная TN цепь включает отключение, КЗ, тепловую стойкость, N/PE и УДТ',()=>{
 const input=fullInput(),r=calculations.calculateCircuit(input,rules),v=r.values.lines[0];
 assert.ok(Math.abs(v.faultMinA-321.3235294117647)<1e-9,'0,95 × 230 / (0,2 + 2 × 20 × 0,012)');
 for(const id of ['neutral','PE','breakingCapacity','shortCircuit','faultProtection','disconnection','rcdApplicability']) assert.ok(r.checks.some(c=>c.ruleId===id&&c.status==='pass'),id);
 assert.equal(r.status,'complete',JSON.stringify(r.checks.filter(c=>!['pass','notApplicable'].includes(c.status))));
 input.lines[0].settings.electrical.faultCurrentMaxA=6000;
 input.lines[0].settings.protectionSnapshot.data.energyMaxFaultA=6000;
 assert.equal(calculations.calculateCircuit(input,rules).checks.find(c=>c.ruleId==='breakingCapacity').status,'pass');
 input.lines[0].settings.electrical.faultCurrentMaxA=6000.001;
 assert.equal(calculations.calculateCircuit(input,rules).checks.find(c=>c.ruleId==='breakingCapacity').status,'fail');
 input.lines[0].settings.electrical.faultCurrentMaxA=null;
 const unknown=calculations.calculateCircuit(input,rules);assert.equal(unknown.status,'partial');assert.ok(unknown.missing.includes('faultCurrent'));assert.equal(unknown.values.loadA,10);
});

test('T09: УЗО требует условной стойкости вместе с названным SCPD, а не только Icn автомата',()=>{
 const input=fullInput(),d=input.lines[0].settings.protectionSnapshot.data;
 Object.assign(d,{kind:'rccb',standard:'IEC61008-1',ratedA:25,pairedScpd:'Согласованный синтетический MCB',scpdStandard:'IEC60898-1',scpdCurve:'B',scpdRatedA:16,scpdI2A:23.2,scpdBreakingCapacityA:6000,scpdCoordinationConfirmed:true});
 let r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'partial');assert.ok(r.missing.includes('protection.conditionalShortCircuitA'));
 d.conditionalShortCircuitA=3000;r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'complete');
 d.conditionalShortCircuitA=2999.99;r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'invalid');
});

test('T09: рабочее напряжение/температура и число полюсов не теряются за правильным номиналом',()=>{
 const input=fullInput(),c=input.cables[0].profileSnapshot.data,p=input.lines[0].settings.protectionSnapshot.data;
 c.ratedVoltageV=450;p.ratedVoltageV=100;
 assert.equal(calculations.calculateCircuit(input,rules).status,'invalid','230V нельзя защитить аппаратом 100V');
 p.ratedVoltageV=230;c.ratedVoltageV=100;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
 c.ratedVoltageV=450;c.cores[0].temperatureC=71;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
 c.cores[0].temperatureC=70;p.kind='mcb';p.standard='IEC60898-1';p.poles=0;
 Object.assign(input.lines[0].settings.electrical,{purpose:'apartmentFeeder',includesSockets:false});
 assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
});

test('T09: TT использует своё заземление, время и адресное исключение RCBO A<30мА',()=>{
 const input=fullInput(),e=input.lines[0].settings.electrical,d=input.lines[0].settings.protectionSnapshot.data;
 Object.assign(e,{earthing:'TT',earthResistanceOhm:100,residualFaultCurrentA:0.06,zSourceROhm:null,zSourceXOhm:null,cmin:null});
 let r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'complete',JSON.stringify(r.missing));assert.equal(r.values.lines[0].disconnectionTimeS,0.15);assert.equal(r.values.lines[0].disconnectionLimitS,0.2);
 e.earthResistanceOhm=50/0.03;assert.equal(calculations.calculateCircuit(input,rules).status,'complete');e.earthResistanceOhm=50/0.03+0.001;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');e.earthResistanceOhm=100;
 d.deltaMa=10;e.leakageWaveform='halfWave';e.residualFaultCurrentA=0.02;r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'partial');assert.ok(r.missing.includes('documentedDeviceTimeCurve'));assert.ok(r.checks.some(c=>c.ruleId==='overload'&&c.status==='pass'));
 d.timeCurve=[{currentA:0.02,maximumTimeS:0.15,waveform:'halfWave',source:'Синтетическая паспортная огибающая',upperEnvelopeConfirmed:true}];assert.equal(calculations.calculateCircuit(input,rules).status,'complete');
 e.earthing='TN-C';assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
});

test('T09: границы перегрузки, тепловой стойкости и PE проверяются независимо',()=>{
 const input=fullInput(),d=input.lines[0].settings.protectionSnapshot.data,load=input.lines[0].load.entries[0].snapshot.data;
 d.I2tA2s=82656.25;assert.equal(calculations.calculateCircuit(input,rules).status,'complete');d.I2tA2s+=0.01;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');d.I2tA2s=10000;
 load.powerW=3680;assert.equal(calculations.calculateCircuit(input,rules).status,'complete');load.powerW=3680.01;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
 load.powerW=2300;input.cables[0].profileSnapshot.data.cores[2].sectionMm2=2.499;assert.equal(calculations.calculateCircuit(input,rules).status,'invalid');
 input.cables[0].profileSnapshot.data.cores[2].material='Al';assert.ok(calculations.calculateCircuit(input,rules).checks.some(c=>c.ruleId==='PE'&&c.status==='incomplete'));
});

test('T09: пустые данные выбранного УДТ дают partial, не ошибку и не успех',()=>{
 const input=fullInput();input.lines[0].settings.protectionSnapshot.data.deltaMa=null;
 const r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'partial');assert.ok(r.missing.includes('protection.deltaMa'));
});

test('T09: TT не принимает число тока без непустого источника',()=>{
 const input=fullInput();Object.assign(input.lines[0].settings.electrical,{earthing:'TT',earthResistanceOhm:100,residualFaultCurrentA:0.06,source:'   '});
 const r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'partial');assert.ok(r.missing.includes('electrical.source'));
});

test('T09: PE 54.2 и тепловая стойкость требуют явные материалы жил, общий материал не подставляется',()=>{
 for(const index of [0,1,2]){
  const input=fullInput();delete input.cables[0].profileSnapshot.data.cores[index].material;
  const r=calculations.calculateCircuit(input,rules);assert.equal(r.status,'partial');
  if(index!==1)assert.ok(r.checks.some(c=>c.ruleId==='PE'&&c.status==='incomplete'));
  assert.ok(r.checks.some(c=>c.ruleId==='shortCircuit'&&c.status==='incomplete'));
  assert.ok(r.missing.some(key=>key.endsWith('.material')||key.endsWith('.peMaterial')));
 }
});

test('F1 P3: TN-C не получает полный допуск из модели отдельного PE',()=>{
 const input=fullInput();
 Object.assign(input.lines[0].settings.electrical,{earthing:'TN-C',purpose:'apartmentFeeder',includesSockets:false});
 Object.assign(input.lines[0].settings.protectionSnapshot.data,{kind:'mcb',standard:'IEC60898-1'});
 const result=calculations.calculateCircuit(input,rules);
 assert.notEqual(result.status,'complete');
 assert.ok(result.checks.some(c=>c.status==='incomplete'&&c.refs.some(r=>r.collection==='routingLines'&&r.id==='1')&&c.missing.includes('electrical.penModel')));
});
