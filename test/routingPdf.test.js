import test from "node:test";
import assert from "node:assert/strict";
import { routingPdfPages, routingPdfChoices } from "../src/exporter.js";
import { strings } from "../src/strings.js";
const words = strings.routingOutput;
const project = {name:"Проверка"};
function withCanvas(t) {
  const previous = globalThis.document;
  globalThis.document = {createElement:()=>({getContext:()=>({measureText:value=>({width:String(value).length*8})})})};
  t.after(()=>{globalThis.document=previous;});
}
function table(kind, headers, rows) {
  return {kind, headers, title:kind, rows, state:"draft"};
}
test("основной PDF сохраняет все линии, поэтажные планы и число замечаний без технических приложений", t => {
  withCanvas(t);
  const rows = Array.from({length:255},(_,i)=>["К"+i,"Свет","Щит","Лампа","Подключён",4]);
  const sheets = [{kind:"plan",title:"Этаж"},{kind:"plan",title:"Узел",viewBox:{}},{kind:"diagram",title:"Связи"},
    ...Array.from({length:14},(_,i)=>table("schedule",words.scheduleHeaders,rows.slice(19*i,19*i+19))),
    table("problems",words.problemHeaders,[["Ошибка","А","Нет данных"],["Ошибка","Б","Нет данных"]])];
  const before = structuredClone(sheets);
  assert.equal(routingPdfChoices(sheets)[0].id,"brief");
  const pages = routingPdfPages(project,sheets,"brief");
  assert.ok(pages.length<17);
  assert.equal(pages.filter(p=>p.kind==="plan").length,1);
  assert.ok(!pages.some(p=>p.kind==="diagram"||p.viewBox));
  assert.deepEqual(pages.filter(p=>p.kind==="schedule").flatMap(p=>p.tableRows.map(r=>r.cells[0][0])),rows.map(r=>r[0]));
  assert.equal(pages.find(p=>p.kind==="issueSummary").rows[0][1],2);
  assert.equal(routingPdfPages(project,sheets,"plans").length,2);
  assert.equal(routingPdfPages(project,sheets,"diagram").length,1);
  assert.equal(routingPdfPages(project,sheets,"problems")[0].rows.length,2);
  assert.deepEqual(sheets,before);
});

test("длинные источники приводятся один раз с точной ссылкой из каждой строки, исходные данные для CSV целы", t => {
  withCanvas(t);
  const source="Проверяемая версия ".repeat(20).trim();
  const row=label=>[label,"Резерв",1,2,3,4,10,5,0.5,10.5,source,"Черновик"];
  const sheets=[table("journal",words.journalHeaders,[row("К1")]),table("journal",words.journalHeaders,[row("К2")])];
  const pages=routingPdfPages(project,sheets,"journal");
  const refs=pages.find(p=>p.kind==="pdfReferences");
  assert.equal(refs.rows.length,1);
  assert.equal(refs.rows[0][1],source);
  assert.deepEqual(pages[0].rows.map(r=>r[10]),[refs.rows[0][0],refs.rows[0][0]]);
  assert.equal(sheets[0].rows[0][10],source);
  assert.equal(routingPdfPages(project,sheets,"brief")[0].kind,"journal");
});

test("тысяча адресных замечаний не превращает сводку в приложение и сохраняет все статусы", t => {
  withCanvas(t);
  const rows=Array.from({length:1100},(_,i)=>[i<99 ? "Ошибка" : "Предупреждение",i,"Сообщение "+i]);
  const sheets=[table("problems",words.problemHeaders,rows)];
  const pages=routingPdfPages(project,sheets,"brief");
  assert.equal(pages.length,1);
  assert.deepEqual(pages[0].rows.map(([status,count])=>[status,count]),[["Ошибка",99],["Предупреждение",1001]]);
  assert.equal(routingPdfPages(project,sheets,"all").flatMap(p=>p.tableRows).length,1100);
});
