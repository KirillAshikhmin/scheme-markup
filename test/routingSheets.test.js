import test from "node:test";
import assert from "node:assert/strict";
import * as presentation from "../src/routing/presentation.js";
import { strings } from "../src/strings.js";

test("монтажные листы используют те же XYZ, показывают неполноту и повторяют шапку таблицы", () => {
  const routePoints = [{x:10,y:20,z:300},{x:4010,y:3020,z:300}];
  const cable = {id:"7",label:"К-Восток",status:"reserve",schemeIds:["1"],fromLabel:"Щит",toLabel:"Коробка",from:{nodeId:"101",portId:"201"},to:{nodeId:"102",portId:"202"},roles:[{lineId:"12",coreMap:[{function:"phase",from:{nodeId:"101",portId:"201",signal:"phase"},to:{nodeId:"102",portId:"202",signal:"splice1"}}]}],path:{lengthMm:5000,spans:[{schemeId:"1",toSchemeId:"1",points:routePoints}]}};
  const view = {status:"draft",checks:{geometry:{state:"idle"},topology:{state:"idle"}},cables:[cable],nodes:[
    {id:"101",label:"Щит",ports:[{id:"201",label:"Ввод",signals:[{signal:"phase",terminal:"L-01"}]}]},
    {id:"102",label:"Коробка",ports:[{id:"202",label:"Коробка",signals:[{signal:"splice1",purpose:"phase"}]}]},
  ],lines:[{id:"12",label:"Освещение",system:"power",topology:"star",source:{nodeId:"101"},members:[]}],
    geometry:{floors:[{schemeId:"1",originMm:{x:5,y:10},datum:{baseMm:0}}],obstacles:[],nodes:[]},problems:[{code:"datum",severity:"incomplete",message:"Не введена высота"}]};
  const schedule = Array.from({length:75},(_,i)=>({label:`Линия ${i+1}`,system:"Силовая",from:"Щит",to:"Коробка",status:"Резерв",length:"5 м"}));
  const pages = presentation.buildRoutingSheets?.(view,schedule,{schemes:[{id:"1",title:"Первый этаж"}],madeAt:"2026-12-03",revision:"R3"});
  assert.ok(pages?.length, "комплект формируется даже у черновика");
  const plan = pages.find(p=>p.kind==="plan");
  assert.deepEqual(plan.routePoints,[routePoints]);
  assert.equal(plan.floor.baseMm,0);
  assert.equal(plan.state,"draft");
  assert.equal(plan.revision,"R3");
  const connection = pages.find(p=>p.kind==="connections").rows[0];
  assert.equal(connection[0].split("\n")[0],"Освещение");
  assert.match(connection[4],/Постоянная фаза L.*L-01.*Соединение 1/);
  assert.doesNotMatch(connection[4],/splice1|101|202/);
  assert.ok(pages.find(p=>p.kind==="problems").rows.some(row=>row.includes("Не введена высота")));
  assert.ok(pages.findIndex(p=>p.kind==="plan") < pages.findIndex(p=>p.kind==="problems"), "план идёт до ведомости замечаний");
  const tables = pages.filter(p=>p.kind==="schedule");
  assert.ok(tables.length>1);
  assert.ok(tables.every(page=>page.headers.includes("Обозначение")));
  assert.deepEqual(tables.flatMap(page=>page.rows.map(row=>row[0])),schedule.map(row=>row.label));
});

test("схема подключений связывает щит и две нагрузки через один узел коробки", () => {
  const nodes = [
    {id:"10",label:"Щит",kind:"port"},{id:"20",label:"Коробка",kind:"junction"},
    {id:"30",label:"Нагрузка А",kind:"port"},{id:"40",label:"Нагрузка Б",kind:"port"},
  ];
  const cables = [["A","10","20"],["B","20","30"],["C","20","40"]].map(([label,from,to])=>({
    label,from:{nodeId:from},to:{nodeId:to},roles:[{lineId:"50",coreMap:[]}],status:"connected",
    path:{spans:[],lengthMm:null},schemeIds:["1"],
  }));
  const view = {status:"checked",cables,nodes,geometry:{floors:[],nodes:[]},lines:[{
    id:"50",label:"Свет",system:"power",topology:"tree",source:{nodeId:"10"},members:[{nodeId:"30"},{nodeId:"40"}],
  }]};
  const diagram = presentation.buildRoutingSheets(view).find(s=>s.kind==="diagram");
  assert.ok(diagram,"схема вынесена на графический лист");
  assert.deepEqual(diagram.nodes.map(n=>[n.label,n.depth]),[["Щит",0],["Коробка",1],["Нагрузка А",2],["Нагрузка Б",2]]);
  assert.deepEqual(diagram.edges.map(e=>[e.from,e.to,e.label]),[["10","20","A"],["20","30","B"],["20","40","C"]]);
});

test('план по выбранным системам сужает только листы, журнал остаётся полным', () => {
  const make = (id, label, system) => ({ id, label, status: 'connected', systems: [system], schemeIds: ['1'],
    roles: [{ lineId: id, coreMap: [] }], fromLabel: 'Щит', toLabel: 'Коробка',
    path: { lengthMm: 1000, spans: [{ schemeId: '1', toSchemeId: '1', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] }] } });
  const view = { status: 'draft', checks: { geometry: { state: 'idle' }, topology: { state: 'idle' } },
    cables: [make('1', 'Сила', 'power'), make('2', 'Шина', 'dali')], nodes: [],
    lines: [{ id: '1', label: 'Сила', system: 'power', source: { nodeId: '0' }, members: [] }, { id: '2', label: 'Шина', system: 'dali', source: { nodeId: '0' }, members: [] }],
    geometry: { floors: [{ schemeId: '1', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }], nodes: [] }, problems: [] };
  const pages = presentation.buildRoutingSheets(view, null, { systems: ['dali'] });
  const plan = pages.find(page => page.kind === 'plan');
  assert.deepEqual(plan.routes.map(route => route.label), ['Шина'], 'на плане только выбранная система');
  const journal = pages.filter(page => page.kind === 'schedule').flatMap(page => page.rows.map(row => row[0]));
  assert.deepEqual(journal, ['Сила', 'Шина'], 'кабельный журнал не сужен фильтром систем');
});

test('раскладка добавляет разрез полосы и укрупнённый лист выхода из щита', () => {
  const cable = (id, label, diameter) => ({ id, label, status: 'connected', systems: ['power'], schemeIds: ['1'],
    roles: [{ lineId: '1', coreMap: [] }], fromLabel: 'Щит', toLabel: 'Нагрузка',
    walk: [{ segmentId: '1' }], from: { nodeId: '10' }, to: { nodeId: '20' },
    layout: { diameterMm: diameter },
    path: { lengthMm: 1000, spans: [{ schemeId: '1', toSchemeId: '1', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] }] } });
  const cables = Array.from({ length: 8 }, (_, i) => cable(String(i + 1), 'К-' + (i + 1), 6 + i));
  const view = { status: 'draft', checks: { geometry: { state: 'idle' }, topology: { state: 'idle' }, electrical: { state: 'idle' } },
    cables, nodes: [{ id: '10', label: 'Щит', kind: 'junction', schemeId: '1', hostLabel: 'Щ1', position: { xMm: 0, yMm: 0, zRef: 'floor', offsetMm: 1000 } }],
    lines: [{ id: '1', label: 'Сила', system: 'power', source: { nodeId: '10' }, members: [] }],
    geometry: { floors: [{ schemeId: '1', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }],
      nodes: [{ id: '10', xyzMm: { x: 0, y: 0, z: 1000 }, schemeId: '1' }],
      segments: [{ id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: '10', toNodeId: '20',
        points: [{ x: 0, y: 0, z: 1000 }, { x: 500, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }, { x: 1500, y: 0, z: 1000 }],
        layout: { widthMm: 100, gapMm: 5, side: 'left', rows: [cables.map(row => row.id)] } }] },
    problems: [] };
  const pages = presentation.buildRoutingSheets(view, null, { schemes: [{ id: '1', name: 'Этаж' }] });
  const section = pages.find(page => page.kind === 'layoutSection');
  assert.ok(section, 'разрез полосы есть в комплекте');
  assert.equal(section.section.rows[0].length, 8, 'все кабели на разрезе');
  assert.ok(section.section.usedWidth > 50, 'ширина полосы посчитана');
  const detail = pages.find(page => page.kind === 'plan' && page.viewBox);
  assert.ok(detail, 'укрупнённый лист выхода из щита есть');
  assert.ok(detail.viewBox.minX <= 0 && detail.viewBox.maxX >= 1000, 'окно накрывает пучок');
});

test('плотный поворот и загруженный проход получают укрупнённые листы', () => {
  const cable = (id, walk) => ({ id, label: 'К-' + id, status: 'connected', systems: ['power'], schemeIds: ['1'],
    roles: [{ lineId: '1', coreMap: [] }], fromLabel: 'Щит', toLabel: 'Нагрузка', walk,
    from: { nodeId: '10' }, to: { nodeId: '20' },
    path: { lengthMm: 2000, spans: [{ schemeId: '1', toSchemeId: '1', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 1000, z: 0 }] }] } });
  const six = Array.from({ length: 6 }, (_, i) => cable(String(i + 1), [{ segmentId: '1' }, { segmentId: '2' }]));
  const turnView = { status: 'draft', checks: { geometry: { state: 'idle' }, topology: { state: 'idle' } },
    cables: six, nodes: [{ id: '30', label: 'Поворот', kind: 'waypoint', schemeId: '1', position: { xMm: 1000, yMm: 0, zRef: 'floor', offsetMm: 1000 } }],
    lines: [{ id: '1', label: 'Сила', system: 'power', source: { nodeId: '10' }, members: [] }],
    geometry: { floors: [{ schemeId: '1', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }], nodes: [],
      segments: [
        { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: '10', toNodeId: '30', points: [{ x: 0, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }] },
        { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: '30', toNodeId: '20', points: [{ x: 1000, y: 0, z: 1000 }, { x: 1000, y: 1000, z: 1000 }] },
      ] },
    problems: [] };
  const turnPages = presentation.buildRoutingSheets(turnView, null, { schemes: [{ id: '1', name: 'Этаж' }] });
  const turn = turnPages.find(page => page.kind === 'plan' && page.title === strings.routingOutput.turnDetail);
  assert.ok(turn, 'поворот пучка вынесен отдельным листом');
  assert.ok(turn.viewBox.minX < 0 && turn.viewBox.maxX > 2200, 'окно накрывает подходящий и уходящий участки');
  assert.match(turn.subtitle, /Кабелей: 6/);
  // Четыре кабеля через проход — порог листа прохода; три — уже нет.
  const passage = { id: 'p1', mark: 'ПР-1', label: 'Проход 1', schemeId: '1', toSchemeId: '1',
    entry: { x: 500, y: 500, z: 300 }, exit: { x: 560, y: 500, z: 300 }, wallId: 'w1', widthMm: 60, heightMm: 40,
    confirmed: false, state: 'projected' };
  const passageView = (count) => ({ ...turnView,
    cables: Array.from({ length: count }, (_, i) => cable(String(i + 1), [{ segmentId: '3' }])),
    passages: [passage],
    geometry: { ...turnView.geometry, segments: [{ id: '3', schemeId: '1', toSchemeId: '1', fromNodeId: '10', toNodeId: '20', passageId: 'p1',
      points: [{ x: 0, y: 500, z: 1000 }, { x: 1000, y: 500, z: 1000 }] }] } });
  const four = presentation.buildRoutingSheets(passageView(4), null, { schemes: [{ id: '1', name: 'Этаж' }] });
  const sheet = four.find(page => page.kind === 'plan' && page.title === strings.routingOutput.passageDetail);
  assert.ok(sheet, 'загруженный проход вынесен отдельным листом');
  assert.ok(sheet.viewBox.minX <= 500 && sheet.viewBox.maxX >= 560, 'окно накрывает вход и выход прохода');
  assert.match(sheet.subtitle, /П1/);
  const three = presentation.buildRoutingSheets(passageView(3), null, { schemes: [{ id: '1', name: 'Этаж' }] });
  assert.ok(!three.some(page => page.kind === 'plan' && page.title === strings.routingOutput.passageDetail), 'три кабеля — ещё не плотный проход');
});

test('разрез полосы рисуется в PDF без падения и с марками кабелей', async () => {
  const { exportRoutingPdf } = await import('../src/exporter.js');
  const cable = (id, label, diameter) => ({ id, label, status: 'connected', systems: ['power'], schemeIds: ['1'],
    roles: [{ lineId: '1', coreMap: [] }], fromLabel: 'Щит', toLabel: 'Нагрузка',
    walk: [{ segmentId: '1' }], from: { nodeId: '10' }, to: { nodeId: '20' },
    layout: { diameterMm: diameter },
    path: { lengthMm: 1000, spans: [{ schemeId: '1', toSchemeId: '1', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] }] } });
  const cables = Array.from({ length: 3 }, (_, i) => cable(String(i + 1), 'Кабель ' + (i + 1), 10));
  const view = { status: 'draft', checks: { geometry: { state: 'idle' }, topology: { state: 'idle' }, electrical: { state: 'idle' } },
    cables, nodes: [], lines: [],
    geometry: { floors: [{ schemeId: '1', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }], nodes: [],
      segments: [{ id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: '10', toNodeId: '20',
        points: [{ x: 0, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }],
        layout: { widthMm: 40, gapMm: 5, side: 'left', rows: [cables.map(row => row.id)] } }] },
    problems: [] };
  const sheets = presentation.buildRoutingSheets(view, null, { schemes: [{ id: '1', name: 'Этаж' }] });
  assert.ok(sheets.some(sheet => sheet.kind === 'layoutSection'));
  const painted = [];
  const oldDocument = globalThis.document;
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    const canvas = { width: 0, height: 0 };
    const context = { fillRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
      setLineDash() {}, strokeStyle: null, fillStyle: null, lineWidth: 1, font: '', textBaseline: '',
      measureText: value => ({ width: String(value).length * 9 }),
      fillText: value => { painted.push(String(value)); },
      getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) };
    canvas.getContext = () => context;
    return canvas;
  } };
  try {
    const pdf = await exportRoutingPdf(view, sheets, { images: new Map() });
    assert.equal(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 8)), '%PDF-1.4');
    assert.ok(painted.includes('Доступная ширина полосы: 40 мм'), 'ширина полосы на разрезе: ' + painted.join('|'));
    assert.ok(painted.some(value => value.includes('Кабель 2')), 'марки кабелей подписаны');
  } finally {
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  }
});
