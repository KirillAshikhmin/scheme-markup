import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { createClassicCircuit, classicCircuitProblems } from '../src/routing/connections.js';
import { calculateCircuit, buildCalculationInput } from '../src/routing/calculations.js';
function classicWithTerminals() {
 const made=model.addScheme(model.createProject(),{name:'Floor',width:1000,height:1000});
 let p=made.project;const marks=[];
 for(const [index,code] of ['Щ','ВВ','Т','ЩС'].entries()){
   const next=model.addMark(p,{schemeId:made.scheme.id,typeId:p.markTypes.find(t=>t.code===code).id,points:[{x:.1*(index+1),y:.2}]});p=next.project;marks.push(next.mark);
 }
 const end=mark=>({markId:mark.id,schemeId:made.scheme.id,position:{xMm:Number(mark.id)*1000,yMm:0,zRef:'floor',offsetMm:1000}});
 const created=createClassicCircuit(p,{label:'Fixture',template:'ordinary',junction:'box',source:end(marks[0]),load:end(marks[2]),switches:[{...end(marks[1]),channel:1}],junctionPoint:end(marks[3])});
 assert.deepEqual(created.problems,[]);p=structuredClone(created.project);
 const box=p.routingNodes.find(node=>node.kind==='junction'),original=box.ports[0],groups=new Map();
 let portId=100,terminalId=1;
 for(const cable of p.routingCables){
   const side=cable.from.nodeId===box.id?'from':cable.to.nodeId===box.id?'to':null;if(!side)continue;
   const port={...structuredClone(original),id:String(portId++)};box.ports.push(port);cable[side].portId=port.id;
   for(const role of cable.roles)for(const core of role.coreMap){
     core.core=core.function;core[side].portId=port.id;
     const signal=core[side].signal;if(!groups.has(signal))groups.set(signal,[]);groups.get(signal).push({portId:port.id,signal});
   }
   port.signals=port.signals.filter(row=>groups.get(row.signal)?.some(contact=>contact.portId===port.id));
   cable.profileSnapshot={family:'cable',source:{document:'Fixture'},data:{execution:'Fixture',material:'Cu',cores:cable.roles[0].coreMap.map(core=>({label:core.core,function:core.function,material:'Cu',sectionMm2:2.5,r20OhmKm:10,xOhmKm:0,temperatureC:20,faultTemperatureC:20}))}};
 }
 p.routingTerminals=[...groups].filter(([,contacts])=>contacts.length>1).map(([label,contacts])=>({id:String(terminalId++),nodeId:box.id,label,contacts}));
 p.routingLines[0].settings.contactModelVersion=1;
 p.routingSettings={startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0,purchasePercent:0};
 return p;
}
test('E3 classic: separate box ports joined by terminals preserve working switching states',()=>{
 const p=classicWithTerminals(),before=structuredClone(p);
 assert.deepEqual(classicCircuitProblems(p,p.routingLines[0].id),[]);
 const input=structuredClone(buildCalculationInput(p).input),line=input.lines[0];
 const load=p.routingNodes.find(node=>node.ports.some(port=>port.kind==='load'));
 line.load={source:'equipment',missing:[],entries:[{nodeId:load.id,quantity:1,snapshot:{family:'load',data:{network:'singlePhaseAC',inputKind:'current',currentA:1,voltageV:230,cosPhi:1,simultaneity:1}}}]};
 for(const cable of input.cables){cable.routeMm=1000;}
 const result=calculateCircuit(input);
 assert.equal(result.checks.find(c=>c.reason==='classicWorkingPaths')?.value,1);
 assert.ok(result.values.lines[0].voltageDropV>0);
 assert.deepEqual(p,before);
 const neutral=p.routingTerminals.find(t=>t.contacts.some(c=>p.routingNodes.find(n=>n.id===t.nodeId).ports.find(port=>port.id===c.portId).signals.some(row=>row.signal===c.signal&&row.purpose==='neutral')));
 assert.ok(neutral);p.routingTerminals=p.routingTerminals.filter(t=>t.id!==neutral.id);
 assert.ok(classicCircuitProblems(p,p.routingLines[0].id).length);
});

test('E3 classic: unnamed legacy cores remain incomplete data, not a broken switching topology',()=>{
 const p=classicWithTerminals();
 for(const cable of p.routingCables)for(const role of cable.roles)for(const core of role.coreMap)delete core.core;
 p.routingCables[0].roles[0].coreMap[0].core=p.routingCables[0].profileSnapshot.data.cores[0].label;
 assert.deepEqual(classicCircuitProblems(p,p.routingLines[0].id),[]);
 const result=calculateCircuit(buildCalculationInput(p).input);
 assert.notEqual(result.status,'complete');assert.ok(result.checks.some(c=>c.reason==='terminalCoreMissing'));
});
