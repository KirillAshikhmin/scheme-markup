import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { routingCablePath, routingEndpointFromMark, routingPointWorld } from '../src/routing/geometry.js';
const planner = await import('../src/routing/planner.js').catch(error => { if (error.code === 'ERR_MODULE_NOT_FOUND') return {}; throw error; });

export function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const room = model.addRoom(project, { name: 'Помещение' });
  project = model.addOutline(room.project, { schemeId: made.scheme.id, roomId: room.room.id, points: [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}] }).project;
  const end = (xMm, yMm) => ({ schemeId: made.scheme.id, label: 'Точка', position: { xMm, yMm, zRef: 'floor', offsetMm: 0 } });
  project = model.createRoutingLine(project, { label: 'Линия', system: 'power', source: end(1000,1000), recipients: [end(4000,5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  return project;
}

test('планировщик предлагает детерминированный ортогональный путь без записи и без изменения кабельных ролей', async () => {
  assert.equal(typeof planner.buildRoutingInput, 'function', 'нет публичного входа автопрокладки');
  assert.equal(typeof planner.planRouting, 'function', 'нет отменяемого планировщика');
  const project = fixture(); const before = structuredClone(project);
  const { input, problems } = planner.buildRoutingInput(project, { cableIds: ['1'] });
  assert.deepEqual(problems, []);
  const first = await planner.planRouting(input, {});
  assert.deepEqual(first, await planner.planRouting(input, {}));
  assert.deepEqual(project, before);
  assert.equal(first.unrouted.length, 0);
  assert.equal(first.preview.routes.length, 1);
  assert.equal(first.preview.routes[0].lengthMm, 7000);
  assert.deepEqual(first.patch.put.routingCables[0].roles, project.routingCables[0].roles);
  const candidate = model.applyRoutingPatch(project, first.patch);
  assert.deepEqual(candidate.problems, []);
  assert.equal(routingCablePath(candidate.project, '1').lengthMm, 7000);
});

test('поиск обходит запретную зону и включает обязательную точку, прежний прямой путь не принимается', async () => {
  let project = fixture();
  project = model.applyRoutingPatch(project, { put: { routingConstraints: [
    { id: '1', kind: 'forbiddenZone', schemeId: '1', geometry: { pointsMm: [{x:2000,y:2000},{x:3500,y:2000},{x:3500,y:4000},{x:2000,y:4000}] }, settings: { fullHeight: true }, confirmation: {} },
    { id: '2', kind: 'requiredPoint', schemeId: '1', geometry: { position: { xMm: 1000, yMm: 5000, zRef: 'floor', offsetMm: 0 } }, settings: { toleranceMm: 0 }, confirmation: {} },
  ] } }).project;
  const result = await planner.planRouting(planner.buildRoutingInput(project, { cableIds: ['1'] }).input, {});
  assert.equal(result.status, 'ready');
  assert.ok(result.preview.routes[0].points.some(point => point.x === 1000 && point.y === 5000), 'обязательная точка не входит в прежнюю прямую');
  const accepted = model.applyRoutingPatch(project, result.patch);
  assert.deepEqual(accepted.problems, []);
  const geometry = (await import('../src/routing/geometry.js')).buildRoutingGeometry(accepted.project);
  assert.deepEqual(geometry.problems, []);
  assert.equal(routingCablePath(accepted.project, '1').lengthMm, 7000);
});

test('профиль потолка добавляет два спуска, отсутствие поверхности или профиля объясняется', async () => {
  const project = fixture();
  const result = await planner.planRouting(planner.buildRoutingInput(project, { cableIds:['1'], mount:{zRef:'ceiling',offsetMm:0} }).input, {});
  assert.equal(result.status,'ready');
  assert.equal(result.preview.routes[0].lengthMm,13000);
  assert.ok(result.preview.routes[0].points.some(p=>p.z===3000));
  const unmeasured={...project, schemes:project.schemes.map(({wallHeightMm,...s})=>s),outlines:[]};
  const blocked=await planner.planRouting(planner.buildRoutingInput(unmeasured,{cableIds:['1'],mount:{zRef:'ceiling',offsetMm:0}}).input,{});
  assert.equal(blocked.status,'blocked');assert.equal(blocked.patch,null);
  assert.ok(blocked.diagnostics.some(p=>['surface','height'].includes(p.code)));
});

test('автопрокладка сохраняет заданный ввод щита, общий с невыбранным кабелем', async () => {
  let project = fixture();
  const made = model.addMark(project, { schemeId: '1', typeId: project.markTypes[0].id, kind: 'point', points: [{ x: .1, y: .1 }] });
  project = made.project;
  const mounted = model.setEntityMounting(project, { kind: 'mark', id: made.mark.id }, {
    mounting: { host: { kind: 'free' }, orientation: 'upright', position: {}, elevation: { reference: 'floor', anchor: 'bottom', offsetMm: 0 }, source: 'manual' },
    connectionPoints: [{ label: 'Ввод', reference: 'floor', position: { xMm: 1500, yMm: 1000, zMm: 0 }, source: 'manual' }],
  });
  assert.equal(mounted.changed, true);
  project = mounted.project;
  const geo = await import('../src/routing/geometry.js');
  const endpoint = geo.routingEndpointFromMark(project, made.mark.id, null, { connectionPointId: project.mountingConnections[0].id });
  assert.deepEqual(endpoint.position, { xMm: 1500, yMm: 1000, zRef: 'floor', offsetMm: 0 });
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[0], ...endpoint }],
    routingCables: [{ ...project.routingCables[0], id: '2', label: 'Вне выбора' }] } }).project;
  const before = structuredClone(project), result = await planner.planRouting(planner.buildRoutingInput(project, { cableIds: ['1'] }).input, {});
  assert.ok(!result.diagnostics.some(issue => issue.code === 'plannerSharedEndpoint'), 'неподвижный общий ввод не должен считаться перенесённым');
  assert.equal(result.status, 'ready');
  const applied = model.applyRoutingProposal(project, result);
  assert.deepEqual(applied.problems, []);
  assert.deepEqual(applied.project.routingNodes.find(node => node.id === '1'), before.routingNodes.find(node => node.id === '1'));
  assert.deepEqual(applied.project.routingCables.find(cable => cable.id === '2'), before.routingCables.find(cable => cable.id === '2'));
  const connection = project.mountingConnections[0];
  const moved = model.setEntityMounting(project, { kind: 'mark', id: made.mark.id }, {
    connectionPoints: [{ ...connection, position: { ...connection.position, xMm: 1600 } }],
  });
  assert.equal(moved.changed, true);
  const stale = await planner.planRouting(planner.buildRoutingInput(moved.project, { cableIds: ['1'] }).input, {});
  assert.equal(stale.status, 'blocked');
  assert.equal(stale.patch, null);
  assert.ok(stale.diagnostics.some(issue => issue.code === 'plannerSharedEndpoint'), 'действительно изменённый общий ввод нельзя обновить без второго кабеля');
  const both = await planner.planRouting(planner.buildRoutingInput(moved.project, { cableIds: ['1', '2'] }).input, {});
  assert.equal(both.status, 'ready');
  const changedSource = both.patch.put.routingNodes.find(node => node.id === '1');
  assert.equal(changedSource.position.xMm, 1600);
  assert.equal(changedSource.host.connectionPointId, connection.id);
  assert.equal(changedSource.host.geometryContract, 'mounting');
  const missing = structuredClone(project);
  missing.routingNodes[0].host.connectionPointId = 'missing';
  const unresolved = await planner.planRouting(planner.buildRoutingInput(missing, { cableIds: ['1', '2'] }).input, {});
  assert.equal(unresolved.status, 'blocked');
  assert.equal(unresolved.patch, null);
  assert.ok(unresolved.diagnostics.some(issue => issue.code === 'connectionPosition'), 'удалённый ввод нельзя заменить центром метки');
});

test('перепрокладка старого конца предлагает актуальное место установки и не подтверждает его до принятия', async () => {
  const project = fixture();
  const made = model.addMark(project, { schemeId: '1', typeId: project.markTypes[0].id, points: [{ x: .1, y: .1 }] });
  const endpoint = routingEndpointFromMark(made.project, made.mark.id, 0);
  const linked = model.applyRoutingPatch(made.project, { put: { routingNodes: [{ ...project.routingNodes[0], ...endpoint }] } }).project;
  const placed = model.setEntityMounting(linked, { kind: 'mark', id: made.mark.id }, { mounting: {
    host: { kind: 'free' }, position: { xMm: 1500, yMm: 2500 }, orientation: 'upright',
    elevation: { reference: 'floor', anchor: 'center', offsetMm: 500 }, source: 'manual',
  } }).project;
  const proposal = await planner.planRouting(planner.buildRoutingInput(placed, { cableIds: ['1'] }).input);
  assert.ok(routingPointWorld(placed, placed.routingNodes[0]).problems.some(p => p.code === 'hostStale'));
  assert.equal(proposal.status, 'ready');
  const accepted = model.applyRoutingProposal(placed, proposal);
  assert.deepEqual(accepted.problems, []);
  const updated = accepted.project.routingNodes.find(n => n.id === '1');
  assert.deepEqual(updated.position, { xMm: 1500, yMm: 2500, zRef: 'floor', offsetMm: 0 });
  assert.deepEqual(routingPointWorld(accepted.project, updated).problems, []);
});

test('узел монтажной посадки без отдельного ввода сохраняет выбранную систему отсчёта высоты', async () => {
  let project = fixture();
  const made = model.addMark(project, { schemeId: '1', typeId: project.markTypes[0].id, kind: 'point', points: [{ x: .1, y: .1 }] });
  const mounted = model.setEntityMounting(made.project, { kind: 'mark', id: made.mark.id }, {
    mounting: { host: { kind: 'free' }, orientation: 'upright', position: {}, elevation: { reference: 'floor', anchor: 'bottom', offsetMm: 600 }, source: 'manual' },
  });
  project = mounted.project;
  const geo = await import('../src/routing/geometry.js');
  const endpoint = geo.routingEndpointFromMark(project, made.mark.id, 200);
  endpoint.position = { ...endpoint.position, zRef: 'ceiling', offsetMm: 200 };
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[0], ...endpoint }] } }).project;
  const before = structuredClone(project.routingNodes[0]);
  const proposal = await planner.planRouting(planner.buildRoutingInput(project, { cableIds: ['1'] }).input, {});
  assert.equal(proposal.status, 'ready');
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(accepted.project.routingNodes.find(node => node.id === '1'), before);
});

test('фиксация сохраняется в пути; перенос привязанного конца закреплённого участка даёт конфликт', async () => {
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{id:'3',label:'Поворот',kind:'waypoint',schemeId:'1',position:{xMm:1000,yMm:5000,zRef:'floor',offsetMm:0}}],routingSegments:[{id:'2',fromNodeId:'1',toNodeId:'3',locked:true},{id:'3',fromNodeId:'3',toNodeId:'2',locked:false}],routingCables:[{...project.routingCables[0],walk:[{segmentId:'2',reverse:false},{segmentId:'3',reverse:false}]}]},remove:{routingSegments:['1']}}).project;
  const result=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(result.status,'ready');
  assert.ok(result.patch.put.routingCables[0].walk.some(step=>step.segmentId==='2'));
  assert.equal(result.patch.put.routingSegments.find(s=>s.id==='2')?.locked??project.routingSegments.find(s=>s.id==='2').locked,true);
  // Force the fixed segment through a forbidden region: it may not be silently unlocked or omitted.
  project=model.applyRoutingPatch(project,{put:{routingConstraints:[{id:'1',kind:'forbiddenZone',schemeId:'1',geometry:{pointsMm:[{x:900,y:2000},{x:1100,y:2000},{x:1100,y:3000},{x:900,y:3000}]},settings:{fullHeight:true},confirmation:{}}]}}).project;
  const conflict=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(conflict.status,'blocked');assert.equal(conflict.patch,null);
  assert.ok(conflict.diagnostics.some(p=>p.code==='plannerLocked'));
});

test('общая разрешённая магистраль выигрывает у короткой новой; жёсткий запрет проверяется раньше стоимости', async () => {
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{id:'3',label:'Верх',kind:'waypoint',schemeId:'1',position:{xMm:1000,yMm:5000,zRef:'floor',offsetMm:0}}],routingSegments:[{id:'2',fromNodeId:'1',toNodeId:'3',locked:false},{id:'3',fromNodeId:'3',toNodeId:'2',locked:false}],routingCables:[{id:'2',label:'Магистраль',from:{nodeId:'1'},to:{nodeId:'2'},walk:[{segmentId:'2',reverse:false},{segmentId:'3',reverse:false}],roles:[{lineId:'1',coreMap:[]}],status:'reserve',allowance:{},review:{}}]}}).project;
  // The selected straight cable is stale: it does not establish an already accepted corridor.
  project=model.applyRoutingPatch(project,{put:{routingCables:[{...project.routingCables[0],walk:[]}]},remove:{routingSegments:['1']}}).project;
  const result=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(result.status,'ready');assert.equal(result.preview.routes[0].lengthMm,7000);
  assert.equal(result.preview.routes[0].cost[0],0);
  const accepted=model.applyRoutingPatch(project,result.patch).project;
  assert.equal(accepted.routingCables.length,2);
  assert.deepEqual(accepted.routingCables[0].roles,project.routingCables[0].roles);
  assert.deepEqual(accepted.routingCables[1],project.routingCables[1]);
});

test('системы не получают общий коридор без явного расстояния; положительный разнос запрещает совпадение', async () => {
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingLines:[{...project.routingLines[0],id:'2',system:'signal'}],routingCables:[{...project.routingCables[0],id:'2',roles:[{lineId:'2',coreMap:[]}]}]}}).project;
  const unknown=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(unknown.status,'blocked');assert.ok(unknown.diagnostics.some(p=>p.code==='distanceMissing'));
  const spaced=model.applyRoutingPatch(project,{settings:{systemDistanceMm:100}}).project;
  const blocked=await planner.planRouting(planner.buildRoutingInput(spaced,{cableIds:['1']}).input,{});
  assert.equal(blocked.status,'blocked');assert.equal(blocked.patch,null);
  const explicit=model.applyRoutingPatch(project,{settings:{systemDistanceMm:0}}).project;
  const allowed=await planner.planRouting(planner.buildRoutingInput(explicit,{cableIds:['1']}).input,{});
  assert.equal(allowed.status,'ready');
});

test('стеновой профиль идёт вдоль существующей стены, не срезает угол через комнату', async()=>{
  let project=fixture();
  project=model.addWall(project,{schemeId:'1',aMm:{x:0,y:0},bMm:{x:0,y:10000},thicknessMm:200}).project;
  project=model.addWall(project,{schemeId:'1',aMm:{x:0,y:0},bMm:{x:10000,y:0},thicknessMm:200}).project;
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],position:{xMm:101,yMm:4101,zRef:'floor',offsetMm:1000}},{...project.routingNodes[1],position:{xMm:3101,yMm:101,zRef:'floor',offsetMm:1000}}]}}).project;
  const result=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1'],mount:{surface:'wall',zRef:'floor',offsetMm:1000}}).input,{});
  assert.equal(result.status,'ready');
  assert.equal(result.preview.routes[0].lengthMm,7000);
  assert.ok(result.preview.routes[0].points.some(p=>p.x===101&&p.y===101));
});

test('RTU без заданного порядка предлагает реальный последовательный кабельный шлейф; принятие сохраняет паспортные поля', async()=>{
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:project.routingNodes.map(n=>({...n,ports:n.ports.map(p=>({...p,kind:'modbusRtu'}))})),routingLines:[{...project.routingLines[0],system:'modbusRtu',settings:{mount:{zRef:'floor',offsetMm:0},modbus:{serial:{baud:19200,parity:'even',dataBits:8,stopBits:1},segments:[],repeaters:[],passport:'Введённый паспорт'}}}]}}).project;
  project=model.applyRoutingPatch(project,{put:{routingCables:[{...project.routingCables[0],roles:[{lineId:'1',coreMap:[{function:'d0',core:'1',from:{nodeId:'1',portId:'1',signal:'d0'},to:{nodeId:'2',portId:'2',signal:'d0'}}]}]}]}}).project;
  const extra={id:'3',label:'Близкий',kind:'port',schemeId:'1',position:{xMm:2000,yMm:1000,zRef:'floor',offsetMm:0},ports:[{id:'3',label:'Шина',kind:'modbusRtu',signals:[]}]};
  const line={...project.routingLines[0],members:[...project.routingLines[0].members,{nodeId:'3',portId:'3',modbus:{address:17,passport:'Участник'}}]};
  project=model.applyRoutingPatch(project,{put:{routingNodes:[extra],routingLines:[line],routingSegments:[{id:'2',fromNodeId:'1',toNodeId:'3',locked:false}],routingCables:[{...project.routingCables[0],id:'2',to:{nodeId:'3',portId:'3'},roles:[{lineId:'1',coreMap:[]}],walk:[{segmentId:'2',reverse:false}]}]}}).project;
  const proposal=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1','2']}).input,{});
  assert.equal(proposal.status,'ready');
  assert.ok(proposal.preview.connections?.length,'предпросмотр должен показывать реальные новые соединения');
  const accepted=model.applyRoutingProposal(project,proposal);
  assert.deepEqual(accepted.problems,[]);
  const byId=id=>accepted.project.routingCables.find(c=>c.id===id);
  assert.deepEqual(byId('1').from,{nodeId:'3',portId:'3'});
  assert.deepEqual(byId('1').to,project.routingCables[0].to);
  assert.deepEqual(byId('1').roles[0].coreMap[0],{function:'d0',core:'1',from:{nodeId:'3',portId:'3',signal:'d0'},to:{nodeId:'2',portId:'2',signal:'d0'}});
  assert.deepEqual(byId('2').from,project.routingCables[1].from);
  const actual=accepted.project.routingLines[0];
  assert.deepEqual(actual.settings.modbus.segments[0].points.map(p=>p.nodeId),['1','3','2']);
  assert.deepEqual(actual.settings.modbus.serial,line.settings.modbus.serial);
  assert.deepEqual(actual.members,line.members);
  assert.equal(actual.settings.modbus.passport,'Введённый паспорт');
  assert.equal(accepted.project.routingCables.length,2);
});

test('заданная классика и ветвление через коробку сохраняют физические пары, общий путь их не соединяет', async()=>{
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{id:'3',label:'Коробка',kind:'junction',schemeId:'1',position:{xMm:2000,yMm:1000,zRef:'floor',offsetMm:0},ports:[{id:'3',label:'Соединение',kind:'power',signals:[]}]}],routingLines:[{...project.routingLines[0],topology:'tree',members:[...project.routingLines[0].members,{nodeId:'3',portId:'3'}]}],routingSegments:[{id:'2',fromNodeId:'1',toNodeId:'3',locked:false},{id:'3',fromNodeId:'3',toNodeId:'2',locked:false}],routingCables:[{...project.routingCables[0],from:{nodeId:'3',portId:'3'},walk:[{segmentId:'3',reverse:false}]},{...project.routingCables[0],id:'2',to:{nodeId:'3',portId:'3'},walk:[{segmentId:'2',reverse:false}]}]},remove:{routingSegments:['1']}}).project;
  const pairs=project.routingCables.map(c=>({id:c.id,from:c.from,to:c.to,roles:c.roles}));
  const result=await planner.planRouting(planner.buildRoutingInput(project,{}).input,{});
  assert.equal(result.status,'ready');assert.deepEqual(result.preview.connections,[]);
  const accepted=model.applyRoutingProposal(project,result);
  assert.deepEqual(accepted.problems,[]);
  assert.deepEqual(accepted.project.routingCables.map(c=>({id:c.id,from:c.from,to:c.to,roles:c.roles})),pairs);
});

test('выбранный черновик T03 без координат объясняет недостающее, не исчезает и не становится проверенным', async()=>{
  let project=fixture();const made=model.addMark(project,{schemeId:'1',typeId:project.markTypes[0].id,points:[{x:.2,y:.2}]});project=made.project;
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{id:'3',label:'Черновик',kind:'port',schemeId:'1',position:null,ports:[],host:{markId:made.mark.id},data:{connectionDraft:true,connection:{label:'Подключение',system:'signal',channel:null,status:'reserve'}}}]}}).project;
  const before=structuredClone(project);
  const unresolved=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:[],draftIds:['3']}).input,{});
  assert.equal(unresolved.status,'blocked');assert.equal(unresolved.patch,null);assert.ok(unresolved.diagnostics.some(p=>p.code==='connectionPosition'&&p.refs.some(r=>r.id==='3')));
  const unscaled={...project,schemes:project.schemes.map(({scale,...scheme})=>scheme)};
  const missing=await planner.planRouting(planner.buildRoutingInput(unscaled,{cableIds:[],draftIds:['3']}).input,{});
  assert.ok(missing.diagnostics.some(p=>p.code==='scale'));assert.deepEqual(project,before);
});

test('штатное создание линии даёт реальные пары звезды, шлейфа и ветвей через назначенную коробку',()=>{
  const base=model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000}).project;
  const endpoint=(label,xMm,yMm=1000)=>({label,schemeId:'1',position:{xMm,yMm,zRef:'floor',offsetMm:0}});
  const source=endpoint('Источник',1000),recipients=[endpoint('Первый',3000),endpoint('Второй',5000)];
  const pairs=project=>project.routingCables.map(c=>[project.routingNodes.find(n=>n.id===c.from.nodeId).label,project.routingNodes.find(n=>n.id===c.to.nodeId).label]);
  const star=model.createRoutingLine(base,{label:'Звезда',system:'power',topology:'star',source,recipients});
  assert.deepEqual(pairs(star.project),[['Источник','Первый'],['Источник','Второй']]);
  const chain=model.createRoutingLine(base,{label:'Шлейф',system:'signal',topology:'chain',source,recipients});
  assert.deepEqual(pairs(chain.project),[['Источник','Первый'],['Первый','Второй']]);
  const tree=model.createRoutingLine(base,{label:'Ветви',system:'power',topology:'tree',source,recipients,junction:endpoint('Коробка',2000,2000)});
  assert.deepEqual(pairs(tree.project),[['Источник','Коробка'],['Коробка','Первый'],['Коробка','Второй']]);
  assert.equal(tree.project.routingNodes.find(n=>n.label==='Коробка').kind,'junction');
  assert.equal(model.createRoutingLine(base,{label:'Нет коробки',system:'power',topology:'tree',source,recipients}).changed,false);
});

test('локальная ручная высота промежуточного узла сохраняется при автопрокладке',async()=>{
  let project=fixture();
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{id:'3',kind:'waypoint',label:'Локальная высота',schemeId:'1',position:{xMm:1000,yMm:5000,zRef:'floor',offsetMm:500},data:{heightOverride:true}}],routingSegments:[{id:'2',fromNodeId:'1',toNodeId:'3',locked:false},{id:'3',fromNodeId:'3',toNodeId:'2',locked:false}],routingCables:[{...project.routingCables[0],walk:[{segmentId:'2',reverse:false},{segmentId:'3',reverse:false}]}]},remove:{routingSegments:['1']}}).project;
  const proposal=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(proposal.status,'ready');assert.ok(proposal.preview.routes[0].points.some(p=>p.x===1000&&p.y===5000&&p.z===500));
});

test('совпадающие координаты разных портов сохраняют физический нулевой участок',async()=>{
  let project=fixture();project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[1],position:{...project.routingNodes[0].position}}]}}).project;
  const proposal=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(proposal.status,'ready');assert.equal(proposal.preview.routes[0].lengthMm,0);
  const accepted=model.applyRoutingProposal(project,proposal);assert.deepEqual(accepted.problems,[]);
  assert.equal(accepted.project.routingCables[0].walk.length,1);assert.notDeepEqual(accepted.project.routingCables[0].from,accepted.project.routingCables[0].to);
});

test('F1 G2: системный запрет исключает рёбра до поиска, чужая система не мешает',async()=>{
 let project=fixture();
 project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],position:{xMm:1000,yMm:5000,zRef:'floor',offsetMm:0}},{...project.routingNodes[1],position:{xMm:9000,yMm:5000,zRef:'floor',offsetMm:0}}],routingConstraints:[{id:'1',kind:'forbiddenZone',schemeId:'1',geometry:{pointsMm:[{x:4000,y:4000},{x:6000,y:4000},{x:6000,y:6000},{x:4000,y:6000}]},settings:{fullHeight:true,system:'power'},confirmation:{}}]}}).project;
 const result=await planner.planRouting(planner.buildRoutingInput(project,{cableIds:['1']}).input,{});
 assert.equal(result.status,'ready');assert.ok(result.preview.routes[0].lengthMm>8000);
 const accepted=model.applyRoutingProposal(project,result);assert.equal(accepted.changed,true);
 const geometry=await import('../src/routing/geometry.js');assert.deepEqual(geometry.buildRoutingGeometry(accepted.project).problems,[]);
 const foreign=model.applyRoutingPatch(project,{put:{routingConstraints:[{...project.routingConstraints[0],settings:{fullHeight:true,system:'signal'}}]}}).project;
 const direct=await planner.planRouting(planner.buildRoutingInput(foreign,{cableIds:['1']}).input,{});
 assert.equal(direct.status,'ready');assert.equal(direct.preview.routes[0].lengthMm,8000);
});

function threeFloorFixture() {
 let project=fixture();
 for(let n=2;n<=3;n++) {
  const made=model.addScheme(project,{name:'Этаж '+n,width:1000,height:1000});project=made.project;
  project=model.setPlanScale(project,made.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  project=model.setPlanOrigin(project,made.scheme.id,{at:{x:0,y:0},turn:0}).project;
  const room=model.addRoom(project,{name:'Помещение '+n});project=model.addOutline(room.project,{schemeId:made.scheme.id,roomId:room.room.id,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]}).project;
 }
 for(const scheme of project.schemes)project=model.setSchemeAnchor(project,scheme.id,{x:0,y:0}).project;
 return project;
}

test('заданный проектный межэтажный проход сохраняется и при обратном направлении', async () => {
 const geometry=await import('../src/routing/geometry.js');
 let project=threeFloorFixture();
 project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[1],schemeId:'2',position:{xMm:1000,yMm:1000,zRef:'floor',offsetMm:0}}]},settings:{floorDatums:project.schemes.map((s,i)=>({schemeId:s.id,baseMm:i*4000,slabMm:200,alignmentConfirmed:true,geometryStamp:geometry.routingFloorStamp(project,s.id)}))}}).project;
 const run=p=>planner.planRouting(planner.buildRoutingInput(p,{cableIds:['1']}).input,{});
 const proposal=await run(project);assert.equal(proposal.status,'ready');
 const accepted=model.applyRoutingProposal(project,{...proposal,confirmations:proposal.requiredConfirmations.map(c=>({constraintId:c.constraintId,confirmed:true,widthMm:100,heightMm:100}))});
 assert.deepEqual(accepted.problems,[]);
 const passage=accepted.project.routingConstraints.find(c=>c.kind==='passage'),segment=accepted.project.routingSegments.find(s=>s.passageId===passage.id),cable=accepted.project.routingCables[0];
 const changed=model.applyRoutingPatch(accepted.project,{put:{routingConstraints:[{...passage,confirmation:{confirmed:false,status:'projected',source:'Проверить на объекте'}}],routingSegments:[{...segment,fromNodeId:segment.toNodeId,toNodeId:segment.fromNodeId,layout:{rows:[['1']],gapMm:5}}],routingCables:[{...cable,from:cable.to,to:cable.from,walk:[...cable.walk].reverse().map(step=>({...step,reverse:step.segmentId===segment.id?step.reverse:!step.reverse}))}]}});
 assert.deepEqual(changed.problems,[]);
 const reversed=await run(changed.project);
 assert.equal(reversed.status,'ready',JSON.stringify(reversed.diagnostics));
 assert.deepEqual(reversed.requiredConfirmations.map(row=>[row.constraintId,row.existing]),[[passage.id,true]]);
 const wrongFloor=structuredClone(changed.project);
 wrongFloor.routingConstraints.find(c=>c.id===passage.id).geometry.toSchemeId='3';
 assert.equal((await run(wrongFloor)).status,'blocked','проход к другому этажу не заменяет нужный');
});

test('F1 G1: маршрут 1→3 требует каждый промежуточный уровень, проход и его ограничения',async()=>{
 const geometry=await import('../src/routing/geometry.js');
 let project=threeFloorFixture();
 project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[1],schemeId:'3',position:{xMm:1000,yMm:1000,zRef:'floor',offsetMm:0}}]},settings:{floorDatums:project.schemes.map((s,i)=>({schemeId:s.id,baseMm:i*4000,slabMm:200,alignmentConfirmed:true,geometryStamp:geometry.routingFloorStamp(project,s.id)}))}}).project;
 const run=p=>planner.planRouting(planner.buildRoutingInput(p,{cableIds:['1']}).input,{});
 const proposal=await run(project);assert.equal(proposal.status,'ready');
 assert.deepEqual(proposal.requiredConfirmations.map(c=>[c.schemeId,c.geometry.toSchemeId,c.geometry.entry.offsetMm,c.geometry.exit.offsetMm]),[['1','2',3800,4000],['2','3',7800,8000]]);
 assert.equal(model.applyRoutingProposal(project,proposal).changed,false);
 const confirmations=proposal.requiredConfirmations.map(c=>({constraintId:c.constraintId,confirmed:true,widthMm:100,heightMm:100}));
 const accepted=model.applyRoutingProposal(project,{...proposal,confirmations});assert.equal(accepted.changed,true,JSON.stringify(accepted.problems));
 assert.deepEqual(geometry.buildRoutingGeometry(accepted.project).problems,[]);
 const missing=model.applyRoutingPatch(project,{settings:{floorDatums:project.routingSettings.floorDatums.filter(d=>d.schemeId!=='2')}}).project;
 assert.equal((await run(missing)).status,'blocked');
 const unaligned=model.applyRoutingPatch(project,{settings:{floorDatums:project.routingSettings.floorDatums.map(d=>d.schemeId==='2'?{...d,alignmentConfirmed:false}:d)}}).project;
 assert.equal((await run(unaligned)).status,'blocked');
 const noSlab=model.applyRoutingPatch(project,{settings:{floorDatums:project.routingSettings.floorDatums.map(d=>d.schemeId==='2'?{...d,slabMm:null}:d)}}).project;
 assert.equal((await run(noSlab)).status,'blocked');
 const invalid=model.applyRoutingPatch(accepted.project,{remove:{routingConstraints:[proposal.requiredConfirmations[0].constraintId]}}).project;
 assert.ok(geometry.buildRoutingGeometry(invalid).problems.some(i=>i.code==='passage'));
 const blocked=model.applyRoutingPatch(project,{put:{routingConstraints:[{id:'1',kind:'forbiddenZone',schemeId:'2',geometry:{pointsMm:[{x:0,y:0},{x:10000,y:0},{x:10000,y:10000},{x:0,y:10000}],minZMm:0,maxZMm:4000},settings:{system:'power',fullHeight:false},confirmation:{}}]}}).project;
 assert.equal((await run(blocked)).status,'blocked');
 // A single manually assigned top passage cannot excuse the missing middle crossing.
 const last=accepted.project.routingConstraints.at(-1),manual=model.applyRoutingPatch(project,{put:{routingConstraints:[last],routingSegments:[{...project.routingSegments[0],passageId:last.id}]}}).project;
 assert.ok(geometry.buildRoutingGeometry(manual).problems.some(i=>i.code==='passage'&&i.refs.some(r=>r.collection==='schemes'&&r.id==='2')));
});
