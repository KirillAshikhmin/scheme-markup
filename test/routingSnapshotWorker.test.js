import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, createProject, createRoutingLine } from "../src/model.js";
import { createRoutingCheckSession } from "../src/projectChecks.js";
import { routingSnapshotWorkerMain } from "../src/routing/snapshotWorker.js";

// Тот же простой объект, на котором проверяются отчёты трасс: две схемы и по
// одной линии с источником и нагрузкой.
function projectFixture() {
  let project = addScheme(createProject(), { name: "Низ", width: 1000, height: 1000 }).project;
  project = addScheme(project, { name: "Верх", width: 1000, height: 1000 }).project;
  for (const schemeId of ["1", "2"]) {
    project = createRoutingLine(project, {
      label: "Линия " + schemeId,
      system: "power",
      source: { label: "Щит", schemeId, position: { xMm: 0, yMm: 0, zRef: "absolute", offsetMm: 1000 } },
      recipients: [{ label: "Нагрузка", schemeId, position: { xMm: 3000, yMm: 4000, zRef: "absolute", offsetMm: 1000 } }],
    }).project;
  }
  return project;
}

test("поток отчётов отвечает отчётами и тем же номером запроса", () => {
  const scope = {};
  routingSnapshotWorkerMain(scope);
  const replies = [];
  scope.postMessage = message => replies.push(message);
  scope.onmessage({ data: { token: 42, kind: "reports", project: projectFixture() } });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].token, 42);
  assert.equal(replies[0].error, undefined);
  assert.ok(Array.isArray(replies[0].reports));
  assert.ok(replies[0].reports.length > 0, "проверка должна вернуть отчёты по кабелям");
  // Актуальность отчётов считается там же: на главной нити этот пересчёт
  // занимает секунды и снова замораживает окно ожидания.
  assert.deepEqual(Object.keys(replies[0].states).sort(), ["electrical", "geometry", "topology"]);
  assert.ok(["idle", "current", "stale"].includes(replies[0].states.geometry));
});

test("поток отчётов молчит на запрос без проекта или с чужим номером", () => {
  const scope = {};
  routingSnapshotWorkerMain(scope);
  const replies = [];
  scope.postMessage = message => replies.push(message);
  scope.onmessage({ data: { project: projectFixture() } });
  scope.onmessage({ data: { token: "1", project: projectFixture() } });
  assert.deepEqual(replies, []);
});

test("сессия принимает готовые отчёты из потока", () => {
  const project = projectFixture();
  const session = createRoutingCheckSession();
  const rows = [{ kind: "geometry", cableId: "1" }];
  session.adopt(project, rows);
  assert.deepEqual(session.reports(project), rows);
  assert.deepEqual(session.reports({ ...project, id: "another" }), []);
});

test("подготовка ссылки в потоке отдаёт только публичную версию и соблюдает флаг кабелей", async () => {
  const {viewLinkRead} = await import("../src/viewLink.js");
  const project = projectFixture();
  const replies = [];
  const scope = {postMessage: message => replies.push(message)};
  routingSnapshotWorkerMain(scope, bytes => bytes);
  for (const includeRouting of [false,true]) {
    const token = replies.length;
    await scope.onmessage({data: {kind:"link",token,project,options:{includeRouting}}});
    const result = replies[token];
    assert.equal(result.kind,"link");
    assert.equal(result.token,token);
    assert.deepEqual(Object.keys(result).sort(),["kind","packed","token"]);
    const {project:restored} = await viewLinkRead(result.packed.text,{decompress:bytes=>bytes});
    assert.equal(restored.routingCables?.length,includeRouting ? project.routingCables.length : undefined);
    assert.equal(restored.routingReports?.some(row => !!row.inputSnapshot) || false,false);
  }
});
