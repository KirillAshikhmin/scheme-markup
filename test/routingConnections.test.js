import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";

const connections = await import("../src/routing/connections.js").catch(error => {
  if (error.code === "ERR_MODULE_NOT_FOUND" && error.url.endsWith("/routing/connections.js")) return {};
  throw error;
});

export function connectionFixture() {
  const { project, scheme } = model.addScheme(model.createProject({ name: "Монтаж" }), { name: "Этаж", width: 1000, height: 500 });
  const marks = [];
  let current = project;
  for (const [index, code] of ["Щ", "ВВ", "П", "П", "Т", "ПУ", "ЩС"].entries()) {
    const type = current.markTypes.find(item => item.code === code);
    const made = model.addMark(current, { schemeId: scheme.id, typeId: type.id, points: [{ x: (index + 1) * 0.1, y: 0.4 }] });
    marks.push(made.mark);
    current = made.project;
  }
  const [source, first, second, third, load, module, box] = marks;
  const endpoint = mark => ({ markId: mark.id, schemeId: scheme.id, position: { xMm: Number(mark.id) * 1000, yMm: 400, zRef: "floor", offsetMm: 900 } });
  const input = {
    label: "Свет", template: "twoWay", junction: "boxes", source: endpoint(source), load: endpoint(load),
    switches: [{ ...endpoint(first), channel: 2 }, { ...endpoint(second), channel: 1 }],
  };
  return { project: current, input, source, first, second, third, load, module, box, endpoint };
}

test("В проходной цепи нагрузка получает питание только в двух согласованных положениях", () => {
  assert.equal(typeof connections.buildClassicCircuit, "function", "нужна модель функций и связности контактов");
  const { input } = connectionFixture();
  const circuit = connections.buildClassicCircuit(input);
  assert.deepEqual(circuit.problems, []);
  const states = [[false,false], [false,true], [true,false], [true,true]];
  assert.deepEqual(states.map(state => connections.classicCircuitEnergized(circuit, state)), [true,false,false,true]);
});

test("Во всех восьми положениях перекрёстной цепи переключение любой клавиши меняет нагрузку", () => {
  assert.equal(typeof connections.buildClassicCircuit, "function", "нужна модель переключения перекрёстных контактов");
  const { input, third, endpoint } = connectionFixture();
  const circuit = connections.buildClassicCircuit({ ...input, template: "cross", switches: [...input.switches, { ...endpoint(third), channel: 1 }] });
  assert.deepEqual(circuit.problems, []);
  for (let mask = 0; mask < 8; mask++) {
    const state = [0, 1, 2].map(bit => !!(mask & (1 << bit)));
    const before = connections.classicCircuitEnergized(circuit, state);
    for (let bit = 0; bit < 3; bit++) assert.equal(connections.classicCircuitEnergized(circuit, state.map((value, i) => i === bit ? !value : value)), !before);
  }
});

test("Выбор коробки или щита и назначение второй клавиши сохраняются в физических кабелях", () => {
  assert.equal(typeof connections.createClassicCircuit, "function", "нужна монтажная команда сохранения контактной цепи");
  const { project, input, endpoint, box, first } = connectionFixture();
  const direct = connections.createClassicCircuit(project, input);
  const junction = connections.createClassicCircuit(project, { ...input, junction: "box", junctionPoint: endpoint(box) });
  const panel = connections.createClassicCircuit(project, { ...input, junction: "panel" });
  for (const result of [direct, junction, panel]) assert.deepEqual(result.problems, []);
  assert.equal(direct.project.routingNodes.some(node => node.kind === "junction"), false);
  assert.equal(junction.project.routingNodes.find(node => node.kind === "junction").host.markId, box.id);
  assert.equal(panel.project.routingNodes.find(node => node.kind === "junction").host.markId, input.source.markId);
  assert.equal(junction.project.routingNodes.find(node => node.host.markId === first.id).ports[0].channel, 2);
  assert.equal(junction.project.routingCables.length, 4);
  assert.ok(junction.project.routingCables.every(cable => cable.roles[0].coreMap.length > 0));
  assert.deepEqual(junction.project.marks, project.marks);
});

test("Силовая линия, резерв RTU и DALI через явный входной модуль сосуществуют независимо", () => {
  assert.equal(typeof connections.createDeviceConnection, "function", "нужна монтажная команда независимого подключения");
  const { project, first, module, endpoint, input } = connectionFixture();
  const device = { ...endpoint(first), channel: 2 };
  const base = { label: "Линия", source: input.source, device };
  const power = connections.createDeviceConnection(project, { ...base, system: "power" });
  const reserve = connections.createDeviceConnection(power.project, { ...base, system: "modbusRtu", status: "reserve" });
  const refused = connections.createDeviceConnection(reserve.project, { ...base, system: "dali" });
  assert.equal(refused.project, reserve.project);
  assert.equal(refused.problems[0].code, "inputModule");
  const accepted = connections.createDeviceConnection(reserve.project, { ...base, system: "dali", inputModule: { ...endpoint(module), portLabel: "Вход 3" } });
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(connections.routingMarkConnections(accepted.project, first.id).filter(row => row.cableId).map(row => [row.system, row.status]), [["power","connected"],["modbusRtu","reserve"],["dali","connected"]]);
  const reserveLine = accepted.project.routingLines.find(line => line.system === "modbusRtu");
  assert.deepEqual(reserveLine.members, []);
  const bus = accepted.project.routingLines.find(line => line.system === "dali");
  assert.equal(accepted.project.routingNodes.find(node => node.id === bus.members[0].nodeId).host.markId, module.id);
  assert.deepEqual(accepted.project.marks, project.marks);
});

test("Сохранённая классическая цепь выявляет перепутанную фазу и нейтраль после правки жил", () => {
  assert.equal(typeof connections.classicCircuitProblems, "function", "нужна проверка реальных назначений жил после правки");
  const { project, input, first, endpoint, box } = connectionFixture();
  const made = connections.createClassicCircuit(project, { ...input, template: "ordinary", junction: "box", junctionPoint: endpoint(box), switches: [{ ...endpoint(first), channel: 2 }] }, { switches: [{ terminals: { common: "A" } }] });
  assert.deepEqual(made.problems, []);
  const circuit = connections.buildClassicCircuit({ ...input, template: "ordinary", switches: [{ ...endpoint(first), channel: 2 }] });
  assert.deepEqual([false, true].map(state => connections.classicCircuitEnergized(circuit, [state])), [false, true]);
  assert.deepEqual(connections.classicCircuitProblems(made.project, made.line.id), []);
  const mechanism = made.project.routingNodes.find(node => node.host.markId === first.id).ports[0];
  assert.deepEqual(mechanism.signals, [{ signal: "common", terminal: "A" }, { signal: "switched" }]);
  const cable = made.cables.find(cable => cable.from.portId === made.line.source.portId);
  const map = cable.roles[0].coreMap.map(core => core.function === "phase" ? { ...core, from: { ...core.from, signal: "neutral" } } : core);
  const updated = model.applyRoutingPatch(made.project, { put: { routingCables: [{ ...cable, roles: [{ ...cable.roles[0], coreMap: map }] }] } });
  assert.deepEqual(updated.problems, []);
  assert.equal(connections.classicCircuitProblems(updated.project, made.line.id)[0].code, "classicContacts");
});

test("Физический резерв переводится в работу и обратно без замены кабеля или геометрии", () => {
  const { project, source, first, second, endpoint } = connectionFixture();
  const input = { label: "Подвод", system: "power", status: "reserve", source: endpoint(source), device: { ...endpoint(first), channel: 2 } };
  const made = connections.createDeviceConnection(project, input);
  const other = connections.createDeviceConnection(made.project, { ...input, label: "Параллельный", status: "connected", device: endpoint(second) });
  const reserved = other.project;
  const route = reserved.routingSegments[0];
  const fixed = model.applyRoutingPatch(reserved, { put: { routingSegments: [{ ...route, locked: true }] } }).project;
  const row = connections.routingMarkConnections(fixed, first.id)[0];
  const target = { cableId: row.cableId, nodeId: row.node.id, lineId: row.lineId };
  const turnedOn = connections.updateRoutingConnection(fixed, first.id, target, { status: "connected" });
  assert.deepEqual(turnedOn.problems, []);
  assert.equal(turnedOn.project.routingCables[0].id, row.cableId);
  assert.equal(turnedOn.project.routingLines[0].members.length, 1);
  assert.equal(turnedOn.project.routingNodes.find(node => node.id === row.node.id).ports[0].channel, 2);
  assert.deepEqual(turnedOn.project.routingSegments, fixed.routingSegments);
  assert.deepEqual(turnedOn.project.routingCables[0].walk, fixed.routingCables[0].walk);
  assert.deepEqual(turnedOn.project.routingCables[1], fixed.routingCables[1]);
  assert.deepEqual(turnedOn.project.routingNodes.map(node => node.position), fixed.routingNodes.map(node => node.position));
  const turnedOff = connections.updateRoutingConnection(turnedOn.project, first.id, target, { status: "reserve" });
  assert.deepEqual(turnedOff.problems, []);
  assert.deepEqual(turnedOff.project.routingLines[0].members, []);
  assert.equal(turnedOff.project.routingCables[0].status, "reserve");
  assert.deepEqual(turnedOff.project.routingCables[0].walk, fixed.routingCables[0].walk);
});

test("Активация проложенного шинного резерва требует входа и сохраняет оригинальный кабель", () => {
  const { project, first, module, input, endpoint } = connectionFixture();
  const made = connections.createDeviceConnection(project, { label: "R", system: "dali", status: "reserve", source: input.source, device: { ...endpoint(first), channel: 2 } });
  const original = made.cables[0];
  const row = connections.routingMarkConnections(made.project, first.id)[0];
  const target = { cableId: row.cableId, nodeId: row.node.id, lineId: row.lineId };
  const rejected = connections.updateRoutingConnection(made.project, first.id, target, { status: "connected" });
  assert.equal(rejected.project, made.project);
  assert.equal(rejected.problems[0].code, "inputModule");
  const inputModule = { ...endpoint(module), portLabel: "DI" };
  const pending = connections.updateRoutingConnection(made.project, first.id, target, { status: "connected" }, { inputModule });
  assert.equal(pending.project, made.project);
  assert.equal(pending.problems[0].code, "connectionExtension");
  const activated = connections.updateRoutingConnection(made.project, first.id, target, { status: "connected" }, { inputModule: { ...inputModule, acceptExtension: true } });
  assert.deepEqual(activated.problems, []);
  const cable = activated.project.routingCables.find(cable => cable.id === original.id);
  assert.deepEqual(cable.walk, original.walk);
  assert.equal(cable.to.nodeId, original.to.nodeId);
  assert.equal(cable.status, "connected");
  const bus = activated.project.routingLines.find(line => line.system === "dali");
  assert.ok(bus.members.some(member => activated.project.routingNodes.find(node => node.id === member.nodeId).host.markId === module.id));
  assert.equal(activated.project.routingLines.find(line => line.system === "signal").members.length, 1);
  const reserved = connections.updateRoutingConnection(activated.project, first.id, target, { status: "reserve" });
  assert.deepEqual(reserved.problems, []);
  assert.ok(reserved.project.routingCables.every(cable => cable.status === "reserve"));
  assert.ok(reserved.project.routingLines.every(line => !line.members.length));
  assert.deepEqual(reserved.project.routingSegments, activated.project.routingSegments);
});
