import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd} from "../src/cabinet.js";
import {cabinetSetComb,cabinetCombs} from "../src/cabinetCombs.js";
import {cabinetPurchase,cabinetOrder,cabinetTotals} from "../src/cabinetPurchase.js";
import {cabinetWorkbook} from "../src/cabinetWorkbook.js";
import {readZip} from "../src/projectFile.js";
import {createProject} from "../src/model.js";
import {strings} from "../src/strings.js";
import {buildCalculationInput,calculateCableQuantities,selectedCableQuantities} from "../src/routing/calculations.js";

function project(...boards){
  const p=createProject("Test");
  p.equipmentBoards=[];
  p.equipmentBoardRails=[];
  p.equipmentBoardAllocations=[];
  p.equipmentUnits=[];
  for(const [i,d] of boards.entries()){
    const boardId=String(i+1);
    p.equipmentBoards.push({...d.board,id:boardId});
    p.equipmentBoardRails.push(...d.rails.map(r=>({...r,boardId})));
    for(const item of d.items){
      p.equipmentBoardAllocations.push({...item,boardId});
      p.equipmentUnits.push({id:item.unitId,label:item.title,procurement:{mode:"separate"}});
    }
  }
  return p;
}
function power(){
  const d=cabinetNew("power","Щ",1,24);
  const x=cabinetAdd(d,"busbar");
  for(const rating of ["C16","C16","C10"]){
    const a=cabinetAdd(d,"rcbo",{rating});
    for(const signal of ["L1","N"])d.board.design.wires.push({from:x.unitId,to:a.unitId,signal,start:signal,end:signal});
  }
  return d;
}
test("В закупке только выбранные щиты, группировка учитывает номинал, режим и резерв",()=>{
  const a=power(),b=cabinetNew("low","ШС",1,24);
  cabinetAdd(b,"WB-MCM8",{unitId:"11"});
  const p=project(a,b);
  p.equipmentUnits.push({id:"12",label:"Spare"});
  p.equipmentUnits[1].procurement.reserve={kind:"pieces",value:2};
  p.equipmentUnits[3].procurement.mode="notRequired";
  const copy=structuredClone(p);
  const report=cabinetPurchase(p,["1","1"]);
  assert.deepEqual(report.rows.filter(r=>r.kind==="device").map(r=>[r.base,r.buy]),[[2,4],[1,0]]);
  assert.equal(report.rows.filter(r=>r.kind==="body").length,1);
  assert.equal(cabinetPurchase(p,["1","2"]).rows.find(r=>r.name.includes("WB-MCM8")).base,1);
  assert.deepEqual(p,copy);
});
test("На гребёнке учтены ровно два ввода L и N, вне ряда остаются провода",()=>{
  const d=power();
  assert.equal(cabinetPurchase(project(d),["1"]).cuts.length,6);
  cabinetSetComb(d,cabinetCombs(d).runs[0],"PIN");
  const report=cabinetPurchase(project(d),["1"]);
  assert.equal(report.cuts.length,2);
  assert.equal(report.rows.find(r=>r.kind==="comb").base,1);
  assert.match(report.rows.find(r=>r.kind==="comb").spec,/108 мм/);
  d.items[2].startModule=16;
  const broken=cabinetPurchase(project(d),["1"]);
  assert.equal(broken.cuts.length,6);
  assert.ok(!broken.rows.some(r=>r.kind==="comb"));
  assert.ok(broken.warnings.length);
});
test("Ввод, вывод наружу и PATH исключены, марки и сечения разделены, запас применяется один раз",()=>{
  const d=power(),w=d.board.design.wires;
  for(const [i,c] of w.entries())Object.assign(c,{type:i===0?"B":"A",section:i<4?"2.5":"4"});
  w.push({...w[0],from:null},{...w[0],to:null},{...w[0],signal:"PATH"});
  const {rows,cuts}=cabinetPurchase(project(d),["1"]);
  assert.equal(cuts.length,6);
  assert.equal(rows.filter(r=>r.kind==="wire").length,5);
  for(const r of rows.filter(r=>r.kind==="wire")){
    const lengths=cuts.filter(c=>c[8]===r.part).map(c=>c[6]);
    assert.ok(Math.abs(lengths.reduce((a,b)=>a+b)-r.base)<1e-8);
  }
  for(const [base,extra,total] of [[1,10,1.1],[1.001,10,1.2],[1,0,1],[0.03,0,0.1]]){
    assert.equal(cabinetOrder({kind:"wire",base},extra)[5],total);
  }
});
function low(){
  const d=cabinetNew("low","ШС",1,12);
  const a=cabinetAdd(d,"WB-MCM8"),b=cabinetAdd(d,"WB-MCM8");
  for(const signal of ["A","B","DC","GND"]){
    d.board.design.wires.push({from:a.unitId,to:b.unitId,start:signal,end:signal,signal});
  }
  return d;
}
test("У двух пар RS-485 один отрезок до реальных клемм. Отдельная пара без питания тоже считается один раз",()=>{
  const d=low();
  let r=cabinetPurchase(project(d),["1"]);
  assert.equal(r.cuts.length,1);
  assert.match(r.cuts[0][1],/2 пары/);
  assert.ok(r.cuts[0][6]>0);
  assert.match(r.cuts[0][2],/A\/B/);
  d.board.design.wires.length=2;
  r=cabinetPurchase(project(d),["1"]);
  assert.equal(r.cuts.length,1);
  assert.match(r.cuts[0][1],/1 пара/);
});
test("Кабель между двумя аппаратами берётся один раз из журнала, внешние кабели не входят",()=>{
  const d=power();
  for(const wire of d.board.design.wires)wire.cableId="1";
  d.board.design.wires.push({...d.board.design.wires[0],to:null,cableId:"2"});
  const p=project(d);
  p.routingCables=["1","2"].map(id=>({id,label:"C"+id,status:"connected",from:{nodeId:"1"},to:{nodeId:"2"},roles:[],walk:[]}));
  const q=selectedCableQuantities(p,new Set(["1"]));
  assert.deepEqual(q,calculateCableQuantities(buildCalculationInput(p,{cableIds:["1"]}).input).cables);
  const r=cabinetPurchase(p,["1"]);
  assert.equal(r.cuts.length,0);
  assert.equal(r.rows.filter(row=>row.kind==="journal").length,1);
  assert.equal(r.rows.at(-1).buy,q[0].purchaseM);
});
test("XLSX содержит числовые значения, явные формулы и только текст для пользовательских полей",async()=>{
  const d=low();
  d.board.label="=2+2&<test>";
  const report=cabinetPurchase(project(d),["1"]);
  const book=await readZip(await cabinetWorkbook("=1+1",report,10));
  const xml=i=>new TextDecoder().decode(book.get("xl/worksheets/sheet"+i+".xml"));
  assert.match(xml(1),/r="B4"[^>]*><v>0.1<\/v>/);
  assert.match(xml(1),/SUMIF\('Соединения'!\$I\$6:\$I\$6/);
  assert.match(xml(1),/ROUNDUP/);
  assert.match(xml(1),/SUMPRODUCT/);
  assert.match(xml(1),/Итого проводов/);
  assert.match(xml(2),/=2\+2&amp;&lt;test&gt;/);
  assert.match(xml(2),/IF\(COUNT\(G6:G6\)/);
  assert.ok(xml(2).includes(strings.cabinet.purchaseCuts));
  delete d.board.design;
  const old=cabinetPurchase(project(d),["1"]);
  assert.equal(old.cuts.length,0);
  assert.ok(!(await readZip(await cabinetWorkbook("Test",old,10))).has("xl/worksheets/sheet2.xml"));
});
test("Раскрой считает перемычку один раз и показывает её клеммы и пометку о наконечнике",()=>{
  const d=cabinetNew("power","Щ"),relay=cabinetAdd(d,"WB-MR3LV/S").unitId;
  d.board.design.wires.push({from:relay,to:relay,fromPin:"↑5 K2_C",toPin:"↑8 K3_C",signal:"L1",type:"ПуГВ",section:"1.5",label:"НШВИ-2"});
  const {cuts,rows}=cabinetPurchase(project(d),["1"]);
  assert.equal(cuts.length,1);
  assert.match(cuts[0][2],/K2_C/);
  assert.match(cuts[0][3],/K3_C/);
  assert.match(cuts[0][7],/НШВИ-2/);
  assert.ok(cuts[0][6]>0);
  assert.equal(cuts[0][6],rows.find(r=>r.kind==="wire").base);
});
test("Итого по сечению и всем проводам складывает округлённые позиции без повторного запаса и штатных шнуров",()=>{
  const d=power();
  for(const [i,w] of d.board.design.wires.entries())Object.assign(w,{type:"Cu",section:i<4?"1.5":"10",sectionNote:"test"+i});
  const a=cabinetAdd(d,"lan",{width:4}),b=cabinetAdd(d,"router",{width:4});
  d.board.design.wires.push({from:a.unitId,to:b.unitId,start:"LAN",end:"LAN",signal:"LAN",type:"RJ45"});
  const report=cabinetPurchase(project(d),["1"]);
  const lines=report.rows.filter(r=>r.kind==="wire");
  assert.equal(lines.length,4);
  assert.ok(lines[0].note.includes("test2"));
  assert.equal(report.rows.find(r=>r.kind==="lead").buy,strings.cabinet.purchaseSupply);
  for(const extra of [0,10,37]){
    const sums=cabinetTotals(report,extra);
    const total=sums.at(-1),small=sums.find(r=>r.material.includes("1,5"));
    assert.equal(total.kind,"wire");
    assert.equal(small.count,2);
    assert.equal(total.buy,lines.reduce((n,r)=>n+Math.round(cabinetOrder(r,extra)[5]*10),0)/10);
    assert.equal(total.base,lines.reduce((n,r)=>n+Math.round(r.base*1000),0)/1000);
  }
});

test("Колодки по числу зажимов, перемычка PE с конкретными номерами в раскрое",()=>{
 const d=cabinetNew("power","Щ",1,24);
 const a=cabinetAdd(d,"barPE24"),b=cabinetAdd(d,"barPE24");
 cabinetAdd(d,"barN10");
 d.board.design.wires.push({from:a.unitId,to:b.unitId,fromPin:"↓24 PE",toPin:"↓1 PE",signal:"PE",type:"ПуГВ",section:"10"});
 const report=cabinetPurchase(project(d),["1"]);
 assert.deepEqual(report.rows.filter(r=>r.kind==="blocks").map(r=>r.buy),[2,1]);
 assert.equal(report.cuts.length,1);
 assert.ok(report.cuts[0][2].includes("↓24 PE")&&report.cuts[0][3].includes("↓1 PE"));
});
