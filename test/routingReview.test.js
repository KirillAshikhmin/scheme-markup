import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingReport, routingIssueState, validateRouting } from '../src/routing/checks.js';
import { buildRoutingView } from '../src/routing/presentation.js';
import { buildElectricalReport } from '../src/routing/calculations.js';
import { createRoutingCheckSession } from '../src/projectChecks.js';
import { viewLinkStrip } from '../src/viewLink.js';

function fixture(system='signal', count=1) {
  let project=model.addScheme(model.createProject(),{name:'Этаж',width:100,height:100}).project;
  const endpoint=(xMm,yMm)=>({label:'Точка',schemeId:'1',position:{xMm,yMm,zRef:'floor',offsetMm:0}});
  for(let i=0;i<count;i++) project=model.createRoutingLine(project,{label:'К'+(i+1),system,source:endpoint(0,i*1000),recipients:[endpoint(1000,i*1000)]}).project;
  return project;
}

test('F1 M1: потеря обязательного порта сохраняет кабель, но запрещает Проверено',()=>{
  const initial=fixture('power');
  const lost=model.applyRoutingPatch(initial,{put:{routingNodes:[{...initial.routingNodes[0],ports:[]}]}}).project;
  assert.equal(lost.routingCables[0].from.portId,'0');
  const issues=validateRouting(lost);
  assert.ok(issues.some(i=>i.severity==='error'&&i.refs.some(r=>r.collection==='routingLines'&&r.id==='1')&&i.field==='source.portId'));
  assert.ok(issues.some(i=>i.refs.some(r=>r.collection==='routingCables'&&r.id==='1')&&i.field==='from.portId'));
  const reports=['geometry','topology'].map(kind=>buildRoutingReport(lost,kind));
  const view=buildRoutingView(lost,null,{reports});
  assert.equal(view.status,'draft');assert.equal(view.cables[0].path.lengthMm,1000);
  const cable=structuredClone(initial.routingCables[0]);cable.roles[0].coreMap=[{core:'L',function:'phase',from:{nodeId:'1',portId:'0'},to:cable.to}];
  const badCore={...initial,routingCables:[cable]};
  assert.ok(validateRouting(badCore).some(i=>i.field==='roles.0.coreMap.0.from.portId'));
  const reserve={...initial,routingCables:[{...initial.routingCables[0],status:'reserve',to:{nodeId:'2'}}]};
  assert.deepEqual(validateRouting(reserve),[]);
  const restored=model.applyRoutingPatch(lost,{put:{routingNodes:[{...initial.routingNodes[0],ports:[{...initial.routingNodes[0].ports[0],id:'3'}]}]}}).project;
  assert.equal(restored.routingCables[0].from.portId,'0');
});

test('F1 M2: публичный снимок сохраняет фактический охват, неполноту и устаревание проверок',async()=>{
  const project=fixture('signal',2);
  const scoped=['geometry','topology'].map(kind=>buildRoutingReport(project,kind,{cableIds:['1']}));
  const state=view=>({status:view.status,checks:Object.fromEntries(['geometry','topology'].map(k=>[k,[view.checks[k].state,view.checks[k].ready,view.checks[k].applicable]])),cables:view.cables.map(c=>[c.id,c.checkStatus,c.checks.geometry.state,c.checks.topology.state])});
  for(const reports of [createRoutingCheckSession().run(project),scoped,[]]) {
    const issued=viewLinkStrip(project,{includeRouting:true,reports});
    assert.deepEqual(state(buildRoutingView(issued,null,{readonly:true})),state(buildRoutingView(project,null,{reports})));
    assert.equal(JSON.stringify(issued.routingReports).includes('inputSnapshot'),false);
    for(const report of reports) assert.equal(JSON.stringify(issued.routingReports).includes(report.inputStamp),false);
  }
  const changed=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],position:{...project.routingNodes[0].position,xMm:10}}]}}).project;
  assert.deepEqual(state(buildRoutingView(viewLinkStrip(changed,{includeRouting:true,reports:scoped}),null,{readonly:true})),state(buildRoutingView(changed,null,{reports:scoped})));
  const missing=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],ports:[]}]}}).project;
  const missingReports=createRoutingCheckSession().run(missing);
  assert.deepEqual(state(buildRoutingView(viewLinkStrip(missing,{includeRouting:true,reports:missingReports}),null,{readonly:true})),state(buildRoutingView(missing,null,{reports:missingReports})));
  const issued=viewLinkStrip(project,{includeRouting:true,reports:scoped});
  const moved=model.idsReplace(issued,{routingCables:{'1':'11','2':'12'}}).project;
  assert.deepEqual(moved.routingReports[0].results.cableStates.map(c=>c.cableId),['11','12']);
  const {packProject,unpackProject}=await import('../src/projectFile.js');
  const reopened=(await unpackProject(await packProject(moved,new Map()))).project;
  assert.deepEqual(buildRoutingView(reopened,null,{readonly:true}).cables.map(c=>c.checkStatus),['checked','draft']);
  const removed=model.applyRoutingPatch(moved,{remove:{routingCables:['11']}}).project;
  assert.equal(removed.routingReports[0].results.cableStates[0].cableId,'0');
});

test('F1 M3: одинаковые причины разных цепей сохраняют все адреса локально и в ссылке',()=>{
  const project=fixture('power',2),reports=project.routingLines.map(line=>buildElectricalReport(project,{lineIds:[line.id]}));
  const local=buildRoutingView(project,null,{reports});
  assert.deepEqual([...new Set(local.problems.flatMap(i=>i.refs.filter(r=>r.collection==='routingLines').map(r=>r.id)))].sort(),['1','2']);
  assert.equal(local.problems.length,reports.reduce((sum,r)=>sum+r.results.issues.length,0));
  const issuedPower=buildRoutingView(viewLinkStrip(project,{includeRouting:true,reports}),null,{readonly:true});
  assert.equal(issuedPower.problems.length,local.problems.length);
  const fieldReport=structuredClone(reports[0]);
  fieldReport.results.issues=['profileSnapshot.cores.sectionMm2','profileSnapshot.cores.r20OhmKm'].map(field=>({...reports[0].results.issues[0],code:'missingInput',ruleId:'ampacity',field}));
  assert.equal(buildRoutingView(viewLinkStrip(project,{includeRouting:true,reports:[fieldReport]}),null,{readonly:true}).problems.length,2);
  const damaged=model.applyRoutingPatch(fixture('signal',2),{remove:{routingNodes:['2','4']}}).project;
  const checks=createRoutingCheckSession().run(damaged),publicProject=viewLinkStrip(damaged,{includeRouting:true,reports:checks});
  const before=buildRoutingView(damaged,null,{reports:checks}),after=buildRoutingView(publicProject,null,{readonly:true});
  assert.equal(after.problems.length,before.problems.length);
  for(const id of ['1','2']) assert.ok(after.problems.some(i=>i.target.cableId===id));
  assert.equal(new Set(after.problems.map(i=>i.key)).size,after.problems.length);
  assert.equal(buildRoutingView(project,null,{reports:[...reports,...reports]}).problems.length,local.problems.length);
  const secret='PRIVATE-INPUT-F1';reports[0].results.issues[0].key=secret;reports[0].results.issues[0].field=secret;reports[0].results.issues[0].ruleId=secret;
  assert.equal(JSON.stringify(viewLinkStrip(project,{includeRouting:true,reports})).includes(secret),false);
});

const zeroAllowance={startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0,purchasePercent:0};
function busFixture(system='dali') {
  const points=[1,2,3].map(n=>({nodeId:String(n),portId:String(n)}));
  const serial={baud:9600,parity:'none',dataBits:8,stopBits:2},terminals={d0:'A',d1:'B',common:'GND'};
  const isDali=system==='dali',used=isDali?points.slice(0,2):points;
  const dali={supply:{kind:'integrated',guaranteedMa:100,maximumMa:100,source:'Синтетический БП'},limits:{passport:'Синтетическая шина',maxPathMm:300000,maxTotalMm:1000000,maxGear:64,maxDevices:64,topologies:['star']}};
  const modbus={serial,terminals,limits:{passport:'Синтетический RS-485',maxUnitLoad:32,maxDevices:32,maxTrunkMm:300000,maxStubMm:20000,minTerminationOhm:100,maxTerminationOhm:130},segments:[{points:points.map((point,i)=>({...point,terminated:i!==1,terminationOhm:i===1?null:120,unitLoad:1,passport:'Синтетический порт'}))}]};
  return {routingNodes:used.map(e=>({id:e.nodeId,ports:[{id:e.portId,kind:system}]})),routingLines:[{id:'1',label:'Шина',system,topology:isDali?'star':'chain',source:points[0],members:used.slice(1).map((p,i)=>({...p,...(isDali?{dali:{role:'participant',currentMa:2,passport:'Синтетический участник',units:[{kind:'gear',address:i}]}}:{modbus:{address:i+1,serial,terminals}})})),settings:isDali?{dali}:{modbus}}],routingCables:used.slice(1).map((to,i)=>({id:String(i+1),from:used[i],to,status:'connected',allowance:{...zeroAllowance},roles:[{lineId:'1',coreMap:[]}],busCable:{passport:'Синтетический кабель',adjacentPair:true,crossSectionMm2:1.5,rs485Compatible:true}}))};
}
const busIssues=(project,length=1000)=>validateRouting(project,{geometry:{problems:[]},cableLength:()=>length});

test('F1 P1: один полноценный порт шины не конфликтует сам с собой, две линии конфликтуют адресно',()=>{
  for(const system of ['dali','modbusRtu']) {
    const project=busFixture(system);
    assert.deepEqual(busIssues(project),[]);
    project.routingLines.push({...structuredClone(project.routingLines[0]),id:'2'});
    const conflicts=busIssues(project).filter(i=>i.code.endsWith('sourceConflict'));
    assert.equal(conflicts.length,2);
    for(const issue of conflicts) assert.deepEqual(issue.refs.filter(r=>r.collection==='routingLines').map(r=>r.id).sort(),['1','2']);
    project.routingNodes[0].ports=[];
    assert.ok(busIssues(project).some(i=>i.code.endsWith('sourcePort')));
  }
});

test('F1 P2: электрический паспорт не заслоняет редактируемые данные шинного кабеля',()=>{
  for(const system of ['dali','modbusRtu']) {
    const project=busFixture(system);
    project.routingCables.forEach(c=>c.profileSnapshot={family:'cable',data:{material:'Cu',cores:[{label:'1',sectionMm2:1.5},{label:'2',sectionMm2:1.5}]}});
    assert.deepEqual(busIssues(project),[]);
    project.routingCables[0].busCable.passport='Повторно сохранённый паспорт';
    assert.deepEqual(busIssues(project),[]);
    if(system==='dali') {
      const cable=project.routingCables[0];
      project.routingLines.push({...structuredClone(project.routingLines[0]),id:'2',system:'power'});
      cable.roles[0].coreMap=[{core:'1',function:'da1'},{core:'2',function:'da2'}];
      cable.roles.push({lineId:'2',coreMap:[{core:'3',function:'phase'},{core:'4',function:'neutral'}]});
      cable.daliSharing={insulation:true,construction:true,equipment:true,passport:'Синтетическое совместное исполнение'};
      assert.deepEqual(busIssues(project),[]);
    }
  }
});

test('F1 P5: внутренний и ответвлённый терминаторы RTU требуют явного выключения',()=>{
  const project=busFixture('modbusRtu'),points=project.routingLines[0].settings.modbus.segments[0].points;
  for(const stub of [false,true]) {
    if(stub){points[1].tap={nodeId:'1',portId:'1'};project.routingCables[1].from={nodeId:'1',portId:'1'};}
    points[1].terminated=null;
    const check=busIssues(project).find(i=>i.code==='modbus.termination'&&i.field.endsWith('points.1'));
    assert.equal(check?.severity,'incomplete');assert.ok(check.refs.some(r=>r.collection==='routingPorts'&&r.id==='2'));
    points[1].terminated=false;assert.equal(busIssues(project).some(i=>i.code==='modbus.termination'),false);
    points[1].terminated=true;assert.equal(busIssues(project).find(i=>i.code==='modbus.termination')?.severity,'error');
  }
});

test('F1 P6: каждый дополнительный DALI источник учитывается либо оставляет адресную неполноту',()=>{
  const project=busFixture(),line=project.routingLines[0],endpoint={nodeId:'3',portId:'3'};
  project.routingNodes.push({id:'3',ports:[{id:'3',kind:'dali'}]});
  line.members.push({...endpoint,dali:{role:'supply'}});
  project.routingCables.push({...structuredClone(project.routingCables[0]),id:'2',to:endpoint});
  assert.ok(busIssues(project).some(i=>i.severity==='incomplete'&&i.refs.some(r=>r.collection==='routingPorts'&&r.id==='3')&&['dali.current','dali.supplyLimit'].includes(i.code)));
  // Выбранный внешний источник не является дополнительным и не считается дважды.
  line.settings.dali.supply={kind:'external',endpoint,guaranteedMa:200,maximumMa:200,source:'Синтетический внешний БП'};
  assert.deepEqual(busIssues(project),[]);
  // Явно заданные рейтинги ещё одного источника дают общий предел даже в partial.
  line.settings.dali.supply={kind:'integrated',guaranteedMa:200,maximumMa:200,source:'Синтетический встроенный БП'};
  line.members[1].dali.supply={guaranteedMa:100,maximumMa:100,source:'Синтетический дополнительный БП'};
  assert.ok(busIssues(project).some(i=>i.code==='dali.supplyLimit'&&i.severity==='error'));
});

test('F1 P7: DALI/RTU учитывают установленный запас, но не закупочный процент',()=>{
 for(const system of ['dali','modbusRtu']) {
  const project=busFixture(system),code=system==='dali'?'dali.lengthLimit':'modbus.segmentLength';
  if(system==='modbusRtu')project.routingLines[0].settings.modbus.limits.maxTrunkMm=600000;
  for(const cable of project.routingCables) cable.allowance={startAllowanceMm:1000,endAllowanceMm:1000,otherInstalledAllowanceMm:0,purchasePercent:50};
  assert.ok(busIssues(project,299000).some(i=>i.code===code&&i.severity==='error'));
  for(const cable of project.routingCables) cable.allowance={...zeroAllowance,purchasePercent:100};
  assert.equal(busIssues(project,299000).some(i=>i.code===code),false);
  project.routingCables[0].allowance.startAllowanceMm=null;
  assert.ok(busIssues(project,299000).some(i=>i.severity==='incomplete'&&i.field==='allowance.startAllowanceMm'&&i.refs.some(r=>r.collection==='routingCables'&&r.id==='1')));
  delete project.routingCables[0].allowance.startAllowanceMm;project.routingSettings={startAllowanceMm:0};
  assert.equal(busIssues(project,299000).some(i=>i.field==='allowance.startAllowanceMm'),false);
 }
 const stub=busFixture('modbusRtu'),points=stub.routingLines[0].settings.modbus.segments[0].points;
 points[1].tap={nodeId:'1',portId:'1'};stub.routingCables[1].from={nodeId:'1',portId:'1'};
 stub.routingCables[0].allowance={...zeroAllowance,startAllowanceMm:1000,endAllowanceMm:1000};
 assert.ok(busIssues(stub,19000).some(i=>i.code==='modbus.segmentLength'&&i.field.endsWith('.stub')&&i.severity==='error'));
});

test('F1: отчёты прежних методик требуют повторной проверки после ремонта допусков',async()=>{
 const checks=await import('../src/routing/checks.js'),calc=await import('../src/routing/calculations.js');
 const project=fixture('power');
 for(const kind of ['geometry','topology']) {
  const report=checks.buildRoutingReport(project,kind);
  assert.equal(checks.routingIssueState(project,report),'current');
  assert.equal(checks.routingIssueState(project,{...report,methodVersion:'routing-checks:1'}),'stale');
 }
 const electrical=calc.buildElectricalReport(project),led=calc.buildLedSupplyReport(project);
 assert.equal(calc.routingElectricalReportState(project,electrical),'current');
 assert.equal(calc.routingLedReportState(project,led),'current');
 assert.equal(calc.routingElectricalReportState(project,{...electrical,methodVersion:'electrical-1.0.0'}),'stale');
 assert.equal(calc.routingLedReportState(project,{...led,methodVersion:'led-supply-1.0.0'}),'stale');
});


function protocolLengthProject(system, count=1) {
  const initial=fixture(system,count),serial={baud:9600,parity:'none',dataBits:8,stopBits:2},terminals={d0:'A',d1:'B',common:'GND'};
  const bus=busFixture(system);
  const lines=initial.routingLines.map(line=>({...line,topology:system==='dali'?'star':'chain',
    members:line.members.map(member=>({...member,...(system==='dali'?{dali:{role:'participant',currentMa:2,passport:'Синтетический участник',units:[{kind:'gear',address:0}]}}:{modbus:{address:1,serial,terminals}})})),
    settings:system==='dali'?structuredClone(bus.routingLines[0].settings):{modbus:{serial,terminals,limits:{...bus.routingLines[0].settings.modbus.limits},segments:[{points:[line.source,...line.members].map(endpoint=>({...endpoint,terminated:true,terminationOhm:120,unitLoad:1,passport:'Синтетический порт'}))}]}}}));
  const targetNodes=new Set(initial.routingCables.map(cable=>cable.to.nodeId));
  const result=model.applyRoutingPatch(initial,{put:{routingLines:lines,
    routingNodes:initial.routingNodes.map(node=>({...node,position:{...node.position,xMm:targetNodes.has(node.id)?299000:0},ports:node.ports.map(port=>({...port,kind:system}))})),
    routingCables:initial.routingCables.map(cable=>({...cable,allowance:{},busCable:{...bus.routingCables[0].busCable}}))},settings:{...zeroAllowance}});
  assert.deepEqual(result.problems,[]);assert.deepEqual(validateRouting(result.project),[]);
  return result.project;
}
function patchProtocolLength(project, patch) {
  const result=model.applyRoutingPatch(project,patch);assert.deepEqual(result.problems,[]);return result.project;
}
function assertProtocolOutput(project,reports,statuses,topologyStates) {
  const issued=viewLinkStrip(project,{includeRouting:true,reports});
  assert.equal(JSON.stringify(issued).includes('installedAllowanceResolved'),false);
  for(const view of [buildRoutingView(project,null,{reports}),buildRoutingView(issued,null,{readonly:true})]) {
    assert.deepEqual(view.cables.map(cable=>cable.checkStatus),statuses);
    assert.deepEqual(view.cables.map(cable=>cable.checks.topology.state),topologyStates);
    assert.equal(view.status,statuses.every(status=>status==='checked')?'checked':'draft');
  }
}

test('F1 P7 repair: наследуемые запасы устаревают адресный topology, после 299+1+1 м выдаётся draft локально и в ссылке',()=>{
  for(const system of ['dali','modbusRtu']) {
    let project=protocolLengthProject(system,2);
    project=patchProtocolLength(project,{put:{routingCables:[{...project.routingCables[1],allowance:{...zeroAllowance}}]}});
    const reports=createRoutingCheckSession().run(project),first=reports.find(report=>report.kind==='topology'&&report.inputSnapshot.selection.cableIds[0]==='1');
    assertProtocolOutput(project,reports,['checked','checked'],['current','current']);
    const changed=patchProtocolLength(project,{settings:{...project.routingSettings,startAllowanceMm:1000,endAllowanceMm:1000}});
    assert.equal(routingIssueState(changed,first),'stale');
    assert.ok(reports.filter(report=>report.kind==='geometry').every(report=>routingIssueState(changed,report)==='current'));
    assertProtocolOutput(changed,reports,['stale','checked'],['stale','current']);
    const fresh=createRoutingCheckSession().run(changed),code=system==='dali'?'dali.lengthLimit':'modbus.segmentLength';
    assert.ok(fresh.some(report=>report.results.issues.some(issue=>issue.code===code&&issue.severity==='error')));
    assertProtocolOutput(changed,fresh,['draft','checked'],['current','current']);
    const scoped=reports.filter(report=>report.inputSnapshot.selection.cableIds[0]==='1');
    assertProtocolOutput(changed,scoped,['stale','draft'],['stale','idle']);
    const moved=patchProtocolLength(project,{put:{routingNodes:[{...project.routingNodes[1],position:{...project.routingNodes[1].position,xMm:300001}}]}});
    assert.equal(routingIssueState(moved,first),'stale');
    assert.ok(buildRoutingReport(moved,'topology',{cableIds:['1']}).results.issues.some(issue=>issue.code===code&&issue.severity==='error'));
    const purchasing=patchProtocolLength(project,{settings:{...project.routingSettings,purchasePercent:100}});
    assertProtocolOutput(purchasing,reports,['checked','checked'],['current','current']);
    const localPurchasing=patchProtocolLength(project,{put:{routingCables:[{...project.routingCables[0],allowance:{purchasePercent:100}}]}});
    assertProtocolOutput(localPurchasing,createRoutingCheckSession().run(localPurchasing),['checked','checked'],['current','current']);
  }
});

test('F1 P7 repair: каждый установленный запас хранит источник, null и 0; удаление override возобновляет наследование',()=>{
  for(const system of ['dali','modbusRtu']) for(const field of ['startAllowanceMm','endAllowanceMm','otherInstalledAllowanceMm']) {
    const project=protocolLengthProject(system),baseReports=createRoutingCheckSession().run(project);
    const common=patchProtocolLength(project,{settings:{...project.routingSettings,[field]:1000}});
    assertProtocolOutput(common,baseReports,['stale'],['stale']);
    const unknown=patchProtocolLength(project,{settings:{...project.routingSettings,[field]:null}});
    assertProtocolOutput(unknown,baseReports,['stale'],['stale']);
    const unknownReports=createRoutingCheckSession().run(unknown);
    assert.ok(unknownReports.some(report=>report.results.issues.some(issue=>issue.field==='allowance.'+field&&issue.severity==='incomplete')));
    assertProtocolOutput(unknown,unknownReports,['draft'],['current']);
    assertProtocolOutput(project,unknownReports,['stale'],['stale']);
    for(const own of [0,null,1000]) {
      const overridden=patchProtocolLength(project,{put:{routingCables:[{...project.routingCables[0],allowance:{[field]:own}}]}});
      const reports=createRoutingCheckSession().run(overridden),expected=own===null?'draft':'checked';
      const changedDefault=patchProtocolLength(overridden,{settings:{...overridden.routingSettings,[field]:2000}});
      assertProtocolOutput(changedDefault,reports,[expected],['current']);
      assertProtocolOutput(changedDefault,createRoutingCheckSession().run(changedDefault),[expected],['current']);
      const longer=patchProtocolLength(overridden,{put:{routingCables:[{...overridden.routingCables[0],allowance:{[field]:2000}}]}});
      assertProtocolOutput(longer,reports,['stale'],['stale']);
      assertProtocolOutput(longer,createRoutingCheckSession().run(longer),['draft'],['current']);
      const ownChanged=patchProtocolLength(overridden,{put:{routingCables:[{...overridden.routingCables[0],allowance:{[field]:own===null?0:null}}]}});
      assertProtocolOutput(ownChanged,reports,['stale'],['stale']);
      const inherited=patchProtocolLength(overridden,{put:{routingCables:[{...overridden.routingCables[0],allowance:{}}]}});
      assertProtocolOutput(inherited,reports,['stale'],['stale']);
      assertProtocolOutput(inherited,createRoutingCheckSession().run(inherited),['checked'],['current']);
      const inheritedLong=patchProtocolLength(changedDefault,{put:{routingCables:[{...changedDefault.routingCables[0],allowance:{}}]}});
      assertProtocolOutput(inheritedLong,reports,['stale'],['stale']);
      assertProtocolOutput(inheritedLong,createRoutingCheckSession().run(inheritedLong),['draft'],['current']);
    }
  }
});


test('F1 P7 repair: scoped topology учитывает фактическую длину остальных кабелей той же шины без расширения охвата',()=>{
  for(const system of ['dali','modbusRtu']) {
    let project=protocolLengthProject(system,2);
    const [first,second]=project.routingLines, member={...second.members[0]};
    if(system==='dali')member.dali={...member.dali,units:[{kind:'gear',address:1}]};
    else member.modbus={...member.modbus,address:2};
    const line={...first,topology:'chain',members:[...first.members,member],settings:structuredClone(first.settings)};
    if(system==='dali')line.settings.dali.limits.topologies=['chain'];
    else line.settings.modbus.segments[0].points=[line.source,...line.members].map((endpoint,index)=>({...endpoint,terminated:index!==1,terminationOhm:index===1?null:120,unitLoad:1,passport:'Синтетический порт'}));
    project=patchProtocolLength(project,{put:{routingLines:[line],
      routingNodes:[{...project.routingNodes[1],position:{...project.routingNodes[1].position,xMm:1000}},{...project.routingNodes[3],position:{...project.routingNodes[3].position,yMm:0}}],
      routingSegments:[{...project.routingSegments[1],fromNodeId:line.members[0].nodeId}],
      routingCables:[{...project.routingCables[0],allowance:{...zeroAllowance}},{...project.routingCables[1],from:line.members[0],roles:[{lineId:line.id,coreMap:[]}]}]},remove:{routingLines:[second.id]}});
    assert.deepEqual(validateRouting(project),[]);
    const reports=['geometry','topology'].map(kind=>buildRoutingReport(project,kind,{cableIds:['1']}));
    assertProtocolOutput(project,reports,['checked','draft'],['current','idle']);
    const inherited=patchProtocolLength(project,{settings:{...project.routingSettings,startAllowanceMm:1000,endAllowanceMm:1000}});
    assert.equal(routingIssueState(inherited,reports[1]),'stale');
    assertProtocolOutput(inherited,reports,['stale','draft'],['stale','idle']);
    const local=patchProtocolLength(project,{put:{routingCables:[{...project.routingCables[1],allowance:{startAllowanceMm:2000,endAllowanceMm:0,otherInstalledAllowanceMm:0}}]}});
    assertProtocolOutput(local,reports,['stale','draft'],['stale','idle']);
    for(const changed of [inherited,local]) {
      const fresh=['geometry','topology'].map(kind=>buildRoutingReport(changed,kind,{cableIds:['1']}));
      assert.ok(fresh[1].results.issues.some(issue=>issue.code===(system==='dali'?'dali.lengthLimit':'modbus.segmentLength')&&issue.severity==='error'));
      assertProtocolOutput(changed,fresh,['draft','draft'],['current','idle']);
    }
  }
});
