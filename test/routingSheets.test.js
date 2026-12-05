import test from "node:test";
import assert from "node:assert/strict";
import * as presentation from "../src/routing/presentation.js";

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
