import test from 'node:test';
import assert from 'node:assert/strict';
import * as calc from '../src/routing/calculations.js';

const names={mono:['mono'],cct:['cw','ww'],rgb:['r','g','b'],rgbw:['r','g','b','w'],rgbcct:['r','g','b','cw','ww']};
function supplyFixture(mode='cct'){
 const channels=names[mode],source={document:'Независимый синтетический паспорт T10',revision:'1',page:'1'};
 const snap=(family,data)=>({family,source,data});
 const from={nodeId:'1',portId:'1'},to={nodeId:'2',portId:'2'};
 const cable={id:'1',label:'DC',status:'connected',from,to,roles:[{lineId:'1',coreMap:['common',...channels].map(functionName=>({core:functionName,function:functionName,from:{...from,signal:functionName},to:{...to,signal:functionName}}))}],walk:[{segmentId:'1',reverse:false}],routeMm:10000,allowanceResolved:Object.fromEntries(['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm','purchasePercent'].map(k=>[k,{value:0,source:'project'}])),profileSnapshot:snap('cable',{execution:'Тест DC',material:'Cu',ratedVoltageV:300,maximumTemperatureC:70,dcConditionsConfirmed:true,dcMethod:'B2',dcAmbientMaxC:30,dcCircuitsMax:1,dcLoadedConductors:channels.length+1,cores:['common',...channels].map(label=>({label,function:label,material:'Cu',sectionMm2:1.5,r20OhmKm:10,temperatureC:20,dcAmpacityA:10,shortCircuitWithstandA2s:100}))})};
 return {version:1,selection:{},cables:[cable],lines:[{id:'1',label:'DC',system:'ledDc',source:from,members:[to],settings:{}}],nodes:[{id:'1',label:'БП',kind:'powerSupply',ports:[{id:'1',kind:'dcOutput'}],data:{powerSupplySnapshot:snap('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:240,ratedCurrentA:10,availablePowerW:240,availableCurrentA:10,powerReservePercent:0,ambientC:30,minimumAmbientC:0,maximumAmbientC:40,cooling:'free',control:'direct',accessible:true,outputProtection:'continuousLimit',currentLimitA:10,outputFaultEnergyA2s:50,dcProtectionConfirmed:true,inputKind:'activeOutput',inputVoltageV:230,efficiency:0.8,powerFactor:1,inrushA:0,inrushMs:0}),ledConditions:{ambientC:30,cooling:'free',accessible:true}}},{id:'2',label:'Ввод',kind:'ledFeed',ports:[{id:'2',kind:'dcInput'}],data:{alongMm:0}}],segments:[{id:'1',installationProfileSnapshot:snap('installation',{method:'B2',ambientC:30,circuits:1,confirmed:true})}],sections:[{id:'1',markId:'1',start:{alongMm:0},end:{alongMm:5000},feedNodeIds:['2'],powerSupplyNodeId:'1',channelMap:[],calculation:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:'2',fraction:1}]},geometry:{lengthMm:5000,feedPoints:[{nodeId:'2',alongMm:0}],problems:[]},profileSnapshot:snap('led',{mode,voltageV:24,powerBasis:'perChannelPower',channels:channels.map(label=>({label,powerPerMeterW:4.8})),simultaneityMode:'allChannels',cutStepMm:100,maximumLengthM:5,allowedFeeds:'singleEnd',control:'direct',voltageDropPercent:5})}],settings:{},geometryProblems:[]};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);

test('T10: БП проверяет явный запас/derating, AC КПД один раз, circuitOverride заменяет нагрузки',()=>{
 const input=supplyFixture(),d=input.nodes[0].data.powerSupplySnapshot.data;d.powerReservePercent=20;d.availablePowerW=60;d.availableCurrentA=2.5;
 input.lines.push({id:'2',label:'AC',system:'power',topology:'star',source:{nodeId:'3',portId:'3'},members:[{nodeId:'1',portId:'4'}],settings:{},load:{source:'equipment',entries:[],missing:['nodes.1.loadSnapshot']}});
 input.cables.push({id:'2',label:'AC',status:'connected',from:{nodeId:'3',portId:'3'},to:{nodeId:'1',portId:'4'},roles:[{lineId:'2',coreMap:[]}],walk:[],routeMm:10000,allowanceResolved:structuredClone(input.cables[0].allowanceResolved)});
 input.nodes[0].ports.push({id:'4',kind:'acInput'});input.nodes.push({id:'3',kind:'port',ports:[{id:'3',kind:'source'}]});
 let r=calc.calculateLedSupply(input);close(r.values.supplies[0].requiredPowerW,57.6);close(r.values.supplies[0].availablePowerW,60);close(r.values.acCircuits[0].loadA,48/(.8*230));
 assert.equal(r.checks.find(c=>c.reason==='ledSupplyCapacity').status,'pass');
 d.availablePowerW=50;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledSupplyCapacity').status,'fail');
 d.availablePowerW=60;d.inputKind='activeInput';d.inputPowerW=60;r=calc.calculateLedSupply(input);close(r.values.acCircuits[0].loadA,60/230);
 const line=input.lines[1];line.load={source:'circuitOverride',entries:[{nodeId:null,quantity:1,snapshot:{family:'load',data:{inputKind:'activeInput',network:'singlePhaseAC',powerW:230,voltageV:230,cosPhi:1,simultaneity:1}}}],missing:[]};r=calc.calculateLedSupply(input);close(r.values.acCircuits[0].loadA,1);
 delete d.powerReservePercent;r=calc.calculateLedSupply(input);assert.ok(r.missing.includes('powerSupply.powerReservePercent'));assert.notEqual(r.status,'complete');
});

test('T10: выходная DC-защита имеет собственный рейтинг/энергию; входной AC автомат её не заменяет',()=>{
 const input=supplyFixture();input.cables[0].profileSnapshot.data.cores.forEach(c=>c.dcAmpacityA=5);
 let r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledDcProtection').status,'fail');
 input.nodes[0].data.powerSupplySnapshot.data.currentLimitA=3;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledDcProtection').status,'pass');
 delete input.nodes[0].data.powerSupplySnapshot.data.dcProtectionConfirmed;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledDcProtection').status,'incomplete');
 const c=input.cables[0];c.dcProtectionSnapshot={family:'protection',source:{document:'Синтетическая DC-кривая'},data:{currentKind:'AC',ratedVoltageV:250,ratedA:3,I2A:4.35,breakingCapacityA:100,conditionsConfirmed:true,I2tA2s:20,energyMaxFaultA:100,energyConditionsConfirmed:true}};c.dcProtectionEnd='from';c.dcFaultCurrentA=50;
 r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledDcProtection').status,'fail','AC рейтинг не переносится на DC');
 c.dcProtectionSnapshot.data.currentKind='DC';r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledDcProtection').status,'pass');
});

test('T10: БП → контроллер → feed: отдельный ток ввода, ограничения каналов и сумма падений',()=>{
 const input=supplyFixture(),section=input.sections[0],controller=structuredClone(input.nodes[0]);controller.id='4';controller.kind='controller';controller.ports=[{id:'5',kind:'dcOutput'},{id:'6',kind:'dcInput'}];
 const d=controller.data.powerSupplySnapshot.data;Object.assign(d,{inputVoltageV:24,efficiency:.8,idlePowerW:0,controllerVoltageDropV:.1,channels:[{label:'cw',ratedCurrentA:2},{label:'ww',ratedCurrentA:2}]});input.nodes.push(controller);section.controllerNodeId='4';
 const output=input.cables[0];output.from={nodeId:'4',portId:'5'};output.roles[0].coreMap.forEach(m=>m.from={...output.from,signal:m.function});input.lines[0].source=output.from;
 const upstream=structuredClone(output);upstream.id='3';upstream.from={nodeId:'1',portId:'1'};upstream.to={nodeId:'4',portId:'6'};upstream.roles=[{lineId:'3',coreMap:['common','return'].map(label=>({core:label,function:label,from:{...upstream.from,signal:label},to:{...upstream.to,signal:label}}))}];upstream.profileSnapshot.data.cores=upstream.profileSnapshot.data.cores.slice(0,2);upstream.profileSnapshot.data.cores[1].label='return';upstream.profileSnapshot.data.cores[1].function='return';input.cables.push(upstream);input.lines.push({id:'3',system:'ledDc',source:upstream.from,members:[upstream.to],settings:{}});
 let r=calc.calculateLedSupply(input);close(r.values.supplies[0].loadW,60);close(r.values.controllers[0].inputCurrentA,2.5);close(r.values.controllers[0].supplyCableDropV,.5);for(const c of r.values.sections[0].channels)close(c.dropV,.9);
 d.inputVoltageV=12;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledControllerCompatibility').status,'fail');d.inputVoltageV=24;
 d.channels[0].ratedCurrentA=.5;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledControllerChannel'&&c.inputs.some(i=>i.name==='channel'&&i.value==='cw')).status,'fail');
});

test('T10: известная общая мощность сохраняется без долей; встроенный контроллер ограничивает каналы',()=>{
 const input=supplyFixture(),d=input.sections[0].profileSnapshot.data;d.powerBasis='totalPower';d.powerPerMeterW=9.6;d.channels.forEach(c=>delete c.powerShare);
 let r=calc.calculateLedSupply(input);close(r.values.sections[0].powerW,48);close(r.values.supplies[0].loadW,48);assert.equal(r.values.sections[0].channels[0].currentA,null);assert.equal(r.status,'partial');
 d.powerBasis='perChannelPower';const supply=input.nodes[0].data.powerSupplySnapshot.data;supply.componentKind='combined';supply.channels=[{label:'cw',ratedCurrentA:.5},{label:'ww',ratedCurrentA:2}];
 r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledControllerChannel'&&c.inputs.some(i=>i.value==='cw')).status,'fail');
 d.commonCurrentPerMeterA=.2;r=calc.calculateLedSupply(input);assert.equal(r.checks.find(c=>c.reason==='ledCommonRating').status,'fail');
});

test('F1 P4: неизвестный существующий канал остаётся null у совмещённого и отдельного контроллера',()=>{
 for(const separate of [false,true]) {
  const input=supplyFixture(),section=input.sections[0],led=section.profileSnapshot.data;
  led.powerBasis='totalPower';led.powerPerMeterW=9.6;led.channels.forEach(c=>delete c.powerShare);
  const supply=input.nodes[0];let component=supply;
  if(separate){component=structuredClone(supply);component.id='4';component.kind='controller';component.ports=[{id:'5',kind:'dcOutput'},{id:'6',kind:'dcInput'}];input.nodes.push(component);section.controllerNodeId='4';Object.assign(component.data.powerSupplySnapshot.data,{inputVoltageV:24,efficiency:1,idlePowerW:0,controllerVoltageDropV:0});}
  Object.assign(component.data.powerSupplySnapshot.data,{componentKind:separate?'controller':'combined',channels:[{label:'cw',ratedCurrentA:2},{label:'ww',ratedCurrentA:2}]});
  const result=calc.calculateLedSupply(input),checks=result.checks.filter(c=>c.reason==='ledControllerChannel');
  assert.equal(result.values.sections[0].powerW,48);
  assert.equal(checks.length,2);
  for(const check of checks){assert.equal(check.value,null);assert.equal(check.status,'incomplete');assert.ok(check.missing.length);}
  if(separate)assert.deepEqual(result.values.controllers[0].channels.map(c=>c.currentA),[null,null]);
 }
});
