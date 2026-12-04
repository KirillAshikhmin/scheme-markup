import test from "node:test";
import assert from "node:assert/strict";
import {documentCellLines,documentPrintTable} from "../src/documentLayout.js";
test("print wrapping preserves values and explicit newlines without shrinking the font",()=>{
 const value="Dimensions: 1200 × 100 × 800\nEntry 700 mm";
 const lines=documentCellLines(value,12,s=>s.length);
 assert.ok(lines.every(s=>s.length<=12));
 assert.equal(lines.join("").replaceAll(" ",""),value.replaceAll("\n","").replaceAll(" ",""));
 const table={columns:["Mark","Data"],rows:[{id:"1",cells:["TV1",value]}]};
 const print=documentPrintTable(table,[8,12],s=>s.length);
 assert.ok(print.rows.length>2);assert.equal(print.rows[0].cells[0],"TV1");assert.ok(print.rows.slice(1).every(r=>r.cells[0]===""));
 const long=documentPrintTable({columns:["Mark","Data"],rows:[{id:"1",cells:["LONGIDENTIFIER123",value]}]},[6,12],s=>s.length);
 assert.equal(long.rows.map(r=>r.cells[0]).join(""),"LONGIDENTIFIER123");
 assert.equal(table.rows.length,1);assert.equal(table.rows[0].cells[1],value);
});
