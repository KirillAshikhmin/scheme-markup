import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentConnections.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentConnections.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:()=>true};
const snap=(family,data)=>({family,data,source:{document:'Synthetic CC passport',status:'verified'}});
function fixture(){return {id:'cc',equipmentUnits:[{id:'1',label:'Driver',kind:'device',electrical:{inputBasis:'outputs',driverSnapshot:snap('powerSupply',{outputKind:'CC',outputCurrentA:.35,minimumOutputVoltageV:30,maximumOutputVoltageV:45,ratedPowerW:20,ratedCurrentA:.35,efficiency:.8,channelCount:1,channelsIndependent:true})}},{id:'2',label:'LED1',kind:'device'},{id:'3',label:'LED2',kind:'device'}],equipmentFunctions:[{id:'1',unitId:'1',kind:'output',label:'CC channel',endpoints:[],markIds:[],electrical:{snapshot:snap('driverChannel',{outputKind:'CC',outputCurrentA:.35,minimumOutputVoltageV:30,maximumOutputVoltageV:45,fanout:'series',simultaneity:1,ratedPowerW:20,ratedCurrentA:.35})}},...['2','3'].map(id=>({id,unitId:id,kind:'input',label:id,endpoints:[],markIds:[],electrical:{snapshot:snap('load',{inputKind:'current',network:'dc',supplyKind:'CC',currentA:.35,minimumVoltageV:18,maximumVoltageV:21,simultaneity:1})}}))],driverBindings:['2','3'].map(id=>({id,outputFunctionId:'1',target:{kind:'inputFunction',functionId:id},evidence:{status:'verified',source:'Fixture series'}})),routingNodes:[],routingLines:[],routingCables:[],routingTerminals:[],marks:[],placements:[]};}

test('two explicit CC series loads produce 36..42 V at .35 A within declared 30..45 V',()=>{
  const p=fixture(),before=structuredClone(p),r=call('equipmentDriverReport',p,'1',context);assert.deepEqual(r.channels[0].voltageRangeV,{min:36,max:42});assert.equal(r.channels[0].currentA,.35);assert.equal(r.compatibility.status,'pass');assert.notEqual(r.topology.status,'complete');assert.equal(r.inputPowerW,null);assert.deepEqual(p,before);
});
test('CC voltage-window or current mismatch is a failed declared compatibility check',()=>{
  const p=fixture();p.equipmentUnits[0].electrical.driverSnapshot.data.maximumOutputVoltageV=40;p.equipmentFunctions[0].electrical.snapshot.data.maximumOutputVoltageV=40;assert.equal(call('equipmentDriverReport',p,'1',context).compatibility.status,'fail');
  const q=fixture();q.equipmentFunctions[2].electrical.snapshot.data.currentA=.5;assert.equal(call('equipmentDriverReport',q,'1',context).compatibility.status,'fail');
});
test('parallel/unknown CC topology and CV target never receive a positive compatibility result',()=>{
  for(const change of [p=>p.equipmentFunctions[0].electrical.snapshot.data.fanout='parallel',p=>delete p.equipmentFunctions[0].electrical.snapshot.data.fanout,p=>p.equipmentFunctions[1].electrical.snapshot.data.supplyKind='CV',p=>delete p.equipmentFunctions[1].electrical.snapshot.data.supplyKind]){const p=fixture();change(p);assert.notEqual(call('equipmentDriverReport',p,'1',context).compatibility.status,'pass');}
});
test('unknown CC voltage/current remains unknown and cannot collapse to zero',()=>{
  const p=fixture();delete p.equipmentFunctions[1].electrical.snapshot.data.maximumVoltageV;const r=call('equipmentDriverReport',p,'1',context);assert.equal(r.channels[0].voltageRangeV,null);assert.equal(r.inputPowerW,null);assert.equal(r.compatibility.status,'incomplete');
});
