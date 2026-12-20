// Плашка над полем: умолчание свёрнутости (ревью ветки, F1).
//
// Подсказка «Объёма» на странице просмотра заводится сложенной: это 1131 знак
// про клавиши, захват мыши и двери, и развёрнутой она занимала на телефоне две
// трети экрана, накрывая строки просмотра. Живой прогон нашёл здесь ошибку,
// которой не было видно ни в тестах, ни в консоли: довод `collapsed` затирался
// одноимённой функцией внутри плашки, и умолчание не доезжало вовсе.
import test from "node:test";
import assert from "node:assert/strict";

import { createFieldPlate, plateUnseen } from "../src/panels/plate.js";
import { createVolumeFpsPlate, volumeFpsClearance } from "../src/panels/volume.js";
import { volumeParamsFlag, volumeParamsRead, volumeParamsWatch } from "../src/panels/volumeParams.js";

// Своя маленькая страница: плашке нужны `createElement`, `createElementNS` и
// горсть свойств узла (тот же приём, что в `volumeParamGroups.test.js`).
function fakeDocument() {
  class FakeNode {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.className = "";
      this.textContent = "";
      this.title = "";
      this.hidden = false;
      this.dataset = {};
      this.style = { setProperty() {} };
    }
    get classList() {
      const names = () => this.className.split(/\s+/).filter(Boolean);
      const write = (list) => (this.className = [...new Set(list)].join(" "));
      return {
        add: (...more) => write([...names(), ...more]),
        remove: (...less) => write(names().filter((name) => !less.includes(name))),
        contains: (name) => names().includes(name),
        toggle: (name, on) => {
          const want = on === undefined ? !names().includes(name) : Boolean(on);
          write(want ? [...names(), name] : names().filter((item) => item !== name));
          return want;
        },
      };
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }
    addEventListener(type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ type: "click", target: this });
    }
    append(...nodes) {
      for (const node of nodes) if (node !== null && node !== undefined) this.children.push(node);
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
  }
  return {
    createElement: (tag) => new FakeNode(tag),
    createElementNS: (ns, tag) => new FakeNode(tag),
    activeElement: null,
    getElementById: () => null,
  };
}

function withPage(run) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, "document");
  const was = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    return run();
  } finally {
    if (had) globalThis.document = was;
    else delete globalThis.document;
  }
}

const body = (plate) => plate.node.children.find((child) => child.className === "canvas-hint__text");

test("FPS встаёт под подсказкой и уступает сводке только при пересечении по ширине", () => {
  const fps = { left: 32, right: 272 };
  const hint = { left: 32, right: 412, bottom: 180 };
  const summary = { left: 520, right: 800, bottom: 250 };
  assert.equal(volumeFpsClearance(fps, [hint, summary]), 180);
  assert.equal(volumeFpsClearance(fps, [hint, { ...summary, left: 150 }]), 250);
  assert.equal(volumeFpsClearance(fps, [summary]), 0);
});

test("кнопка FPS и галочка управляют одной панелью, а за пределами «Объёма» замеры останавливаются", () => {
  withPage(() => {
    const fps = createVolumeFpsPlate(() => ({ width: 1600, height: 900, ratio: 1.5 }));
    const stop = volumeParamsWatch(() => fps.sync(true));
    try {
      fps.sync(true);
      const { button } = fps;
      const details = fps.node.children.find((child) => child.getAttribute("id") === button.getAttribute("aria-controls"));
      assert.equal(button.getAttribute("aria-expanded"), "false");
      assert.equal(details.hidden, true);
      assert.equal(fps.meter, null);
      button.click();
      assert.equal(volumeParamsRead().fps, true);
      assert.equal(button.getAttribute("aria-expanded"), "true");
      assert.equal(details.hidden, false);
      assert.match(details.textContent, /1600.*900.*1,50/);
      const first = fps.meter;
      assert.ok(first);
      fps.sync(false);
      assert.equal(fps.meter, null);
      assert.equal(volumeParamsRead().fps, true);
      fps.sync(true);
      assert.ok(fps.meter && fps.meter !== first, "пауза между экранами попала в счётчик");
      volumeParamsFlag("fps", false);
      assert.equal(details.hidden, true);
      assert.equal(fps.meter, null);
      volumeParamsFlag("fps", true);
      assert.equal(details.hidden, false);
      button.click();
      assert.equal(volumeParamsRead().fps, false);
      assert.equal(button.getAttribute("aria-expanded"), "false");
      assert.equal(fps.meter, null);
    } finally {
      stop();
      fps.sync(false);
    }
  });
});

test("плашка заводится свёрнутой, когда об этом сказано, и развёрнутой — когда нет", () => {
  withPage(() => {
    const shut = createFieldPlate({ side: "left", setting: "test-plate-shut", collapsed: true });
    shut.update("Мышь поворачивает камеру на месте");
    assert.ok(shut.node.classList.contains("is-collapsed"), "сложенной плашке нужен класс");
    assert.equal(body(shut).hidden, true, "текста сложенной плашки не видно");

    const open = createFieldPlate({ side: "left", setting: "test-plate-open" });
    open.update("Мышь поворачивает камеру на месте");
    assert.equal(open.node.classList.contains("is-collapsed"), false, "без довода плашка как была — развёрнутой");
    assert.equal(body(open).hidden, false);

    // Умолчание — не выбор человека: нажатие на знак разворачивает её, и
    // дальше она его.
    const toggle = shut.node.children.find((child) => child.className === "canvas-hint__toggle");
    toggle.click();
    assert.equal(shut.node.classList.contains("is-collapsed"), false, "знак разворачивает сложенную по умолчанию");
    // Правило «текст сменился» плашка не потеряла.
    assert.equal(plateUnseen("было", "стало"), true);
    assert.equal(plateUnseen(null, "стало"), false);
  });
});
