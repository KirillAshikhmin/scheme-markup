import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCircuit, calculateLedSupply } from '../src/routing/calculations.js';

const passport = (family, data) => ({family, source:{document:'Synthetic conductor fixture'}, data});
const ends=(nodeId,portId=nodeId)=>({nodeId,portId});
function terminalInput(system='power') {
  const functions=system==='ledDc'?['common','mono']:['L','N','PE'];
  const port=id=>({id,kind:system==='ledDc'?'dcInput':'power',signals:functions.map(signal=>({signal,purpose:signal})),requiredSignals:[...functions]});
  const source=ends('1'), target=ends('2'), incoming=ends('3','3'), outgoing=ends('3','4');
  const cable=(id,from,to)=>({id,label:id,status:'connected',from,to,roles:[{lineId:'1',coreMap:functions.map(fn=>({core:fn,function:fn,from:{...from,signal:fn},to:{...to,signal:fn}}))}],routeMm:10000,walk:[],path:{spans:[],problems:[]},allowanceResolved:Object.fromEntries(['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm','purchasePercent'].map(name=>[name,{value:0,source:'project'}])),profileSnapshot:passport('cable',{execution:'Synthetic',material:'Cu',cores:functions.map(label=>({label,function:label,material:'Cu',sectionMm2:2.5,r20OhmKm:10,xOhmKm:0,temperatureC:20,faultTemperatureC:20}))})});
  const nodes=[{id:'1',kind:system==='ledDc'?'powerSupply':'panel',ports:[port('1')],data:{}},{id:'2',kind:system==='ledDc'?'ledFeed':'device',ports:[port('2')],data:{}},{id:'3',kind:'junction',ports:[port('3'),port('4')],data:{}}];
  const line={id:'1',label:'Fixture',system,topology:'star',source,members:[target],settings:{contactModelVersion:1},load:{source:'equipment',missing:[],entries:[{nodeId:'2',quantity:1,snapshot:passport('load',{inputKind:'current',currentA:10,network:'singlePhaseAC',voltageV:230,cosPhi:1,simultaneity:1})}]}};
  return {version:1,selection:{},cables:[cable('1',source,incoming),cable('2',outgoing,target)],lines:[line],nodes,terminals:functions.map((signal,i)=>({id:String(i+1),nodeId:'3',label:signal,contacts:[{portId:'3',signal},{portId:'4',signal}]})),segments:[],sections:[],settings:{},geometryProblems:[]};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+' != '+expected);
test('E3 conductor calculation: AC sums both physical cables through separate L/N/PE terminals',()=>{
  const input=terminalInput(), before=structuredClone(input), result=calculateCircuit(input);
  close(result.values.lines[0].voltageDropV,4);
  assert.deepEqual(result.values.lines[0].voltagePaths[0].parts.map(p=>p.ref.id),['1','2','1','2']);
  assert.deepEqual(input,before);
});
test('E3 conductor calculation: intact phase never masks a disconnected neutral',()=>{
  const input=terminalInput(); input.terminals=input.terminals.filter(t=>t.label!=='N');
  const result=calculateCircuit(input);
  assert.equal(result.values.lines[0].voltageDropV,null);
  assert.ok(result.checks.some(c=>c.reason==='contactPathMissing'));
});
test('E3 conductor calculation: a wire moved to a new signal on the same port is disconnected',()=>{
  const input=terminalInput();
  input.nodes[1].ports[0].signals.push({signal:'N_isolated',purpose:'N'});
  input.cables[1].roles[0].coreMap.find(c=>c.function==='N').to.signal='N_isolated';
  const result=calculateCircuit(input);
  assert.equal(result.values.lines[0].voltageDropV,null);
  assert.ok(result.checks.some(c=>c.reason==='contactPathMissing'));
});
test('E3 conductor calculation: source conflicts outside selected circuit remain blocking',()=>{
  const input=terminalInput();
  const foreign=structuredClone(input.cables[0]); foreign.id='9'; foreign.roles[0].lineId='9'; foreign.from=ends('9'); foreign.roles[0].coreMap.forEach(row=>row.from={...ends('9'),signal:row.function}); input.nodes.push({...structuredClone(input.nodes[0]),id:'9',ports:[{...structuredClone(input.nodes[0].ports[0]),id:'9'}]});
  input.contactNetwork={cables:[foreign],lines:[{id:'9',system:'power',source:ends('9'),members:[],settings:{}}]};
  const result=calculateCircuit(input);
  assert.equal(result.values.lines[0].voltageDropV,null);
  assert.ok(result.checks.some(c=>c.reason==='terminalSourceConflict'&&c.status==='fail'));
});
function ledTerminalInput() {
  const input=terminalInput('ledDc');
  input.nodes[0].ports[0].kind='dcOutput'; input.nodes[1].ports[0].kind='dcInput';
  input.nodes[0].data={powerSupplySnapshot:passport('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:240,ratedCurrentA:10,availablePowerW:240,availableCurrentA:10,powerReservePercent:0,ambientC:30,minimumAmbientC:0,maximumAmbientC:40,cooling:'free',control:'direct',accessible:true})};
  input.sections=[{id:'1',markId:'1',start:{alongMm:0},end:{alongMm:5000},feedNodeIds:['2'],powerSupplyNodeId:'1',channelMap:[],calculation:{feedScheme:'singleEnd',distributionMode:'specified',feedShares:[{nodeId:'2',fraction:1}]},geometry:{lengthMm:5000,feedPoints:[{nodeId:'2',alongMm:0}],problems:[]},profileSnapshot:passport('led',{mode:'mono',voltageV:24,powerBasis:'perChannelPower',channels:[{label:'mono',powerPerMeterW:4.8}],simultaneityMode:'allChannels',cutStepMm:100,maximumLengthM:5,allowedFeeds:'singleEnd',control:'direct',voltageDropPercent:5})}];
  return input;
}
test('E3 conductor calculation: LED common and channel traverse terminal equivalence without extra length',()=>{
  const input=ledTerminalInput(),before=structuredClone(input),result=calculateLedSupply(input);
  close(result.values.sections[0].channels[0].dropV,.4);
  assert.deepEqual(input,before);
});
test('E3 conductor calculation: LED broken common is partial, not a zero drop',()=>{
  const input=ledTerminalInput();input.terminals=input.terminals.filter(t=>t.label!=='common');
  const result=calculateLedSupply(input);
  assert.equal(result.values.sections[0].channels[0].dropV,null);
  assert.notEqual(result.status,'complete');
});

test('E3 three-phase: explicit balanced L1/L2/L3/PE path does not invent a neutral conductor',()=>{
 const input=terminalInput(),line=input.lines[0],source=line.source,target=line.members[0];
 input.terminals=[];input.nodes=input.nodes.filter(n=>n.id!=='3');
 const functions=['L1','L2','L3','PE'];
 for(const node of input.nodes)node.ports[0]={...node.ports[0],signals:functions.map(signal=>({signal,purpose:signal})),requiredSignals:[...functions]};
 const cable=input.cables[0];cable.to=target;cable.roles[0].coreMap=functions.map(fn=>({core:fn,function:fn,from:{...source,signal:fn},to:{...target,signal:fn}}));
 cable.profileSnapshot.data.cores=functions.map(label=>({label,function:label,material:'Cu',sectionMm2:2.5,r20OhmKm:10,xOhmKm:0,temperatureC:20,faultTemperatureC:20}));input.cables=[cable];
 Object.assign(line.load.entries[0].snapshot.data,{network:'balancedThreePhaseAC',balanced:true,voltageV:400,currentA:10});
 let result=calculateCircuit(input);close(result.values.lines[0].voltageDropV,Math.sqrt(3));
 const port=input.nodes[1].ports[0];port.requiredSignals.push('N');port.signals.push({signal:'N',purpose:'N'});
 result=calculateCircuit(input);assert.equal(result.values.lines[0].voltageDropV,null);assert.ok(result.checks.some(c=>c.reason==='contactPathMissing'));
 port.signals=port.signals.filter(row=>row.signal!=='N');result=calculateCircuit(input);assert.equal(result.values.lines[0].voltageDropV,null);assert.ok(result.checks.some(c=>c.reason==='terminalSignalMissing'));
});
