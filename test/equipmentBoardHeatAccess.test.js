import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentBoards.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentBoards.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const evidence={status:'verified',source:'Synthetic heat passport'};
const conditions={ambientC:25,ventilation:'natural',loadCase:'design'};
const context={isPhysicalMark:()=>true};
function fixture(){return {equipmentUnits:[{id:'1',kind:'enclosure',label:'Board'},...['2','3'].map((id,i)=>({id,kind:'device',label:id,thermal:{method:'declared',lossW:i?12:8,conditions,evidence}}))],equipmentBoards:[{id:'1',enclosureUnitId:'1',label:'Board',thermal:{method:'declaredBudget',limitW:18,conditions,evidence},serviceAccess:{status:'accessible'},evidence}],equipmentBoardRails:[],equipmentBoardAllocations:['2','3'].map(id=>({id,boardId:'1',unitId:id}))};}

test('declared 8+12 W loss exceeds 18 W allowance without inventing a temperature solver',()=>{
  const p=fixture(),before=structuredClone(p),r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.knownLossW,20);assert.equal(r.heat.totalLossW,20);assert.equal(r.heat.limitW,18);assert.equal(r.heat.status,'fail');assert.equal(r.heat.method,'declaredBudget');assert.equal(r.heat.temperatureC,undefined);assert.deepEqual(p,before);
});
test('unknown third loss keeps known subtotal 20 and never becomes zero or a passing budget',()=>{
  const p=fixture();p.equipmentUnits.push({id:'4',kind:'device',label:'Unknown'});p.equipmentBoardAllocations.push({id:'4',boardId:'1',unitId:'4'});let r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.knownLossW,20);assert.equal(r.heat.totalLossW,null);assert.deepEqual(r.heat.unknownUnitIds,['4']);assert.equal(r.heat.status,'fail');p.equipmentBoards[0].thermal.limitW=100;r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.status,'incomplete');
});
test('only allocated driver losses heat the board, not the external 80 W optical load',()=>{
  const p=fixture();p.equipmentBoardAllocations=p.equipmentBoardAllocations.slice(0,1);p.equipmentUnits[1].thermal={method:'driverLoss',conditions,evidence};p.equipmentUnits[2].thermal.lossW=80;
  const seen=[];const r=call('equipmentBoardCheck',p,'1',{...context,readUnitLoss:(project,unit)=>{seen.push(unit.id);return {lossW:20,method:'driverLoss',conditions,evidence,missing:[],inputStamp:'fixture'};}});assert.deepEqual(seen,['2']);assert.equal(r.heat.knownLossW,20);assert.equal(r.heat.rows.length,1);assert.equal(r.heat.status,'fail');
});
test('mismatched or unknown thermal conditions do not establish applicability of the enclosure limit',()=>{
  const p=fixture();p.equipmentUnits[1].thermal.conditions={...conditions,loadCase:'other'};assert.equal(call('equipmentBoardCheck',p,'1',context).heat.status,'incomplete');
  delete p.equipmentUnits[1].thermal.conditions;assert.equal(call('equipmentBoardCheck',p,'1',context).heat.status,'incomplete');
  delete p.equipmentBoards[0].thermal.conditions;assert.equal(call('equipmentBoardCheck',p,'1',context).heat.status,'incomplete');
});
test('missing or ambiguous driver-loss reader remains unknown, even when nominal output watts are present',()=>{
  const p=fixture();p.equipmentUnits[1].thermal={method:'driverLoss',conditions,evidence};p.equipmentUnits[1].electrical={driverSnapshot:{data:{ratedPowerW:80}}};let r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.totalLossW,null);assert.ok(r.heat.unknownUnitIds.includes('2'));
  r=call('equipmentBoardCheck',p,'1',{...context,readUnitLoss:()=>({lossW:20,conditions,evidence,missing:[],ambiguous:true})});assert.equal(r.heat.totalLossW,null);
});
test('declared accessible with no E5 geometry is unknown; a known blocker fails access',()=>{
  const p=fixture();let r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.access.declaredStatus,'accessible');assert.equal(r.access.geometryStatus,'unknown');assert.equal(r.access.status,'incomplete');
  r=call('equipmentBoardCheck',p,'1',{...context,readClearance:()=>({status:'blocked',problems:[],refs:[{collection:'schemeObjects',id:'8'}],inputStamp:'fixture'})});assert.equal(r.access.status,'fail');assert.ok(r.problems.some(row=>row.code==='accessBlocked'&&row.refs.some(ref=>ref.collection==='schemeObjects'&&ref.id==='8')));
});
test('clear geometry does not override an inaccessible or unknown declared service location',()=>{
  const p=fixture(),c={...context,readClearance:()=>({status:'clear',problems:[],refs:[]})};p.equipmentBoards[0].serviceAccess.status='inaccessible';assert.equal(call('equipmentBoardCheck',p,'1',c).access.status,'fail');delete p.equipmentBoards[0].serviceAccess;assert.equal(call('equipmentBoardCheck',p,'1',c).access.status,'incomplete');
});
test('draft heat evidence retains given loss values but never confirms the thermal budget',()=>{
  const p=fixture();p.equipmentUnits[1].thermal.evidence={status:'draft',source:'Unconfirmed'};const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.knownLossW,20);assert.equal(r.heat.status,'incomplete');
});

test('driver loss adapter cannot silently replace the explicitly declared load conditions',()=>{
  const p=fixture();p.equipmentBoardAllocations=p.equipmentBoardAllocations.slice(0,1);p.equipmentUnits[1].thermal={method:'driverLoss',conditions:{...conditions,loadCase:'other'},evidence};p.equipmentBoards[0].thermal.limitW=100;
  const r=call('equipmentBoardCheck',p,'1',{...context,readUnitLoss:()=>({lossW:20,method:'driverLoss',conditions,evidence,missing:[]})});assert.equal(r.heat.knownLossW,20);assert.equal(r.heat.status,'incomplete');
});

test('conflicting physical allocation does not attribute one unit heat to two boards as a confirmed total',()=>{
  const p=fixture();p.equipmentUnits.push({id:'4',kind:'enclosure',label:'Other board'});p.equipmentBoards.push({id:'2',enclosureUnitId:'4',label:'Other'});p.equipmentBoardAllocations.push({id:'5',boardId:'2',unitId:'2'});
  const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.heat.totalLossW,null);assert.ok(r.heat.unknownUnitIds.includes('2'));assert.equal(r.heat.status,'incomplete');
});
