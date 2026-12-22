import test from "node:test";
import assert from "node:assert/strict";
import { drawRoutingPlan, hitRoutingPlan, routingPlanItems, routingPlanLegend } from "../src/routing/render.js";

const view = { zoom: 1, offsetX: 0, offsetY: 0 };

function fixture() {
  const box = (id, xMm) => ({
    id, kind: "junction", schemeId: "s", position: { xMm, yMm: 200 }, ports: [{ id: "p" }],
    data: { terminalAssembly: { ceilingMount: { boxOuterMm: [200, 150, 80] } } },
  });
  const nodes = [box("a", 100), box("b", 600)];
  delete nodes[1].data;
  const originMm = { x: 4000, y: -3000 };
  const points = [4100, 4600].map(x => ({ x, y: -2900, z: 2500 }));
  const piece = { schemeId: "s", toSchemeId: "s", segmentIds: ["span"], points };
  const paths = new Map([["c", { laid: true, lengthMm: 500, pieces: [piece] }]]);
  const cable = { id: "c", from: { nodeId: "a", portId: "p" }, to: { nodeId: "b", portId: "p" },
    systems: ["dali"], walk: [{ segmentId: "span", reverse: true }] };
  const geometry = { floors: [{ schemeId: "s", originMm }], nodes, obstacles: [],
    segments: [{ id: "span", fromNodeId: "b", toNodeId: "a", points: points.map(p => ({ ...p, y: -2800 })).reverse() }] };
  const plan = (list = [cable], layout = paths) => routingPlanItems(geometry, list, "s", null, [], null, layout, { nodes });
  return { plan, paths, piece, nodes, cable, geometry };
}

test("раскладка привязывает оба конца обратного хода к узлам в координатах этажа, не удлиняя путь", () => {
  const { plan, paths, geometry } = fixture();
  const before = structuredClone({ paths, geometry });
  const items = plan();
  const { guides, pieces } = items.cablePaths[0];
  assert.deepEqual(items.boxes, [{ id: "a", x: 100, y: 200, width: 200, height: 150 }]);
  assert.deepEqual(guides.map(g => g.nodeId), ["a", "b"]);
  for (const [i, guide] of guides.entries()) {
    assert.deepEqual(guide.points[0], pieces[0].points[i]);
    assert.deepEqual(guide.points.at(-1), { x: 100 + i * 500, y: 200 });
    const hit = hitRoutingPlan(items, guide.points[4], view);
    assert.ok(hit.guide);
    assert.equal(hit.id, "span");
    assert.deepEqual(hit.cableIds, ["c"]);
  }
  assert.equal(pieces[0].points.length, 2);
  assert.ok(routingPlanLegend(items).some(row => row.kind === "guide"));
  const calls = [];
  const ctx = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
  drawRoutingPlan(ctx, items, view);
  assert.ok(calls.some(([name]) => name === "strokeRect"));
  assert.equal(calls.filter(([name]) => name === "arc").length, 2);
  calls.length = 0;
  drawRoutingPlan(ctx, items, { ...view, zoom: .05 });
  assert.ok(!calls.some(([name]) => name === "arc" || name === "strokeRect"));
  assert.deepEqual({ paths, geometry }, before);
});

test("привязка не перехватывает выбор кабеля, проходящего через неё", () => {
  const { plan } = fixture();
  const items = plan();
  const point = items.cablePaths[0].guides[0].points[4];
  items.cablePaths.push({ cableId: "other", pieces: [{ segmentIds: ["cross"], origin: { x: 0, y: 0 },
    points: [{ x: 0, y: point.y, z: 0 }, { x: 400, y: point.y, z: 0 }] }] });
  const hit = hitRoutingPlan(items, point, view);
  assert.deepEqual(hit.cableIds, ["other"]);
  assert.equal(hit.id, "cross");
  assert.ok(!hit.guide);
});

test("план не достраивает привязки без порта, при разрыве хода или переходе на другой этаж", () => {
  const { plan, nodes, cable, piece, paths } = fixture();
  assert.deepEqual(plan([]).cablePaths, []);
  assert.deepEqual(plan([cable], null).boxes, []);
  assert.deepEqual(plan([cable], null).cablePaths, []);
  const ids = () => plan().cablePaths[0].guides.map(g => g.nodeId);
  nodes[1].schemeId = "other";
  piece.toSchemeId = "other";
  assert.deepEqual(ids(), ["a"]);
  cable.from.portId = "missing";
  assert.deepEqual(ids(), []);
  cable.from.portId = "p";
  cable.walk[0].reverse = false;
  assert.deepEqual(ids(), []);
  cable.walk[0].reverse = true;
  paths.get("c").pieces.unshift({ ...piece, schemeId: "other", segmentIds: ["previous"] });
  assert.deepEqual(ids(), []);
});
