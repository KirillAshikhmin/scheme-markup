import {openEquipmentMounting} from "./equipmentBoards.js";
import {equipmentTrackFields} from "./equipmentTrack.js";
import {openEquipmentElectrical,openEquipmentFunctionElectrical} from "./equipmentElectrical.js";
import {equipmentScheduleTable} from "../tables.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiNumber,equipmentUiChoices,equipmentUiIssues,equipmentUiQuantity,equipmentUiModelField,equipmentUiEvidence,equipmentUiMount} from "./equipmentForm.js";
import {equipmentSchedule} from "../equipmentRead.js";
import {appAllows} from "../app.js";
import {canvasCommit} from "../canvas.js";
import {strings,text} from "../strings.js";
import {equipmentProjectStamp} from "../equipmentProject.js";
import {
  applyEquipmentPatch,applyEquipmentResolution,prepareEquipmentResolution,
  addEquipmentFunction,updateEquipmentFunction,deleteEquipmentFunction,
  addEquipmentKit,updateEquipmentKit,deleteEquipmentKit,
  addEquipmentSelection,updateEquipmentSelection,deleteEquipmentSelection,
  updateEquipmentUnit,deleteEquipmentUnit,labelOf,findEquipment,
} from "../model.js";
import {uiEl,uiField,uiButton,uiIconButton,uiModal,uiConfirm} from "./ui.js";
import {openEquipmentPicker} from "./equipmentPicker.js";
import {openMarkPicker} from "./markControls.js";

const equipmentUiWords=strings.equipmentProject;
function equipmentUiLocation(project,form,prior={},defaultMarkId) {
  const current={markId:prior?.markId||defaultMarkId||"",routingNodeId:prior?.routingNodeId||"",objectId:prior?.objectId||""};
  const initial=["markId","routingNodeId","objectId"].find(key=>current[key])||"none";
  const kind=equipmentUiSelect(equipmentUiChoices(equipmentUiWords.locationKinds),initial,"location.kind");
  const mark=uiButton(current.markId?labelOf(project,current.markId):strings.equipment.placeChoose,{class:"ui-btn ui-btn--wide",on:{click:async()=>{
    const chosen=await openMarkPicker(project,{title:equipmentUiWords.location,multiple:false,chosen:current.markId?[current.markId]:[]});
    if(chosen?.length){current.markId=chosen[0];mark.textContent=labelOf(project,current.markId);}
  }}});
  const node=equipmentUiSelect([["",equipmentUiWords.none],...(project.routingNodes||[]).map(row=>[row.id,row.label||row.id])],current.routingNodeId,"location.routingNodeId");
  const object=equipmentUiSelect([["",equipmentUiWords.none],...(project.schemeObjects||[]).map(row=>[row.id,row.label||row.name||project.schemeObjectKinds?.find(kind=>kind.id===row.kindId)?.name||row.id])],current.objectId,"location.objectId");
  const fields={markId:uiField(equipmentUiWords.locationKinds.markId,mark),routingNodeId:uiField(equipmentUiWords.locationKinds.routingNodeId,node),objectId:uiField(equipmentUiWords.locationKinds.objectId,object)};
  const refresh=()=>{for(const [key,field]of Object.entries(fields))field.hidden=kind.value!==key;};
  kind.addEventListener("change",refresh);refresh();
  form.append(uiField(equipmentUiWords.location,kind),...Object.values(fields));
  return ()=>kind.value==="none"?null:{...prior,markId:null,routingNodeId:null,objectId:null,[kind.value]:kind.value==="markId"?current.markId:kind.value==="routingNodeId"?node.value:object.value};
}
export function openEquipmentUnit(api,id=null,options={}) {
  const project=api.getState().project;
  const current=project.equipmentUnits?.find(row=>row.id===id);
  if(id&&!current)return;
  const w=equipmentUiWords;
  const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-unit":id||"new"}});
  const label=equipmentUiInput(current?.label,"unit.label",{required:""});
  const kind=equipmentUiSelect(equipmentUiChoices(w.unitKinds),current?.kind||options.kind||"device","unit.kind");
  const model=equipmentUiModelField(project,current?.equipmentId);
  form.append(uiField(w.label,label),uiField(w.kind,kind),model.field);
  const location=equipmentUiLocation(project,form,current?.location,options.markId);
  const lengthBox=uiEl("fieldset",{class:"equipment-project__fields"});
  const lengthSource=equipmentUiSelect(equipmentUiChoices(w.lengthSources),current?.measurement?.lengthSource?.kind||"explicit","measurement.source");
  const length=equipmentUiInput(current?.measurement?.lengthMm,"measurement.lengthMm",{type:"number",min:"0",step:"any"});
  const lengthField=uiField(w.lengthMm,length);
  const sectionChoices=(project.routingLedSections||[]).map(row=>({id:row.id,label:row.label||labelOf(project,row.markId)||row.id}));
  const sections=equipmentUiChecklist(sectionChoices,current?.measurement?.lengthSource?.sectionIds||[],"sections");
  const sectionsField=uiField(w.sectionIds,sections.element);
  let railMarkId=current?.measurement?.lengthSource?.markId||"";
  const rail=uiButton(railMarkId?labelOf(project,railMarkId):w.choose,{on:{click:async()=>{
    const chosen=await openMarkPicker(project,{title:w.railMark,multiple:false,chosen:railMarkId?[railMarkId]:[]});
    if(chosen?.length){railMarkId=chosen[0];rail.textContent=labelOf(project,railMarkId);}
  }}});
  const railField=uiField(w.railMark,rail);
  lengthBox.append(uiEl("legend",{text:w.lengthSource}),uiField(w.lengthSource,lengthSource),lengthField,sectionsField,railField);
  const mode=equipmentUiSelect(equipmentUiChoices(w.procurementKinds),current?.procurement?.mode||"unknown","procurement.mode");
  const reserveKind=equipmentUiSelect(equipmentUiChoices(w.reserveKinds),current?.procurement?.reserve?.kind||"pieces","procurement.reserve.kind");
  const reserve=equipmentUiInput(current?.procurement?.reserve?.value,"procurement.reserve.value",{type:"number",min:"0",step:"any"});
  const pack=equipmentUiInput(current?.procurement?.packaging?.size,"procurement.packaging",{type:"number",min:"0.001",step:"any"});
  const refresh=()=>{
    lengthBox.hidden=kind.value!=="linearMaterial";
    lengthField.hidden=lengthSource.value!=="explicit";sectionsField.hidden=lengthSource.value!=="ledSections";railField.hidden=lengthSource.value!=="railPath";
    const allowed=kind.value==="linearMaterial"?["lengthMm","percent"]:["pieces"];
    for(const option of reserveKind.options)option.disabled=!allowed.includes(option.value);
    if(!allowed.includes(reserveKind.value))reserveKind.value=allowed[0];
    reserve.step=kind.value==="linearMaterial"?"any":"1";pack.step=reserve.step;
  };
  kind.addEventListener("change",refresh);lengthSource.addEventListener("change",refresh);refresh();
  form.append(lengthBox,uiField(w.procurement,mode),uiField(w.reserveKind,reserveKind),uiField(w.reserveValue,reserve),uiField(w.packaging,pack),uiEl("p",{class:"equipment-project__hint",text:w.packagingHint}));
  const track=equipmentTrackFields(project,form,current,kind);
  const evidence=equipmentUiEvidence(form,current?.evidence);
  const count=equipmentUiInput(1,"unit.count",{type:"number",min:"1",max:"1000",step:"1"});
  if(!id)form.append(uiField(w.countUnits,count),uiEl("p",{class:"equipment-project__hint",text:w.quantityHint}));
  return equipmentUiMount(api,{project,title:current?w.edit+" · "+current.label:w.addUnit,form,read:()=>{
    const linear=kind.value==="linearMaterial";
    const measurement=linear?{kind:"length",lengthMm:lengthSource.value==="explicit"?equipmentUiNumber(length):null,lengthSource:{kind:lengthSource.value,sectionIds:lengthSource.value==="ledSections"?sections.values():null,markId:lengthSource.value==="railPath"?railMarkId:null}}:{kind:"piece",lengthMm:null,lengthSource:null};
    const input={...track(),label:label.value.trim(),kind:kind.value,equipmentId:model.id()||null,location:location(),measurement,procurement:{mode:mode.value,reserve:{kind:reserveKind.value,value:equipmentUiNumber(reserve)},packaging:equipmentUiNumber(pack)==null?null:{unit:linear?"lengthMm":"piece",size:equipmentUiNumber(pack)}},evidence:evidence()};
    if(id)return updateEquipmentUnit(model.project(),id,input);
    return applyEquipmentPatch(model.project(),{put:{equipmentUnits:Array.from({length:Number(count.value)},()=>structuredClone(input))}});
  }});
}
function equipmentUiChecklist(choices,selected,name) {
  const element=uiEl("div",{class:"equipment-project__choices"});
  const offered=[...choices];
  for(const id of selected)if(!offered.some(row=>row.id===id))offered.push({id,label:equipmentUiWords.missing+" "+id});
  const controls=offered.map(choice=>{
    const input=uiEl("input",{type:"checkbox",attrs:{name,value:choice.id}});
    input.checked=selected.includes(choice.id);
    element.append(uiEl("label",{class:"equipment-project__choice"},[input,uiEl("span",{text:choice.label})]));
    return {input,id:choice.id};
  });
  if(choices.length>12){
    const search=equipmentUiInput("",name+".search",{type:"search",placeholder:equipmentUiWords.search,"aria-label":equipmentUiWords.search});
    search.addEventListener("input",()=>{const query=search.value.toLocaleLowerCase();for(const control of controls)control.input.closest("label").hidden=!control.input.closest("label").textContent.toLocaleLowerCase().includes(query);});
    const wrapper=uiEl("div",{class:"equipment-project__search-choices"},[search,element]);
    return {element:wrapper,values:()=>controls.filter(row=>row.input.checked).map(row=>row.id)};
  }
  return {element,values:()=>controls.filter(row=>row.input.checked).map(row=>row.id)};
}
export function openEquipmentResolution(api,placementIds=null,options={}) {
  const project=api.getState().project;
  const rows=(project.placements||[]).filter(row=>!placementIds||placementIds.includes(row.id));
  const w=equipmentUiWords;
  const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-resolution":""}});
  form.append(uiEl("p",{class:"equipment-project__hint",text:w.resolveHint}));
  const choices=equipmentUiChecklist(rows.map(row=>({id:row.id,label:(labelOf(project,row.markId)||w.missing)+" · "+(findEquipment(project,row.equipmentId)?.name||w.missing)})),options.selectAll===false?[]:placementIds||[],"resolution.placement");
  const mode=equipmentUiSelect(equipmentUiChoices(w.resolveModes),"separate","resolution.mode");
  const unitKind=equipmentUiSelect(equipmentUiChoices(w.unitKinds),"device","resolution.kind");
  const unitKindField=uiField(w.kind,unitKind);
  const functionKind=equipmentUiSelect(equipmentUiChoices(w.functionKinds),"control","resolution.functionKind");
  const functionKindField=uiField(w.kind,functionKind);
  const label=equipmentUiInput("","resolution.label");
  const labelField=uiField(w.label,label);
  const quantity=equipmentUiInput("","resolution.requiredQuantity",{type:"number",min:"0",step:"any"});
  const quantityField=uiField(w.needQuantity,quantity);
  const owner=equipmentUiSelect([["",w.choose],...rows.map(row=>[row.markId,labelOf(project,row.markId)||w.missing])],"","resolution.location");
  const existing=equipmentUiSelect([["",w.choose],...(project.equipmentUnits||[]).map(row=>[row.id,row.label||row.id])],"","resolution.unit");
  const ownerField=uiField(w.resolveLocation,owner);const existingField=uiField(w.existingUnit,existing);
  const preview=uiEl("div",{class:"equipment-project__preview",attrs:{"aria-live":"polite"}});
  let dialog;let proposal=null;
  const refresh=()=>{
    ownerField.hidden=mode.value!=="shared";owner.required=mode.value==="shared";existingField.hidden=mode.value!=="existing";
    functionKindField.hidden=mode.value!=="function";unitKindField.hidden=["existing","function"].includes(mode.value);
    labelField.hidden=!["function","selection"].includes(mode.value);label.required=!labelField.hidden;
    quantityField.hidden=mode.value!=="selection";quantity.required=mode.value==="selection";
    quantity.step=unitKind.value==="linearMaterial"?"any":"1";
    quantityField.querySelector(".ui-field__label").textContent=unitKind.value==="linearMaterial"?w.selectionQuantityMm:w.selectionQuantityPieces;
    preview.replaceChildren();proposal=null;if(dialog)dialog.saveButton.disabled=true;
  };
  form.addEventListener("change",event=>{if(event.target.type!=="search")refresh();});refresh();
  function buildPreview() {
    proposal=null;
    const selected=choices.values().map(id=>rows.find(row=>row.id===id));
    if(!selected.length){preview.textContent=w.resolveSelect;return null;}
    if(!form.reportValidity())return null;
    const makeUnit=(row,markId)=>({label:findEquipment(project,row.equipmentId)?.name||w.newUnit,kind:unitKind.value,equipmentId:row.equipmentId,location:{markId},
      measurement:unitKind.value==="linearMaterial"?{kind:"length",lengthMm:null}:{kind:"piece"},procurement:{mode:"unknown"},evidence:{status:"owner"}});
    if(mode.value==="shared"&&new Set(selected.map(row=>row.equipmentId)).size!==1){preview.textContent=w.resolveMixed;return null;}
    let groups;
    if(mode.value==="function")groups=[{placementIds:selected.map(row=>row.id),function:{label:label.value.trim(),kind:functionKind.value,endpoints:[],markIds:[...new Set(selected.map(row=>row.markId))]}}];
    else if(mode.value==="selection")groups=[{placementIds:selected.map(row=>row.id),selection:{label:label.value.trim(),requiredKind:unitKind.value,requiredQuantity:{unit:unitKind.value==="linearMaterial"?"lengthMm":"piece",value:equipmentUiNumber(quantity)},
      candidateEquipmentIds:[...new Set(selected.map(row=>row.equipmentId))],fulfilledUnitIds:[],modelStatus:"draft",evidence:{status:"owner"}}}];
    else groups=mode.value==="separate"?selected.map(row=>({placementIds:[row.id],unit:makeUnit(row,row.markId)})):
      [{placementIds:selected.map(row=>row.id),...(mode.value==="existing"?{unitId:existing.value}:{unit:makeUnit(selected[0],owner.value)})}];
    proposal=prepareEquipmentResolution(project,{groups});
    if(proposal.problems.length){preview.textContent=equipmentUiIssues(proposal.problems);return null;}
    preview.replaceChildren(uiEl("p",{text:text("equipmentProject.resolveCount",{count:proposal.preview.createdUnits,functions:proposal.preview.createdFunctions,selections:proposal.preview.createdSelections,placements:proposal.preview.placements.length})}),
      ...proposal.preview.placements.map(row=>uiEl("p",{text:[labelOf(project,row.markId),row.unitId?project.equipmentUnits?.find(unit=>unit.id===row.unitId)?.label:row.newUnitIndex!=null?w.newUnit+" "+(row.newUnitIndex+1):label.value,w.roles[row.bindingRole]].join(" · ")})));
    if(dialog)dialog.saveButton.disabled=!appAllows("editMarks",api.getState());
    return proposal;
  }
  form.append(choices.element,uiField(w.resolveMode,mode),unitKindField,functionKindField,labelField,quantityField,ownerField,existingField,uiButton(w.resolvePreview,{on:{click:buildPreview}}),preview);
  dialog=equipmentUiMount(api,{project,title:w.resolveTitle,form,saveLabel:w.resolveApply,read:()=>proposal?applyEquipmentResolution(api.getState().project,proposal):null});
  dialog.saveButton.disabled=true;return dialog;
}
function equipmentUiUnitLabel(project,id) {return project.equipmentUnits?.find(row=>row.id===id)?.label||equipmentUiWords.missing;}
export function equipmentProjectSection(api,options={}) {
  const project=api.getState().project;const w=equipmentUiWords;
  if(project.publicEquipment) {
    const table=equipmentScheduleTable(project),section=uiEl("section",{class:"equipment-project"});
    for(const group of table.groups){const body=uiEl("tbody");for(const row of group.rows)body.append(uiEl("tr",{},row.cells.map(value=>uiEl("td",{text:value??"—"}))));section.append(uiEl("h4",{text:group.title}),uiEl("div",{class:"equipment-project__table-scroll"},uiEl("table",{class:"equipment-project__table"},[uiEl("thead",{},uiEl("tr",{},table.columns.map(label=>uiEl("th",{text:label,attrs:{scope:"col"}})))),body])));}
    return section;
  }
  const schedule=equipmentSchedule(project,options.markId?{markIds:[options.markId]}:{});
  const section=uiEl("section",{class:"equipment-project",attrs:{"aria-label":w.title}});
  const actions=uiEl("div",{class:"equipment-project__actions"},[
    uiButton(w.addUnit,{on:{click:()=>openEquipmentUnit(api,null,{markId:options.markId})}}),
    uiButton(w.addMaterial,{on:{click:()=>openEquipmentUnit(api,null,{kind:"linearMaterial",markId:options.markId})}}),
    uiButton(w.addFunction,{on:{click:()=>openEquipmentFunction(api)}}),
    uiButton(w.addKit,{on:{click:()=>openEquipmentKit(api)}}),
    uiButton(w.addSelection,{on:{click:()=>openEquipmentSelection(api)}}),
  ]);
  section.append(uiEl("h4",{class:"equip__title",text:w.title}),uiEl("p",{class:"equipment-project__hint",text:w.hint}),actions);
  const table=uiEl("table",{class:"equipment-project__table"},[uiEl("thead",{},uiEl("tr",{},[w.label,w.model,w.installed,w.required,w.delivery,""].map(label=>uiEl("th",{text:label,attrs:{scope:"col"}}))))]);
  const body=uiEl("tbody");
  for(const unit of schedule.units) {
    const row=uiEl("tr");
    row.append(uiEl("th",{text:unit.label||unit.id,attrs:{scope:"row"}}),uiEl("td",{text:findEquipment(project,unit.equipmentId)?.name||w.unknown}),
      ...["installed","required","delivery"].map(key=>uiEl("td",{text:key==="delivery"&&unit.deliveryScope==="group"?w.groupDelivery:equipmentUiQuantity(unit.quantity[key],unit.quantity.unit)})),
      uiEl("td",{},uiEl("div",{class:"equipment-project__actions"},[
        uiButton(w.edit,{on:{click:()=>openEquipmentUnit(api,unit.id)}}),
        uiButton(w.electricalShort,{on:{click:()=>openEquipmentElectrical(api,unit.id)}}),
        uiButton(strings.equipmentBoards.shortMounting,{on:{click:()=>openEquipmentMounting(api,unit.id)}}),
        uiIconButton("trash",{title:w.remove,on:{click:()=>equipmentUiRemove(api,unit,deleteEquipmentUnit)}}),
      ])));
    body.append(row);
  }
  table.append(body);
  if(schedule.units.length)section.append(uiEl("div",{class:"equipment-project__table-scroll"},table));else section.append(uiEl("p",{class:"panel__empty",text:w.empty}));
  for(const [key,label,open,remove] of [
    ["functions",w.functions,openEquipmentFunction,deleteEquipmentFunction],["kits",w.kits,openEquipmentKit,deleteEquipmentKit],["selections",w.selections,openEquipmentSelection,deleteEquipmentSelection],
  ])if(schedule[key].length) {
    section.append(uiEl("h5",{text:label}));
    for(const row of schedule[key])section.append(uiEl("div",{class:"equipment-project__row"},[
      uiEl("span",{text:row.label||row.id}),...(row.unitId?[uiEl("span",{class:"equipment-project__hint",text:equipmentUiUnitLabel(project,row.unitId)})]:[]),
      uiButton(w.edit,{on:{click:()=>open(api,row.id)}}),...(key==="functions"&&["input","output"].includes(row.kind)?[uiButton(strings.equipmentConnections.parameters,{on:{click:()=>openEquipmentFunctionElectrical(api,row.id)}})]:[]),uiIconButton("trash",{title:w.remove,on:{click:()=>equipmentUiRemove(api,row,remove)}}),
    ]));
  }
  const delivery=equipmentScheduleTable(project,options.markId?{markIds:[options.markId]}:{}).groups.find(group=>group.id==="quantities");
  if(delivery?.rows.length) {
    const deliveryTable=uiEl("table",{class:"equipment-project__table"},[uiEl("thead",{},uiEl("tr",{},[w.model,w.procurement,w.required,w.delivery].map(label=>uiEl("th",{text:label,attrs:{scope:"col"}}))))]);
    const deliveryBody=uiEl("tbody");
    for(const row of delivery.rows)deliveryBody.append(uiEl("tr",{},[row.cells[1],row.cells[2],row.cells[4],row.cells[5]].map(value=>uiEl("td",{text:value}))));
    deliveryTable.append(deliveryBody);section.append(uiEl("h4",{text:w.delivery}),uiEl("div",{class:"equipment-project__table-scroll"},deliveryTable));
  }
  if(schedule.legacyPlacements.length)section.append(uiEl("p",{class:"equipment-project__hint",text:text("equipmentProject.legacyCount",{count:schedule.legacyPlacements.length})}),
    uiButton(w.resolve,{on:{click:()=>openEquipmentResolution(api,schedule.legacyPlacements.map(row=>row.id),{selectAll:false})}}));
  if(schedule.problems.length) {
    const details=uiEl("details",{class:"equipment-project__problems"},[uiEl("summary",{text:strings.routingCalculation.problems||w.status.incomplete})]);
    for(const issue of schedule.problems)details.append(uiEl("p",{text:text(issue.messageKey,issue.args)}));
    section.append(details);
  }
  return section;
}
export async function equipmentUiRemove(api,item,remove,options={}) {
  if(!appAllows("editMarks",api.getState()))return;
 const captured=api.getState().project;
 const removalStamp=equipmentProjectStamp(captured);
  const agreed=await (options.confirm||uiConfirm)({title:equipmentUiWords.removeTitle,message:item.label+" · "+equipmentUiWords.removeHint,confirmLabel:equipmentUiWords.remove});
  if(!agreed)return;
  if(!appAllows("editMarks",api.getState())||api.getState().project!==captured||equipmentProjectStamp(captured)!==removalStamp){api.notify(text("equipmentProject.problems.stale"),"error");return;}
 const before=captured;const result=remove(before,item.id);
  if(result.problems.length){api.notify(equipmentUiIssues(result.problems),"error");return;}
  if(result.changed)(options.commit||canvasCommit)(before,result.project,equipmentUiWords.remove);
}

export function openEquipmentFunction(api,id=null) {
  const project=api.getState().project;const w=equipmentUiWords;
  const current=project.equipmentFunctions?.find(row=>row.id===id);if(id&&!current)return;
  const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-function":id||"new"}});
  const label=equipmentUiInput(current?.label,"function.label",{required:""});
  const unit=equipmentUiSelect([["",w.none],...(project.equipmentUnits||[]).map(row=>[row.id,row.label||row.id])],current?.unitId,"function.unitId");
  const kind=equipmentUiSelect(equipmentUiChoices(w.functionKinds),current?.kind||"control","function.kind");
  const channel=equipmentUiInput(current?.channelKey,"function.channelKey");
  let markIds=[...(current?.markIds||[])];
  const markText=()=>markIds.length?markIds.map(id=>labelOf(project,id)||w.missing).join(", "):w.none;
  const marks=uiButton(markText(),{class:"ui-btn ui-btn--wide",on:{click:async()=>{
    const chosen=await openMarkPicker(project,{title:w.functionMarks,multiple:true,chosen:markIds});
    if(chosen){markIds=chosen;marks.textContent=markText();}
  }}});
  form.append(uiField(w.label,label),uiField(w.unit,unit),uiField(w.kind,kind),uiField(w.channel,channel),uiField(w.functionMarks,marks));
  // Переключающий контакт реле/термостата: тип, управляющий вход и
  // коммутируемый выход. Пустой тип — постоянное соединение, как раньше.
  const switching=equipmentUiSelect(equipmentUiChoices(w.switchingContacts),current?.electrical?.switching?.contactType||"","electrical.switching.contactType");
  const condition=equipmentUiInput(current?.electrical?.switching?.condition||"","electrical.switching.condition");
  const conditionField=uiField(w.switchingCondition,condition);
  const peerLabel=row=>(project.equipmentUnits?.find(item=>item.id===row.unitId)?.label||row.unitId)+" · "+(row.label||row.id);
  const inputChoices=[["",w.none],...(project.equipmentFunctions||[]).filter(row=>row.id!==id&&["input","control"].includes(row.kind)).map(row=>[row.id,peerLabel(row)])];
  const outputChoices=[["",w.none],...(project.equipmentFunctions||[]).filter(row=>row.id!==id&&["output","control"].includes(row.kind)).map(row=>[row.id,peerLabel(row)])];
  const switchInput=equipmentUiSelect(inputChoices,current?.electrical?.switching?.inputFunctionId||"","electrical.switching.inputFunctionId");
  const switchOutput=equipmentUiSelect(outputChoices,current?.electrical?.switching?.outputFunctionId||"","electrical.switching.outputFunctionId");
  const showCondition=()=>{conditionField.hidden=switching.value!=="conditional";};
  switching.addEventListener("change",showCondition);showCondition();
  form.append(uiEl("h4",{text:w.switching}),uiEl("p",{class:"equipment-project__hint",text:w.switchingHint}),uiField(w.switching,switching),conditionField,uiField(w.switchingInput,switchInput),uiField(w.switchingOutput,switchOutput));
  const ports=uiEl("div",{class:"equipment-project__endpoints"});
  const rows=[];
  function appendEndpoint(old={}) {
    const row=uiEl("div",{class:"equipment-project__endpoint"});
    const node=equipmentUiSelect([["",w.choose],...(project.routingNodes||[]).map(node=>[node.id,node.label||node.id])],old.nodeId,"endpoint.nodeId");
    const choices=nodeId=>[["",w.choose],...(project.routingNodes?.find(node=>node.id===nodeId)?.ports||[]).map(port=>[port.id,port.label||port.id])];
    let port=equipmentUiSelect(choices(node.value),old.portId,"endpoint.portId");
    const portField=uiField(w.port,port);
    node.addEventListener("change",()=>{const next=equipmentUiSelect(choices(node.value),"","endpoint.portId");port.replaceWith(next);port=next;});
    const signal=equipmentUiInput(old.signal,"endpoint.signal");
    const record={old,node,port:()=>port,signal,removed:false};
    row.append(uiField(w.node,node),portField,uiField(w.signal,signal),uiIconButton("trash",{title:w.removeEndpoint,on:{click:()=>{record.removed=true;row.remove();}}}));
    rows.push(record);ports.append(row);
  }
  for(const endpoint of current?.endpoints||[])appendEndpoint(endpoint);
  form.append(uiEl("h4",{text:w.endpoints}),ports,uiButton(w.addEndpoint,{on:{click:()=>appendEndpoint()}}));
  return equipmentUiMount(api,{project,title:current?w.edit+" · "+current.label:w.addFunction,form,read:()=>{
    const input={label:label.value.trim(),kind:kind.value,unitId:unit.value||null,channelKey:channel.value.trim()||null,markIds,endpoints:rows.filter(row=>!row.removed).map(row=>({...row.old,nodeId:row.node.value,portId:row.port().value,signal:row.signal.value.trim()||null}))};
    let electrical=current?.electrical?{...current.electrical}:undefined;
    if(switching.value){
      const nextSwitching={contactType:switching.value,...(switching.value==="conditional"?{condition:condition.value.trim()}:{})};
      if(switchInput.value)nextSwitching.inputFunctionId=switchInput.value;
      if(switchOutput.value)nextSwitching.outputFunctionId=switchOutput.value;
      electrical={...(electrical||{}),switching:nextSwitching};
    }else if(electrical?.switching){
      electrical={...electrical};delete electrical.switching;
      if(!Object.keys(electrical).length)electrical=undefined;
    }
    if(electrical)input.electrical=electrical;
    return id?updateEquipmentFunction(project,id,input):addEquipmentFunction(project,input);
  }});
}
export function openEquipmentKit(api,id=null) {
  const project=api.getState().project;const w=equipmentUiWords;
  const current=project.equipmentKits?.find(row=>row.id===id);if(id&&!current)return;
  const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-kit":id||"new"}});
  const label=equipmentUiInput(current?.label,"kit.label",{required:""});
  const model=equipmentUiModelField(project,current?.equipmentId);
  const mode=equipmentUiSelect(equipmentUiChoices(w.kitModes),current?.procurementMode||"unknown","kit.procurementMode");
  form.append(uiField(w.label,label),model.field,uiField(w.kitMode,mode),uiEl("h4",{text:w.members}));
  const known=(project.equipmentUnits||[]).map(row=>({id:row.id,label:row.label||row.id}));
  for(const member of current?.members||[])if(!known.some(row=>row.id===member.unitId))known.push({id:member.unitId,label:w.missing+" · "+member.unitId});
  const members=known.map(row=>{
    const checked=uiEl("input",{type:"checkbox",attrs:{name:"kit.member",value:row.id}});
    const included=uiEl("input",{type:"checkbox",attrs:{name:"kit.included",value:row.id}});
    checked.checked=!!current?.members?.some(member=>member.unitId===row.id);
    included.checked=current?.members?.find(member=>member.unitId===row.id)?.includedInDelivery===true;
    form.append(uiEl("div",{class:"equipment-project__row"},[
      uiEl("label",{class:"equipment-project__choice"},[checked,uiEl("span",{text:row.label})]),
      uiEl("label",{class:"equipment-project__choice"},[included,uiEl("span",{text:w.included})]),
    ]));
    return {id:row.id,checked,included};
  });
  const evidence=equipmentUiEvidence(form,current?.evidence);
  return equipmentUiMount(api,{project,title:current?w.edit+" · "+current.label:w.addKit,form,read:()=>{
    const next={...(current||{}),label:label.value.trim(),equipmentId:model.id()||null,procurementMode:mode.value,members:members.filter(row=>row.checked.checked).map(row=>({unitId:row.id,includedInDelivery:row.included.checked})),evidence:evidence()};
    // The chosen delivery mode is applied to the kit and its member ownership in one undo step.
    const changedUnits=(project.equipmentUnits||[]).flatMap(unit=>{
      const wasIncluded=current?.procurementMode==="kit"&&current.members.some(row=>row.unitId===unit.id&&row.includedInDelivery);
      const isIncluded=next.procurementMode==="kit"&&next.members.some(row=>row.unitId===unit.id&&row.includedInDelivery);
      if(!wasIncluded&&!isIncluded)return [];
      const procurement={...unit.procurement,mode:isIncluded?"included":"separate"};
      return [{...unit,procurement}];
    });
    return applyEquipmentPatch(model.project(),{put:{equipmentKits:[next],...(changedUnits.length?{equipmentUnits:changedUnits}:{})}});
  }});
}
export function openEquipmentSelection(api,id=null) {
  const project=api.getState().project;const w=equipmentUiWords;
  const current=project.equipmentSelections?.find(row=>row.id===id);if(id&&!current)return;
  const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-selection":id||"new"}});
  const label=equipmentUiInput(current?.label,"selection.label",{required:""});
  const kind=equipmentUiSelect(equipmentUiChoices(w.unitKinds),current?.requiredKind||"device","selection.requiredKind");
  const quantity=equipmentUiInput(current?.requiredQuantity?.value,"selection.quantity",{type:"number",min:"0",step:"any"});
  const quantityField=uiField(kind.value==="linearMaterial"?w.selectionQuantityMm:w.selectionQuantityPieces,quantity);
  kind.addEventListener("change",()=>{quantityField.querySelector("span").textContent=kind.value==="linearMaterial"?w.selectionQuantityMm:w.selectionQuantityPieces;quantity.step=kind.value==="linearMaterial"?"any":"1";});
  const model=equipmentUiModelField(project,current?.selectedEquipmentId);
  const status=equipmentUiSelect(equipmentUiChoices(w.evidenceKinds),current?.modelStatus||"draft","selection.modelStatus");
  const candidates=equipmentUiChecklist((project.equipment||[]).map(row=>({id:row.id,label:row.name})),current?.candidateEquipmentIds||[],"selection.candidates");
  const fulfilled=equipmentUiChecklist((project.equipmentUnits||[]).map(row=>({id:row.id,label:row.label||row.id})),current?.fulfilledUnitIds||[],"selection.fulfilled");
  const requirements=uiEl("textarea",{class:"ui-input",value:current?.requirements?.description||"",attrs:{name:"selection.requirements",rows:"3"}});
  form.append(uiField(w.label,label),uiField(w.needKind,kind),quantityField,model.field,uiField(w.modelStatus,status),
    uiField(w.candidates,candidates.element),uiField(w.fulfilled,fulfilled.element),uiField(w.requirements,requirements),uiEl("p",{class:"equipment-project__hint",text:w.requirementsHint}));
  const evidence=equipmentUiEvidence(form,current?.evidence);
  return equipmentUiMount(api,{project,title:current?w.edit+" · "+current.label:w.addSelection,form,read:()=>{
    const chosen=model.id();
    const candidateIds=[...new Set([...candidates.values(),...(chosen?[chosen]:[])])];
    const input={label:label.value.trim(),requiredKind:kind.value,requiredQuantity:{unit:kind.value==="linearMaterial"?"lengthMm":"piece",value:equipmentUiNumber(quantity)},
      candidateEquipmentIds:candidateIds,selectedEquipmentId:chosen||null,modelStatus:status.value,fulfilledUnitIds:fulfilled.values(),requirements:{...current?.requirements,description:requirements.value.trim()},evidence:evidence()};
    return id?updateEquipmentSelection(model.project(),id,input):addEquipmentSelection(model.project(),input);
  }});
}
