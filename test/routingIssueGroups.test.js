import test from 'node:test';
import assert from 'node:assert/strict';
import * as routingPresentation from '../src/routing/presentation.js';
const { routingIssueGroups } = routingPresentation;

const distance = (id, point, code = 'distanceCrossing', severity = 'incomplete') => ({
  key: 'routing:' + code + ':' + id, code, severity, target: { schemeId: '1' },
  refs: [{ collection: 'routingCables', id: '1' }, { collection: 'routingCables', id: id }],
  messageKey: 'routing.problems.' + code, args: {},
  evidence: { distanceMm: 50, limitMm: 300, angleDeg: 90, kind: 'crossing', segments: ['10', id], pointMm: point },
});

test('замечания группируются по физическому месту, пары остаются доступными', () => {
  const issues = [distance('2', { x: 1000, y: 1000, z: 2700 }), distance('3', { x: 1100, y: 1050, z: 2700 })];
  const groups = routingIssueGroups(issues);
  assert.equal(groups.length, 1, 'две пары в одном месте — одна группа');
  assert.equal(groups[0].issues.length, 2);
  assert.equal(groups[0].kind, 'place');
  assert.deepEqual(groups[0].issues.map(issue => issue.refs[1].id), ['2', '3']);
});

test('разные места не сливаются, а ошибка стоит выше незавершённости', () => {
  const groups = routingIssueGroups([
    distance('2', { x: 0, y: 0, z: 0 }),
    distance('3', { x: 5000, y: 5000, z: 0 }),
    distance('4', { x: 10000, y: 10000, z: 0 }, 'systemDistance', 'error'),
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].severity, 'error', 'ошибка выше по списку');
  assert.equal(groups[1].issues.length, 1);
  assert.equal(groups[2].issues.length, 1);
});

test('негеометрическое замечание остаётся отдельной строкой и не теряется', () => {
  const groups = routingIssueGroups([{ key: 'row:1', code: 'consumerLoadMissing', severity: 'incomplete', refs: [{ collection: 'marks', id: '2' }] }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].kind, 'row');
  assert.equal(groups[0].issues.length, 1);
});

test('паспортные проверки прибора — один пункт со всеми недостающими полями', () => {
  const passport = (field) => ({ key: 'equipmentUnits:7:passportMissing:' + field, code: 'passportMissing', severity: 'incomplete',
    refs: [{ collection: 'equipmentUnits', id: '7' }], field, messageKey: 'equipmentConnections.problems.passportMissing' });
  const groups = routingIssueGroups([passport('electrical.driverSnapshot.source'), passport('channel.3.ratedPowerW')]);
  assert.equal(groups.length, 1, 'одна единица — один открытый пункт');
  assert.equal(groups[0].issues.length, 2, 'поля остаются парами внутри');
});

test('проход через одну стену — один пункт, участки собраны вместе', () => {
  const passage = (segment, wall, extra = {}) => ({ key: 'routing:passage:routingSegments:' + segment + ':wall:' + wall, code: 'passage', severity: 'incomplete',
    refs: [{ collection: 'routingSegments', id: segment }, { collection: 'walls', id: wall }],
    evidence: { wallId: wall, segments: [segment], pointMm: { x: Number(segment) * 400, y: 0, z: 0 }, ...extra } });
  const groups = routingIssueGroups([passage('1', '3'), passage('2', '3', { passageState: 'projected' })]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].key, 'passage|wall:3');
  assert.deepEqual([...groups[0].segments].sort(), ['1', '2']);
});

test('близкие точки по разные стороны условной сетки остаются одним местом', () => {
  const groups = routingIssueGroups([
    distance('2', { x: 249, y: 0, z: 2700 }),
    distance('3', { x: 251, y: 0, z: 2700 }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].issues.length, 2);
});

test('разные точки в пределах старой ячейки не смешиваются в один пункт', () => {
  const groups = routingIssueGroups([
    distance('2', { x: -240, y: 0, z: 2700 }),
    distance('3', { x: 240, y: 0, z: 2700 }),
  ]);
  assert.equal(groups.length, 2);
});

test('сводка считает открытые пункты и отдельно исходные пары, не скрывая серьёзность', () => {
  const issues = [distance('2', { x: 249, y: 0, z: 2700 }), distance('3', { x: 251, y: 0, z: 2700 }),
    distance('4', { x: 1000, y: 0, z: 2700 }, 'systemDistance', 'error')];
  assert.equal(typeof routingPresentation.routingIssueSummary, 'function');
  assert.deepEqual(routingPresentation.routingIssueSummary(issues), { error: 1, incomplete: 1, warning: 0, total: 2, pairs: 3 });
});

test('результат группировки не зависит от порядка выдачи замечаний', () => {
  const issues=[distance('2',{x:0,y:0,z:1000}),distance('3',{x:100,y:0,z:1000}),distance('4',{x:190,y:0,z:1000})];
  const print = rows => routingIssueGroups(rows).map(group=>group.issues.map(issue=>issue.key).sort().join(','));
  assert.deepEqual(print(issues), print([...issues].reverse()));
  assert.equal(routingIssueGroups(issues).length,2,'далёкая точка не сливается через цепочку близких');
});

test('разные высоты и неизвестная высота не сливаются в одно место', () => {
  const groups=routingIssueGroups([distance('2',{x:0,y:0,z:1000}),distance('3',{x:0,y:0,z:1400}),distance('4',{x:0,y:0})]);
  assert.equal(groups.length,3);
});

test('на плане остаются только места этого этажа, по одной метке на группу', () => {
  const issues=[distance('2',{x:1020,y:1000,z:2700}),distance('3',{x:1030,y:1010,z:2700}),distance('4',{x:6000,y:6000,z:5500})];
  const geometry={floors:[{schemeId:'1',originMm:{x:1000,y:1000}},{schemeId:'2',originMm:{x:1000,y:1000}}],segments:[
    {id:'10',schemeId:'1',toSchemeId:'1'},{id:'2',schemeId:'1',toSchemeId:'1'},{id:'3',schemeId:'1',toSchemeId:'1'},{id:'4',schemeId:'2',toSchemeId:'2'}]};
  assert.equal(typeof routingPresentation.routingIssuePlanMarkers,'function');
  const markers=routingPresentation.routingIssuePlanMarkers(issues,geometry,'1');
  assert.equal(markers.length,1);
  assert.deepEqual(markers[0].point,{x:20,y:0});
  assert.equal(markers[0].count,2);
});

test('подробная строка показывает оба кабеля и расстояние, а не повторяет общий текст', () => {
  const issue=distance('2',{x:0,y:0,z:1000});
  const cables=[{id:'1',label:'К-001 · Свет'},{id:'2',label:'К-002 · Датчик'}];
  assert.equal(typeof routingPresentation.routingIssuePairLabel,'function');
  assert.equal(routingPresentation.routingIssuePairLabel(issue,cables),'К-001 · Свет ↔ К-002 · Датчик · 50 мм');
});

test('совпадающие координаты разных этажей не склеиваются в одну задачу', () => {
  const one=distance('2',{x:0,y:0,z:1000}), two=distance('3',{x:0,y:0,z:1000});
  one.target={schemeId:'1'}; two.target={schemeId:'2'};
  assert.equal(routingIssueGroups([one,two]).length,2);
});


test('неизвестный этаж не объединяет разные пары участков по совпадающим координатам', () => {
  const one=distance('2',{x:0,y:0}), two=distance('3',{x:0,y:0});
  delete one.target; delete two.target;
  assert.equal(routingIssueGroups([one,two]).length,2);
});

test('фильтр пары учитывает любой из двух кабелей и сохраняет несвязанные общие пункты', () => {
  const issue=distance('2',{x:0,y:0,z:1000});
  const unrelated={key:'general',code:'consumerLoadMissing',severity:'incomplete',refs:[]};
  assert.equal(typeof routingPresentation.routingFilterIssues,'function');
  const project={routingNodes:[],routingCables:[],routingSegments:[],marks:[]};
  assert.deepEqual(routingPresentation.routingFilterIssues(project,[issue,unrelated],{cableIds:new Set(['2'])}),[issue,unrelated]);
  assert.deepEqual(routingPresentation.routingFilterIssues(project,[issue,unrelated],{cableIds:new Set(['3'])}),[unrelated]);
  assert.deepEqual(routingPresentation.routingFilterIssues(project,[issue,unrelated],{cableIds:new Set(['2']),severity:'error'}),[]);
});

test('этаж места берётся по участкам, а не по источнику межэтажного кабеля', () => {
  const geometry={segments:[{id:'a',schemeId:'2',toSchemeId:'2'},{id:'b',schemeId:'2',toSchemeId:'2'},{id:'cross',schemeId:'1',toSchemeId:'2'}]};
  const issue={target:{schemeId:'1'},evidence:{segments:['a','b']}};
  assert.equal(typeof routingPresentation.routingIssueEvidenceScheme,'function');
  assert.equal(routingPresentation.routingIssueEvidenceScheme(issue,geometry),'2');
  assert.equal(routingPresentation.routingIssueEvidenceScheme({evidence:{segments:['a','cross']}},geometry),null);
  assert.equal(routingPresentation.routingIssueEvidenceScheme({evidence:{segments:['a','missing']}},geometry),null);
});

test('визуальная группировка не теряет места и показывает высшую серьёзность', () => {
  const markers=[{point:{x:10,y:10},severity:'incomplete',count:3},{point:{x:12,y:12},severity:'error',count:2},{point:{x:100,y:100},severity:'warning',count:1}];
  assert.equal(typeof routingPresentation.routingClusterIssueMarkers,'function');
  const grouped=routingPresentation.routingClusterIssueMarkers(markers,p=>p,24);
  assert.equal(grouped.length,2);
  assert.equal(grouped[0].places,2);
  assert.equal(grouped[0].records,5);
  assert.equal(grouped[0].severity,'error');
  assert.equal(grouped[1].places,1);
});

test('место без участков показывается только при явном этаже', () => {
  const geometry={floors:[{schemeId:'1',originMm:{x:0,y:0}}],segments:[]};
  const issue={code:'distanceCrossing',key:'a',severity:'incomplete',evidence:{pointMm:{x:10,y:20,z:2700},schemeId:'1'}};
  assert.equal(routingPresentation.routingIssuePlanMarkers([issue],geometry,'1').length,1);
  delete issue.evidence.schemeId;
  assert.equal(routingPresentation.routingIssuePlanMarkers([issue],geometry,'1').length,0);
});

test('неоднозначный этаж по участкам не склеивается только по этажу источника кабеля', () => {
  const one=distance('2',{x:0,y:0,z:1000}), two=distance('3',{x:0,y:0,z:1000});
  one.placeScope='segments:a:b'; two.placeScope='segments:c:d';
  assert.equal(routingIssueGroups([one,two]).length,2);
});

test("В подсказке группы ромбов первым идёт замечание высшей важности", () => {
  const group = routingPresentation.routingClusterIssueMarkers(["incomplete","error","warning"].map((severity,i) =>
    ({point:{x:i,y:0},severity,count:1,issues:[{severity,code:String(i)}]})),p=>p)[0];
  assert.equal(group.sample.code, "1");
  assert.equal(group.records, 3);
});
