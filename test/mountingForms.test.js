import test from "node:test";
import assert from "node:assert/strict";
import * as ui from "../src/panels/mounting.js";
import * as m from "../src/model.js";
test("mounting save uses current authorized project and refuses stale or readonly edits before writing",()=>{
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 const b=m.addMark(a.project,{schemeId:a.scheme.id,typeId:a.project.markTypes.find(t=>t.code==="Р").id,points:[{x:0.2,y:0.2}]});
 const base=b.project;let state={project:base,app:"edit",layout:"desktop",homeRunning:false},writes=[];
 const api={getState:()=>state},read=()=>m.setEntityMounting(base,{kind:"mark",id:b.mark.id},{mounting:{host:{kind:"free"},orientation:"upright",position:{},elevation:{reference:"floor",anchor:"center",offsetMm:900},source:"manual"}});
 const commit=(before,after)=>writes.push({before,after});
 const ok=ui.mountingUiSave(api,base,read,commit);assert.equal(ok.ok,true);assert.equal(writes.length,1);
 assert.equal(writes[0].after.marks[0].mounting.elevation.offsetMm,900);
 state={...state,project:{...base,name:"Changed"}};
 const stale=ui.mountingUiSave(api,base,read,commit);assert.equal(stale.ok,false);assert.equal(writes.length,1);
 state={...state,project:base,app:"view"};
 assert.equal(ui.mountingUiSave(api,base,read,commit).ok,false);assert.equal(writes.length,1);
});
