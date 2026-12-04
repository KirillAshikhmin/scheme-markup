import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentBoards.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentBoards.js'))return {};throw e;});
const data=await import('../src/equipmentBoardData.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentBoardData.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const evidence={status:'verified',source:'Synthetic passport'};
const conditions={ambientC:25,ventilation:'natural',loadCase:'design'};
const mount=widthModules=>({profile:'TH35',widthModules,depthMm:50,orientation:'horizontal',clearanceBeforeMm:0,clearanceAfterMm:0,evidence});
const context={isPhysicalMark:(p,id)=>p.marks.some(mark=>mark.id===id&&!mark.virtual),readClearance:()=>({status:'clear',problems:[],refs:[],inputStamp:'synthetic'})};
function fixture(){return {id:'board-fixture',marks:[{id:'1'}],equipment:[{id:'1'}],equipmentUnits:[{id:'1',kind:'enclosure',label:'Enclosure',equipmentId:'1',location:{markId:'1'}},...['2','3'].map((id,i)=>({id,kind:'device',label:id,equipmentId:'1',mounting:mount(6),thermal:{method:'declared',lossW:i?12:8,conditions,evidence}}))],equipmentBoards:[{id:'1',key:'board-key',label:'Board',enclosureUnitId:'1',reserve:[{scope:'board',kind:'modules',value:4,rounding:'none',evidence}],thermal:{method:'declaredBudget',limitW:100,conditions,evidence},serviceAccess:{status:'accessible',location:'Fixture',note:''},evidence}],equipmentBoardRails:[{id:'1',key:'rail-key',boardId:'1',label:'Rail',capacityModules:18,modulePitchMm:18,usableLengthMm:324,usableDepthMm:100,mountingProfile:'TH35',orientation:'horizontal',keepouts:[],evidence}],equipmentBoardAllocations:['2','3'].map((id,i)=>({id:String(i+1),key:'allocation-'+id,boardId:'1',unitId:id,railId:'1',startModule:i*6,spanModules:6,orientation:'horizontal',evidence}))};}

test('board collection shapes expose every owner/reference and retain explicit unknowns',()=>{
  assert.deepEqual(data.EQUIPMENT_BOARD_COLLECTIONS,['equipmentBoards','equipmentBoardRails','equipmentBoardAllocations']);
  const p=fixture();for(const key of data.EQUIPMENT_BOARD_COLLECTIONS)for(const row of p[key])assert.equal(data.equipmentBoardRecordValid(key,row),true);
  assert.equal(data.equipmentBoardRecordValid('equipmentBoardRails',{id:'2',boardId:'1',label:'Unknown'}),true);
  assert.equal(data.equipmentBoardRecordValid('equipmentBoardAllocations',{...p.equipmentBoardAllocations[0],positionMm:0,spanMm:20}),false);
  assert.equal(data.equipmentBoardRecordValid('equipmentBoards',{...p.equipmentBoards[0],serviceAccess:{status:'maybe'}}),false);
  assert.equal(data.equipmentUnitMountingValid({...mount(6),widthModules:-1}),false);
  assert.equal(data.equipmentUnitThermalValid({method:'declared',lossW:-1}),false);
  assert.equal(data.EQUIPMENT_BOARD_ID_OWNERS.find(row=>row.key==='equipmentBoards').paths['reserve.*.railId'],'equipmentBoardRails');
});
test('18 declared places minus 12 allocated leaves 6 and satisfies an explicit reserve of 4',()=>{
  const p=fixture(),before=structuredClone(p),r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.capacity.status,'pass');assert.equal(r.rails[0].capacity,18);assert.equal(r.rails[0].occupied,12);assert.equal(r.rails[0].free,6);assert.equal(r.reserve.status,'pass');assert.equal(r.continuousFit.status,'pass');assert.equal(r.compatibility.status,'pass');assert.equal(r.status,'pass');assert.deepEqual(p,before);
});
test('two rails of six do not provide a continuous place for a unit seven modules wide',()=>{
  const p=fixture();p.equipmentBoardRails[0]={...p.equipmentBoardRails[0],capacityModules:6,usableLengthMm:108};p.equipmentBoardRails.push({...structuredClone(p.equipmentBoardRails[0]),id:'2',key:'r2'});p.equipmentBoardAllocations=p.equipmentBoardAllocations.slice(0,1);p.equipmentBoardAllocations[0].spanModules=7;p.equipmentUnits[1].mounting.widthModules=7;
  const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.capacity.totals[0].capacity,12);assert.equal(r.continuousFit.status,'fail');assert.ok(r.problems.some(row=>row.code==='allocationOverflow'));
});
test('overlap, keepout and mounting mismatch produce separate addressable results',()=>{
  for(const [change,code] of [[p=>p.equipmentBoardAllocations[1].startModule=3,'allocationOverlap'],[p=>p.equipmentBoardRails[0].keepouts=[{unit:'modules',start:2,end:3}],'keepoutOverlap'],[p=>p.equipmentUnits[1].mounting.profile='G32','mountingMismatch']]){const p=fixture();change(p);const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.status,'fail');assert.ok(r.problems.some(row=>row.code===code&&row.refs.length));}
});
test('enclosure dimensions do not invent DIN capacity and unknown pitch prevents unit conversion',()=>{
  const p=fixture();p.equipmentUnits[0].widthMm=1000;delete p.equipmentBoardRails[0].capacityModules;delete p.equipmentBoardRails[0].usableLengthMm;const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.rails[0].capacity,null);assert.equal(r.capacity.status,'incomplete');
  const q=fixture();delete q.equipmentBoardRails[0].modulePitchMm;q.equipmentBoardAllocations[0]={...q.equipmentBoardAllocations[0],startModule:null,spanModules:null,positionMm:0,spanMm:108};assert.equal(call('equipmentBoardCheck',q,'1',context).continuousFit.status,'incomplete');
});
test('percentage reserve uses declared useful capacity and explicit rounding, never a typical reserve',()=>{
  const p=fixture();p.equipmentBoards[0].reserve=[{scope:'rail',railId:'1',kind:'percent',value:21,rounding:'ceil',evidence}];p.equipmentBoardRails[0].keepouts=[{unit:'modules',start:17,end:18}];const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.reserve.rows[0].basis,17);assert.equal(r.reserve.rows[0].required,4);assert.equal(r.reserve.rows[0].free,5);assert.equal(r.reserve.status,'pass');
  delete p.equipmentBoards[0].reserve[0].rounding;assert.equal(call('equipmentBoardCheck',p,'1',context).reserve.status,'incomplete');
  delete p.equipmentBoards[0].reserve;assert.equal(call('equipmentBoardCheck',p,'1',context).reserve.status,'incomplete');
});
test('a unit is counted once despite repeated QF references; same-model distinct units occupy separate places',()=>{
  const p=fixture();p.routingLines=[{id:'1',settings:{protectionUnitId:'2'}},{id:'2',settings:{protectionUnitId:'2'}}];p.equipmentFunctions=[{id:'1',unitId:'2'},{id:'2',unitId:'2'}];const r=call('equipmentBoardCheck',p,'1',context);assert.equal(r.rails[0].occupied,12);assert.equal(r.allocations.length,2);
});
test('atomic board patch keeps metadata/key, is no-op/stale safe and never mutates its input',()=>{
  const p=fixture(),before=structuredClone(p);p.equipmentBoards[0].legacy={keep:true};const r=call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'1',label:'Renamed'}]}},context);assert.equal(r.patch.put.equipmentBoards[0].key,'board-key');assert.deepEqual(r.patch.put.equipmentBoards[0].legacy,{keep:true});assert.equal(p.equipmentBoards[0].label,before.equipmentBoards[0].label);
  assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[p.equipmentBoards[0]]}},context).patch,null);assert.deepEqual(call('equipmentBoardPatch',p,{put:{equipmentBoards:[p.equipmentBoards[0]]}},context).problems,[]);
  assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'1',label:'Later'}]}},{...context,expectedStamp:'old'}).patch,null);assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'1',key:'other'}]}},context).patch,null);
});
test('overflow and overlap remain saved engineering results, while foreign refs and duplicate unit assignment reject',()=>{
  const p=fixture();assert.ok(call('equipmentBoardPatch',p,{put:{equipmentBoardAllocations:[{id:'1',spanModules:20}]}},context).patch);
  for(const row of [{id:'3',boardId:'1',unitId:'2',railId:'1'},{id:'3',boardId:'1',unitId:'99',railId:'1'},{id:'3',boardId:'1',unitId:'3',railId:'99'}])assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoardAllocations:[row]}},context).patch,null);
});
test('rail removal requires explicit retained allocation updates; no automatic deletion or movement',()=>{
  const p=fixture(),before=structuredClone(p);assert.equal(call('equipmentBoardPatch',p,{remove:{equipmentBoardRails:['1']}},context).patch,null);
  const r=call('equipmentBoardPatch',p,{remove:{equipmentBoardRails:['1']},put:{equipmentBoardAllocations:p.equipmentBoardAllocations.map(row=>({id:row.id,railId:null}))}},context);assert.ok(r.patch);assert.deepEqual(r.patch.put.equipmentBoardAllocations.map(row=>row.id),['1','2']);assert.deepEqual(p,before);
});
test('shared enclosure and enclosure nesting cycles are invalid ownership, independent of board scope',()=>{
  const p=fixture();assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'2',enclosureUnitId:'1',label:'Duplicate'}]}},context).patch,null);
  p.equipmentUnits.push({id:'4',kind:'enclosure',label:'Child'});p.equipmentBoards.push({id:'2',enclosureUnitId:'4',label:'Child'});
  const r=call('equipmentBoardPatch',p,{put:{equipmentBoardAllocations:[{id:'3',boardId:'1',unitId:'4'},{id:'4',boardId:'2',unitId:'1'}]}},context);assert.equal(r.patch,null);assert.ok(r.problems.some(row=>row.code==='containmentCycle'));
});
test('missing physical context and virtual enclosure are rejected without inferring their nature',()=>{
  const p=fixture();assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'1',label:'New'}]}},{}).patch,null);p.marks[0].virtual=true;assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoards:[{id:'1',label:'New'}]}},context).patch,null);
});

test('unknown rail bounds or keepouts prevent a continuous-fit claim; invalid extents never create negative gaps',()=>{
  for(const change of [p=>delete p.equipmentBoardRails[0].keepouts,p=>{delete p.equipmentBoardRails[0].capacityModules;delete p.equipmentBoardRails[0].usableLengthMm;}]){const p=fixture();change(p);assert.notEqual(call('equipmentBoardCheck',p,'1',context).continuousFit.status,'pass');}
  const p=fixture();p.equipmentBoardAllocations[0].spanModules=20;p.equipmentBoardRails[0].keepouts=[{unit:'modules',start:25,end:26}];const r=call('equipmentBoardCheck',p,'1',context);assert.ok(r.rails[0].freeIntervals.every(([a,b])=>a>=0&&b>=a&&b<=18));
});
test('new rows validate their board dependency while old unrelated board errors do not block repair',()=>{
  const p=fixture();p.marks[0].virtual=true;assert.equal(call('equipmentBoardPatch',p,{put:{equipmentBoardRails:[{...p.equipmentBoardRails[0],id:'2',key:'new-rail'}]}},context).patch,null);
  const q=fixture();q.equipmentBoards.push({id:'9',enclosureUnitId:'999',label:'Old unresolved board'});assert.ok(call('equipmentBoardPatch',q,{put:{equipmentBoardRails:[{id:'1',label:'New label'}]}},context).patch);
});
test('malformed imported child arrays remain diagnostics instead of throwing or pretending to contain no units',()=>{
  for(const change of [p=>p.equipmentBoardRails[0].keepouts={},p=>p.equipmentBoards[0].reserve=[null],p=>p.equipmentBoardAllocations={},p=>p.equipmentBoardRails.push(null)]){const p=fixture();change(p);const r=call('equipmentBoardCheck',p,'1',context);assert.notEqual(r.status,'pass');assert.ok(r.problems.some(row=>row.code==='recordInvalid'));}
});
test('negative free space with unknown pitch is incomparable, never a converted zero reserve',()=>{
  const p=fixture();p.equipmentBoardAllocations[0].spanModules=20;delete p.equipmentBoardRails[0].modulePitchMm;p.equipmentBoards[0].reserve=[{scope:'board',kind:'mm',value:1,rounding:'none',evidence}];const row=call('equipmentBoardCheck',p,'1',context).reserve.rows[0];assert.equal(row.basis,null);assert.equal(row.free,null);
});

test('reordering reserve rules keeps the board warning key stable for accepted decisions',()=>{
  const p=fixture();p.equipmentBoards[0].reserve=[{scope:'board',kind:'modules',value:7,rounding:'none',evidence},{scope:'board',kind:'modules',value:0,rounding:'none',evidence}];const before=call('equipmentBoardCheck',p,'1',context).problems.filter(row=>row.code==='reserveInsufficient').map(row=>row.key);p.equipmentBoards[0].reserve.reverse();const after=call('equipmentBoardCheck',p,'1',context).problems.filter(row=>row.code==='reserveInsufficient').map(row=>row.key);assert.deepEqual(after,before);
});

test('explicit rail deletion can retain unplaced allocations and an unbound rail reserve without losing their values',()=>{
  const p=fixture();p.equipmentBoards[0].reserve=[{scope:'rail',railId:'1',kind:'modules',value:4,rounding:'none',evidence,note:'keep this decision'}];
  const r=call('equipmentBoardPatch',p,{remove:{equipmentBoardRails:['1']},put:{equipmentBoardAllocations:p.equipmentBoardAllocations.map(row=>({id:row.id,railId:null})),equipmentBoards:[{id:'1',reserve:[{...p.equipmentBoards[0].reserve[0],railId:null}]}]}},context);assert.ok(r.patch);assert.equal(r.patch.put.equipmentBoards[0].reserve[0].value,4);assert.equal(r.patch.put.equipmentBoards[0].reserve[0].note,'keep this decision');
  const q={...p,equipmentBoardRails:[],equipmentBoardAllocations:r.patch.put.equipmentBoardAllocations,equipmentBoards:r.patch.put.equipmentBoards};assert.equal(call('equipmentBoardCheck',q,'1',context).reserve.status,'incomplete');assert.equal(q.equipmentBoardAllocations.length,2);
});
