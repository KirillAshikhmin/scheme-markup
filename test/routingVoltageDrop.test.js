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


test('T09: локальное/предшествующее падение, монтажный запас и отдельный закупочный процент',()=>{
 const input=fullInput();const calc=()=>calculations.calculateCircuit(input,rules).values.lines[0];
 let r=calc();assert.ok(Math.abs(r.voltageDropV-4.8)<1e-10,'2 × 20 m × 10 A × 0,012 Ω/m = 4,8 V');
 assert.ok(Math.abs(r.totalVoltageDropV-6)<1e-10);assert.ok(Math.abs(r.voltageDropPercent-6/230*100)<1e-10);
 input.cables[0].allowanceResolved.purchasePercent.value=30;assert.equal(calc().voltageDropV,r.voltageDropV);
 input.cables[0].allowanceResolved.endAllowanceMm.value=1000;assert.ok(Math.abs(calc().voltageDropV-5.04)<1e-10);
 input.lines[0].settings.electrical.upstreamDropV=null;r=calc();assert.equal(r.totalVoltageDropV,null);assert.ok(r.voltageDropV>0);
 const partial=calculations.calculateCircuit(input,rules);assert.equal(partial.status,'partial');assert.ok(partial.missing.includes('electrical.upstreamDropV'));
});

test('T09: проходная классика перебирает рабочие положения; худшие падение и петля различаются',async()=>{
 const {buildClassicCircuit}=await import('../src/routing/connections.js');
 const wiring=buildClassicCircuit({template:'twoWay',junction:'boxes',source:{markId:'1'},load:{markId:'2'},switches:[{markId:'3',channel:1},{markId:'4',channel:1}]});
 const input=fullInput(),base=structuredClone(input.cables[0]),ids=new Map(wiring.ports.map((p,i)=>[p.key,String(i+1)]));
 input.nodes=wiring.ports.map(p=>({id:ids.get(p.key),ports:[{id:ids.get(p.key),kind:p.role,signals:p.signals}]}));
 const end=(port,signal)=>({nodeId:ids.get(port),portId:ids.get(port),...(signal?{signal}:{})});
 const line=input.lines[0];line.topology='classic';line.source=end('source');line.members=wiring.ports.filter(p=>p.key!=='source').map(p=>end(p.key));line.load.entries[0].nodeId=ids.get('load');
 input.cables=wiring.cables.map((c,i)=>{
  const cable=structuredClone(base);cable.id=String(i+1);cable.from=end(c.from);cable.to=end(c.to);cable.roles=[{lineId:'1',coreMap:c.coreMap.map(row=>({function:row.function,from:end(row.from.port,row.from.signal),to:end(row.to.port,row.to.signal)}))}];
  cable.routeMm=i===1?10000:i===3?5000:2000;cable.walk=[{segmentId:'1',reverse:false}];cable.path={spans:[{segmentId:'1',lengthMm:cable.routeMm}],problems:[]};
  cable.profileSnapshot.data.loadedConductors=2;cable.profileSnapshot.data.resistanceMaxC=90;
  cable.profileSnapshot.data.cores=c.coreMap.map((row,j)=>({label:String(j+1),function:row.function,material:'Cu',sectionMm2:2.5,r20OhmKm:row.function==='traveller2'?12:10,alphaPerC:0.004,xOhmKm:0,temperatureC:20,faultTemperatureC:row.function==='traveller1'?90:20}));return cable;
 });
 const result=calculations.calculateCircuit(input,rules),v=result.values.lines[0];
 assert.ok(Math.abs(v.voltageDropV-2.1)<1e-10,'рабочая фаза 2+10+2м и обратная N5м; traveller2 с 12Ω/км');
 assert.ok(Math.abs(v.faultMinA-522.7272727272727)<1e-9,'худшая петля через traveller1 при 90°C: 218,5/(0,2+0,02+0,128+0,02+0,05)');
 assert.equal(v.voltagePaths.length,2,'выключенные состояния не являются рабочими');
 const drop=v.voltagePaths.toSorted((a,b)=>b.dropV-a.dropV)[0],fault=v.faultPaths.toSorted((a,b)=>a.faultA-b.faultA)[0];assert.notEqual(drop.variant,fault.variant);
});
