import test from "node:test";
import assert from "node:assert/strict";
import { serialize } from "node:v8";
import { addScheme, createProject, createRoutingLine, routingInputStamp } from "../src/model.js";
import { routingWorkspaceChecks, createRoutingCheckSession, routingReportStates } from "../src/projectChecks.js";
import { routingCheckInput, routingIssueState } from "../src/routing/checks.js";
import { buildElectricalReport } from "../src/routing/calculations.js";
import { routingSnapshotWorkerMain } from "../src/routing/snapshotWorker.js";
import { routingCheckWorkerMain } from "../src/routing/checkWorker.js";
import { routingLinkTask, routingCheckRequest, routingCheckCancel, routingReportsRequest, routingSnapshotRequest, routingSnapshotCancel, routingSnapshotCached } from "../src/routingCheckClient.js";
import { routingRunChecks } from "../src/panels/routingJobs.js";
import { strings } from "../src/strings.js";
import { exportRoutingDialog } from "../src/panels/export.js";

function fixture(floors = ["1"]) {
  let project = createProject();
  for (const name of new Set(floors)) project = addScheme(project, { name, width: 1000, height: 1000 }).project;
  for (const [i, schemeId] of floors.entries()) {
    const node = xMm => ({ schemeId, label: "Узел", position: { xMm, yMm: 500*i, zRef: "absolute", offsetMm: 1000 } });
    project = createRoutingLine(project, { label: "Линия " + i, system: "power", source: node(0), recipients: [node(3000)] }).project;
  }
  return project;
}

// Реальные обработчики потоков за управляемым транспортом. Даже после
// terminate можно доставить в клиент запоздавший ответ.
function transport(t) {
  const previous = globalThis.Worker;
  const jobs = [];
  globalThis.Worker = class {
    constructor(file) { this.file = file; jobs.push(this); }
    postMessage(data) { this.message = structuredClone(data); }
    terminate() { this.stopped = true; }
    reply() {
      const scope = { postMessage: data => this.onmessage({ data: structuredClone(data) }) };
      (this.file === "routing-check-worker.js" ? routingCheckWorkerMain : routingSnapshotWorkerMain)(scope);
      scope.onmessage({ data: this.message });
    }
  };
  t.after(() => {
    routingCheckCancel();
    routingSnapshotCancel();
    if (previous) globalThis.Worker = previous;
    else delete globalThis.Worker;
  });
  return jobs;
}

test("общие соседи передаются один раз, границы проверок и прежние отпечатки сохранены", () => {
  const project = fixture(["1","1","1","2"]);
  const reports = createRoutingCheckSession().run(project);
  const [first, second, third, upper] = reports.filter(r => r.kind === "geometry");
  const shared = first.inputSnapshot.separation.cables.find(c => c.id === "3");
  assert.equal(shared, second.inputSnapshot.separation.cables.find(c => c.id === "3"));
  assert.equal(shared, third.inputSnapshot.cables[0]);
  assert.ok(Object.isFrozen(shared.walk));
  assert.ok(!Object.isFrozen(project.routingCables[2].walk));
  assert.ok(reports.every(r => r.inputStamp.length < 100));
  const changed = structuredClone(project);
  changed.routingNodes[3].position.xMm++;
  assert.equal(routingIssueState(changed, first), "stale");
  assert.equal(routingIssueState(changed, upper), "current");
  const altered = structuredClone(first);
  altered.inputSnapshot.separation.nodes[0].position.xMm++;
  assert.equal(routingIssueState(project, altered), "stale");
  assert.equal(routingIssueState(project, JSON.parse(JSON.stringify(first))), "current");
  for (const report of reports.slice(0, 2)) {
    const inputSnapshot = routingCheckInput(project, report.kind, report.inputSnapshot.selection);
    const old = { ...report, inputSnapshot, inputStamp: routingInputStamp(inputSnapshot) };
    assert.equal(routingIssueState(project, old), "current");
    assert.equal(routingIssueState(changed, old), routingIssueState(changed, report));
  }
});

test("размер ответа не растёт на размер каждого длинного участка в каждом отчёте", () => {
  const project = fixture(Array(20).fill("1"));
  for (const segment of project.routingSegments) segment.note = "x".repeat(20000);
  const reports = createRoutingCheckSession().run(project);
  assert.equal(reports.length, 40);
  assert.ok(serialize(reports).length < 3 * serialize(project).length);
});

test("до и после проверки одной редакции выдача содержит именно запрошенные отчёты", t => {
  const jobs = transport(t), project = fixture(), snapshots = [];
  const save = result => snapshots.push(result.snapshot);
  const initial = { reports: [], print: false };
  routingSnapshotRequest(project, initial, save);
  jobs[0].reply();
  assert.equal(snapshots[0].view.checks.geometry.state, "idle");
  const reports = createRoutingCheckSession().run(project);
  const options = { ...initial, reports };
  routingSnapshotRequest(project, options, save);
  jobs[1].reply();
  assert.equal(snapshots[1].reports.length, 2);
  assert.equal(snapshots[1].view.checks.geometry.state, "current");
  assert.equal(routingSnapshotCached(project, "", initial), null);
  assert.equal(routingSnapshotCached(project, "", options), snapshots[1]);
  routingSnapshotRequest(project, { ...options, reports: reports.slice() }, save);
  assert.equal(jobs.length, 2);
  for (const change of [{ readonly:true }, { systems:["power"] }, { print:true }, { schemeIds:["1"] }, { createdAt:"2026-01-01" }]) {
    assert.equal(routingSnapshotCached(project, "", { ...options, ...change }), null);
  }
  routingSnapshotRequest(project, initial, save);
  jobs.at(-1).reply();
  assert.equal(snapshots.at(-1).view.checks.geometry.state, "idle");
});

test("проверка и выдача выполняются независимо, два подписчика получают ответ один раз", t => {
  const jobs = transport(t), project = fixture(), calls = [], output = [];
  const run = () => routingRunChecks(project, () => true, result => calls.push(result));
  run(); run();
  routingSnapshotRequest(project, {}, result => output.push(result));
  assert.equal(jobs.length, 2);
  assert.ok(!jobs[0].stopped);
  jobs[0].reply();
  jobs[0].reply();
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert.equal(calls[0].states.geometry, "current");
  assert.equal(routingWorkspaceChecks.reports(project), calls[0].reports);
  assert.deepEqual(output, [{ cancelled:true }]);
  assert.ok(jobs[1].stopped);
  jobs[1].reply();
  assert.equal(output.length, 1);
  assert.equal(routingSnapshotCached(project), null);
});

test("отказ запуска, ошибка транспорта, замена редакции, отмена и поздний ответ", t => {
  const jobs = transport(t), project = fixture(), calls = [], save = result => calls.push(result);
  routingCheckRequest(project, null, save);
  routingCheckRequest(project, null, save);
  jobs[0].onerror();
  jobs[0].reply();
  assert.deepEqual(calls, [{error:"worker"}, {error:"worker"}]);
  routingReportsRequest(project, save);
  routingReportsRequest({ ...project }, save);
  jobs[1].reply();
  assert.deepEqual(calls.at(-1), {cancelled:true});
  routingCheckCancel();
  jobs[2].reply();
  assert.equal(calls.length, 4);
  globalThis.Worker = class { postMessage() { throw Error("clone"); } terminate() {} };
  routingSnapshotRequest(project, {}, save);
  assert.deepEqual(calls.at(-1), {error:"worker"});
  globalThis.Worker = undefined;
  routingReportsRequest(project, save);
  assert.equal(calls.length, 6);
  assert.deepEqual(calls.at(-1), {error:"worker"});
});

test("предупреждения различают отсутствующий, действующий и устаревший электрический расчёт", () => {
  const project = fixture();
  const status = p => routingReportStates(p, []).electrical;
  assert.equal(status(project), "notRun");
  project.routingReports = [buildElectricalReport(project, { lineIds:["1"] })];
  const current = status(project);
  assert.ok(["partial", "draft", "actual"].includes(current), current);
  assert.ok(strings.routingOutput.states[current]);
  const changed = structuredClone(project);
  changed.routingNodes[0].position.xMm++;
  assert.equal(status(changed), "stale");
});

function dialogDocument() {
  const element = tag => ({
    tagName:tag.toUpperCase(), attrs:{}, events:{}, children:[], style:{}, classList:{add(){}},
    setAttribute(name, value) { this.attrs[name] = value; if (name === "checked") this.checked = true; },
    addEventListener(name, fn) { this.events[name] = fn; },
    removeEventListener(name) { delete this.events[name]; },
    append(...children) { this.children.push(...children); },
    prepend(...children) { this.children.unshift(...children); },
    replaceChildren(...children) { this.children = children; },
    remove() {}, focus() {},
    getContext:()=>({measureText:value=>({width:String(value).length*8})}),
    all() { return this.children.flatMap(n => [n, ...n.all()]); },
    querySelector(selector) { return this.all().find(n => selector.startsWith(".") ? n.className === selector.slice(1) : selector.includes(n.tagName.toLowerCase())); },
  });
  const doc = element("document");
  const host = element("div");
  doc.append(host);
  doc.getElementById = id => id === "dialog-host" ? host : null;
  doc.createElement = element;
  return doc;
}

test("снятие всех систем или этажа отменяет расчёт, поздний ответ не разблокирует PDF", t => {
  const jobs = transport(t), project = fixture(), previous = globalThis.document;
  const doc = globalThis.document = dialogDocument();
  t.after(() => { globalThis.document = previous; });
  exportRoutingDialog({ getState: () => ({project,layout:"desktop"}) });
  const nodes = doc.all();
  const attribute = name => nodes.find(node => name in node.attrs);
  const pdf = attribute("data-routing-export-pdf"), csv = attribute("data-routing-export-csv");
  const status = nodes.find(node => node.attrs.role === "status");
  const [floors, systems] = nodes.filter(node => node.tagName === "FIELDSET");
  const choices = systems.all().filter(node => node.tagName === "INPUT");
  const floor = floors.querySelector("input");
  assert.equal(jobs[0].message.options.systems, undefined);
  for (const choice of choices) choice.checked = false;
  systems.events.change();
  assert.equal(status.textContent, strings.routingOutput.selectSystem);
  jobs[0].reply();
  assert.ok(pdf.disabled && csv.disabled);
  choices[0].checked = true;
  systems.events.change();
  assert.deepEqual(jobs[1].message.options.systems, [choices[0].attrs["data-routing-system-choice"]]);
  floor.checked = false;
  floors.events.change();
  jobs[1].reply();
  assert.equal(status.textContent, strings.routingOutput.selectFloor);
  assert.ok(pdf.disabled && csv.disabled);
  floor.checked = true;
  floors.events.change();
  jobs[2].reply();
  assert.ok(!pdf.disabled && !csv.disabled);
  const scope=attribute("data-routing-pdf-kind");
  assert.equal(scope.value,"brief");
  scope.value="floorPlans";
  scope.events.change();
  assert.equal(attribute("data-routing-pdf-pages").textContent,"Страниц в PDF — 1");
  assert.equal(jobs.length,3,"выбор раздела не пересчитывает объект");
  attribute("data-routing-output-close").events.click();
});

test("отказ потока и локальной выдачи оставляет ошибку, повторный расчёт её снимает", async t => {
  const jobs = transport(t), project = fixture(), oldDocument = globalThis.document, oldWindow = globalThis.window;
  const doc = globalThis.document = dialogDocument();
  globalThis.window = { requestAnimationFrame: callback => queueMicrotask(callback) };
  t.after(() => { globalThis.document = oldDocument; globalThis.window = oldWindow; });
  exportRoutingDialog({ getState: () => ({project,layout:"desktop"}) });
  const nodes = doc.all();
  const status = nodes.find(node => node.attrs.role === "status");
  const pdf = nodes.find(node => "data-routing-export-pdf" in node.attrs);
  const walk = project.routingCables[0].walk;
  project.routingCables[0].walk = null;
  jobs[0].onerror();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(pdf.disabled);
  assert.match(status.textContent, /Комплект не сформирован/);
  project.routingCables[0].walk = walk;
  nodes.find(node => node.tagName === "FIELDSET").events.change();
  assert.match(status.textContent, /Комплект не сформирован/);
  jobs[1].reply();
  assert.ok(!pdf.disabled);
  assert.equal(status.textContent, "");
  nodes.find(node => "data-routing-output-close" in node.attrs).events.click();
});

test("запоздавшая проверка не заменяет отчёты другой редакции", t => {
  const jobs = transport(t), project = fixture();
  let current = project, called = false;
  routingRunChecks(project, () => current === project, () => { called=true; });
  current = structuredClone(project);
  jobs[0].reply();
  assert.equal(called, false);
  assert.equal(routingWorkspaceChecks.reports(current).length, 0);
});

test("повторная сборка ссылки и закрытие окна останавливают предыдущую упаковку", async t => {
  const jobs = transport(t), project = fixture(), task = routingLinkTask();
  const first = task.pack(project,{includeRouting:true});
  const second = task.pack(project,{includeRouting:false});
  assert.equal(await first,null);
  assert.equal(jobs[0].stopped,true);
  jobs[0].onmessage({data:{...jobs[0].message,packed:{text:"старая"}}});
  jobs[1].onmessage({data:{...jobs[1].message,packed:{text:"новая"}}});
  assert.equal((await second).text,"новая");
  const third = task.pack(project,{includeRouting:true});
  task.cancel();
  assert.equal(await third,null);
  assert.equal(jobs[2].stopped,true);
});
