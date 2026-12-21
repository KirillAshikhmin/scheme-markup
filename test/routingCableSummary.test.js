import test from "node:test";
import assert from "node:assert/strict";
import * as presentation from "../src/routing/presentation.js";

const cable = (id, execution, sections, values = {}) => ({
  cableId: id, label: "К-" + id, status: "connected",
  profileSnapshot: execution ? { family: "cable", data: { execution, material: "copper", cores: sections.map(section => ({ sectionMm2: section })) } } : null,
  installedM: 100, purchaseExtraM: 10, purchaseM: 110, missing: [],
  ...values,
});

test("сводка кабеля: один тип — одна строка, резерв отдельным числом", () => {
  const rows = presentation.routingCableTypeSummary([
    cable("1", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { installedM: 400, purchaseExtraM: 40, purchaseM: 440 }),
    cable("2", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { installedM: 100, purchaseExtraM: 10, purchaseM: 110 }),
    cable("3", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { status: "reserve", installedM: 50, purchaseExtraM: 5, purchaseM: 55 }),
    cable("4", "NETLAN UTP cat5e", [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], { installedM: 50, purchaseExtraM: 5, purchaseM: 55 }),
  ]);
  assert.equal(rows.length, 2);
  const power = rows.find(row => row.label.includes("ВВГнг"));
  assert.equal(power.label, "ВВГнг(А)-LS 3×2,5", "исполнение и состав жил — в подписи типа");
  assert.deepEqual(power.cableIds, ["1", "2", "3"]);
  assert.deepEqual(power.reserveCableIds, ["3"]);
  assert.equal(power.installedM, 550);
  assert.equal(power.purchaseExtraM, 55);
  assert.equal(power.purchaseM, 605);
  assert.equal(power.purchaseRoundedM, 605);
  const lan = rows.find(row => row.label.includes("UTP"));
  assert.equal(lan.label, "NETLAN UTP cat5e 8×0,2");
  assert.equal(lan.installedM, 50);
});

test("сводка кабеля: длина одного кабеля неизвестна — итог типа не выдумывается", () => {
  const rows = presentation.routingCableTypeSummary([
    cable("1", "ШВВП", [1.5, 1.5], { installedM: 30, purchaseExtraM: 3, purchaseM: 33 }),
    cable("2", "ШВВП", [1.5, 1.5], { installedM: null, purchaseExtraM: null, purchaseM: null, missing: ["routeMm"] }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].installedM, null);
  assert.equal(rows[0].purchaseM, null);
  assert.equal(rows[0].purchaseRoundedM, null);
  assert.equal(rows[0].missing.length, 1);
});

test("сводка кабеля: без паспорта — отдельная строка, округление до 0,1 м", () => {
  const rows = presentation.routingCableTypeSummary([
    cable("1", "КСПВ", [0.5, 0.5], { installedM: 30, purchaseExtraM: 3.03, purchaseM: 33.03 }),
    cable("2", null, []),
  ]);
  assert.equal(rows.length, 2);
  const unknown = rows.find(row => row.key === "none");
  assert.equal(unknown.label, "Без паспорта");
  assert.deepEqual(unknown.cableIds, ["2"]);
  const spec = rows.find(row => row.key !== "none");
  assert.equal(spec.purchaseRoundedM, 33.1, "к закупке округляется вверх до 0,1 м");
  assert.ok(Math.abs(spec.roundingM - 0.07) < 1e-9);
  assert.equal(rows.at(-1).label, "Без паспорта", "строка без паспорта идёт последней");
});

test("назначение кабеля: системы и подписи линий дают короткий набор", () => {
  const project = {
    routingLines: [
      { id: "1", system: "power", label: "QF-02 · Свет кухни" },
      { id: "2", system: "power", label: "QF-08 · Розетки спальни" },
      { id: "3", system: "dali", label: "DALI-1" },
      { id: "4", system: "modbusRtu", label: "RS485-1 · датчики 24 В" },
      { id: "5", system: "ledDc", label: "LED лента" },
      { id: "6", system: "signal", label: "DI-7 · датчик протечки" },
      { id: "7", system: "ethernet", label: "LAN · ВП1" },
    ],
    routingCables: [{ id: "c", roles: [{ lineId: "1" }, { lineId: "2" }, { lineId: "3" }, { lineId: "4" }, { lineId: "5" }, { lineId: "6" }, { lineId: "7" }] }],
  };
  assert.deepEqual(presentation.routingCablePurposes(project, "c"), ["lighting", "sockets", "dali", "modbus", "led", "sensors", "ethernet"]);
});

test("назначение в сводке: частые назначения типа идут первыми", () => {
  const rows = presentation.routingCableTypeSummary([
    cable("1", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { purposes: ["sockets"] }),
    cable("2", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { purposes: ["sockets", "lighting"] }),
    cable("3", "ВВГнг(А)-LS", [2.5, 2.5, 2.5], { purposes: ["lighting"] }),
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].purposes, ["sockets", "lighting"]);
});

test("витые пары разных категорий разделены, назначение сухих контактов сохранено",()=>{
  const pair=category=>({profileSnapshot:{data:{execution:"U/UTP",category,material:"Cu",cores:[{sectionMm2:.205}]}}});
  const rows=presentation.routingCableTypeSummary([pair("Cat.5e"),pair("Cat.6A")]);
  assert.equal(rows.length,2);
  assert.match(rows[0].label,/Cat/);
  const c={...pair("Cat.5e"),roles:[{lineId:"l"}],id:"1"};
  assert.deepEqual(presentation.routingCablePurposes({routingCables:[c],routingLines:[{id:"l",system:"signal",label:"DI-1 · кнопка"}]},"1"),["sensors"]);
});
