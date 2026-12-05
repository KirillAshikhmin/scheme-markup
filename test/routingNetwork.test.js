import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { packProject, unpackProject } from '../src/projectFile.js';
import { viewLinkStrip } from '../src/viewLink.js';
import { validateRouting, routingCheckInput } from '../src/routing/checks.js';
import { buildRoutingInput, planRouting } from '../src/routing/planner.js';
const network = await import('../src/routing/networkData.js').catch(e => { if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e; });
function fixture(second='signal') {
  const made=model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000});
  let p=model.setPlanScale(made.project,made.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  p=model.setPlanOrigin(p,made.scheme.id,{at:{x:0,y:0},turn:0}).project;
  p=model.setSchemeWallHeight(p,made.scheme.id,3000).project;
  const room=model.addRoom(p,{name:'Комната'});p=model.addOutline(room.project,{schemeId:'1',roomId:room.room.id,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]}).project;
  const end=(x,y)=>({schemeId:'1',label:'Точка',position:{xMm:x,yMm:y,zRef:'floor',offsetMm:0}});
  for(const system of ['power',second]) { const r=model.createRoutingLine(p,{label:system,system,source:end(1000,1000),recipients:[end(5000,1000)]});assert.deepEqual(r.problems,[]);p=r.project; }
  p=model.applyRoutingPatch(p,{put:{routingLines:p.routingLines.map(l=>({...l,settings:{mount:{zRef:'floor',offsetMm:0}}}))}}).project;
  return p;
}
const rule=(systems=['power','signal'],extra={})=>({systems,distanceMm:0,sharedPath:'allowed',sharedCable:'forbidden',source:'Решение проекта',status:'verified',...extra});
const settings=(p,rules,extra={})=>model.applyRoutingPatch(p,{settings:{...p.routingSettings,separationRules:rules,...extra}});
test('Ethernet — отдельная система; старый signal сохраняется, формат защищает новые данные',async()=>{
  let p=fixture('ethernet');assert.equal(p.routingLines[1].system,'ethernet');assert.equal(p.formatVersion,13);
  const reopened=(await unpackProject(await packProject(p,new Map()))).project;assert.equal(reopened.routingLines[1].system,'ethernet');assert.equal(reopened.formatVersion,13);
  assert.equal(fixture().routingLines[1].system,'signal');
});
test('правила пар симметричны: явный ноль сохраняется, unknown не заменяется legacy расстоянием',()=>{
  assert.equal(typeof network.routingSeparationBetween,'function');
  const p={routingSettings:{systemDistanceMm:400,separationRules:[rule(['power','signal']),rule(['power','dali'],{distanceMm:null,sharedPath:'unknown'})]}};
  assert.equal(network.routingSeparationBetween(p,['signal'],['power']).distanceMm,0);
  assert.equal(network.routingSeparationBetween(p,['power'],['dali']).distanceMm,null);
  assert.equal(network.routingSeparationBetween(p,['signal'],['dali']).distanceMm,400);
  assert.equal(network.routingSeparationBetween(p,['power'],['signal']).sharedCable,'forbidden');
});
test('правила проверяют все пары ролей, конфликтующие дубликаты и неполные verified отклоняются',()=>{
  let p=fixture();
  assert.ok(settings(p,[rule(),rule(['signal','power'])]).problems.length);
  assert.ok(settings(p,[rule(['power','signal'],{source:''})]).problems.length);
  assert.ok(settings(p,[rule(['power','signal'],{distanceMm:-1})]).problems.length);
  p=settings(p,[rule(['power','signal']),rule(['power','dali'],{distanceMm:200})]).project;
  assert.equal(network.routingSeparationBetween(p,['power'],['signal','dali']).distanceMm,200);
});
test('геометрия и автопрокладка читают правило пары без обязательного legacy scalar',async()=>{
  let p=settings(fixture(),[rule()]).project;
  assert.ok(!validateRouting(p).some(i=>i.code==='distanceMissing'));
  const proposal=await planRouting(buildRoutingInput(p,{cableIds:['2']}).input,{});
  assert.equal(proposal.status,'ready');assert.equal(proposal.preview.routes[0].lengthMm,4000);
});
test('запрет общего маршрута независим от нулевого расстояния и не запрещает точечное пересечение',()=>{
  let p=settings(fixture(),[rule(['power','signal'],{sharedPath:'forbidden'})]).project;
  assert.ok(validateRouting(p).some(i=>i.code==='sharedPathForbidden'));
  const moved=p.routingNodes.filter(n=>['3','4'].includes(n.id)).map((n,i)=>({...n,position:{...n.position,xMm:3000,yMm:i?2000:0}}));
  p=model.applyRoutingPatch(p,{put:{routingNodes:moved}}).project;
  assert.ok(!validateRouting(p).some(i=>i.code==='sharedPathForbidden'));
});
test('разрешённый общий маршрут не разрешает общий физический кабель',()=>{
  let p=settings(fixture(),[rule()]).project;
  const cable={...p.routingCables[0],roles:[...p.routingCables[0].roles,...p.routingCables[1].roles]};
  p=model.applyRoutingPatch(p,{put:{routingCables:[cable]}}).project;
  assert.ok(validateRouting(p).some(i=>i.code==='sharedCableForbidden'));
});
test('геометрический отчёт устаревает при изменении правила пары',()=>{
  const p=settings(fixture(),[rule()]).project;
  const a=routingCheckInput(p,'geometry',{});const b=routingCheckInput(settings(p,[rule(['power','signal'],{distanceMm:100})]).project,'geometry',{});
  assert.notDeepEqual(a,b);
});
test('Ethernet не получает предполагаемые 100 метров и топологию по имени',()=>{
  const p=fixture('ethernet');const issues=validateRouting(p);
  assert.ok(issues.some(i=>i.code==='networkDataMissing'));
  const complete={medium:'baseT',linkMode:'pointToPoint',speedMbps:1000,pairs:4,category:'Cat6',shield:'none',poe:'none',maxChannelLengthMm:3000,source:'Паспорт линии',status:'verified'};
  const r=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],settings:{...p.routingLines[1].settings,ethernet:complete}}]},settings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0}});
  assert.deepEqual(r.problems,[]);assert.ok(validateRouting(r.project).some(i=>i.code==='networkLengthExceeded'));
  const bad=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],settings:{ethernet:{...complete,pairs:-1}}}]}});
  assert.ok(bad.problems.length);
});
test('сухой контакт имеет собственные параметры, неизвестный предел остаётся неполным',()=>{
  let p=fixture();p=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],settings:{contact:{type:'dry',currentKind:'dc',voltageV:24,maxCurrentA:0.02,maxLengthMm:null,source:'Паспорт входа',status:'verified'}}}]}}).project;
  assert.equal(p.formatVersion,13);assert.ok(validateRouting(p).some(i=>i.code==='networkDataMissing'));
});
test('публичная проекция сохраняет параметры и решения без внутренних источников',()=>{
  let p=settings(fixture('ethernet'),[rule(['power','ethernet'])]).project;
  p=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],settings:{ethernet:{medium:'baseT',linkMode:'pointToPoint',source:'Приватный источник',status:'owner'}}}]}}).project;
  const shared=viewLinkStrip(p,{includeRouting:true});assert.equal(shared.formatVersion,13);
  assert.equal(shared.routingSettings.separationRules[0].sharedCable,'forbidden');assert.equal(shared.routingSettings.separationRules[0].source,undefined);
  assert.equal(shared.routingLines[1].settings.ethernet.medium,'baseT');assert.equal(shared.routingLines[1].settings.ethernet.source,undefined);
  assert.ok(!JSON.stringify(shared).includes('Приватный источник'));
});

test('Ethernet: spare contacts of one terminal do not create an extra point-to-point branch',()=>{
 let p=fixture('ethernet');const line=p.routingLines[1],cable=p.routingCables[1];
 const signals=['a','b'].map(signal=>({signal,purpose:signal}));
 const ports=['5','6','7'].map(id=>({id,label:id,kind:'ethernet',signals:structuredClone(signals),requiredSignals:['a','b']}));
 const junction={id:'5',kind:'junction',label:'Box',schemeId:'1',position:{xMm:3000,yMm:1000,zRef:'floor',offsetMm:0},ports};
 const nodes=p.routingNodes.filter(n=>['3','4'].includes(n.id)).map(n=>({...n,ports:n.ports.map(port=>({...port,signals:structuredClone(signals),requiredSignals:['a','b']}))}));
 const mapped=(c,from,to)=>({...c,from,to,roles:[{lineId:line.id,coreMap:signals.map(({signal})=>({core:signal,function:signal,from:{...from,signal},to:{...to,signal}}))}]});
 const first=mapped(cable,cable.from,{nodeId:'5',portId:'5'});
 const second=mapped({...cable,id:'3',walk:[{segmentId:'3',reverse:false}]},{nodeId:'5',portId:'6'},cable.to);
 const r=model.applyRoutingPatch(p,{put:{routingNodes:[...nodes,junction],routingCables:[first,second],routingSegments:[{...p.routingSegments[1],toNodeId:'5'},{...p.routingSegments[1],id:'3',fromNodeId:'5'}],routingTerminals:signals.map(({signal},i)=>({id:String(i+1),nodeId:'5',label:signal,contacts:ports.map(port=>({portId:port.id,signal}))})),routingLines:[{...line,settings:{ethernet:{medium:'baseT',linkMode:'pointToPoint',speedMbps:100,pairs:1,category:'Fixture',shield:'none',poe:'none',maxChannelLengthMm:3000,source:'Fixture',status:'verified'}}}]},settings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0}});
 assert.deepEqual(r.problems,[]);const issues=validateRouting(r.project);
 assert.equal(issues.some(i=>['networkTopologyInvalid','networkTopologyAmbiguous','contactPathMissing'].includes(i.code)),false);
 assert.equal(issues.find(i=>i.code==='networkLengthExceeded')?.evidence.lengthMm,4000);
});

test('verified public network keeps status with explicit redaction, never invalid or silently reverified',()=>{
 let p=settings(fixture('ethernet'),[rule(['power','ethernet'])]).project;
 p=model.applyRoutingPatch(p,{put:{routingLines:[{...p.routingLines[1],settings:{ethernet:{medium:'baseT',linkMode:'pointToPoint',source:'Private passport',status:'verified'}}}]}}).project;
 const shared=viewLinkStrip(p,{includeRouting:true});
 assert.equal(network.routingNetworkSettingsValid(shared.routingLines[1].settings),true);
 assert.equal(network.routingSeparationRulesValid(shared.routingSettings.separationRules),true);
 assert.equal(shared.routingLines[1].settings.ethernet.status,'verified');
 assert.equal(shared.routingLines[1].settings.ethernet.sourceHidden,true);
 const issues=validateRouting(shared);
 assert.equal(issues.some(i=>['networkDataInvalid','networkRulesInvalid'].includes(i.code)),false);
 assert.ok(issues.some(i=>i.code==='networkDataMissing'));
 assert.ok(!JSON.stringify(shared).includes('Private passport'));
});
test('Ethernet pair count must be backed by actual distinct conductors, not one selected signal',()=>{
 let p=fixture('ethernet');const line=p.routingLines[1],cable=p.routingCables[1];
 const coreMap=[{core:'1',function:'a',from:{...cable.from,signal:'a'},to:{...cable.to,signal:'a'}}];
 const nodes=p.routingNodes.filter(n=>['3','4'].includes(n.id)).map(n=>({...n,ports:n.ports.map(port=>({...port,signals:[{signal:'a',purpose:'a'}],requiredSignals:['a']}))}));
 p=model.applyRoutingPatch(p,{put:{routingNodes:nodes,routingCables:[{...cable,roles:[{lineId:line.id,coreMap}]}],routingLines:[{...line,settings:{ethernet:{medium:'baseT',linkMode:'pointToPoint',speedMbps:1000,pairs:4,category:'Cat6',shield:'none',poe:'none',maxChannelLengthMm:100000,source:'Fixture',status:'verified'}}}]},settings:{startAllowanceMm:0,endAllowanceMm:0,otherInstalledAllowanceMm:0}}).project;
 assert.ok(validateRouting(p).some(i=>i.code==='networkConductorsMissing'));
 p.routingLines[1].settings.ethernet.pairs=1;p.routingLines[1].settings.ethernet.medium='singlePair';
 assert.ok(validateRouting(p).some(i=>i.code==='networkConductorsMissing'));
});

test('метраж шлейфа герконов идёт по проводниковым путям COM и назначенного входа', () => {
  const contact = (nodeId, portId, signal) => ({ nodeId, portId, signal });
  // Порт источника: COM и входы; порт коробки и отвода — только нужные жилы.
  const at = { '1': 0, '2': 10000, '3': 15000, '4': 17000 };
  const node = (id, kind, ports) => ({ id, kind, schemeId: '1', position: { xMm: at[id] ?? 0, yMm: 0, zRef: 'floor', offsetMm: 1000 }, ports });
  const port = (id, kind, signals, required = signals) => ({ id, kind, signals: signals.map(signal => ({ signal })), requiredSignals: required });
  const line = { id: '1', label: 'Шлейф', system: 'signal', topology: 'tree',
    source: { nodeId: '1', portId: '1' },
    members: [{ nodeId: '3', portId: '3' }, { nodeId: '4', portId: '4' }],
    settings: { contactModelVersion: 1, contact: { type: 'dry', status: 'verified', source: 'Паспорт модуля', currentKind: 'dc', voltageV: 12, maxCurrentA: 0.01, maxLengthMm: 12000 } } };
  const project = {
    schemes: [{ id: '1', name: 'Этаж', width: 1000, height: 1000, scale: null, origin: null, anchor: null }],
    routingLines: [line],
    routingNodes: [
      node('1', 'controller', [port('1', 'signal', ['COM', 'IN1', 'IN2'], ['COM', 'IN1', 'IN2'])]),
      node('2', 'junction', [port('2', 'signal', ['COM', 'IN1', 'IN2']), port('21', 'signal', ['COM', 'IN1']), port('22', 'signal', ['COM', 'IN2'])]),
      node('3', 'port', [port('3', 'signal', ['COM', 'IN1'], ['COM', 'IN1'])]),
      node('4', 'port', [port('4', 'signal', ['COM', 'IN2'], ['COM', 'IN2'])]),
    ],
    routingCables: [
      { id: 'c1', status: 'connected', from: { nodeId: '1', portId: '1' }, to: { nodeId: '2', portId: '2' }, walk: [{ segmentId: 's1', reverse: false }],
        roles: [{ lineId: '1', coreMap: [
          { core: '1', function: 'common', from: contact('1', '1', 'COM'), to: contact('2', '2', 'COM') },
          { core: '2', function: 'IN1', from: contact('1', '1', 'IN1'), to: contact('2', '2', 'IN1') },
          { core: '3', function: 'IN2', from: contact('1', '1', 'IN2'), to: contact('2', '2', 'IN2') },
        ] }] },
      { id: 'c2', status: 'connected', from: { nodeId: '2', portId: '21' }, to: { nodeId: '3', portId: '3' }, walk: [{ segmentId: 's2', reverse: false }],
        roles: [{ lineId: '1', coreMap: [
          { core: '1', function: 'common', from: contact('2', '21', 'COM'), to: contact('3', '3', 'COM') },
          { core: '2', function: 'IN1', from: contact('2', '21', 'IN1'), to: contact('3', '3', 'IN1') },
        ] }] },
      { id: 'c3', status: 'connected', from: { nodeId: '2', portId: '22' }, to: { nodeId: '4', portId: '4' }, walk: [{ segmentId: 's3', reverse: false }],
        roles: [{ lineId: '1', coreMap: [
          { core: '1', function: 'common', from: contact('2', '22', 'COM'), to: contact('4', '4', 'COM') },
          { core: '2', function: 'IN2', from: contact('2', '22', 'IN2'), to: contact('4', '4', 'IN2') },
        ] }] },
    ],
    routingTerminals: [
      { id: '11', nodeId: '2', label: 'COM', contacts: [{ portId: '2', signal: 'COM' }, { portId: '21', signal: 'COM' }, { portId: '22', signal: 'COM' }] },
      { id: '12', nodeId: '2', label: 'IN1', contacts: [{ portId: '2', signal: 'IN1' }, { portId: '21', signal: 'IN1' }] },
      { id: '13', nodeId: '2', label: 'IN2', contacts: [{ portId: '2', signal: 'IN2' }, { portId: '22', signal: 'IN2' }] },
    ],
    routingSegments: [
      { id: 's1', schemeId: '1', toSchemeId: '1', fromNodeId: '1', toNodeId: '2', locked: false, lengthMm: 10000, points: [{ x: 0, y: 0, z: 1000 }, { x: 10000, y: 0, z: 1000 }] },
      { id: 's2', schemeId: '1', toSchemeId: '1', fromNodeId: '2', toNodeId: '3', locked: false, lengthMm: 5000, points: [{ x: 10000, y: 0, z: 1000 }, { x: 15000, y: 0, z: 1000 }] },
      { id: 's3', schemeId: '1', toSchemeId: '1', fromNodeId: '2', toNodeId: '4', locked: false, lengthMm: 7000, points: [{ x: 10000, y: 0, z: 1000 }, { x: 17000, y: 0, z: 1000 }] },
    ],
    routingSettings: { startAllowanceMm: 0, endAllowanceMm: 0, otherInstalledAllowanceMm: 0, purchasePercent: 0 },
    routingConstraints: [],
  };
  const issues = () => validateRouting(project, { geometry: { problems: [], segments: project.routingSegments, nodes: [], floors: [{ schemeId: '1', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }] }, cableLength: cable => ({ c1: 10000, c2: 5000, c3: 7000 })[cable.id] });
  const list = () => issues();
  assert.equal(issues().some(issue => issue.code === 'networkLengthUnknown'), false, 'метраж считан по клеммам, а не по полному набору порта');
  const networkCodes = issues().filter(issue => issue.code.startsWith('network'));
  const exceed = networkCodes.filter(issue => issue.code === 'networkLengthExceeded');
  assert.equal(exceed.length, 2, 'обе цели проверены по паспортному пределу: ' + JSON.stringify(networkCodes.map(row => [row.code, row.evidence])));
  assert.equal(exceed[0].evidence.lengthMm, 15000, 'магистраль плюс отвод первого датчика: ' + JSON.stringify(exceed.map(row => row.evidence)));
  // Разрыв жилы COM первого отвода возвращает ошибку связности.
  project.routingCables[1].roles[0].coreMap = project.routingCables[1].roles[0].coreMap.slice(1);
  assert.ok(issues().some(issue => issue.code === 'contactPathMissing'), 'разрыв жилы — ошибка связности');
  assert.ok(issues().some(issue => issue.code === 'networkLengthUnknown'), 'и метраж не выдумывается');
});
