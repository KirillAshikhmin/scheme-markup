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
