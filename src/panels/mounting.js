import {appAllows} from "../app.js";
import {canvasCommit} from "../canvas.js";
import {strings} from "../strings.js";
import {uiEl,uiField,uiButton,uiModal} from "./ui.js";
import {mountingEntity,mountingOwnerOf,mountingConnectionsOf,effectiveMarkGeometry,effectiveObjectGeometry,setEntityMounting,
 setEntityCeiling,setOpeningSections,openingSectionsOf,setObjectClearance,setCurtainInstallation,curtainRowsOf,labelOf,findType,findRoom,markDeviceOf,setMarkOpeningSection} from "../model.js";
const mountingUiWords=strings.mounting;
const mountingUiNumber=input=>input.value.trim()===""?null:Number(input.value);
const mountingUiChoices=words=>Object.entries(words);
function mountingUiSelect(choices,value,name) {
 const input=uiEl("select",{class:"ui-select",attrs:{name}},choices.map(([id,label])=>uiEl("option",{value:id,text:label})));
 if(value!=null&&value!==""&&!choices.some(([id])=>id===value))input.append(uiEl("option",{value,text:mountingUiWords.unknown+" #"+value}));
 input.value=value??"";return input;
}
function mountingUiInput(value,name,number=false) {
 return uiEl("input",{class:"ui-input",type:number?"number":"text",value:value??"",attrs:{name,...(number?{step:"any"}:{})}});
}
function mountingUiField(parent,label,input){parent.append(input.type==="checkbox"?uiEl("label",{class:"mounting-check"},[input,uiEl("span",{text:label})]):uiField(label,input));return input;}
function mountingUiNumberField(parent,label,value,name){return mountingUiField(parent,label,mountingUiInput(value,name,true));}
function mountingUiSource(parent,value){return mountingUiField(parent,mountingUiWords.source,mountingUiSelect(mountingUiChoices(mountingUiWords.sources),value||"manual","source"));}
function mountingUiHint(parent,text){parent.append(uiEl("p",{class:"mounting-hint",text}));}
function mountingUiCard(parent,title,onRemove) {
 const card=uiEl("fieldset",{class:"mounting-card"});
 const legend=uiEl("legend",{text:title});card.append(legend);
 if(onRemove)card.append(uiButton(mountingUiWords.remove,{class:"ui-btn mounting-remove",on:{click:()=>{card.remove();onRemove();}}}));
 parent.append(card);return card;
}
function mountingUiError(problems){return [...new Set((problems||[]).map(p=>p.code==="mountingStale"?mountingUiWords.stale:mountingUiWords.errors[p.code]||mountingUiWords.invalid))].join(" ");}
export function mountingUiSave(api,base,read,commit=canvasCommit) {
 if(!appAllows("editMarks",api.getState()))return {ok:false,error:mountingUiWords.readonly};
 if(api.getState().project!==base)return {ok:false,error:mountingUiWords.stale};
 const result=read();
 if(result.problems?.length)return {ok:false,error:mountingUiError(result.problems)};
 if(result.changed)commit(base,result.project,mountingUiWords.title);
 return {ok:true,project:result.project};
}
export function mountingMarkButton(state,api,markId) {
 const mark=state.project?.marks.find(m=>m.id===markId);
 if(!mark||mark.kind==="comment")return null;
 return uiButton(mountingUiWords.title,{attrs:{"data-mounting-mark":markId},on:{click:()=>openMountingEditor(api,{kind:"mark",id:markId})}});
}
export function openMountingEditor(api,target,options={}) {
 const base=api.getState().project,entity=mountingEntity(base,target)||base?.openings?.find(o=>target.kind==="opening"&&o.id===target.id);
 if(!base||!entity)return null;
 const w=mountingUiWords,owner=target.kind==="mark"?mountingOwnerOf(base,entity):target;
 const schemeId=entity.schemeId||base.walls?.find(x=>x.id===entity.wallId)?.schemeId;
 const isCurtain=target.kind==="mark"?findType(base,entity.typeId)?.code==="КШ"||!!entity.curtainInstallation:target.kind==="object"&&(/curtain/i.test(entity.catalogKey||"")||!!entity.curtainInstallation);
 const sensor=target.kind==="mark"&&markDeviceOf(base,entity.id)?.services.some(s=>s.type==="ContactSensor");
 const pages=target.kind==="opening"?["sections"]:target.kind==="scheme"||target.kind==="outline"?["ceiling"]:["mount","connections",...(sensor?["control"]:[]),...(target.kind==="object"?["volumes"]:[]),...(isCurtain?["curtain"]:[]),"ceiling"];
 const body=uiEl("div",{class:"mounting-editor",attrs:{"data-mounting-editor":target.kind+":"+target.id}});
 const nav=uiEl("nav",{class:"mounting-tabs",attrs:{"aria-label":w.title}});
 const content=uiEl("div",{class:"mounting-content"}),error=uiEl("p",{class:"routing-error",attrs:{role:"alert"}});
 body.append(nav,content,error);
 const forms=new Map();let current=pages.includes(options.page)?options.page:pages[0],closed=false,modal;
 const editable=()=>appAllows("editMarks",api.getState());
 const close=()=>{closed=true;modal.close();};
 function show(page){
  current=page;
  if(!forms.has(page)){
   const form=uiEl("div",{class:"mounting-form",attrs:{"data-mounting-page":page}});
   const read={mount:mountForm,connections:connectionForm,ceiling:ceilingForm,sections:sectionForm,volumes:volumeForm,curtain:curtainForm,control:controlForm}[page](form);
   forms.set(page,{form,read});content.append(form);
   if(!editable())for(const input of form.querySelectorAll("input,select,textarea,button"))input.disabled=true;
  }
  for(const [key,value] of forms)value.form.hidden=key!==page;
  for(const button of nav.children){const on=button.dataset.page===page;button.classList.toggle("is-on",on);button.setAttribute("aria-pressed",String(on));}
  error.textContent="";
 }
 for(const page of pages)nav.append(uiButton(w[page],{attrs:{"data-page":page},on:{click:()=>show(page)}}));
 function save(){
  if(closed)return;
  for(const [page,{form,read}] of forms)for(const input of form.querySelectorAll("input,select,textarea"))if(!input.checkValidity()){show(page);read.reveal?.(input);input.reportValidity();return;}
  const result=mountingUiSave(api,base,()=>{
   let project=base;
   for(const {read} of forms.values()){const result=read(project);if(result.problems?.length)return {project:base,changed:false,problems:result.problems};project=result.project;}
   return {project,changed:project!==base,problems:[]};
  },options.commit||canvasCommit);
  if(!result.ok){error.textContent=result.error;return;}
  close();
 }
 const saveButton=uiButton(w.save,{class:"ui-btn ui-btn--accent",attrs:{"data-mounting-save":""},on:{click:save}});
 saveButton.disabled=!editable();
 modal=uiModal({title:w.title,body,actions:[uiButton(w.cancel,{on:{click:close}}),saveButton],onCancel:close});
 modal.card.classList.add("mounting-modal");
 modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-modal","true");modal.card.setAttribute("aria-label",w.title);
 show(current);
 return {...modal,save,saveButton};
 function ownerLink(form){
  mountingUiHint(form,w.owner);
  form.append(uiButton(w.ownerOpen,{on:{click:()=>{close();openMountingEditor(api,owner,{...options,page:current});}}}));
  return p=>({project:p,changed:false,problems:[]});
 }
 function controlForm(form){
  mountingUiHint(form,w.controlHint);
  const old=entity.device||{};
  const openings=(base.openings||[]).filter(o=>base.walls?.some(wall=>wall.id===o.wallId&&wall.schemeId===schemeId));
  const opening=mountingUiField(form,w.controlledOpening,mountingUiSelect([["",w.automatic],["none",w.noOpening],...openings.map(o=>[o.id,o.name||"#"+o.id])],old.doorId===null?"none":old.doorId||"","controlledOpening"));
  const box=uiEl("div");form.append(box);let selected;
  function refresh(){box.replaceChildren();selected=mountingUiField(box,w.controlledSection,mountingUiSelect([["",w.wholeOpening],...openingSectionsOf(base,opening.value).filter(s=>s.operation!=="fixed").map(s=>[s.id,s.label||"#"+s.id])],opening.value===old.doorId?old.sectionId:"","controlledSection"));selected.disabled=!opening.value||opening.value==="none";}
  opening.addEventListener("change",refresh);refresh();
  return p=>{
   const door=opening.value==="none"?null:opening.value||undefined,section=selected.disabled||!selected.value?null:selected.value;
   if(door===old.doorId&&section===(old.sectionId||null))return {project:p,changed:false,problems:[]};
   return setMarkOpeningSection(p,entity.id,door,section);
  };
 }
 function mountForm(form){
  if(owner.kind!==target.kind||owner.id!==target.id)return ownerLink(form);
  mountingUiHint(form,w.legacy);
  const old=entity.mounting,g=target.kind==="mark"?effectiveMarkGeometry(base,entity):effectiveObjectGeometry(base,entity);
  const summary=uiEl("dl",{class:"mounting-summary"});
  for(const [key,value] of [["bottom",g.bottomMm],["center",g.centerMm],["top",g.topMm]])summary.append(uiEl("dt",{text:w[key]}),uiEl("dd",{text:value==null?w.unknown:new Intl.NumberFormat("ru-RU",{maximumFractionDigits:1}).format(value)+" "+w.mm}));
  form.append(summary);
  const enable=uiEl("input",{type:"checkbox",attrs:{name:"mountingEnabled"}});enable.checked=!!old;mountingUiField(form,w.enabled,enable);
  const grid=uiEl("div",{class:"mounting-grid"});form.append(grid);
  const host=mountingUiField(grid,w.host,mountingUiSelect(mountingUiChoices(w.hosts),old?.host.kind||"free","hostKind"));
  const hostField=uiEl("div");grid.append(hostField);
  const part=mountingUiField(grid,w.part,mountingUiSelect(mountingUiChoices(w.parts),old?.host.part||"finished","part"));
  const face=mountingUiField(grid,w.face,mountingUiSelect(mountingUiChoices(w.faces),old?.host.face||"","surfaceFace"));
  const sectionBox=uiEl("div");grid.append(sectionBox);
  let hostId,section;
  const orientation=mountingUiField(grid,w.orientation,mountingUiSelect(mountingUiChoices(w.orientations),old?.orientation||g.orientation||"upright","orientation"));
  const rotation=mountingUiNumberField(grid,w.rotation,old?.turnDeg??0,"mountingTurn");
  const reference=mountingUiField(grid,w.reference,mountingUiSelect(mountingUiChoices(w.references),old?.elevation.reference||"floor","reference"));
  const anchor=mountingUiField(grid,w.anchor,mountingUiSelect(mountingUiChoices(w.anchors),old?.elevation.anchor||"center","anchor"));
  const offset=mountingUiNumberField(grid,w.offset,old?.elevation.offsetMm??g.centerMm,"offsetMm");
  const x=mountingUiNumberField(grid,w.x,old?.position?.xMm,"xMm"),y=mountingUiNumberField(grid,w.y,old?.position?.yMm,"yMm");
  const along=mountingUiNumberField(grid,w.along,old?.position?.alongMm,"alongMm"),normal=mountingUiNumberField(grid,w.normal,old?.position?.normalMm,"normalMm");
  const across=mountingUiNumberField(grid,w.across,old?.position?.acrossMm,"acrossMm");
  const source=mountingUiSource(grid,old?.source);
  function refreshSections(){
   const list=host.value==="opening"?openingSectionsOf(base,hostId.value):host.value==="objectSection"?(base.objectMountSections||[]).filter(s=>s.objectId===hostId.value):[];
   sectionBox.replaceChildren();section=mountingUiField(sectionBox,w.section,mountingUiSelect([["",w.none],...list.map(s=>[s.id,s.label||"#"+s.id])],old?.host.sectionId,"sectionId"));
   sectionBox.hidden=!["opening","objectSection"].includes(host.value);
  }
  function refreshHost(){
   const choices=host.value==="wall"?(base.walls||[]).filter(x=>x.schemeId===schemeId).map(x=>[x.id,x.name||"#"+x.id]):
    host.value==="opening"?(base.openings||[]).filter(x=>base.walls.some(a=>a.id===x.wallId&&a.schemeId===schemeId)).map(x=>[x.id,(strings.workshop.opening||w.host)+" #"+x.id]):
    host.value==="objectSection"?(base.schemeObjects||[]).filter(x=>x.schemeId===schemeId&&!(target.kind==="object"&&target.id===x.id)).map(x=>[x.id,x.name||x.catalogKey+" #"+x.id]):[[schemeId,w.wholeScheme]];
   hostField.replaceChildren();hostId=mountingUiField(hostField,w.hostObject,mountingUiSelect([["",w.none],...choices],old?.host.id||(["floor","ceiling"].includes(host.value)?schemeId:""),"hostId"));
   hostField.hidden=host.value==="free"||["floor","ceiling"].includes(host.value);
   hostId.addEventListener("change",refreshSections);part.parentElement.hidden=!["ceiling","opening"].includes(host.value);
   const partValue=part.value,allowed=host.value==="ceiling"?["finished","structural"]:["frame","sash","reveal"];
   part.replaceChildren(...allowed.map(key=>uiEl("option",{value:key,text:w.parts[key]})));part.value=allowed.includes(partValue)?partValue:allowed[0];
   face.parentElement.hidden=!["wall","opening"].includes(host.value);
   if(host.value==="opening"&&!["frame","sash","reveal"].includes(part.value))part.value="frame";
   if(host.value==="ceiling"&&!["finished","structural"].includes(part.value))part.value="finished";
   refreshSections();const surface=["wall","opening","objectSection"].includes(host.value);
   x.parentElement.hidden=surface;y.parentElement.hidden=surface;along.parentElement.hidden=!surface;normal.parentElement.hidden=!surface;across.parentElement.hidden=!surface;
  }
  refreshHost();host.addEventListener("change",refreshHost);
  const toggle=()=>{grid.hidden=!enable.checked;offset.required=enable.checked;};enable.addEventListener("change",toggle);toggle();
  return project=>{
   if(!enable.checked)return setEntityMounting(project,target,{mounting:null});
   const h={kind:host.value,...(host.value!=="free"?{id:hostId.value}:{})};
   if(["ceiling","opening"].includes(host.value))h.part=part.value;if(section?.value)h.sectionId=section.value;if(!face.parentElement.hidden&&face.value)h.face=face.value;
   const position={};for(const [k,input] of [["xMm",x],["yMm",y],["alongMm",along],["normalMm",normal],["acrossMm",across]])if(!input.parentElement.hidden&&mountingUiNumber(input)!=null)position[k]=mountingUiNumber(input);
   return setEntityMounting(project,target,{mounting:{...old,host:h,orientation:orientation.value,...(mountingUiNumber(rotation)||old?.turnDeg!=null?{turnDeg:mountingUiNumber(rotation)||0}:{}),position,elevation:{reference:reference.value,anchor:anchor.value,offsetMm:mountingUiNumber(offset)},source:source.value}});
  };
 }
 function connectionForm(form){
  mountingUiHint(form,w.connectionHint);const list=uiEl("div"),rows=[];form.append(list);
  function add(row={}){
   const item={row};rows.push(item);const card=mountingUiCard(list,row.label||w.connection,()=>rows.splice(rows.indexOf(item),1));
   const grid=uiEl("div",{class:"mounting-grid"});card.append(grid);
   const name=mountingUiField(grid,w.label,mountingUiInput(row.label,"label"));
   const ref=mountingUiField(grid,w.connectionRef,mountingUiSelect(mountingUiChoices(w.connectionRefs),row.reference||"body","connectionReference"));
   const x=mountingUiNumberField(grid,w.x,row.position?.xMm,"connectionX"),y=mountingUiNumberField(grid,w.y,row.position?.yMm,"connectionY"),z=mountingUiNumberField(grid,w.z,row.position?.zMm,"connectionZ");
   for(const input of [x,y,z])input.required=true;
   const source=mountingUiSource(grid,row.source);
   item.read=()=>({...row,label:name.value,reference:ref.value,position:{xMm:mountingUiNumber(x),yMm:mountingUiNumber(y),zMm:mountingUiNumber(z)},source:source.value});
  }
  for(const row of mountingConnectionsOf(base,target))add(row);
  form.append(uiButton(w.addConnection,{on:{click:()=>add()}}));
  return project=>setEntityMounting(project,target,{connectionPoints:rows.map(r=>r.read())});
 }
 function ceilingForm(form){
  mountingUiHint(form,w.ceilingHint);
  const targets=target.kind==="outline"?[[target.id,findRoom(base,entity.roomId)?.name||"#"+target.id]]:[["scheme:"+schemeId,w.wholeScheme],...(base.outlines||[]).filter(o=>o.schemeId===schemeId).map(o=>["outline:"+o.id,findRoom(base,o.roomId)?.name||"#"+o.id])];
  if(target.kind==="scheme")targets[0]=["scheme:"+target.id,w.wholeScheme];
  const area=mountingUiField(form,w.ceilingOwner,mountingUiSelect(targets,targets[0]?.[0],"ceilingOwner"));
  const rowsBox=uiEl("div");form.append(rowsBox);const areas=new Map();
  const render=()=>{
   const value=area.value;
   for(const [key,item] of areas)item.grid.hidden=key!==value;
   if(areas.has(value))return;
   const selected=target.kind==="outline"?target:{kind:value.split(":")[0],id:value.split(":")[1]};
   const old=mountingEntity(base,selected)?.ceiling;
   const grid=uiEl("div",{class:"mounting-grid"});rowsBox.append(grid);
   const finished=mountingUiNumberField(grid,w.finished,old?.finished?.heightMm,"finishedMm");const structural=mountingUiNumberField(grid,w.structural,old?.structural?.heightMm,"structuralMm");const drop=mountingUiNumberField(grid,w.drop,old?.dropMm,"dropMm");
   const parallel=uiEl("input",{type:"checkbox",attrs:{name:"parallel"}});parallel.checked=old?.parallel===true;mountingUiField(grid,w.parallel,parallel);
   const source=mountingUiSource(grid,old?.source);
   const read=()=>{const f=mountingUiNumber(finished),s=mountingUiNumber(structural),d=mountingUiNumber(drop);return f==null&&s==null&&d==null?null:{...old,...(f==null?{finished:null}:{finished:{heightMm:f}}),...(s==null?{structural:null}:{structural:{heightMm:s}}),dropMm:d,parallel:parallel.checked,source:source.value};};
   areas.set(value,{grid,selected,read});
  };
  area.addEventListener("change",render);render();
  const commit=project=>{
   let result={project,changed:false,problems:[]};
   for(const item of areas.values()){result=setEntityCeiling(result.project,item.selected,item.read());if(result.problems?.length)return result;}
   return result;
  };
  commit.reveal=input=>{for(const [key,item] of areas)if(item.grid.contains(input)){area.value=key;render();break;}};
  return commit;
 }
 function sectionForm(form){
  mountingUiHint(form,w.sectionHint);const list=uiEl("div"),rows=[];form.append(list);
  function add(row={}){
   const item={row};rows.push(item);const card=mountingUiCard(list,row.label||w.section,()=>rows.splice(rows.indexOf(item),1)),grid=uiEl("div",{class:"mounting-grid"});card.append(grid);
   const label=mountingUiField(grid,w.label,mountingUiInput(row.label,"sectionLabel"));
   const operation=mountingUiField(grid,w.operation,mountingUiSelect(mountingUiChoices(w.operations),row.operation||"","operation"));operation.required=true;
   const hinge=mountingUiField(grid,w.hinge,mountingUiSelect(mountingUiChoices(w.ends),row.hinge||"start","hinge"));
   const swing=mountingUiField(grid,w.swing,mountingUiSelect(mountingUiChoices(w.sides),row.swing||"left","swing"));
   const bounds={};for(const key of ["u0","u1","v0","v1"]){bounds[key]=mountingUiNumberField(grid,w[key],row.bounds?.[key]==null?key.endsWith("0")?0:100:row.bounds[key]*100,key);bounds[key].required=true;}
   const source=mountingUiSource(grid,row.source);
   const toggle=()=>{hinge.parentElement.hidden=operation.value==="fixed";swing.parentElement.hidden=operation.value==="fixed";};operation.addEventListener("change",toggle);toggle();
   item.read=()=>{const value={...row,label:label.value,operation:operation.value,bounds:Object.fromEntries(Object.entries(bounds).map(([k,input])=>[k,mountingUiNumber(input)/100])),source:source.value};delete value.hinge;delete value.swing;if(operation.value&&operation.value!=="fixed"){value.hinge=hinge.value;value.swing=swing.value;}return value;};
  }
  for(const row of openingSectionsOf(base,target.id))add(row);
  form.append(uiButton(w.addSection,{on:{click:()=>add()}}));
  return project=>setOpeningSections(project,target.id,rows.length?rows.map(r=>r.read()):null);
 }
 function volumeForm(form){
  mountingUiHint(form,w.volumeHint);const list=uiEl("div"),rows=[],places=[];let serial=0;form.append(list);
  const sectionList=uiEl("div");
  function addVolume(row={}){
   const draft={...row,id:row.id||"draft:"+(++serial)},item={row:draft};rows.push(item);
   const card=mountingUiCard(list,row.label||w.volumeKind,()=>{rows.splice(rows.indexOf(item),1);refreshChoices();}),grid=uiEl("div",{class:"mounting-grid"});card.append(grid);
   const label=mountingUiField(grid,w.label,mountingUiInput(row.label,"volumeLabel"));
   const kind=mountingUiField(grid,w.volumeKind,mountingUiSelect(mountingUiChoices(w.volumeKinds),row.kind||"solid","volumeKind"));
   const shape=mountingUiField(grid,w.shape,mountingUiSelect(mountingUiChoices(w.shapes),row.shape||"box","shape"));
   const x=mountingUiNumberField(grid,w.x,row.frame?.origin?.x??0,"volumeX"),y=mountingUiNumberField(grid,w.y,row.frame?.origin?.y??0,"volumeY"),z=mountingUiNumberField(grid,w.z,row.frame?.origin?.z??0,"volumeZ"),turn=mountingUiNumberField(grid,w.turn,row.frame?.turnDeg??0,"turnDeg");
   const width=mountingUiNumberField(grid,w.width,row.sizeMm?.x,"width"),depth=mountingUiNumberField(grid,w.depth,row.sizeMm?.y,"depth"),height=mountingUiNumberField(grid,w.height,row.sizeMm?.z,"height");
   const polygon=mountingUiField(grid,w.polygon,uiEl("textarea",{class:"ui-input",value:(row.polygonMm||[]).map(p=>p.x+"; "+p.y).join("\n"),attrs:{name:"polygon",rows:"4"}}));
   const bottom=mountingUiNumberField(grid,w.zBottom,row.zRangeMm?.bottom??0,"zBottom"),top=mountingUiNumberField(grid,w.zTop,row.zRangeMm?.top,"zTop");
   const source=mountingUiSource(grid,row.source);
   const toggle=()=>{const box=shape.value==="box";for(const input of [width,depth,height]){input.parentElement.hidden=!box;input.required=box;}for(const input of [polygon,bottom,top])input.parentElement.hidden=box;};shape.addEventListener("change",toggle);toggle();
   item.read=()=>{const result={...draft,label:label.value,kind:kind.value,shape:shape.value,frame:{origin:{x:mountingUiNumber(x),y:mountingUiNumber(y),z:mountingUiNumber(z)},turnDeg:mountingUiNumber(turn)},source:source.value};delete result.sizeMm;delete result.polygonMm;delete result.zRangeMm;
    if(shape.value==="box")result.sizeMm={x:mountingUiNumber(width),y:mountingUiNumber(depth),z:mountingUiNumber(height)};
    else {result.polygonMm=polygon.value.split("\n").filter(x=>x.trim()).map(line=>{const values=line.split(/[;,\s]+/).filter(Boolean).map(Number);return {x:values[0],y:values[1]};});result.zRangeMm={bottom:mountingUiNumber(bottom),top:mountingUiNumber(top)};}return result;};
   kind.addEventListener("change",refreshChoices);label.addEventListener("input",refreshChoices);
   refreshChoices();
  }
  function refreshChoices(){for(const item of places)item.refresh();}
  function addPlace(row={}){
   const item={row};places.push(item);const card=mountingUiCard(sectionList,row.label||w.section,()=>places.splice(places.indexOf(item),1)),grid=uiEl("div",{class:"mounting-grid"});card.append(grid);
   const label=mountingUiField(grid,w.label,mountingUiInput(row.label,"mountSectionLabel"));
   const surface=mountingUiField(grid,w.sectionSurface,mountingUiSelect(mountingUiChoices(w.faces),row.surface||"front","mountSurface"));
   const status=mountingUiField(grid,w.access,mountingUiSelect(mountingUiChoices(w.accessKinds),row.access?.status||"unknown","access"));
   const location=mountingUiField(grid,w.accessLocation,mountingUiInput(row.access?.location,"accessLocation"));
   const choices=uiEl("div",{class:"mounting-volume-choices"});card.append(choices);let selected=new Set([...(row.freeVolumeIds||[]),...(row.serviceVolumeIds||[])]);
   item.refresh=()=>{
    choices.replaceChildren();
    for(const r of rows.map(r=>r.read()).filter(r=>["free","service"].includes(r.kind))){
     const input=uiEl("input",{type:"checkbox"});input.checked=selected.has(r.id);input.addEventListener("change",()=>{if(input.checked)selected.add(r.id);else selected.delete(r.id);});
     mountingUiField(choices,w.volumeKinds[r.kind]+" · "+(r.label||r.id),input);
    }
   };
   item.read=()=>{const volumes=rows.map(r=>r.read());return {...row,label:label.value,surface:surface.value,freeVolumeIds:volumes.filter(r=>r.kind==="free"&&selected.has(r.id)).map(r=>r.id),serviceVolumeIds:volumes.filter(r=>r.kind==="service"&&selected.has(r.id)).map(r=>r.id),access:{...row.access,status:status.value,location:location.value}};};item.refresh();
  }
  for(const row of (base.objectVolumes||[]).filter(r=>r.objectId===target.id))addVolume(row);
  form.append(uiButton(w.addVolume,{on:{click:()=>addVolume()}}),uiEl("h4",{text:w.mountSections}),sectionList);
  for(const row of (base.objectMountSections||[]).filter(r=>r.objectId===target.id))addPlace(row);
  form.append(uiButton(w.addMountSection,{on:{click:()=>addPlace()}}));
  return project=>setObjectClearance(project,target.id,{volumes:rows.map(r=>r.read()),mountSections:places.map(r=>r.read())});
 }
 function curtainForm(form){
  if(owner.kind!==target.kind||owner.id!==target.id)return ownerLink(form);
  mountingUiHint(form,w.curtainHint);const old=entity.curtainInstallation;
  const enabled=uiEl("input",{type:"checkbox"});enabled.checked=!!old;mountingUiField(form,w.curtainEnable,enabled);
  const grid=uiEl("div",{class:"mounting-grid"});form.append(grid);
  const span=mountingUiField(grid,w.span,mountingUiSelect(mountingUiChoices(w.spans),old?.span.kind||"drawn","spanKind"));
  const motor=mountingUiField(grid,w.motor,mountingUiSelect(mountingUiChoices(w.motors),old?.motorSide||"unknown","motorSide"));
  const wallChoices=[["",w.none],...(base.walls||[]).filter(r=>r.schemeId===schemeId).map(r=>[r.id,r.name||"#"+r.id])];
  const start=mountingUiField(grid,w.startWall,mountingUiSelect(wallChoices,old?.span.start?.wallId,"startWall")),end=mountingUiField(grid,w.endWall,mountingUiSelect(wallChoices,old?.span.end?.wallId,"endWall"));
  const startFace=mountingUiField(grid,w.startFace,mountingUiSelect([["inside",w.innerFace],["left",w.faces.left],["right",w.faces.right]],old?.span.start?.face||"inside","startFace"));
  const endFace=mountingUiField(grid,w.endFace,mountingUiSelect([["inside",w.innerFace],["left",w.faces.left],["right",w.faces.right]],old?.span.end?.face||"inside","endFace"));
  const startOffset=mountingUiNumberField(grid,w.startSetback,old?.span.start?.setbackMm??0,"startSetback");const endOffset=mountingUiNumberField(grid,w.endSetback,old?.span.end?.setbackMm??0,"endSetback");
  const entry=mountingUiField(grid,w.connection,mountingUiSelect([["",w.none],...mountingConnectionsOf(base,target).map(c=>[c.id,c.label||"#"+c.id])],old?.connectionPointId,"curtainEntry"));
  const niche=mountingUiField(grid,w.niche,mountingUiSelect([["",w.none],...(base.schemeObjects||[]).filter(o=>o.schemeId===schemeId).map(o=>[o.id,o.name||o.catalogKey+" #"+o.id])],old?.nicheHost,"nicheHost"));
  const list=uiEl("div"),rows=[];form.append(list);
  function add(row={}){
   const item={row};rows.push(item);const card=mountingUiCard(list,row.label||w.row,()=>rows.splice(rows.indexOf(item),1)),fields=uiEl("div",{class:"mounting-grid"});card.append(fields);
   const label=mountingUiField(fields,w.label,mountingUiInput(row.label||w.row,"rowLabel")),inputs={};
   for(const [key,title] of [["offsetMm","rowOffset"],["fabricDropMm","fabricDrop"],["fabricThicknessMm","fabricThickness"],["stackStartMm","stackStart"],["stackEndMm","stackEnd"],["stackProjectionMm","stackProjection"]])inputs[key]=mountingUiNumberField(fields,w[title],row[key]??(key==="offsetMm"?0:null),key);
   const source=mountingUiSource(fields,row.source);item.read=()=>({...row,label:label.value,...Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,mountingUiNumber(i)])),source:source.value});
  }
  for(const row of curtainRowsOf(base,target))add(row);
  const addButton=uiButton(w.addRow,{on:{click:()=>add()}});form.append(addButton);
  const toggle=()=>{grid.hidden=!enabled.checked;list.hidden=!enabled.checked;addButton.hidden=!enabled.checked;for(const input of [start,end,startOffset,endOffset,startFace,endFace])input.parentElement.hidden=span.value!=="betweenWalls";};enabled.addEventListener("change",toggle);span.addEventListener("change",toggle);toggle();
  return project=>setCurtainInstallation(project,target,{installation:enabled.checked?{...old,span:span.value==="drawn"?{kind:"drawn"}:{kind:"betweenWalls",start:{wallId:start.value,face:startFace.value,setbackMm:mountingUiNumber(startOffset)},end:{wallId:end.value,face:endFace.value,setbackMm:mountingUiNumber(endOffset)}},motorSide:motor.value,...(entry.value?{connectionPointId:entry.value}:Object.hasOwn(old||{},"connectionPointId")?{connectionPointId:null}:{}),...(niche.value?{nicheHost:niche.value}:Object.hasOwn(old||{},"nicheHost")?{nicheHost:null}:{})}:null,rows:enabled.checked?rows.map(r=>r.read()):[]});
 }
}
