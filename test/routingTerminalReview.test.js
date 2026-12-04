import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRouting } from '../src/routing/checks.js';
const functions=['d0','d1','common'];
const end=(nodeId,portId=nodeId)=>({nodeId,portId});
function fixture() {
  const source=end('1'),target=end('2'),input=end('3','3'),output=end('3','4'),spare=end('5');
  const port=id=>({id,kind:'modbusRtu',signals:functions.map(signal=>({signal,purpose:signal})),requiredSignals:[...functions]});
  const serial={baud:19200,parity:'even',dataBits:8,stopBits:1},terminals={d0:'A',d1:'B',common:'COM'};
  const point=endpoint=>({...endpoint,terminated:true,terminationOhm:120,unitLoad:1,passport:'Fixture'});
  const member=(endpoint,address,role)=>({...endpoint,modbus:{address,serial,terminals,...(role?{role}:{})}});
  const cable=(id,from,to,status='connected')=>({id,from,to,status,walk:[],roles:[{lineId:'1',coreMap:functions.map(fn=>({core:fn,function:fn,from:{...from,signal:fn},to:{...to,signal:fn}}))}],busCable:{passport:'Fixture',adjacentPair:true,crossSectionMm2:1.5,rs485Compatible:true}});
  const project={routingSettings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0},routingNodes:[{id:'1',kind:'device',ports:[port('1')]},{id:'2',kind:'device',ports:[port('2')]},{id:'3',kind:'device',ports:[port('3'),port('4')]},{id:'5',kind:'device',ports:[port('5')]}],routingCables:[cable('1',source,input),cable('2',output,target)],routingLines:[{id:'1',label:'Bus',system:'modbusRtu',topology:'tree',source,members:[member(target,1),member(input,null,'repeater'),member(output,null,'repeater')],settings:{contactModelVersion:1,modbus:{serial,terminals,limits:{passport:'Fixture',minTerminationOhm:120,maxTerminationOhm:120,maxUnitLoad:32,maxDevices:32,maxTrunkMm:15000,maxStubMm:1000},segments:[{points:[point(source),point(input)]},{points:[point(output),point(target)]}],repeaters:[{from:input,to:output,passport:'Fixture'}]}}}]};
  return {project,addReserve(){project.routingCables.push(cable('3',output,spare,'reserve'));project.routingLines[0].members.push(member(spare,2));project.routingLines[0].settings.modbus.segments[1].points.push({...point(spare),tap:output,terminated:false});}};
}
const issues=project=>validateRouting(project,{geometry:{problems:[]},cableLength:()=>1000}).filter(issue=>issue.code.startsWith('modbus.'));
test('isolated repeater segments remain valid with an inactive reserved spur',()=>{
  const {project,addReserve}=fixture();
  assert.deepEqual(issues(project),[]);
  addReserve();
  assert.deepEqual(issues(project),[]);
});
