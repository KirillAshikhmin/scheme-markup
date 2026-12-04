// Переключатель режимов основного экрана: Чертёж · Схема · Объём · Сценарии
// (таск 153, G219; четвёртый режим — таск 10 сценариев, G05).
//
// Слова заказчика: «На основном экране на схеме уже есть кнопки сверху по
// углам, надо на их уровне по центру добавить переключатель — Чертёж, Схема,
// Объём. Чтобы переключать контент, а не в окне показывать чертёж и объём. Ну
// и кнопка 3D тоже уйдёт соответственно».
//
// **Переключатель — единственная дверь к режиму.** Его же зовут кнопки в
// строке схемы («Чертёж» и «Объём» в панели схем): они выбирают схему и
// переключают режим, а не открывают окно. Второго пути к чертежу и к объёму в
// сборке нет — прежние окна убраны целиком.
//
// Кнопки режимов **не гаснут**: режим доступен всегда, даже когда показывать в
// нём нечего. Нет чертежа — об этом говорит само поле («Объём» рисует задник и
// плашку с причиной), а не погашенная кнопка: прежняя «3D» гасла потому, что
// она открывала окно, а окна больше нет. Исключение одно и оно про экран, а не
// про объект: на узком экране «Чертежа» нет вовсе — там нет никакой правки
// (`screensFor`).
import { PANEL_IDS, SCREEN_MODES, registerPanel, screensFor, setScreen, panelHidden, setPanelHidden } from "../app.js";
import { strings } from "../strings.js";
import { uiEl, uiButton, uiDialogDepth } from "./ui.js";

function mountScreens(host, api) {
  const { getState, subscribe } = api;
  const row = uiEl("div", {
    class: "canvas-modes",
    attrs: { role: "group", "aria-label": strings.screens.label },
  });
  const buttons = new Map();
  for (const screen of SCREEN_MODES) {
    buttons.set(
      screen,
      uiButton(strings.screens[screen], {
        class: "ui-btn canvas-modes__btn",
        title: strings.screens[screen + "Hint"],
        on: { click: () => setScreen(screen) },
      }),
    );
  }
  row.append(...buttons.values());
  host.append(row);

  // Width chooses presentation only; the chosen editing permissions stay intact.
  const app=document.getElementById("app"), compactMedia=window.matchMedia("(max-width: 860px)");
  let compactWas=false;
  let panelsWereHidden=false;
  function syncCompact() {
    const active=compactMedia.matches&&getState().layout==="desktop";
    if(app.classList.contains("is-compact-workspace")!==active)app.classList.toggle("is-compact-workspace",active);
    const hidden=panelHidden("left")&&panelHidden("right");
    if(!active||hidden)app.dataset.compactPane="";
    else if(!compactWas||panelsWereHidden)app.dataset.compactPane=panelHidden("right")?"left":"right";
    compactWas=active;panelsWereHidden=hidden;
  }
  for(const side of ["left","right"]) {
    const panel=document.getElementById("panel-"+side),handle=document.querySelector('[data-panel-toggle="'+side+'"]');
    const title=side==="left"?strings.mobile.schemes:strings.routing.properties;
    handle?.append(uiEl("span",{class:"compact-panel-name",text:title}));
    handle?.addEventListener("click",event=>{
      if(!compactMedia.matches||getState().layout!=="desktop")return;
      event.preventDefault();event.stopImmediatePropagation();
      const open=app.dataset.compactPane!==side;
      if(open)setPanelHidden(side,false);
      app.dataset.compactPane=open?side:"";
    },true);
    panel?.prepend(uiEl("div",{class:"compact-pane-close"},[uiButton(strings.routing.close,{on:{click:()=>{app.dataset.compactPane="";handle?.focus();}}})]));
  }
  app.addEventListener("focusin",event=>{
    if(!app.classList.contains("is-compact-workspace"))return;
    const panel=event.target.closest("#panel-left,#panel-right");
    if(panel)app.dataset.compactPane=panel.id==="panel-left"?"left":"right";
  });
  app.addEventListener("keydown",event=>{if(event.key==="Escape"&&!uiDialogDepth())app.dataset.compactPane="";});
  compactMedia.addEventListener("change",syncCompact);
  new MutationObserver(syncCompact).observe(app,{attributes:true,attributeFilter:["class"]});

  const render = () => {
    const state = getState();
    syncCompact();
    // Без открытой схемы показывать нечего ни одному режиму: ряд уходит
    // целиком, как уходят подсказка и кнопка полного экрана.
    row.hidden = !state.schemeId;
    const shown = screensFor(state);
    for (const [screen, button] of buttons) {
      button.hidden = !shown.includes(screen);
      const on = state.screen === screen;
      button.className = "ui-btn canvas-modes__btn" + (on ? " is-on" : "");
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
  };

  // Что стоит на новом объекте — решает **память вида** (таск 193, G294), и
  // решает она это в одном месте, в каркасе (`app.viewMemoryPatch`): объект
  // открывается тем режимом, с которого с ним ушли, а объект, у которого
  // памяти нет, — схемой, как было с таска 153.
  //
  // Здесь этого правила больше нет нарочно. Раньше ряд сам возвращал режим к
  // схеме на смену объекта, и ровно это поздним срабатыванием спорило бы с
  // памятью: объект догружается через секунду-две, и переключение, сделанное
  // человеком до того, перебивалось бы (дефект D54).
  subscribe((state, changed) => {
    if ("screen" in changed || "schemeId" in changed || "layout" in changed || "project" in changed) render();
  });
  render();
}

registerPanel(PANEL_IDS.canvasModes, mountScreens);
