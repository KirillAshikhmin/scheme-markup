import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {electricalPortBindingPatch} from '../src/routing/electricalProject.js';
import * as electricalPanel from '../src/panels/electricalProject.js';
import * as ledPanel from '../src/panels/routing.js';
import {routingLedHostStamp} from '../src/routing/geometry.js';
import {uiDialogDepth} from '../src/panels/ui.js';
const call=(name,...args)=>{assert.equal(typeof ledPanel[name],'function','нужен '+name);return ledPanel[name](...args);};
function fixture(){
  const made=model.addScheme(model.createProject(),{name:'Synthetic',width:1000,height:1000});let p=model.setPlanScale(made.project,made.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;p=model.setPlanOrigin(p,made.scheme.id,{at:{x:0,y:0},turn:0}).project;
  const module=model.addMark(p,{schemeId:made.scheme.id,typeId:p.markTypes.find(type=>type.kind==='point')?.id||p.markTypes[0].id,points:[{x:.2,y:.2}]});p=module.project;
  const mark=model.addMark(p,{schemeId:made.scheme.id,typeId:p.markTypes.find(type=>type.code==='Л').id,kind:'line',points:[{x:0,y:0},{x:.5,y:0}]});p=model.updateMark(mark.project,mark.mark.id,{heightAboveFloor:1000}).project;
  const stamp=routingLedHostStamp(p,mark.mark.id),position={xMm:0,yMm:0,zRef:'floor',offsetMm:1000};
  p=model.setRoutingLedFeeds(p,{markId:mark.mark.id,start:{alongMm:0,hostGeometryStamp:stamp},end:{alongMm:5000,hostGeometryStamp:stamp},feeds:[{alongMm:0,hostGeometryStamp:stamp,position}],powerSupply:{label:'Supply',schemeId:made.scheme.id,position},controller:null,profileSnapshot:{family:'led',source:{document:'F'},data:{mode:'rgbw',voltageV:24,channels:[{label:'r'},{label:'g'},{label:'b'},{label:'w'}]}},channelMap:[]}).project;
  const supply=p.routingNodes.find(node=>node.kind==='powerSupply'),feed=p.routingNodes.find(node=>node.kind==='ledFeed'),out=supply.ports.find(port=>port.kind==='dcOutput'),into=feed.ports[0];
  p={...p,equipmentUnits:[{id:'1',label:'Driver',kind:'device',location:{markId:module.mark.id}},{id:'2',label:'Strip',kind:'linearMaterial',location:{markId:mark.mark.id}}],equipmentFunctions:[{id:'1',label:'Red output',kind:'output',unitId:'1',channelKey:'label only',markIds:[],endpoints:[{nodeId:supply.id,portId:out.id,signal:'r'}]},{id:'2',label:'Red input',kind:'input',unitId:'2',markIds:[],endpoints:[{nodeId:feed.id,portId:into.id,signal:'r'}]}]};
  const binding={moduleMarkId:module.mark.id,direction:'output',channel:'7',terminal:'X7',source:'F',status:'verified',equipmentFunctionId:'1',signal:'r',custom:{keep:true}};
  p=model.applyRoutingPatch(p,{put:{routingNodes:p.routingNodes.map(node=>({...node,...(node.id===supply.id?{host:{markId:module.mark.id}}:{}),data:{...node.data,equipmentUnitId:node.id===supply.id?'1':'2'},ports:node.ports.map(port=>({...port,signals:[{signal:'r',purpose:'r'}],...(port.id===into.id?{ioBinding:binding}:{})}))})),routingLedSections:[{...p.routingLedSections[0],channelMap:[{nodeId:supply.id,portId:out.id,channel:'r',signal:'r',custom:{keep:'map'}}]}]}}).project;
  const section=p.routingLedSections[0];return {p,section,moduleId:module.mark.id,nodeId:feed.id,portId:into.id,supplyId:supply.id,outId:out.id,stamp};
}
function ioOf(p,id){return p.routingNodes.flatMap(node=>node.ports).find(port=>port.id===id).ioBinding;}
function saveIo(p,nodeId,portId,binding){const prepared=electricalPortBindingPatch(p,{nodeId,portId,binding});return prepared.patch?model.applyRoutingPatch(p,prepared.patch):{project:p,changed:false,problems:prepared.problems};}
function ledInput(f){return {sectionId:f.section.id,markId:f.section.markId,start:f.section.start,end:f.section.end,feeds:f.section.feedNodeIds.map(id=>{const node=f.p.routingNodes.find(row=>row.id===id);return {id,alongMm:node.data.alongMm,hostGeometryStamp:node.data.hostGeometryStamp,position:node.position};}),powerSupply:f.section.powerSupplyNodeId,controller:f.section.controllerNodeId||null,profileSnapshot:f.section.profileSnapshot,channelMap:f.section.channelMap,expectedStamp:model.routingInputStamp(f.p)};}
function mapRow(f,extra={}){return {index:0,nodeId:f.supplyId,portId:f.outId,channel:'r',signal:'r',functionId:'1',...extra};}

test('I/O patch preserves optional function and legacy metadata while editing ordinary fields',()=>{
  const f=fixture(),before=structuredClone(f.p),old=ioOf(f.p,f.portId);const {equipmentFunctionId,...ordinary}=old;ordinary.terminal='X8';const saved=saveIo(f.p,f.nodeId,f.portId,ordinary);assert.deepEqual(saved.problems,[]);assert.equal(ioOf(saved.project,f.portId).equipmentFunctionId,'1');assert.deepEqual(ioOf(saved.project,f.portId).custom,{keep:true});assert.equal(ioOf(saved.project,f.portId).channel,'7');assert.deepEqual(f.p,before);
});
test('I/O explicit clear removes only function assignment; unknown/foreign/kind mismatches reject',()=>{
  const f=fixture(),old=ioOf(f.p,f.portId);let saved=saveIo(f.p,f.nodeId,f.portId,{...old,equipmentFunctionId:null});assert.deepEqual(saved.problems,[]);assert.equal(ioOf(saved.project,f.portId).equipmentFunctionId,undefined);assert.equal(ioOf(saved.project,f.portId).moduleMarkId,f.moduleId);assert.equal(ioOf(saved.project,f.portId).terminal,'X7');
  for(const id of ['999','2'])assert.ok(saveIo(f.p,f.nodeId,f.portId,{...old,equipmentFunctionId:id}).problems.length);
  assert.ok(saveIo(f.p,f.nodeId,f.portId,{...old,equipmentFunctionId:'1',signal:'wrong'}).problems.length);
});
test('unchanged lost I/O function remains visible data, never replaced by a coincidental index',()=>{
  const f=fixture();f.p.routingNodes.find(node=>node.id===f.nodeId).ports[0].ioBinding.equipmentFunctionId='0';const old=ioOf(f.p,f.portId);const saved=saveIo(f.p,f.nodeId,f.portId,{...old});assert.equal(saved.changed,false);assert.equal(ioOf(saved.project,f.portId).equipmentFunctionId,'0');
});
test('LED save assigns only explicit unit/function refs and preserves addresses, geometry and metadata',()=>{
  const f=fixture(),before=structuredClone(f.p),saved=call('routingLedEquipmentSave',f.p,ledInput(f),{equipmentUnitId:'2',channelRows:[mapRow(f)]});assert.deepEqual(saved.problems,[]);const section=saved.project.routingLedSections[0];assert.equal(section.equipmentUnitId,'2');assert.equal(section.channelMap[0].functionId,'1');assert.deepEqual(section.channelMap[0].custom,{keep:'map'});assert.deepEqual(section.channelMap[0],{...f.section.channelMap[0],functionId:'1'});assert.deepEqual(saved.project.routingNodes,f.p.routingNodes);assert.deepEqual(f.p,before);
});
test('LED no-op and explicit removal retain original legacy mapping fields without invented signals',()=>{
  const f=fixture();delete f.section.channelMap[0].signal;const saved=call('routingLedEquipmentSave',f.p,ledInput(f),{equipmentUnitId:null,channelRows:[mapRow(f,{signal:'',functionId:''})]});assert.equal(saved.changed,false);assert.deepEqual(saved.project,f.p);
  f.section.channelMap[0].functionId='1';const cleared=call('routingLedEquipmentSave',f.p,ledInput(f),{channelRows:[mapRow(f,{signal:'',functionId:null})]});assert.equal(cleared.project.routingLedSections[0].channelMap[0].functionId,undefined);assert.equal(cleared.project.routingLedSections[0].channelMap[0].signal,undefined);assert.deepEqual(cleared.project.routingLedSections[0].channelMap[0].custom,{keep:'map'});
});
test('LED wrong unit/function/foreign port or duplicate row fails atomically, including draft-minted feeds',()=>{
  const f=fixture(),before=structuredClone(f.p);const input=ledInput(f);input.feeds.push({alongMm:1000,hostGeometryStamp:f.stamp,position:{xMm:1000,yMm:0,zRef:'floor',offsetMm:1000}});
  for(const assignment of [{equipmentUnitId:'1',channelRows:[mapRow(f)]},{equipmentUnitId:'999',channelRows:[mapRow(f)]},{channelRows:[mapRow(f,{functionId:'2'})]},{channelRows:[mapRow(f,{portId:f.portId})]},{channelRows:[mapRow(f),mapRow(f)]}]){const saved=call('routingLedEquipmentSave',f.p,input,assignment);assert.equal(saved.changed,false);assert.equal(saved.project,f.p);assert.ok(saved.problems.length);assert.deepEqual(f.p,before);}
});
test('LED stale save returns unchanged source and keeps unresolved existing IDs on unrelated saves',()=>{
  const f=fixture();const saved=call('routingLedEquipmentSave',f.p,{...ledInput(f),expectedStamp:'old'},{equipmentUnitId:'2',channelRows:[mapRow(f)]});assert.equal(saved.project,f.p);assert.equal(saved.changed,false);assert.ok(saved.problems.length);
  f.section.equipmentUnitId='0';f.section.channelMap[0].functionId='0';const kept=call('routingLedEquipmentSave',f.p,ledInput(f),{equipmentUnitId:'0',channelRows:[mapRow(f,{functionId:'0'})]});assert.equal(kept.changed,false);assert.equal(kept.project.routingLedSections[0].equipmentUnitId,'0');
});
function documentStub(){
  const make=tag=>({tagName:tag.toUpperCase(),children:[],parentNode:null,listeners:new Map(),attrs:new Map(),className:'',_value:'',_valueSet:false,style:{setProperty(){}},dataset:{},disabled:false,
    get value(){if(this.tagName==='SELECT'){const options=this.all().filter(node=>node.tagName==='OPTION');return this._valueSet?(options.some(node=>node.value===this._value)?this._value:''):(options[0]?.value||'');}return this._value;},set value(value){this._value=String(value);this._valueSet=true;},
    get classList(){return{contains:n=>this.className.split(/\s+/).includes(n),add:(...ns)=>{this.className+=' '+ns.join(' ');},remove:n=>{this.className=this.className.split(/\s+/).filter(x=>x!==n).join(' ');}};},
    append(...nodes){for(const node of nodes){node.parentNode=this;this.children.push(node);}},prepend(...nodes){for(const node of nodes)node.parentNode=this;this.children.unshift(...nodes);},replaceChildren(...nodes){this.children=[];this.append(...nodes);},
    setAttribute(k,v){this.attrs.set(k,String(v));if(k==='name')this.name=v;},getAttribute(k){return this.attrs.get(k);},
    addEventListener(k,f){if(!this.listeners.has(k))this.listeners.set(k,[]);this.listeners.get(k).push(f);},removeEventListener(k,f){this.listeners.set(k,(this.listeners.get(k)||[]).filter(x=>x!==f));},
    fire(k,extra={}){for(const fn of this.listeners.get(k)||[])fn({target:this,preventDefault(){},...extra});},click(){if(!this.disabled)this.fire('click');},focus(){doc.activeElement=this;},reportValidity(){return this.all().every(node=>!node.required||node.disabled||!!node.value);},checkValidity(){return this.reportValidity();},
    remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this);this.parentNode=null;},all(){return this.children.flatMap(n=>[n,...n.all()]);},
    matches(selector){const s=selector.trim();if(s.startsWith('.'))return this.classList.contains(s.slice(1));const match=s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return match?this.attrs.has(match[1])&&(match[2]===undefined||this.getAttribute(match[1])===match[2]):this.tagName===s.toUpperCase();},
    querySelector(selector){return this.all().find(n=>selector.split(',').some(s=>n.matches(s)))||null;},querySelectorAll(selector){return this.all().filter(n=>selector.split(',').some(s=>n.matches(s)));},
  });
  const doc=make('document'),host=make('div');doc.append(host);doc.createElement=make;doc.createElementNS=(_n,t)=>make(t);doc.getElementById=id=>id==='dialog-host'?host:null;return doc;
}
function withDocument(run){const previous=globalThis.document,doc=documentStub();globalThis.document=doc;try{run(doc);}finally{while(uiDialogDepth())doc.fire('keydown',{key:'Escape'});globalThis.document=previous;}}
const find=(doc,attribute,value)=>doc.all().find(node=>node.attrs.has(attribute)&&(value===undefined||node.getAttribute(attribute)===value));
function openIo(doc,f){const state={project:f.p,app:'edit',layout:'desktop'},commits=[];electricalPanel.openElectricalProject({getState:()=>state,subscribe:()=>()=>{}},{page:'io',commit:(before,after)=>{commits.push({before,after});state.project=after;}});find(doc,'data-electrical-io',f.portId).click();return {state,commits,form:find(doc,'data-electrical-binding-form',f.portId)};}

test('real I/O form displays the explicit function, keeps channel text and saves one history entry',()=>withDocument(doc=>{
  const f=fixture(),box=openIo(doc,f);const select=box.form.all().find(node=>node.name==='equipmentFunctionId');assert.ok(select);assert.equal(select.value,'1');assert.equal(box.form.all().find(node=>node.name==='channel').value,'7');select.value='';box.form.fire('submit');assert.equal(box.commits.length,1);const saved=ioOf(box.state.project,f.portId);assert.equal(saved.equipmentFunctionId,undefined);assert.equal(saved.channel,'7');assert.deepEqual(saved.custom,{keep:true});
}));
for(const mode of ['stale','readonly','cancel'])test('I/O form does not commit after '+mode,()=>withDocument(doc=>{
  const f=fixture(),box=openIo(doc,f);const select=box.form.all().find(node=>node.name==='equipmentFunctionId');assert.ok(select);select.value='';if(mode==='stale')box.state.project={...box.state.project,name:'Changed'};if(mode==='readonly')box.state.app='view';if(mode==='cancel')doc.fire('keydown',{key:'Escape'});box.form.fire('submit');assert.equal(box.commits.length,0);
}));
test('LED real equipment controls explicitly add/remove a map and keep missing choices without selecting another',()=>withDocument(doc=>{
  const f=fixture();f.section.equipmentUnitId='0';f.section.channelMap[0].functionId='0';const controls=call('routingLedEquipmentFields',f.p,f.section,{editable:true});doc.append(controls.element);
  assert.equal(doc.all().find(node=>node.name==='led.equipmentUnitId').value,'0');assert.equal(doc.all().find(node=>node.name==='led.channelMap.functionId').value,'0');const before=controls.read();assert.equal(before.channelRows[0].functionId,'0');
  find(doc,'data-led-map-add').click();const maps=doc.all().filter(node=>node.attrs.has('data-led-map-row'));assert.equal(maps.length,2);find(maps[1],'data-led-map-remove').click();assert.ok(controls.element.reportValidity());const prepared=call('routingLedEquipmentSave',f.p,ledInput(f),controls.read());assert.equal(prepared.changed,false);
}));
test('LED real controls never fill node/port/channel/signal from a selected function and readonly has no edit path',()=>withDocument(doc=>{
  const f=fixture(),controls=call('routingLedEquipmentFields',f.p,f.section,{editable:true});doc.append(controls.element);const functionSelect=doc.all().find(node=>node.name==='led.channelMap.functionId');functionSelect.value='1';functionSelect.fire('change');const row=controls.read().channelRows[0];assert.equal(row.nodeId,f.supplyId);assert.equal(row.portId,f.outId);assert.equal(row.channel,'r');assert.equal(row.signal,'r');assert.equal(row.functionId,'1');
  const readonly=call('routingLedEquipmentFields',f.p,f.section,{editable:false});assert.ok(readonly.element.all().filter(node=>['INPUT','SELECT','BUTTON'].includes(node.tagName)).every(node=>node.disabled));
}));

test('new LED mappings cannot introduce a second answer for the same node and channel',()=>{
  const f=fixture(),duplicate={...mapRow(f)};delete duplicate.index;const result=call('routingLedEquipmentSave',f.p,ledInput(f),{channelRows:[mapRow(f),duplicate]});assert.equal(result.changed,false);assert.equal(result.project,f.p);assert.ok(result.problems.length);
});
test('function/unit ownership through a routing node still rejects a virtual physical location',()=>{
  const f=fixture();f.p.marks.push({...f.p.marks[0],id:'99',electrical:{nature:'virtual'}});f.p.routingNodes.push({...f.p.routingNodes[0],id:'99',host:{markId:'99'},ports:[{id:'99',kind:'dcOutput',signals:[]}]});
  f.p.equipmentUnits[0].location={routingNodeId:'99'};delete ioOf(f.p,f.portId).equipmentFunctionId;const result=saveIo(f.p,f.nodeId,f.portId,{...ioOf(f.p,f.portId),equipmentFunctionId:'1'});assert.equal(result.changed,false);assert.ok(result.problems.length);
  f.p.equipmentUnits[0].location={markId:f.moduleId};f.p.equipmentUnits[1].location={routingNodeId:'99'};const led=call('routingLedEquipmentSave',f.p,ledInput(f),{equipmentUnitId:'2',channelRows:[mapRow(f)]});assert.equal(led.changed,false);assert.ok(led.problems.length);
});
test('LED form adds a declared mapping through actual controls without copying a function label into its channel',()=>withDocument(doc=>{
  const f=fixture(),controls=call('routingLedEquipmentFields',f.p,f.section,{editable:true});doc.append(controls.element);find(doc,'data-led-map-add').click();const row=doc.all().filter(node=>node.attrs.has('data-led-map-row')).at(-1);
  const named=name=>row.all().find(node=>node.name==='led.channelMap.'+name);named('nodeId').value=f.nodeId;named('nodeId').fire('change');assert.equal(named('portId').value,'');named('portId').value=f.portId;named('portId').fire('change');assert.equal(named('channel').value,'');named('channel').value='r';named('signal').value='r';named('signal').fire('change');assert.equal(named('functionId').value,'');named('functionId').value='2';named('functionId').fire('change');assert.equal(named('channel').value,'r');
  const saved=call('routingLedEquipmentSave',f.p,ledInput(f),controls.read());assert.deepEqual(saved.problems,[]);assert.equal(saved.project.routingLedSections[0].channelMap.length,2);assert.equal(saved.project.routingLedSections[0].channelMap[1].functionId,'2');assert.deepEqual(saved.project.routingLedSections[0].channelMap[0],f.section.channelMap[0]);
}));


test('legacy duplicate LED mappings stay untouched on no-op and can be removed explicitly',()=>{
  const f=fixture();f.section.channelMap.push({...f.section.channelMap[0],custom:{keep:'second'}});
  const rows=[mapRow(f,{functionId:''}),mapRow(f,{index:1,functionId:''})];
  const unchanged=call('routingLedEquipmentSave',f.p,ledInput(f),{channelRows:rows});assert.equal(unchanged.changed,false);assert.deepEqual(unchanged.project,f.p);
  const fixed=call('routingLedEquipmentSave',f.p,ledInput(f),{channelRows:[rows[0],{index:1,remove:true}]});assert.deepEqual(fixed.problems,[]);assert.equal(fixed.changed,true);assert.deepEqual(fixed.project.routingLedSections[0].channelMap,[f.section.channelMap[0]]);
});
