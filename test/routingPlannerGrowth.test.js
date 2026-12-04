import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {buildRoutingInput,planRouting} from '../src/routing/planner.js';
function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const room = model.addRoom(project, { name: 'Помещение' });
  project = model.addOutline(room.project, { schemeId: made.scheme.id, roomId: room.room.id, points: [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}] }).project;
  const end = (xMm, yMm) => ({ schemeId: made.scheme.id, label: 'Точка', position: { xMm, yMm, zRef: 'floor', offsetMm: 0 } });
  project = model.createRoutingLine(project, { label: 'Линия', system: 'power', source: end(1000,1000), recipients: [end(4000,5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  return project;
}


function thousand() {
  const base=fixture();
  const point=x=>({schemeId:'1',label:'Точка',position:{xMm:x,yMm:1000,zRef:'floor',offsetMm:0}});
  let project=model.createRoutingLine({...base,routingNodes:[],routingSegments:[],routingLines:[],routingCables:[]},{label:'Группа',system:'signal',source:point(100),recipients:Array.from({length:1000},(_,i)=>point(200+i*5))}).project;
  return model.applyRoutingPatch(project,{put:{routingLines:project.routingLines.map(l=>({...l,settings:{mount:{zRef:'floor',offsetMm:0}}}))}}).project;
}
test('1000 оконечников: все данные обработаны, UI получает управление, измерены порции', async()=>{
  const project=thousand(),before=JSON.stringify(project),samples=[];let ticks=0;
  const timer=setInterval(()=>ticks++,1);
  const start=performance.now();
  let result;
  try {result=await planRouting(buildRoutingInput(project,{}).input,{maxOperations:20000,onProgress:p=>samples.push(p)});} finally {clearInterval(timer);}
  assert.equal(result.status,'ready');assert.equal(result.preview.routes.length,1000);assert.equal(result.patch.put.routingCables.length,1000);
  assert.equal(result.preview.routes[0].lengthMm,100);assert.equal(result.preview.routes.at(-1).lengthMm,5095);
  assert.equal(JSON.stringify(project),before);assert.ok(ticks>2);assert.ok(samples.length>2);
  console.log(JSON.stringify({runtime:process.version,endpoints:1000,elapsedMs:performance.now()-start,maxChunkMs:Math.max(...samples.map(s=>s.chunkMs)),chunks:samples.length,longChunks:samples.filter(s=>s.chunkMs>16),ticks}));
});
test('отмена и лимит ресурсов возвращают диагностику, проект не меняется и вход не обрезается', async()=>{
  const project=thousand(),input=buildRoutingInput(project,{}).input,before=JSON.stringify(project);
  const controller=new AbortController();let ticks=0;
  const cancelled=await planRouting(input,{signal:controller.signal,onProgress:p=>{if(++ticks===2)controller.abort();}});
  assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.patch,null);assert.equal(JSON.stringify(project),before);
  const limited=await planRouting(input,{maxOperations:10});
  assert.equal(limited.status,'resourceLimit');assert.equal(limited.patch,null);assert.ok(limited.diagnostics.some(p=>p.code==='plannerLimit'));
  assert.equal(input.selection.cableIds.length,1000);
  assert.equal(limited.unrouted.length,1000,'лимит сообщает весь незавершённый набор');
});
