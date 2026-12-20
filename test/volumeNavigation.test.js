import test from "node:test";
import assert from "node:assert/strict";
const nav=await import("../src/volume/navigation.js").catch(e=>{if(e.code==="ERR_MODULE_NOT_FOUND")return {};throw e;});
const camera=()=>({eye:{x:1000,y:2000,z:3000},yaw:0,pitch:0});
function call(name,...args){assert.equal(typeof nav[name],"function");return nav[name](...args);}
test("drag turns at the same position with the Volume mouse direction",()=>{
  const before=camera(),next=call("volumeNavigationLook",before,100,-50);
  assert.deepEqual(next.eye,before.eye);assert.equal(before.yaw,0);
  assert.ok(Math.abs(next.yaw-22*Math.PI/180)<1e-12);
  assert.ok(Math.abs(next.pitch-11*Math.PI/180)<1e-12);
});
test("look can tilt upward but cannot pass vertical",()=>{
  const next=call("volumeNavigationLook",camera(),0,-10000);
  assert.ok(next.pitch>0);assert.ok(next.pitch<Math.PI/2);
});
test("zoom travels along the look, without orbiting or changing angles",()=>{
  const before={...camera(),yaw:Math.PI/2};
  const next=call("volumeNavigationZoom",before,2);
  assert.ok(Math.abs(next.eye.x-before.eye.x)<1e-8);assert.ok(next.eye.y>before.eye.y);
  assert.equal(next.eye.z,before.eye.z);assert.equal(next.yaw,before.yaw);assert.equal(next.pitch,before.pitch);
});
test("free camera moves forward, sideways and vertically using the same basis",()=>{
  const next=call("volumeNavigationFly",camera(),{forward:1,side:-1,scale:100,speed:150,lift:1});
  assert.deepEqual(next.eye,{x:1100,y:1900,z:3150});
});
test("a downward move respects the actual stack ground, including basement",()=>{
  const before={...camera(),eye:{x:0,y:0,z:50}};
  const next=call("volumeNavigationFly",before,{forward:0,side:0,scale:0,speed:1000,lift:-1},-500);
  assert.equal(next.eye.z,-500);assert.equal(before.eye.z,50);
});
test("zoom never gets stuck at a stored orbit distance",()=>{
  let current={...camera(),eye:{x:0,y:0,z:0}};
  current=call("volumeNavigationZoom",current,2);
  const next=call("volumeNavigationZoom",current,2);
  assert.ok(next.eye.x>current.eye.x);
});

test("Обзор и Кабели сохраняют высоту в подвале при зуме и ограничивают полёт полом дома", () => {
  const scene = { stackMm: { bottomMm: -3000 }, groundMm: 0 };
  const basement = { ...camera(), eye: { x: 0, y: 0, z: -1000 } };
  const zoomed = call("volumeNavigationZoom", basement, 1.1, scene);
  assert.equal(zoomed.eye.z, -1000);
  assert.ok(zoomed.eye.x > 0);
  const dive = { forward: 0, side: 0, scale: 0, speed: 5000, lift: -1 };
  assert.equal(call("volumeNavigationFly", zoomed, dive, scene).eye.z, -3000);
  assert.equal(call("volumeNavigationFly", zoomed, dive, {groundMm:-2000}).eye.z, -2000);
});

test("клавиши и джойстик складываются, диагональ нормируется, полшага остаётся полушагом", () => {
  const step = (...args) => call("volumeNavigationInput", ...args);
  const base = step(new Set(["KeyW"]), null, .1, camera());
  const combined = step(new Map([["KeyW", 1], ["ArrowLeft", 2]]), {forward:0,side:1,run:true}, .1, camera());
  assert.equal(combined.spin, -.1 * 2.2);
  assert.equal(combined.speed, base.speed * 2);
  assert.ok(Math.abs(combined.scale * Math.SQRT2 - combined.speed) < 1e-8);
  assert.equal(step(new Set(), {forward:.5, side:0}, .1, camera()).scale, base.speed);
  assert.equal(step(new Set(["ControlLeft"]), null, .1, camera()).lift, -1);
  assert.equal(step(new Set(["Space"]), null, .1, camera()).lift, 1);
});

for (const first of [1,2]) test("после щипка нет выбора при отпускании первым пальца "+first, () => {
  const touches = call("volumeNavigationTouches", 10);
  touches.down(1, {x: 100, y: 100});
  touches.down(2, {x: 200, y: 100});
  const move = touches.move(2, {x: 220, y: 100});
  assert.equal(move.factor, 1.2);
  assert.equal(move.panX, 10);
  assert.equal(touches.up(first).tap, false);
  assert.equal(touches.up(3-first).tap, false);
  assert.equal(touches.up(first), null);
  touches.down(3, {x: 0, y: 0});
  assert.equal(touches.up(3).tap, true);
});

test("одиночное движение после порога поворачивает на весь путь, отмена не выбирает", () => {
  const touches = call("volumeNavigationTouches",10);
  touches.down(1, {x:10,y:15});
  assert.equal(touches.move(1,{x:11,y:16}).kind, "pending");
  assert.deepEqual(touches.move(1,{x:30,y:0}), {kind:"look",dx:20,dy:-15});
  assert.equal(touches.up(1).tap, false);
  touches.down(2, {x:0,y:0});
  touches.clear();
  assert.equal(touches.up(2),null);
});
