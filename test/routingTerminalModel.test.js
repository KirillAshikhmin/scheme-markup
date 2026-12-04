import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { unpackProject,packProject } from '../src/projectFile.js';
import { viewLinkStrip } from '../src/viewLink.js';
import { buildRoutingReport,routingIssueState } from '../src/routing/checks.js';
import { mergeProjects } from '../src/merge.js';
function base() {
  const scheme=model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000});
  const nodes=[{id:'1',label:'Коробка',kind:'junction',schemeId:scheme.scheme.id,position:{xMm:100,yMm:100,zRef:'floor',offsetMm:1000},ports:[
    {id:'1',label:'Вход',kind:'power',signals:[{signal:'L',purpose:'phase'},{signal:'N',purpose:'neutral'}],requiredSignals:['L','N']},
    {id:'2',label:'Выход',kind:'power',signals:[{signal:'L',purpose:'phase'},{signal:'N',purpose:'neutral'}]},
  ]}];
  const result=model.applyRoutingPatch(scheme.project,{put:{routingNodes:nodes}});assert.deepEqual(result.problems,[]);return result.project;
}
const terminal=(label='X1',signal='L')=>({label,nodeId:'1',contacts:[{portId:'1',signal},{portId:'2',signal}]});
function put(p,value=terminal()) {const r=model.applyRoutingPatch(p,{put:{routingTerminals:[value]}});assert.deepEqual(r.problems,[]);return r.project;}
test('клемма получает ID, формат 13 и сохраняется в нативном ZIP',async()=>{
  const p=put(base());assert.equal(p.routingTerminals[0].id,'1');assert.equal(p.formatVersion,13);
  assert.deepEqual((await unpackProject(await packProject(p,new Map()))).project.routingTerminals,p.routingTerminals);
});
test('ID узла, клеммы и контактов переносятся по отдельным видам',()=>{
  const p=put(base()),q=model.idsReplace(p,{routingNodes:{'1':'41'},routingPorts:{'1':'51','2':'52'},routingTerminals:{'1':'61'}}).project;
  assert.equal(q.routingTerminals[0].id,'61');assert.equal(q.routingTerminals[0].nodeId,'41');
  assert.deepEqual(q.routingTerminals[0].contacts.map(c=>c.portId),['51','52']);
});
test('потерянный порт сохраняется адресуемым без удаления клеммы',()=>{
  const p=put(base()),r=model.applyRoutingPatch(p,{put:{routingNodes:[{...p.routingNodes[0],ports:[p.routingNodes[0].ports[0]]}]}});
  assert.deepEqual(r.problems,[]);assert.equal(r.project.routingTerminals[0].id,'1');
  assert.equal(r.project.routingTerminals[0].contacts[1].portId,'0');
});
test('клемма не принимает контакт другого корпуса',()=>{
  const p=base();const other={...p.routingNodes[0],id:'2',ports:[{...p.routingNodes[0].ports[0],id:'3'}]};
  const q=model.applyRoutingPatch(p,{put:{routingNodes:[other]}}).project;
  assert.ok(model.applyRoutingPatch(q,{put:{routingTerminals:[{...terminal(),contacts:[{portId:'1',signal:'L'},{portId:'3',signal:'L'}]}]}}).problems.length);
});
test('публичная схема сохраняет клеммы и обязательные проводники',()=>{
  const p=put(base()),q=viewLinkStrip(p,{includeRouting:true});
  assert.deepEqual(q.routingTerminals,p.routingTerminals);assert.deepEqual(q.routingNodes[0].ports[0].requiredSignals,['L','N']);assert.equal(q.formatVersion,13);
});
test('изменение клеммы делает топологию устаревшей, данные и ID не переписываются чтением',()=>{
  const p=put(base()),before=structuredClone(p),report=buildRoutingReport(p,'topology');
  assert.deepEqual(p,before);
  const q=put(p,{...p.routingTerminals[0],contacts:[{portId:'1',signal:'N'},{portId:'2',signal:'N'}]});
  assert.equal(routingIssueState(q,report),'stale');
});
test('слияние разных новых клемм с совпавшим ID сохраняет обе и их собственные контакты',()=>{
  const b=base(),ours=put(b,terminal('L','L')),theirs=put(b,terminal('N','N'));
  const q=mergeProjects(ours,theirs,b).project;assert.equal(q.routingTerminals.length,2);
  assert.equal(new Set(q.routingTerminals.map(t=>t.id)).size,2);
  for(const t of q.routingTerminals)assert.ok(t.contacts.every(c=>c.signal===t.label));
});
test('некорректный список обязательных проводников отклоняется',()=>{
  const p=base(),n=p.routingNodes[0];
  const q=model.applyRoutingPatch(p,{put:{routingNodes:[{...n,ports:n.ports.map(port=>({...port,requiredSignals:['L','L']}))}]}});
  assert.ok(q.problems.length);
});

test('explicit core editing activates format 13 without migrating untouched legacy lines',async()=>{
  const {routingCableCorePatch}=await import('../src/routing/terminals.js');
  const made=model.addScheme(model.createProject(),{name:'Floor',width:1000,height:1000});
  const end=x=>({schemeId:made.scheme.id,label:'Node',position:{xMm:x,yMm:0,zRef:'floor',offsetMm:1000}});
  const p=model.createRoutingLine(made.project,{label:'Circuit',system:'power',source:end(0),recipients:[end(1000)]}).project;
  assert.ok(p.formatVersion<13);
  const c=p.routingCables[0],args={cableId:c.id,lineId:p.routingLines[0].id,core:'L',function:'phase',from:{...c.from,signal:'L'},to:{...c.to,signal:'L'}};
  const draft=routingCableCorePatch(p,args);assert.deepEqual(draft.problems,[]);
  const result=model.applyRoutingPatch(p,draft.patch);assert.deepEqual(result.problems,[]);
  const q=result.project;assert.equal(q.routingLines[0].settings.contactModelVersion,1);assert.equal(q.formatVersion,13);
  assert.equal(p.routingLines[0].settings.contactModelVersion,undefined);
  assert.equal(routingCableCorePatch(q,args).patch.put.routingLines,undefined);
  assert.equal(viewLinkStrip(q,{includeRouting:true}).routingLines[0].settings.contactModelVersion,1);
});
test('scoped electrical report captures the global contact graph with typed IDs and stale tracking',async()=>{
  const {buildElectricalReport,routingElectricalReportState}=await import('../src/routing/calculations.js');
  const made=model.addScheme(model.createProject(),{name:'Floor',width:1000,height:1000});
  const end=x=>({schemeId:made.scheme.id,label:'Node',position:{xMm:x,yMm:0,zRef:'floor',offsetMm:1000}});
  let p=model.createRoutingLine(made.project,{label:'First',system:'power',source:end(0),recipients:[end(1000)]}).project;
  p=model.createRoutingLine(p,{label:'Other',system:'power',source:end(2000),recipients:[end(3000)]}).project;
  p=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[0],settings:{contactModelVersion:1}}]}}).project;
  const report=buildElectricalReport(p,{lineIds:['1']});
  const stored=model.applyRoutingPatch(p,{put:{routingReports:[report]}});assert.deepEqual(stored.problems,[]);p=stored.project;
  assert.equal(p.routingReports[0].inputSnapshot.cables.length,1);
  assert.equal(p.routingReports[0].inputSnapshot.contactNetwork.cables.length,2);
  assert.equal(routingElectricalReportState(p,p.routingReports[0]),'current');
  const q=model.idsReplace(p,{routingNodes:{'3':'31','4':'41'},routingPorts:{'3':'32','4':'42'},routingLines:{'2':'22'},routingCables:{'2':'23'}}).project;
  const snap=q.routingReports[0].inputSnapshot.contactNetwork;
  assert.equal(snap.lines.find(l=>l.id==='22').source.nodeId,'31');
  assert.equal(snap.cables.find(c=>c.id==='23').from.portId,'32');
  assert.equal(snap.nodes.find(n=>n.id==='31').ports[0].id,'32');
  const changed=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],source:p.routingLines[0].source}]}}).project;
  assert.equal(routingElectricalReportState(changed,p.routingReports[0]),'stale');
  const reopened=(await unpackProject(await packProject(p,new Map()))).project;
  assert.deepEqual(reopened.routingReports[0].inputSnapshot.contactNetwork,p.routingReports[0].inputSnapshot.contactNetwork);
});

test('scoped topology report notices global contact changes and remaps terminal snapshot references',()=>{
 const p=put(base()),line={id:'1',label:'Line',system:'power',topology:'star',source:{nodeId:'1',portId:'1'},members:[],settings:{contactModelVersion:1},review:{}};
 const q=model.applyRoutingPatch(p,{put:{routingLines:[line,{...line,id:'2',source:{nodeId:'1',portId:'2'}}]}}).project;
 const report=buildRoutingReport(q,'topology',{lineIds:['1']});
 const changed=model.applyRoutingPatch(q,{put:{routingLines:[{...q.routingLines[1],source:{nodeId:'1',portId:'1'}}]}}).project;
 assert.equal(routingIssueState(changed,report),'stale');
 const stored=model.applyRoutingPatch(q,{put:{routingReports:[report]}});assert.deepEqual(stored.problems,[]);const saved=stored.project;
 const moved=model.idsReplace(saved,{routingNodes:{'1':'41'},routingPorts:{'1':'51','2':'52'},routingTerminals:{'1':'61'}}).project;
 const snapshot=moved.routingReports[0].inputSnapshot;
 assert.equal(snapshot.terminals[0].id,'61');assert.equal(snapshot.terminals[0].nodeId,'41');
 assert.deepEqual(snapshot.terminals[0].contacts.map(c=>c.portId),['51','52']);
});
