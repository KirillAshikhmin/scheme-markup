import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/equipmentProject.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentProject.js'))return {};throw e;});
const call=(name,...args)=>{assert.equal(typeof api[name],'function','нужен '+name);return api[name](...args);};
const context={isPhysicalMark:(project,id)=>project.marks.some(mark=>mark.id===id&&!mark.virtual)};
const unit=(id='1',extra={})=>({id,label:'Unit '+id,kind:'device',equipmentId:'1',location:{markId:'1'},measurement:{kind:'piece'},procurement:{mode:'separate',reserve:{kind:'pieces',value:0}},...extra});
const length=(id='1',extra={})=>unit(id,{kind:'linearMaterial',measurement:{kind:'length',lengthMm:2350},procurement:{mode:'separate',reserve:{kind:'lengthMm',value:150},packaging:{unit:'lengthMm',size:5000}},...extra});
function fixture(){return {id:'test',equipment:[{id:'1',name:'Model'},{id:'2',name:'Other'}],marks:[{id:'1',schemeId:'1'},{id:'2',schemeId:'2'},{id:'3',schemeId:'1',virtual:true}],routingNodes:[],schemeObjects:[],routingLedSections:[{id:'1',markId:'1'}],placements:[],equipmentUnits:[],equipmentFunctions:[],equipmentKits:[],equipmentSelections:[]};}
const schedule=p=>call('buildEquipmentSchedule',p,{},context);
const group=(result,unit='piece')=>result.quantities.find(row=>row.unit===unit);

test('one physical unit has one count despite five placements and four functions',()=>{
  const p=fixture();p.equipmentUnits=[unit()];p.equipmentFunctions=Array.from({length:4},(_,i)=>({id:String(i+1),label:'Channel',kind:'output',unitId:'1',endpoints:[],markIds:[]}));p.placements=Array.from({length:5},(_,i)=>({id:String(i+1),equipmentId:'1',markId:'1',links:['2'],unitId:'1',bindingRole:'reference'}));const before=structuredClone(p),r=schedule(p);
  assert.equal(r.units.length,1);assert.equal(r.functions.length,4);assert.deepEqual(group(r).installed,{known:1,unknown:0});assert.deepEqual(group(r).required,{known:1,unknown:0});assert.deepEqual(group(r).delivery,{known:1,unknown:0});assert.deepEqual(p,before);
  p.equipmentFunctions.reverse();p.equipmentFunctions[0].label='Renamed';assert.deepEqual(group(schedule(p)).installed,{known:1,unknown:0});
});
test('two equal-model physical identities remain two units, even at the same mark',()=>{
  const p=fixture();p.equipmentUnits=[unit('1'),unit('2')];assert.deepEqual(group(schedule(p)).installed,{known:2,unknown:0});
});
test('legacy placements and their links do not establish physical or purchase quantity',()=>{
  const p=fixture();p.placements=[{id:'1',equipmentId:'1',markId:'1',links:['2']},{id:'2',equipmentId:'1',markId:'2',links:['1']}];const before=structuredClone(p),r=schedule(p);
  assert.equal(r.units.length,0);assert.equal(r.legacyPlacements.length,2);assert.ok(r.legacyPlacements.every(row=>row.quantity===null));assert.deepEqual(r.quantities,[]);assert.deepEqual(p,before);
});
test('length, installation reserve and delivery packaging are separate independently checked values',()=>{
  const p=fixture();p.equipmentUnits=[length()];const r=schedule(p),row=r.units[0];assert.equal(row.quantity.installed,2350);assert.equal(row.quantity.required,2500);assert.equal(row.quantity.delivery,null);assert.equal(row.deliveryScope,'group');assert.ok(row.deliveryGroupKey);
  assert.deepEqual(group(r,'lengthMm').installed,{known:2350,unknown:0});assert.deepEqual(group(r,'lengthMm').required,{known:2500,unknown:0});assert.deepEqual(group(r,'lengthMm').delivery,{known:5000,unknown:0});
});
test('delivery rounds after aggregating compatible piece and length requirements',()=>{
  const pieces=fixture();pieces.equipmentUnits=['1','2'].map(id=>unit(id,{procurement:{mode:'separate',reserve:{kind:'pieces',value:0},packaging:{unit:'piece',size:10}}}));const a=group(schedule(pieces));assert.deepEqual(a.required,{known:2,unknown:0});assert.deepEqual(a.delivery,{known:10,unknown:0});
  const lengths=fixture();lengths.equipmentUnits=[length('1'),length('2')];const b=group(schedule(lengths),'lengthMm');assert.deepEqual(b.installed,{known:4700,unknown:0});assert.deepEqual(b.required,{known:5000,unknown:0});assert.deepEqual(b.delivery,{known:5000,unknown:0});
});
test('incompatible packaging and provenance remain distinct delivery groups',()=>{
  const p=fixture();p.equipmentUnits=[length('1'),length('2',{procurement:{mode:'separate',reserve:{kind:'lengthMm',value:150},packaging:{unit:'lengthMm',size:3000}}}),length('3',{evidence:{status:'owner',source:'Another basis'}})];
  const groups=schedule(p).quantities;assert.equal(groups.length,3);assert.deepEqual(groups.map(row=>row.delivery.known).sort((a,b)=>a-b),[3000,5000,5000]);
});
test('zero reserve is known, missing reserve stays unknown, and percentage changes only required length',()=>{
  const p=fixture();p.equipmentUnits=[length('1',{procurement:{mode:'separate',reserve:{kind:'lengthMm',value:0}}})];assert.deepEqual(group(schedule(p),'lengthMm').delivery,{known:2350,unknown:0});
  p.equipmentUnits[0].procurement={mode:'separate'};const missing=schedule(p);assert.equal(missing.units[0].quantity.required,null);assert.deepEqual(group(missing,'lengthMm').required,{known:0,unknown:1});
  p.equipmentUnits[0].measurement.lengthMm=2500;p.equipmentUnits[0].procurement={mode:'separate',reserve:{kind:'percent',value:10},packaging:{unit:'lengthMm',size:1000}};const percent=schedule(p);assert.equal(percent.units[0].quantity.installed,2500);assert.deepEqual(group(percent,'lengthMm').required,{known:2750,unknown:0});assert.deepEqual(group(percent,'lengthMm').delivery,{known:3000,unknown:0});
});
test('unknown geometry sources never fall back to mark points or count, and units do not collapse by geometry',()=>{
  const p=fixture();p.marks[0].points=[{x:0,y:0},{x:1,y:0}];p.equipmentUnits=[length('1',{measurement:{kind:'length',lengthSource:{kind:'ledSections',sectionIds:['1']}}}),length('2',{measurement:{kind:'length',lengthSource:{kind:'railPath',markId:'1'}}})];const before=structuredClone(p),r=schedule(p);
  assert.ok(r.units.every(row=>row.quantity.installed===null));assert.deepEqual(group(r,'lengthMm').installed,{known:0,unknown:2});assert.ok(r.problems.some(x=>x.code==='lengthSourcePending'));assert.deepEqual(p,before);
});
test('known subtotal plus unknown rows never becomes a complete zero or complete delivery',()=>{
  const p=fixture();p.equipmentUnits=[length('1',{procurement:{mode:'separate',reserve:{kind:'lengthMm',value:0}}}),length('2',{measurement:{kind:'length',lengthMm:null},procurement:{mode:'separate',reserve:{kind:'lengthMm',value:0}}})];const g=group(schedule(p),'lengthMm');assert.deepEqual(g.installed,{known:2350,unknown:1});assert.equal(g.status,'partial');assert.equal(g.delivery.unknown,1);
});
test('kit order excludes included components; component order excludes kit purchase',()=>{
  const p=fixture();p.equipmentUnits=[unit('1',{procurement:{mode:'included'}}),unit('2',{procurement:{mode:'included'}}),unit('3')];p.equipmentKits=[{id:'1',label:'Kit',equipmentId:'2',members:[{unitId:'1',includedInDelivery:true},{unitId:'2',includedInDelivery:true},{unitId:'3',includedInDelivery:false}],procurementMode:'kit'}];
  const r=schedule(p);assert.equal(group(r,'kit').delivery.known,1);assert.equal(r.quantities.filter(x=>x.unit==='piece').reduce((n,x)=>n+x.delivery.known,0),1);assert.equal(r.units.reduce((n,x)=>n+x.quantity.installed,0),3);
  p.equipmentKits[0].procurementMode='components';for(const row of p.equipmentUnits.slice(0,2))row.procurement={mode:'separate',reserve:{kind:'pieces',value:0}};const c=schedule(p);assert.equal(c.quantities.filter(x=>x.unit==='kit').reduce((n,x)=>n+x.delivery.known,0),0);assert.equal(group(c).delivery.known,3);
});
test('double included ownership and contradictory delivery choices never hide components in a guessed order',()=>{
  const p=fixture();p.equipmentUnits=[unit('1',{procurement:{mode:'included'}})];const kit=id=>({id,label:'Kit',equipmentId:'2',members:[{unitId:'1',includedInDelivery:true}],procurementMode:'kit'});p.equipmentKits=[kit('1'),kit('2')];let r=schedule(p);assert.ok(r.problems.some(x=>x.code==='kitOwnershipConflict'));assert.equal(r.units[0].quantity.delivery,null);
  p.equipmentKits.pop();p.equipmentUnits[0].procurement={mode:'separate',reserve:{kind:'pieces',value:0}};r=schedule(p);assert.ok(r.problems.some(x=>x.code==='procurementConflict'));assert.equal(r.units[0].quantity.delivery,null);
});
test('selection fulfillment reduces a separate requirement without adding model candidates to physical quantities',()=>{
  const p=fixture();p.equipmentUnits=[unit()];p.equipmentFunctions=[{id:'1',label:'Unrealized',kind:'output',endpoints:[],markIds:['3']}];p.equipmentSelections=[{id:'1',label:'Need',requiredKind:'device',requiredQuantity:{unit:'piece',value:3},candidateEquipmentIds:['1','2'],selectedEquipmentId:'1',modelStatus:'selected',fulfilledUnitIds:['1']}];const r=schedule(p);
  assert.equal(r.selections[0].fulfilledQuantity,1);assert.equal(r.selections[0].remainingQuantity,2);assert.equal(group(r).installed.known,1);assert.equal(group(r).delivery.known,1);assert.ok(r.problems.some(x=>x.code==='functionUnitMissing'));
});
test('unknown fulfilled material and incompatible selected model remain incomplete rather than subtracting zero',()=>{
  const p=fixture();p.equipmentUnits=[length('1',{measurement:{kind:'length',lengthMm:null}})];p.equipmentSelections=[{id:'1',label:'Need length',requiredKind:'linearMaterial',requiredQuantity:{unit:'lengthMm',value:5000},candidateEquipmentIds:['1','2'],selectedEquipmentId:'2',fulfilledUnitIds:['1']}];const r=schedule(p);assert.equal(r.selections[0].fulfilledQuantity,null);assert.equal(r.selections[0].remainingQuantity,null);assert.ok(r.problems.some(x=>x.code==='selectionModelConflict'));
});
test('piece percentage without an explicit rounding contract is not silently rounded to a second item',()=>{
  const p=fixture();p.equipmentUnits=[unit('1',{procurement:{mode:'separate',reserve:{kind:'percent',value:10}}})];const r=schedule(p);assert.equal(r.units[0].quantity.required,null);assert.ok(r.problems.some(x=>x.code==='procurementConflict'));
});
test('mark filtering deduplicates units across their own location and reference placements',()=>{
  const p=fixture();p.equipmentUnits=[unit('1'),unit('2',{location:{markId:'2'}})];p.placements=[{id:'1',equipmentId:'1',markId:'2',links:[],unitId:'1',bindingRole:'reference'}];
  const r=call('buildEquipmentSchedule',p,{markIds:['1','2']},context);assert.equal(group(r).installed.known,2);assert.equal(call('buildEquipmentSchedule',p,{markIds:['2']},context).units.length,2);assert.equal(call('buildEquipmentSchedule',p,{unitIds:['1']},context).units.length,1);
});

test('duplicate stable physical identity is not counted as two known installed devices',()=>{
  const p=fixture();p.equipmentUnits=[unit('1',{key:'same-physical'}),unit('2',{key:'same-physical'})];const r=schedule(p);assert.ok(r.problems.some(x=>x.code==='identityConflict'));assert.deepEqual(group(r).installed,{known:0,unknown:2});
});
