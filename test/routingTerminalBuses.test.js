import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRouting } from '../src/routing/checks.js';
import { routingLineContacts, routingBusConductorPaths } from '../src/routing/contactPaths.js';
function bus(system) {
 const functions=system==='dali'?['da1','da2']:['d0','d1','common'];
 const end=(nodeId,portId=nodeId)=>({nodeId,portId}), source=end('1'),target=end('2'),a=end('3','3'),b=end('3','4');
 const port=(id,kind=system)=>({id,kind,signals:functions.map(signal=>({signal,purpose:signal})),requiredSignals:[...functions]});
 const serial={baud:19200,parity:'even',dataBits:8,stopBits:1},terminals={d0:'A',d1:'B',common:'COM'};
 const point=p=>({...p,terminated:true,terminationOhm:120,unitLoad:1,passport:'Fixture'});
 const line={id:'1',label:system,system,topology:'tree',source,members:[{...target,dali:{units:[{kind:'gear',address:0}],currentMa:1,passport:'Fixture'},modbus:{address:1,serial,terminals}}],settings:{contactModelVersion:1,dali:{supply:{kind:'integrated',guaranteedMa:20,maximumMa:20,source:'Fixture'},limits:{passport:'Fixture',maxGear:64,maxDevices:64,topologies:['tree'],maxPathMm:15000,maxTotalMm:15000}},modbus:{serial,terminals,limits:{passport:'Fixture',minTerminationOhm:120,maxTerminationOhm:120,maxUnitLoad:32,maxDevices:32,maxTrunkMm:15000,maxStubMm:1000},segments:[{points:[point(source),point(target)]}]}}};
 const cable=(id,from,to)=>({id,from,to,status:'connected',roles:[{lineId:'1',coreMap:functions.map(fn=>({core:fn,function:fn,from:{...from,signal:fn},to:{...to,signal:fn}}))}],busCable:{passport:'Fixture',adjacentPair:true,crossSectionMm2:1.5,rs485Compatible:true}});
 return {routingSettings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0},routingLines:[line],routingNodes:[{id:'1',kind:'device',ports:[port('1')]},{id:'2',kind:'device',ports:[port('2')]},{id:'3',kind:'junction',ports:[port('3','busJunction'),port('4','busJunction')]}],routingCables:[cable('1',source,a),cable('2',b,target)],routingTerminals:functions.map((signal,i)=>({id:String(i+1),nodeId:'3',label:signal,contacts:[{portId:'3',signal},{portId:'4',signal}]}))};
}
const issues=project=>validateRouting(project,{geometry:{problems:[]},cableLength:()=>10000});
test('E3 DALI: terminal bridge preserves connectivity and counts each physical cable once',()=>{
 const p=bus('dali'),result=issues(p);
 assert.equal(result.some(p=>['dali.disconnected','dali.topology','dali.contactPathMissing'].includes(p.code)),false);
 const limit=result.find(p=>p.code==='dali.lengthLimit');assert.equal(limit?.evidence.distanceMm,20000);assert.equal(limit?.evidence.totalMm,20000);
});
test('E3 DALI: one intact conductor cannot prove a two-wire bus',()=>{
 const p=bus('dali');p.routingTerminals.pop();
 assert.ok(issues(p).some(p=>p.code==='dali.contactPathMissing'));
});
test('E3 Modbus: segment follows junction terminal bridges without a phantom cable passport',()=>{
 const p=bus('modbusRtu'),result=issues(p);
 assert.equal(result.some(p=>['modbus.segmentOrder','modbus.cablePassport','modbus.contactPathMissing'].includes(p.code)),false);
 assert.equal(result.find(p=>p.code==='modbus.segmentLength'&&p.severity==='error')?.evidence.lengthMm,20000);
});
test('E3 Modbus: same-port isolated signal is incomplete, declared terminal list stays intact',()=>{
 const p=bus('modbusRtu');const mapping=p.routingCables[1].roles[0].coreMap[0];
 p.routingNodes[1].ports[0].signals.push({signal:'isolated',purpose:'d0'});mapping.to.signal='isolated';
 assert.ok(issues(p).some(p=>p.code==='modbus.contactPathMissing'));
 assert.deepEqual(p.routingNodes[1].ports[0].requiredSignals,['d0','d1','common']);
});
test('E3 bus: global conflict is checked before filtering a selected line',()=>{
 const p=bus('dali'),context=routingLineContacts(p,p.routingLines[0]);
 assert.deepEqual(routingBusConductorPaths(context).problems,[]);
 p.routingTerminals[0].contacts[1].signal='da2';
 assert.ok(routingBusConductorPaths(routingLineContacts(p,p.routingLines[0])).problems.some(p=>p.severity==='error'));
});
