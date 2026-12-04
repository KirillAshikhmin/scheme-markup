import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject} from '../src/model.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
import {buildRoutingOutputSnapshot} from '../src/routing/presentation.js';
import {exportRoutingPdf} from '../src/exporter.js';
test('all equipment and board sheets render into an actual installation PDF with their values',async()=>{
 const p={...createProject(),...equipmentDriverFixture()},conditions={ambientC:25,ventilation:'natural',loadCase:'design'},evidence={status:'verified',source:'F'};
 p.equipmentUnits[0].thermal={method:'driverLoss',conditions,evidence};p.equipmentUnits.push({id:'4',label:'Enclosure',kind:'enclosure'});
 p.equipmentBoards=[{id:'1',label:'DB first',enclosureUnitId:'4',thermal:{method:'declaredBudget',limitW:40,conditions,evidence},serviceAccess:{status:'accessible'},evidence}];p.equipmentBoardRails=[{id:'1',boardId:'1',label:'DIN row',capacityModules:18,keepouts:[]}];p.equipmentBoardAllocations=[{id:'1',boardId:'1',railId:'1',unitId:'1',startModule:0,spanModules:4}];
 const kinds=['equipmentDrivers','equipmentDriverChannels','equipmentBoards','equipmentBoardHeat','equipmentBoardAllocations','equipmentBoardChecks'];
 const sheets=structuredClone(buildRoutingOutputSnapshot(p).sheets.filter(sheet=>kinds.includes(sheet.kind)));
 assert.deepEqual([...new Set(sheets.map(sheet=>sheet.kind))].sort(),kinds.slice().sort());
 const longNote="Explanatory routing note requiring readable wrapping. ".repeat(9).trim();
 sheets.find(sheet=>sheet.kind==='equipmentDrivers').subtitle=longNote;
 const painted=[],drawn=[],oldDocument=globalThis.document;
 globalThis.document={createElement(tag){assert.equal(tag,'canvas');const canvas={width:0,height:0};const context={fillRect(){},save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},strokeRect(){},measureText:value=>({width:String(value).length*9}),fillText:(value,x,y,maxWidth)=>{painted.push(String(value));drawn.push({value:String(value),x,y,maxWidth,font:context.font,page:canvas});},getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4)})};canvas.getContext=()=>context;return canvas;}};
 try{const pdf=await exportRoutingPdf(p,sheets);assert.equal(pdf.type,'application/pdf');assert.equal(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0,8)),'%PDF-1.4');for(const value of ['DB first','150','120','30','40','DIN row'])assert.ok(painted.includes(value),value);
 const page=drawn.find(row=>row.value===sheets.find(sheet=>sheet.kind==='equipmentDrivers').title).page;
 const notes=drawn.filter(row=>row.page===page&&row.font.includes('21px'));
 assert.ok(notes.length>1,'long subtitle uses multiple readable lines');
 assert.equal(notes.map(row=>row.value).join(' '),p.name+' · '+longNote);
 for(const row of notes)assert.ok(row.value.length*9<=1485-116,'wrapped note fits the page at its normal font');
 const firstValue=drawn.find(row=>row.page===page&&row.value==='150');
 assert.ok(firstValue.y>notes.at(-1).y+30,'table starts below the full note and status');
 }
 finally{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;}
});
