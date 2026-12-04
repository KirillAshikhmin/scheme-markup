import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentConnections.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentConnections.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:(p,id)=>p.marks.some(m=>m.id===id&&!m.virtual)};
const snap=(family,data)=>({family,data,source:{document:'Паспорт CCT',status:'verified'}});
const load=w=>snap('load',{inputKind:'activeInput',network:'dc',supplyKind:'CV',powerW:w,voltageV:24,simultaneity:1});
function fixture({shared=true,budget=60}={}){
  const source={nodeId:'1',portId:'1'},end=id=>({nodeId:id,portId:id});
  const units=[
    {id:'1',key:'u1',label:'Драйвер CCT',kind:'device',equipmentId:'1',location:{routingNodeId:'1'},electrical:{inputBasis:'passport',inputSnapshot:load(10),driverSnapshot:snap('powerSupply',{outputKind:'CV',outputVoltageV:24,ratedPowerW:budget,ratedCurrentA:10,efficiency:.9,channelCount:2,channelsIndependent:false})}},
    {id:'2',key:'u2',label:'Светильник CCT',kind:'device',equipmentId:'1',location:{routingNodeId:'2'},electrical:{inputBasis:'passport',sharedConductor:shared,inputSnapshot:load(30)}},
  ];
  const channel=snap('driverChannel',{outputKind:'CV',voltageV:24,ratedPowerW:30,ratedCurrentA:5,fanout:'parallel',simultaneity:1});
  const functions=[
    {id:'1',label:'WW',kind:'output',unitId:'1',markIds:[],endpoints:[source],electrical:{snapshot:channel}},
    {id:'2',label:'CW',kind:'output',unitId:'1',markIds:[],endpoints:[source],electrical:{snapshot:channel}},
    ...['3','4'].map(id=>({id,label:'Вход '+id,kind:'input',unitId:'2',markIds:[],endpoints:[end('2')],electrical:{snapshot:load(30)}})),
  ];
  const nodes=['1','2'].map(id=>({id,kind:id==='1'?'powerSupply':'port',host:{markId:id},data:{equipmentUnitId:id},position:{xMm:Number(id)*1000,yMm:0,zRef:'floor',offsetMm:1000},ports:[{id,kind:id==='1'?'dcOutput':'dcInput',signals:[{signal:'+',purpose:'positive'},{signal:'-',purpose:'negative'}],requiredSignals:['+','-']}]}));
  return {id:'cct',equipment:[{id:'1',name:'Модель'}],marks:['1','2'].map(id=>({id})),placements:[],equipmentUnits:units,equipmentFunctions:functions,routingNodes:nodes,routingLines:[{id:'1',system:'ledDc',topology:'tree',source,members:[end('2')],settings:{contactModelVersion:1}}],
    routingCables:[{id:'1',status:'connected',from:source,to:end('2'),walk:[],roles:[{lineId:'1',coreMap:['+','-'].map((signal,j)=>({core:String(j+1),function:signal==='+'?'positive':'negative',from:{...source,signal},to:{...end('2'),signal}}))}]}],routingTerminals:[],routingLedSections:[],
    driverBindings:[{id:'1',outputFunctionId:'1',target:{kind:'inputFunction',functionId:'3'},evidence:{status:'verified',source:'Паспорт'}},{id:'2',outputFunctionId:'2',target:{kind:'inputFunction',functionId:'4'},evidence:{status:'verified',source:'Паспорт'}}]};
}
const codes=report=>report.problems.map(issue=>issue.code);

test('CCT: два канала на общий физический вход не дают ложной неоднозначности, бюджет общий',()=>{
  const report=call('equipmentDriverReport',fixture(),'1',context);
  assert.deepEqual(report.problems.filter(issue=>['channelCouplingUnknown','targetLoadAmbiguous','inputFunctionAmbiguous'].includes(issue.code)),[]);
  assert.equal(report.powerW,60,'мощность двух каналов складывается как фактическая нагрузка одного потребителя');
  assert.equal(codes(report).includes('driverOverload'),false,'60 Вт в бюджете 60 Вт');
});

test('CCT: общий бюджет драйвера проверяется и не подменяется суммой максимумов',()=>{
  const report=call('equipmentDriverReport',fixture({budget:50}),'1',context);
  assert.ok(codes(report).includes('driverOverload'));
});

test('CCT: без объявленного общего проводника те же два входа остаются неоднозначностью',()=>{
  const report=call('equipmentDriverReport',fixture({shared:false}),'1',context);
  assert.ok(codes(report).some(code=>['targetLoadAmbiguous','inputFunctionAmbiguous'].includes(code)));
});
