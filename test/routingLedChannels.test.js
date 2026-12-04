import test from 'node:test';
import assert from 'node:assert/strict';
import * as calc from '../src/routing/calculations.js';

const names={mono:['mono'],cct:['cw','ww'],rgb:['r','g','b'],rgbw:['r','g','b','w'],rgbcct:['r','g','b','cw','ww']};
function fixture(mode='cct'){
 const channels=names[mode],source={document:'Независимый синтетический паспорт T10',revision:'1',page:'1'};
 const snap=(family,data)=>({family,source,data});
 const from={nodeId:'1',portId:'1'},to={nodeId:'2',portId:'2'};
 const cable={id:'1',label:'DC',status:'connected',from,to,roles:[{lineId:'1',coreMap:['common',...channels].map(functionName=>({core:functionName,function:functionName,from:{...from,signal:functionName},to:{...to,signal:functionName}}))}],walk:[{segmentId:'1',reverse:false}],routeMm:10000,allowanceResolved:Object.fromEntries(['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm','purchasePercent'].map(k=>[k,{value:0,source:'project'}])),profileSnapshot:snap('cable',{execution:'Тест DC',material:'Cu',ratedVoltageV:300,maximumTemperatureC:70,dcConditionsConfirmed:true,dcMethod:'B2',dcAmbientMaxC:30,dcCircuitsMax:1,dcLoadedConductors:channels.length+1,cores:['common',...channels].map(label=>({label,function:label,material:'Cu',sectionMm2:1.5,r20OhmKm:10,temperatureC:20,dcAmpacityA:10,shortCircuitWithstandA2s:100}))})};
 return {version:1,selection:{},cables:[cable],lines:[{id:'1',label:'DC',system:'ledDc',source:from,members:[to],settings:{}}],nodes:[{id:'1',label:'БП',kind:'powerSupply',ports:[{id:'1',kind:'dcOutput'}],data:{powerSupplySnapshot:snap('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:240,ratedCurrentA:10,availablePowerW:240,availableCurrentA:10,powerReservePercent:0,ambientC:30,minimumAmbientC:0,maximumAmbientC:40,cooling:'free',control:'direct',accessible:true,outputProtection:'continuousLimit',currentLimitA:10,outputFaultEnergyA2s:50,dcProtectionConfirmed:true,inputKind:'activeOutput',inputVoltageV:230,efficiency:0.8,powerFactor:1,inrushA:0,inrushMs:0}),ledConditions:{ambientC:30,cooling:'free',accessible:true}}},{id:'2',label:'Ввод',kind:'ledFeed',ports:[{id:'2',kind:'dcInput'}],data:{alongMm:0}}],segments:[{id:'1',installationProfileSnapshot:snap('installation',{method:'B2',ambientC:30,circuits:1,confirmed:true})}],sections:[{id:'1',markId:'1',start:{alongMm:0},end:{alongMm:5000},feedNodeIds:['2'],powerSupplyNodeId:'1',channelMap:[],calculation:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:'2',fraction:1}]},geometry:{lengthMm:5000,feedPoints:[{nodeId:'2',alongMm:0}],problems:[]},profileSnapshot:snap('led',{mode,voltageV:24,powerBasis:'perChannelPower',channels:channels.map(label=>({label,powerPerMeterW:4.8})),simultaneityMode:'allChannels',cutStepMm:100,maximumLengthM:5,allowedFeeds:'singleEnd',control:'direct',voltageDropPercent:5})}],settings:{},geometryProblems:[]};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);

test('T10: пять CV-режимов: реальная лента 5м, кабель 10м, общий проводник входит в каждый канал',()=>{
 assert.equal(typeof calc.calculateLedSupply,'function','отсутствует чистый расчёт CV');
 for(const [mode,power,current,drop] of [['mono',24,1,.2],['cct',48,2,.3],['rgb',72,3,.4],['rgbw',96,4,.5],['rgbcct',120,5,.6]]){
  const input=fixture(mode),before=structuredClone(input),r=calc.calculateLedSupply(input),s=r.values.sections[0];
  close(s.powerW,power);close(s.commonCurrentA,current);assert.equal(s.channels.length,current);
  for(const channel of s.channels){close(channel.currentA,1);close(channel.dropV,drop);close(channel.dropPercent,100*drop/24);}
  close(r.values.supplies[0].loadW,power);close(r.values.cables[0].cores.find(c=>c.core==='common').currentA,current);
  assert.equal(r.checks.find(c=>c.reason==='ledCableDrop').status,'pass');assert.equal(r.checks.find(c=>c.reason==='ledInternalModel').status,'incomplete');
  assert.equal(r.status,'partial');assert.deepEqual(input,before);
 }
});

test('T10: две ручные подачи 50/50 и консервативная оценка без удвоения БП/общей магистрали',()=>{
 const input=fixture(),s=input.sections[0],node=structuredClone(input.nodes[1]);node.id='3';node.ports[0].id='3';node.data.alongMm=5000;input.nodes.push(node);
 s.feedNodeIds.push('3');s.geometry.feedPoints.push({nodeId:'3',alongMm:5000});s.calculation={feedScheme:'bothEnds',distributionMode:'specified',feedShares:[{nodeId:'2',fraction:.5},{nodeId:'3',fraction:.5}]};s.profileSnapshot.data.allowedFeeds='bothEnds';
 const cable=structuredClone(input.cables[0]);cable.id='2';cable.to={nodeId:'3',portId:'3'};cable.roles[0].coreMap.forEach(m=>{m.to.nodeId='3';m.to.portId='3';});input.cables.push(cable);input.lines[0].members.push(cable.to);
 let r=calc.calculateLedSupply(input);close(r.values.supplies[0].loadW,48);for(const feed of r.values.sections[0].feeds)for(const c of feed.channels){close(c.currentA,.5);close(c.dropV,.15);}
 s.calculation={feedScheme:'bothEnds',distributionMode:'conservative',feedShares:[]};const before=structuredClone(input);r=calc.calculateLedSupply(input);
 close(r.values.supplies[0].loadW,48);for(const feed of r.values.sections[0].feeds)for(const c of feed.channels){close(c.currentA,1);close(c.dropV,.3);}
 assert.ok(r.assumptions.some(a=>a.reason==='ledFullLoadEstimate'));assert.equal(r.status,'partial');assert.deepEqual(input,before);
});

test('T10: CCT допускает исключающие режимы по паспорту, неизвестная одновременность не снижает ток',()=>{
 const input=fixture(),d=input.sections[0].profileSnapshot.data;d.simultaneityMode='operatingModes';d.operatingModes=[{label:'Холодный',channels:'cw'},{label:'Тёплый',channels:'ww'}];
 let r=calc.calculateLedSupply(input);close(r.values.sections[0].powerW,24);close(r.values.sections[0].commonCurrentA,1);for(const c of r.values.sections[0].channels)close(c.dropV,.2);
 delete d.simultaneityMode;d.simultaneity=.5;r=calc.calculateLedSupply(input);close(r.values.sections[0].powerW,48);close(r.values.sections[0].commonCurrentA,2);assert.ok(r.assumptions.some(a=>a.reason==='ledAllChannelsEstimate'));
 d.powerBasis='totalPower';d.powerPerMeterW=4.8;d.channels.forEach(c=>c.powerShare=.5);d.simultaneityMode='allChannels';r=calc.calculateLedSupply(input);close(r.values.sections[0].powerW,24);for(const c of r.values.sections[0].channels){close(c.currentA,.5);close(c.dropV,.15);}
 delete d.channels[0].powerShare;r=calc.calculateLedSupply(input);assert.equal(r.values.sections[0].channels[0].currentA,null);assert.notEqual(r.status,'complete');
});
