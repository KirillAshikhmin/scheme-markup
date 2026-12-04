import {equipmentProjectStamp} from "../equipmentProject.js";
import {strings,text} from "../strings.js";
import {appAllows} from "../app.js";
import {canvasCommit} from "../canvas.js";
import {addEquipmentUnit,updateEquipmentUnit,applyEquipmentBoardPatch} from "../model.js";
import {equipmentBoardReports} from "../equipmentBoardRead.js";
import {uiEl,uiField,uiButton,uiIconButton,uiModal,uiConfirm} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiNumber,equipmentUiChoices,equipmentUiEvidence,equipmentUiMount,equipmentUiIssues} from "./equipmentForm.js";
const equipmentBoardsWords=strings.equipmentBoards;
function equipmentBoardUiNumber(form,key,value,options={}) {const control=equipmentUiInput(value,key,{type:"number",min:"0",step:"any",...options});form.append(uiField(equipmentBoardsWords[key],control));return control;}
function equipmentBoardUiText(form,key,value) {const control=equipmentUiInput(value,key);form.append(uiField(equipmentBoardsWords[key],control));return control;}
function equipmentBoardUiConditions(form,prior={}) {
 const w=equipmentBoardsWords;
 const ambient=equipmentBoardUiNumber(form,"ambientC",prior?.ambientC,{min:"-100"});
 const ventilation=equipmentUiSelect(equipmentUiChoices(w.ventilations),prior?.ventilation,"ventilation");
 form.append(uiField(w.ventilation,ventilation));const loadCase=equipmentBoardUiText(form,"loadCase",prior?.loadCase);
 return ()=>({...prior,ambientC:equipmentUiNumber(ambient),ventilation:ventilation.value||null,loadCase:loadCase.value.trim()||null});
}
function equipmentBoardUiBox(title){return uiEl("fieldset",{class:"equipment-project__fields equipment-project__fields--columns"},uiEl("legend",{text:title}));}
export function openEquipmentMounting(api,unitId) {
 const project=api.getState().project,current=project.equipmentUnits?.find(row=>row.id===unitId);if(!current)return;
 const w=equipmentBoardsWords,form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-mounting":unitId}});
 const mounting=equipmentBoardUiBox(w.mounting),values={};
 for(const field of ["profile","orientation"])values[field]=equipmentBoardUiText(mounting,field,current.mounting?.[field]);
 for(const field of ["widthModules","widthMm","depthMm","clearanceBeforeMm","clearanceAfterMm"])values[field]=equipmentBoardUiNumber(mounting,field,current.mounting?.[field]);
 mounting.append(uiEl("p",{class:"equipment-project__hint",text:w.mountHint}));
 const mountingEvidence=equipmentUiEvidence(mounting,current.mounting?.evidence);
 const thermal=equipmentBoardUiBox(w.thermal);
 const method=equipmentUiSelect(equipmentUiChoices(w.lossMethods),current.thermal?.method,"thermal.method");thermal.append(uiField(w.lossMethod,method));
 const loss=equipmentBoardUiNumber(thermal,"lossW",current.thermal?.lossW);
 const conditions=equipmentBoardUiConditions(thermal,current.thermal?.conditions),evidence=equipmentUiEvidence(thermal,current.thermal?.evidence);
 loss.disabled=method.value!=="declared";method.addEventListener("change",()=>{loss.disabled=method.value!=="declared";});
 thermal.append(uiEl("p",{class:"equipment-project__hint",text:w.heatHint}));form.append(mounting,thermal);
 return equipmentUiMount(api,{project,title:w.mounting+" · "+current.label,form,read:()=>{
  const data={...current.mounting,evidence:mountingEvidence()};for(const [field,control]of Object.entries(values))data[field]=["profile","orientation"].includes(field)?control.value.trim()||null:equipmentUiNumber(control);
  return updateEquipmentUnit(project,unitId,{mounting:data,thermal:method.value?{...current.thermal,method:method.value,lossW:method.value==="declared"?equipmentUiNumber(loss):null,conditions:conditions(),evidence:evidence()}:null});
 }});
}
export function openEquipmentBoard(api,boardId=null) {
 const project=api.getState().project,current=project.equipmentBoards?.find(row=>row.id===boardId);if(boardId&&!current)return;
 const w=equipmentBoardsWords,b=strings.equipmentProject,form=uiEl("form",{class:"equipment-project__form equipment-project__form--columns",attrs:{"data-equipment-board":boardId||"new"}});
 const label=equipmentUiInput(current?.label,"board.label",{required:""});
 const enclosure=equipmentUiSelect([["new",w.newEnclosure],...(project.equipmentUnits||[]).filter(row=>row.kind==="enclosure").map(row=>[row.id,row.label||row.id])],current?.enclosureUnitId||"new","board.enclosureUnitId");
 form.append(uiField(b.label,label),uiField(w.enclosure,enclosure));
 const reserveBox=equipmentBoardUiBox(w.reserve),rules=[];
 const noReserve=uiEl("input",{type:"checkbox",attrs:{name:"reserve.none"}});noReserve.checked=Array.isArray(current?.reserve)&&current.reserve.length===0;
 const noReserveField=uiEl("label",{class:"equipment-project__choice"},[noReserve,uiEl("span",{text:w.reserveNone})]);
 const updateReserveChoice=()=>{noReserveField.hidden=rules.some(row=>!row.removed);if(noReserveField.hidden)noReserve.checked=false;};
 reserveBox.append(noReserveField,uiEl("p",{class:"equipment-project__hint",text:w.reserveUnknownHint}));
 const addRule=(old={})=>{
  const box=uiEl("div",{class:"equipment-project__fields equipment-project__wide"}),scope=equipmentUiSelect(equipmentUiChoices(w.scopes),old.scope||"board","reserve.scope");
  const rail=equipmentUiSelect([["",w.noRail],...(project.equipmentBoardRails||[]).filter(row=>row.boardId===boardId).map(row=>[row.id,row.label||row.id])],old.railId,"reserve.railId");
  const kind=equipmentUiSelect(equipmentUiChoices(w.units),old.kind||"modules","reserve.kind"),value=equipmentUiInput(old.value,"reserve.value",{type:"number",min:"0",step:"any"});
  const basis=equipmentUiSelect([["",b.none],["modules",w.units.modules],["mm",w.units.mm]],old.unit,"reserve.unit");
  const rounding=equipmentUiSelect(equipmentUiChoices(w.roundings),old.rounding,"reserve.rounding");
  const row={old,scope,rail,kind,value,basis,rounding,removed:false};
  box.append(uiField(w.scope,scope),uiField(w.rail,rail),uiField(w.positionUnit,kind),uiField(w.reserveValue,value),uiField(w.basis,basis),uiField(w.rounding,rounding),uiIconButton("trash",{title:b.remove,on:{click:()=>{row.removed=true;box.remove();updateReserveChoice();}}}));
  row.evidence=equipmentUiEvidence(box,old.evidence);rules.push(row);reserveBox.append(box);updateReserveChoice();
 };
 for(const rule of current?.reserve||[])addRule(rule);
 reserveBox.append(uiButton(w.addReserve,{on:{click:()=>addRule()}}));form.append(reserveBox);
 const thermal=equipmentBoardUiBox(w.thermal),limit=equipmentBoardUiNumber(thermal,"limitW",current?.thermal?.limitW);
 const conditions=equipmentBoardUiConditions(thermal,current?.thermal?.conditions);
 const thermalEvidence=equipmentUiEvidence(thermal,current?.thermal?.evidence);
 thermal.append(uiEl("p",{class:"equipment-project__hint",text:w.heatHint}));form.append(thermal);
 const access=equipmentBoardUiBox(w.access);
 const accessWords=strings.electricalProject;
 const status=equipmentUiSelect(equipmentUiChoices(accessWords.accessStates),current?.serviceAccess?.status||"unknown","access.status");
 const location=equipmentUiInput(current?.serviceAccess?.location,"access.location"),note=equipmentUiInput(current?.serviceAccess?.note,"access.note");
 access.append(uiField(w.access,status),uiField(accessWords.accessLocation,location),uiField(accessWords.accessNote,note),uiEl("p",{class:"equipment-project__hint",text:w.accessHint}));form.append(access);
 const evidence=equipmentUiEvidence(form,current?.evidence);
 return equipmentUiMount(api,{project,title:boardId?w.edit:w.add,form,read:()=>{
  let candidate=project,unitId=enclosure.value;
  if(unitId==="new"){const made=addEquipmentUnit(project,{label:label.value.trim(),kind:"enclosure",procurement:{mode:"unknown"}});if(!made.changed)return made;candidate=made.project;unitId=made.unit.id;}
  const reserve=rules.filter(row=>!row.removed).map(row=>({...row.old,scope:row.scope.value,railId:row.scope.value==="rail"?row.rail.value||null:null,kind:row.kind.value,value:equipmentUiNumber(row.value),unit:row.basis.value||null,rounding:row.rounding.value||null,evidence:row.evidence()}));
  const data={...(current||{}),label:label.value.trim(),enclosureUnitId:unitId,reserve:reserve.length?reserve:noReserve.checked?[]:null,thermal:{...current?.thermal,method:"declaredBudget",limitW:equipmentUiNumber(limit),conditions:conditions(),evidence:thermalEvidence()},serviceAccess:{...current?.serviceAccess,status:status.value,location:location.value.trim(),note:note.value.trim()},evidence:evidence()};
  return applyEquipmentBoardPatch(candidate,{put:{equipmentBoards:[data]}});
 }});
}
export function openEquipmentBoardRail(api,boardId,railId=null) {
 const project=api.getState().project,current=project.equipmentBoardRails?.find(row=>row.id===railId);if(railId&&!current)return;
 const w=equipmentBoardsWords,b=strings.equipmentProject,form=uiEl("form",{class:"equipment-project__form equipment-project__form--columns",attrs:{"data-equipment-rail":railId||"new"}});
 const label=equipmentUiInput(current?.label,"rail.label",{required:""});form.append(uiField(b.label,label));
 const controls={};for(const field of ["capacityModules","modulePitchMm","usableLengthMm","usableDepthMm"])controls[field]=equipmentBoardUiNumber(form,field,current?.[field]);
 for(const field of ["mountingProfile","orientation"])controls[field]=equipmentBoardUiText(form,field,current?.[field]);
 const keepoutBox=equipmentBoardUiBox(w.keepouts),known=uiEl("input",{type:"checkbox"});known.checked=Array.isArray(current?.keepouts);
 keepoutBox.append(uiEl("label",{class:"equipment-project__choice equipment-project__wide"},[known,uiEl("span",{text:w.keepoutsKnown})]));
 const keepouts=[];
 const addKeepout=(old={})=>{
  const box=uiEl("div",{class:"equipment-project__endpoint equipment-project__wide"});
  const unit=equipmentUiSelect([["modules",w.units.modules],["mm",w.units.mm]],old.unit||"modules","keepout.unit"),start=equipmentUiInput(old.start,"keepout.start",{type:"number",min:"0",step:"any"}),end=equipmentUiInput(old.end,"keepout.end",{type:"number",min:"0",step:"any"});
  const row={old,unit,start,end,removed:false};keepouts.push(row);box.append(uiField(w.positionUnit,unit),uiField(w.start,start),uiField(w.end,end),uiIconButton("trash",{title:b.remove,on:{click:()=>{row.removed=true;box.remove();}}}));keepoutBox.append(box);
 };
 for(const row of current?.keepouts||[])addKeepout(row);keepoutBox.append(uiButton(w.keepoutAdd,{on:{click:()=>{known.checked=true;addKeepout();}}}));form.append(keepoutBox);
 const evidence=equipmentUiEvidence(form,current?.evidence);
 return equipmentUiMount(api,{project,title:railId?w.rail:w.addRail,form,read:()=>{
  const row={...current,boardId,label:label.value.trim(),evidence:evidence(),keepouts:known.checked?keepouts.filter(row=>!row.removed).map(row=>({...row.old,unit:row.unit.value,start:equipmentUiNumber(row.start),end:equipmentUiNumber(row.end)})):null};
  for(const [field,control]of Object.entries(controls))row[field]=["mountingProfile","orientation"].includes(field)?control.value.trim()||null:equipmentUiNumber(control);
  return applyEquipmentBoardPatch(project,{put:{equipmentBoardRails:[row]}});
 }});
}
export function openEquipmentBoardAllocation(api,boardId,id=null) {
 const project=api.getState().project,current=project.equipmentBoardAllocations?.find(row=>row.id===id);if(id&&!current)return;
 const w=equipmentBoardsWords,b=strings.equipmentProject,form=uiEl("form",{class:"equipment-project__form equipment-project__form--columns",attrs:{"data-equipment-allocation":id||"new"}});
 const owner=project.equipmentBoards?.find(row=>row.id===boardId);
 const unit=equipmentUiSelect([["",b.choose],...(project.equipmentUnits||[]).filter(row=>row.id!==owner?.enclosureUnitId).map(row=>[row.id,row.label||row.id])],current?.unitId,"allocation.unitId");unit.required=true;
 const rail=equipmentUiSelect([["",w.noRail],...(project.equipmentBoardRails||[]).filter(row=>row.boardId===boardId).map(row=>[row.id,row.label||row.id])],current?.railId,"allocation.railId");
 const kind=equipmentUiSelect([["modules",w.units.modules],["mm",w.units.mm]],current?.positionMm!=null||current?.spanMm!=null?"mm":"modules","allocation.unit");
 const start=equipmentUiInput(current?.startModule??current?.positionMm,"allocation.start",{type:"number",min:"0",step:"any"}),span=equipmentUiInput(current?.spanModules??current?.spanMm,"allocation.span",{type:"number",min:"0",step:"any"});
 form.append(uiField(b.unit,unit),uiField(w.rail,rail),uiField(w.positionUnit,kind),uiField(w.start,start),uiField(w.span,span));
 const orientation=equipmentBoardUiText(form,"orientation",current?.orientation),evidence=equipmentUiEvidence(form,current?.evidence);
 return equipmentUiMount(api,{project,title:id?w.allocations:w.addAllocation,form,read:()=>applyEquipmentBoardPatch(project,{put:{equipmentBoardAllocations:[{...current,boardId,unitId:unit.value,railId:rail.value||null,startModule:kind.value==="modules"?equipmentUiNumber(start):null,spanModules:kind.value==="modules"?equipmentUiNumber(span):null,positionMm:kind.value==="mm"?equipmentUiNumber(start):null,spanMm:kind.value==="mm"?equipmentUiNumber(span):null,orientation:orientation.value.trim()||null,evidence:evidence()}]}})});
}
export async function equipmentBoardUiRemove(api,kind,row,options={}) {
 if(!appAllows("editMarks",api.getState()))return;
 const captured=api.getState().project;
 const removalStamp=equipmentProjectStamp(captured);
 const w=equipmentBoardsWords,b=strings.equipmentProject;
 const message=kind==="equipmentBoards"?w.removeBoardHint:kind==="equipmentBoardRails"?w.removeRailHint:w.removeAllocationHint;
 if(!await (options.confirm||uiConfirm)({title:b.removeTitle,message,confirmLabel:b.remove}))return;
 if(!appAllows("editMarks",api.getState())||api.getState().project!==captured||equipmentProjectStamp(captured)!==removalStamp){api.notify(text("equipmentProject.problems.stale"),"error");return;}
 const project=captured,patch={remove:{[kind]:[row.id]}};
 if(kind==="equipmentBoards")for(const key of ["equipmentBoardRails","equipmentBoardAllocations"])patch.remove[key]=(project[key]||[]).filter(item=>item.boardId===row.id).map(item=>item.id);
 if(kind==="equipmentBoardRails") {
  const board=project.equipmentBoards?.find(item=>item.id===row.boardId);
  patch.put={equipmentBoardAllocations:(project.equipmentBoardAllocations||[]).filter(item=>item.railId===row.id).map(item=>({...item,railId:null}))};
  if(board?.reserve?.some(rule=>rule.railId===row.id))patch.put.equipmentBoards=[{...board,reserve:board.reserve.map(rule=>rule.railId===row.id?{...rule,railId:null}:rule)}];
 }
 const result=applyEquipmentBoardPatch(project,patch);
 if(result.problems.length){api.notify(equipmentUiIssues(result.problems),"error");return;}
 if(result.changed)(options.commit||canvasCommit)(project,result.project,b.remove);
}
function equipmentBoardUiTable(headers,rows) {
 const body=uiEl("tbody");for(const row of rows)body.append(uiEl("tr",{},row.map(value=>uiEl("td",{},value instanceof globalThis.Node?value:uiEl("span",{text:value})))));
 return uiEl("div",{class:"equipment-project__table-scroll"},uiEl("table",{class:"equipment-project__table"},[uiEl("thead",{},uiEl("tr",{},headers.map(label=>uiEl("th",{text:label,attrs:{scope:"col"}})))),body]));
}
function equipmentBoardUiAmount(value){return Number.isFinite(value)?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(value):strings.equipmentProject.unknown;}
export function equipmentBoardsSection(api,options={}) {
 const project=api.getState().project,w=equipmentBoardsWords,b=strings.equipmentProject,statuses=strings.equipmentConnections.statuses;
 const section=uiEl("section",{class:"equipment-project"});
 section.append(uiEl("h4",{text:w.title}),uiButton(w.add,{on:{click:()=>openEquipmentBoard(api)}}));
 const reports=equipmentBoardReports(project).filter(report=>(!options.boardId||report.boardId===options.boardId)&&(!options.unitId||project.equipmentBoards?.find(row=>row.id===report.boardId)?.enclosureUnitId===options.unitId||project.equipmentBoardAllocations?.some(row=>row.boardId===report.boardId&&row.unitId===options.unitId)));
 if(!reports.length)section.append(uiEl("p",{class:"panel__empty",text:options.unitId?w.noBoard:w.empty}));
 for(const report of reports){
  const board=project.equipmentBoards.find(row=>row.id===report.boardId);
  const box=uiEl("section",{class:"equipment-project"});
  box.append(uiEl("h4",{text:board.label}),uiEl("div",{class:"equipment-project__actions"},[uiButton(w.edit,{on:{click:()=>openEquipmentBoard(api,board.id)}}),uiButton(w.addRail,{on:{click:()=>openEquipmentBoardRail(api,board.id)}}),uiButton(w.addAllocation,{on:{click:()=>openEquipmentBoardAllocation(api,board.id)}}),uiIconButton("trash",{title:b.remove,on:{click:()=>equipmentBoardUiRemove(api,"equipmentBoards",board)}})]));
  box.append(uiEl("p",{class:"equipment-project__hint",text:[w.capacity+": "+statuses[report.capacity.status],w.fit+": "+statuses[report.continuousFit.status],w.reserve+": "+statuses[report.reserve.status]].join(" · ")}));
  const railRows=report.rails.map(row=>{const rail=project.equipmentBoardRails.find(rail=>rail.id===row.id);return [rail?.label||row.id,w.units[row.unit]||b.unknown,equipmentBoardUiAmount(row.capacity),equipmentBoardUiAmount(row.occupied),equipmentBoardUiAmount(row.free),uiEl("div",{class:"equipment-project__actions"},[uiButton(b.edit,{on:{click:()=>openEquipmentBoardRail(api,board.id,row.id)}}),uiIconButton("trash",{title:b.remove,on:{click:()=>equipmentBoardUiRemove(api,"equipmentBoardRails",rail)}})])];});
  if(railRows.length)box.append(equipmentBoardUiTable([w.rail,w.positionUnit,w.capacity,w.occupied,w.free,""],railRows));
  const allocations=(project.equipmentBoardAllocations||[]).filter(row=>row.boardId===board.id);
  const rows=allocations.map(row=>{
   const unit=project.equipmentUnits?.find(unit=>unit.id===row.unitId),rail=project.equipmentBoardRails?.find(rail=>rail.id===row.railId);
   const actions=uiEl("div",{class:"equipment-project__actions"},[uiButton(b.edit,{on:{click:()=>openEquipmentBoardAllocation(api,board.id,row.id)}}),uiButton(w.shortMounting,{on:{click:()=>openEquipmentMounting(api,row.unitId)}}),uiIconButton("trash",{title:b.remove,on:{click:()=>equipmentBoardUiRemove(api,"equipmentBoardAllocations",row)}})]);
   for(const line of project.routingLines||[])if(options.onGroup&&line.settings?.protectionUnitId===row.unitId)actions.append(uiButton(line.settings?.powerGroup?.designation||line.label,{on:{click:()=>options.onGroup(line.id)}}));
   return [unit?.label||b.missing,rail?.label||w.noRail,equipmentBoardUiAmount(row.startModule??row.positionMm),equipmentBoardUiAmount(row.spanModules??row.spanMm),row.startModule!=null||row.spanModules!=null?w.units.modules:w.units.mm,actions];
  });
  if(rows.length)box.append(uiEl("h5",{text:w.allocations}),equipmentBoardUiTable([b.unit,w.rail,w.start,w.span,w.positionUnit,""],rows));
  box.append(uiEl("h5",{text:w.thermal}),equipmentBoardUiTable([w.knownLossW,w.unknownLosses,w.limitW,b.dataStatus],[[equipmentBoardUiAmount(report.heat.knownLossW),String(report.heat.unknownUnitIds.length),equipmentBoardUiAmount(report.heat.limitW),statuses[report.heat.status]]]),uiEl("p",{class:"equipment-project__hint",text:w.heatHint}));
  box.append(uiEl("p",{class:"equipment-project__hint",text:w.access+": "+statuses[report.access.status]+" · "+w.geometryAccess+": "+w.geometryStatuses[report.access.geometryStatus]}));
  if(report.problems.length){const details=uiEl("details",{},uiEl("summary",{text:strings.electricalProject.checks}));for(const issue of report.problems)details.append(uiEl("p",{text:text(issue.messageKey,issue.args)}));box.append(details);}
  section.append(box);
 }
 return section;
}
export function openEquipmentBoardsWindow(api,options={}) {
 const body=uiEl("div",{class:"equipment-project__content"});let modal;
 const render=()=>{body.replaceChildren(equipmentBoardsSection(api,options));if(!appAllows("editMarks",api.getState()))for(const control of body.querySelectorAll("button,input,select"))control.disabled=true;};
 const unsubscribe=api.subscribe((_state,changed)=>{if("project" in changed)render();});
 const close=()=>{unsubscribe();modal.close();};
 modal=uiModal({title:equipmentBoardsWords.title,body,actions:[uiButton(strings.dialog.close,{on:{click:close}})],onCancel:()=>unsubscribe()});modal.card.classList.add("equipment-project-window");render();return modal;
}
