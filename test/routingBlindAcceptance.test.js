import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as presentation from '../src/routing/presentation.js';
import * as render from '../src/routing/render.js';
import { routingLedHostStamp } from '../src/routing/geometry.js';
import { validateRouting } from '../src/routing/checks.js';
import { packProject, unpackProject } from '../src/projectFile.js';
import { exportRoutingPdf } from '../src/exporter.js';

function blindLedFixture() {
  const made=model.addScheme(model.createProject(),{name:'План',width:1000,height:1000});
  let p=model.setPlanScale(made.project,made.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  p=model.setPlanOrigin(p,made.scheme.id,{at:{x:0,y:0},turn:0}).project;
  const added=model.addMark(p,{schemeId:made.scheme.id,typeId:p.markTypes.find(t=>t.code==='Л').id,kind:'line',points:[{x:0,y:0},{x:.2,y:0}]});
  p=model.updateMark(added.project,added.mark.id,{heightAboveFloor:1000}).project;
  const stamp=routingLedHostStamp(p,added.mark.id), pos=(x,y)=>({xMm:x,yMm:y,zRef:'floor',offsetMm:1000});
  p=model.setRoutingLedFeeds(p,{markId:added.mark.id,start:{alongMm:0,hostGeometryStamp:stamp},end:{alongMm:1000,hostGeometryStamp:stamp},feeds:[{alongMm:0,hostGeometryStamp:stamp,position:pos(0,0)}],powerSupply:{label:'БП 24 В',schemeId:made.scheme.id,position:pos(1000,1000)},profileSnapshot:{data:{mode:'mono',voltageV:24}},channelMap:[]}).project;
  const feed=p.routingNodes.find(n=>n.kind==='ledFeed'), supply=p.routingNodes.find(n=>n.kind==='powerSupply');
  p=model.createRoutingLine(p,{label:'LED питание',system:'ledDc',source:{nodeId:supply.id,portId:supply.ports.find(p=>p.kind==='dcOutput').id},recipients:[{nodeId:feed.id,portId:feed.ports[0].id}]}).project;
  return {p,feed,supply};
}

test('созданная ручная подача LED имеет имя на экране и в выдаче, реальная потеря остаётся проблемой', async()=>{
  const {p,feed}=blindLedFixture(), before=structuredClone(p);
  const view=presentation.buildRoutingView(p);
  assert.equal(view.cables[0].toLabel,'Л1 · Точка питания · 0 мм');
  assert.equal(view.nodes.find(n=>n.id===feed.id).label,view.cables[0].toLabel);
  assert.deepEqual(p,before,'имя вычисляется без миграции или записи в старый объект');
  const blob=await packProject(p,new Map());
  const reopened=(await unpackProject(blob)).project;
  assert.equal(presentation.buildRoutingView(reopened).cables[0].toLabel,view.cables[0].toLabel);
  const missing=model.applyRoutingPatch(p,{remove:{routingNodes:[feed.id]}}).project;
  assert.equal(presentation.buildRoutingView(missing).cables[0].toLabel,null);
  assert.ok(validateRouting(missing).some(i=>i.severity==='error'&&i.refs.some(r=>r.collection==='routingCables')));
  const noPort=model.applyRoutingPatch(p,{put:{routingNodes:[{...feed,ports:[]}]}}).project;
  assert.equal(presentation.buildRoutingView(noPort).cables[0].toLabel,null);
  assert.ok(validateRouting(noPort).some(i=>i.severity==='error'&&i.refs.some(r=>r.collection==='routingCables')));
  const sheets=presentation.buildRoutingSheets(view);
  assert.ok(sheets.some(s=>s.kind==='connections'&&s.rows.some(r=>r.includes('Л1 · Точка питания · 0 мм · DC'))));
});

test('план разводит короткие выноски соседних участков и проходов, полные обозначения остаются в легенде',()=>{
  const segments=[0,1,2].map((n)=>({id:String(n+1),points:[{x:0,y:n*10,z:0},{x:2000,y:n*10,z:2700}],cableLabels:['Освещение — два длинных обозначения','Резерв освещения'],cableIds:['1','2'],selected:false,issues:[],schemeId:'1',toSchemeId:'1'}));
  const items={segments,handles:[],obstacles:[{id:'9',kind:'passage',geometry:{entry:{xMm:1000,yMm:0},exit:{xMm:1100,yMm:0}}}]};
  const printed=[];
  const ctx=new Proxy({canvas:{width:390,height:420},measureText:t=>({width:t.length*7}),fillText:(text,x,y)=>printed.push({text,x,y,width:text.length*7,height:16})},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
  render.drawRoutingPlan(ctx,items,{offsetX:50,offsetY:180,zoom:.1},{bounds:{x:8,y:8,width:374,height:404}});
  const overlaps=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y-16<b.y&&b.y-16<a.y;
  assert.ok(printed.every((a,i)=>printed.slice(i+1).every(b=>!overlaps(a,b))),'подписи отдельных участков/прохода не перекрываются');
  assert.ok(printed.every(a=>a.x>=8&&a.x+a.width<=382),'выноски остаются в пределах плана');
  const legend=render.routingPlanLegend(items);
  assert.equal(legend.length,4);
  assert.ok(legend.slice(0,3).every(row=>row.description.includes('Освещение — два длинных обозначения')&&row.description.includes('Резерв освещения')&&row.description.includes('2700')));
  assert.deepEqual(segments.map(s=>s.points),[0,1,2].map(n=>[{x:0,y:n*10,z:0},{x:2000,y:n*10,z:2700}]),'разведение не меняет пути');
});

test('PDF объединяет выноску общего участка, сохраняет оба кабеля и все XYZ в отдельной легенде',()=>{
  let {p}=blindLedFixture();
  const original=p.routingCables[0];
  p=model.applyRoutingPatch(p,{put:{routingCables:[{...original,id:undefined,label:'Второй кабель'}]}}).project;
  const view={...presentation.buildRoutingView(p),ledSections:[]},pages=presentation.buildRoutingSheets(view);
  const plan=pages.find(page=>page.kind==='plan'), legend=pages.find(page=>page.kind==='routeLegend');
  assert.ok(legend,'в PDF есть полная легенда вместо повторных длинных подписей');
  assert.equal(plan.routes.length,2,'физические кабели не удаляются');
  assert.equal(plan.annotations.filter(a=>a.kind==='segment').length,1,'общий участок имеет одну выноску');
  assert.equal(legend.rows.length,1);
  assert.match(legend.rows[0][1],/LED питание/);assert.match(legend.rows[0][1],/Второй кабель/);
  assert.match(legend.rows[0][2],/1 000 \/ 1 000 \/ 1 000/);
  assert.deepEqual(plan.routePoints,view.cables.map(c=>c.path.points));
});


test('монтажный PDF действительно подготавливает и рисует новый лист полной легенды', async()=>{
  const {p}=blindLedFixture(),view=presentation.buildRoutingView(p);
  const pages=presentation.buildRoutingSheets(view).filter(page=>page.kind==='routeLegend');
  assert.ok(pages.length);
  const painted=[],oldDocument=globalThis.document;
  globalThis.document={createElement(tag){
    assert.equal(tag,'canvas');
    const canvas={width:0,height:0};
    const context={fillRect(){},save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},strokeRect(){},
      measureText:value=>({width:String(value).length*9}),fillText:value=>painted.push(String(value)),
      getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4)})};
    canvas.getContext=()=>context;return canvas;
  }};
  try {
    const pdf=await exportRoutingPdf(p,pages),bytes=new Uint8Array(await pdf.arrayBuffer());
    assert.equal(pdf.type,'application/pdf');
    assert.equal(new TextDecoder().decode(bytes.slice(0,8)),'%PDF-1.4');
    assert.ok(painted.includes('Обозначения плана'));
    assert.ok(painted.some(line=>line.includes('LED питание')));
    assert.ok(painted.some(line=>line.includes('1 000')),'координаты проходят путь рисования таблицы');
  } finally { if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument; }
});
