import test from "node:test";
import assert from "node:assert/strict";
import { strings } from "../src/strings.js";
const dropModule = await import("../src/panels/projectFileDrop.js").catch(error => {
  if (error.code === "ERR_MODULE_NOT_FOUND") return {};
  throw error;
});
const zip = {name:"Project.ZIP",type:""}, png={name:"Plan.png",type:"image/png"};
function harness(options={}) {
  assert.equal(typeof dropModule.mountProjectFileDrop,"function");
  let listeners=[];const opened=[],notices=[],downstream=[];
  const target={addEventListener(type,fn,capture=false){listeners.push({type,fn,capture});},
    removeEventListener(type,fn,capture=false){listeners=listeners.filter(l=>l.type!==type||l.fn!==fn||l.capture!==capture);}};
  const dispose=dropModule.mountProjectFileDrop({target,canOpen:options.canOpen||(()=>true),
    openFile(file){opened.push(file);return options.openFile?.(file);},
    notify:(...args)=>notices.push(args),isDialogOpen:options.isDialogOpen,onArchiveDrop:options.onArchiveDrop});
  target.addEventListener("drop",e=>downstream.push(...e.dataTransfer.files));
  function fire(type,files=[],types=["Files"]){
    const event={type,dataTransfer:{files,types,dropEffect:"none"},defaultPrevented:false,stopped:false,
      preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;}};
    const pending=[];
    for(const l of listeners.filter(l=>l.type===type).sort((a,b)=>Number(b.capture)-Number(a.capture))){
      if(event.stopped)break;pending.push(l.fn(event));
    }
    return {event,done:Promise.all(pending)};
  }
  return {fire,opened,notices,downstream,dispose};
}
test("ZIP extension or MIME opens the exact File and does not reach the image loader",async()=>{
  for(const file of [zip,{name:"project",type:"application/zip"},{name:"p",type:"application/x-zip-compressed"}]){
    const h=harness(),e=h.fire("drop",[file]);await e.done;
    assert.deepEqual(h.opened,[file]);assert.deepEqual(h.downstream,[]);
    assert.equal(e.event.defaultPrevented,true);assert.equal(e.event.stopped,true);
  }
});
test("mixed and multiple archives are rejected without choosing a file",async()=>{
  for(const files of [[zip,zip],[zip,png],[png,zip]]){
    const h=harness();await h.fire("drop",files).done;
    assert.deepEqual(h.opened,[]);assert.deepEqual(h.downstream,[]);
    assert.deepEqual(h.notices,[[strings.file.dropOneArchive,"warning"]]);
  }
});
test("ordinary image drop is untouched",async()=>{
  const h=harness({canOpen:()=>{throw Error("Not needed for images");}});
  const e=h.fire("drop",[png]);await e.done;
  assert.deepEqual(h.downstream,[png]);assert.deepEqual(h.opened,[]);
  assert.equal(e.event.defaultPrevented,false);assert.equal(e.event.stopped,false);
});
test("dragover permits files with protected names and preserves propagation",async()=>{
  const h=harness();const e=h.fire("dragover");await e.done;
  assert.equal(e.event.defaultPrevented,true);assert.equal(e.event.stopped,false);
  assert.equal(e.event.dataTransfer.dropEffect,"copy");
  const text=h.fire("dragover",[],["text/plain"]);await text.done;assert.equal(text.event.defaultPrevented,false);
});
test("page permission prevents opening and navigation for ZIP",async()=>{
  const h=harness({canOpen:()=>false});const e=h.fire("drop",[zip]);await e.done;
  assert.deepEqual(h.opened,[]);assert.deepEqual(h.downstream,[]);assert.equal(e.event.defaultPrevented,true);
});
test("modal blocks a drop until closed",async()=>{
  let open=true;const h=harness({isDialogOpen:()=>open});
  await h.fire("drop",[zip]).done;assert.deepEqual(h.opened,[]);assert.deepEqual(h.notices,[[strings.file.dropBusy,"warning"]]);
  open=false;await h.fire("drop",[zip]).done;assert.deepEqual(h.opened,[zip]);
});
test("busy is set before await and released after cancellation",async()=>{
  let release;const pending=new Promise(r=>release=r),h=harness({openFile:()=>pending});
  const first=h.fire("drop",[zip]);await h.fire("drop",[zip]).done;
  assert.equal(h.opened.length,1);assert.deepEqual(h.notices,[[strings.file.dropBusy,"warning"]]);
  release(null);await first.done;await h.fire("drop",[zip]).done;assert.equal(h.opened.length,2);
});
test("failure reports an error and permits the next import",async()=>{
  let attempt=0;const h=harness({openFile:()=>{if(attempt++===0)throw Error("private details");}});
  await h.fire("drop",[zip]).done;await h.fire("drop",[zip]).done;
  assert.equal(h.opened.length,2);assert.deepEqual(h.notices,[[strings.file.dropFailed,"error"]]);
});
test("dispose removes capture handlers",async()=>{
  const h=harness();h.dispose();const e=h.fire("drop",[zip]);await e.done;
  assert.deepEqual(h.opened,[]);assert.deepEqual(h.downstream,[zip]);assert.equal(e.event.defaultPrevented,false);
});

test("archive drop clears the image highlight before any opening or rejection",async()=>{
  for(const options of [{},{canOpen:()=>false},{isDialogOpen:()=>true}]){
    let highlighted=true;
    const h=harness({...options,onArchiveDrop:()=>{highlighted=false;},openFile:()=>assert.equal(highlighted,false)});
    await h.fire("drop",[zip]).done;assert.equal(highlighted,false);
  }
  let highlighted=true;const h=harness({onArchiveDrop:()=>{highlighted=false;}});
  await h.fire("drop",[png]).done;assert.equal(highlighted,true);
});
