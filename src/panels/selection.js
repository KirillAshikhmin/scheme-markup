import { appAllows } from "../app.js";
import { routingBulkDialog } from "./routingConnections.js";
import { commitDeviceServiceChange } from "./deviceSettings.js";
import { selectionProperties, updateSelectedMarks, selectionArrangement, arrangeSelectedMarks, roomsInOrder, typesInOrder, typeKindOf, equipmentInOrder } from "../model.js";
import { canvasCommit, canvasEditAllowed, canvasSetArrangementPreview } from "../canvas.js";
import { strings, text } from "../strings.js";
import { uiButton, uiEl, uiField, uiModal, uiNumber } from "./ui.js";

export function selectionActions(state, api) {
  if (!canvasEditAllowed(state) || !state.selectedMarkIds.length || state.screen !== "scheme") return null;
  return uiEl("div", {class:"selection-actions"}, [
    uiButton(strings.arrange.open, {on:{click:()=>selectionArrangeDialog(api)}}),
    ...(state.selectedMarkIds.length > 1 ? [uiButton(strings.selectionEdit.open, {on:{click:()=>selectionEditDialog(api)}})] : []),
    ...(state.selectedMarkIds.length > 1 && appAllows("editRouting", state) ? [uiButton(strings.routingConnections.bulk, {on:{click:()=>routingBulkDialog(api)}})] : []),
  ]);
}

export function selectionEditDialog(api, { ask, commit: commitProject = canvasCommit } = {}) {
  const before = api.getState();
  if (!canvasEditAllowed(before)) return;
  const project = before.project, schemeId = before.schemeId, screen = before.screen;
  const ids = [...before.selectedMarkIds];
  const common = selectionProperties(project, ids);
  const words = strings.selectionEdit;
  const fields = new Map();
  let pending = false, closed = false;
  const body = uiEl("div", {class:"selection-edit"}, [uiEl("p", {class:"tools__note",text:words.hint})]);
  const error = uiEl("p", {class:"selection-edit__error",attrs:{role:"alert"}});
  const apply = uiButton(words.apply, {class:"ui-btn ui-btn--primary",on:{click:commit}});
  apply.disabled = true;
  function row(key, label, input, read) {
    const current = common.fields[key];
    if (current.mixed) {
      if (input.tagName === "SELECT") input.prepend(uiEl("option",{value:"@mixed",text:words.mixed}));
      else input.placeholder = words.mixed;
    }
    input.value = current.mixed ? (input.tagName === "SELECT" ? "@mixed" : "") : current.value ?? "";
    const check = uiEl("input",{type:"checkbox",attrs:{"aria-label":`${words.changed}: ${label}`}});
    const update = () => { apply.disabled = pending || ![...fields.values()].some((field) => field.check.checked); };
    input.addEventListener("input",()=>{check.checked=true;update();});
    input.addEventListener("change",()=>{check.checked=true;update();});
    check.addEventListener("change", update);
    fields.set(key,{input,check,read});
    body.append(uiEl("div",{class:"selection-edit__row"},[check,uiField(label,input)]));
  }
  const choices = (values) => uiEl("select",{class:"ui-select"},values.map(([value,label])=>uiEl("option",{value,text:label})));
  if (common.kind && common.kind !== "comment") {
    const type = choices(selectionEditTypeChoices(project, common.kind));
    type.title=words.typeHint;
    row("typeId",words.type,type,()=>type.value);
  }
  const room = choices([["@auto",words.auto],["",words.none],...roomsInOrder(project).map((item)=>[item.id,item.name])]);
  row("roomId",words.room,room,()=>room.value);
  const location = uiEl("input",{class:"ui-input",type:"text"});
  row("location",words.location,location,()=>location.value);
  if (common.electrical) {
    const height = uiNumber(0,100000);
    height.placeholder=words.inherited;
    row("heightAboveFloor",words.height,height,()=>height.value.trim()===""?null:Number(height.value));
    const equipment = choices([["",words.none],...equipmentInOrder(project).map((item)=>[item.id,item.name])]);
    if (common.fields.equipmentId.value === "@multiple") equipment.prepend(uiEl("option",{value:"@multiple",text:words.multipleEquipment}));
    row("equipmentId",words.equipment,equipment,()=>equipment.value);
  } else body.append(uiEl("p",{class:"tools__note",text:words.comments}));
  body.append(error);
  const modal = uiModal({title:words.title,body,onCancel:()=>{closed=true;},actions:[uiButton(strings.dialog.cancel,{on:{click:()=>{closed=true;modal.close();}}}),apply]});
  modal.card.classList.add("selection-edit-modal");
  function fresh() {
    const state=api.getState();
    return !closed && state.project===project && state.schemeId===schemeId && state.screen===screen
      && canvasEditAllowed(state) && state.selectedMarkIds.join(",")===ids.join(",");
  }
  async function commit() {
    if (pending) return;
    if (!fresh()) {
      error.textContent=words.stale;return;
    }
    const patch={};
    for(const [key,field] of fields) {
      if (!field.check.checked) continue;
      if (!field.input.checkValidity()) {field.input.reportValidity();return;}
      const value=field.read();
      if (value==="@mixed"||value==="@multiple") {error.textContent=words.invalidField;return;}
      patch[key]=value;
    }
    try {
      const result=updateSelectedMarks(project,ids,patch);
      pending=true;apply.disabled=true;
      const saved=await commitDeviceServiceChange({before:project,after:result.project,getProject:()=>api.getState().project,
        canEdit:fresh,ask,commit:after=>commitProject(project,after,words.history,{selection:ids})});
      if (saved || result.project===project) {closed=true;modal.close();}
      else if (!fresh()) error.textContent=words.stale;
    } catch(cause) {error.textContent=cause.message;}
    finally {pending=false;apply.disabled=![...fields.values()].some(field=>field.check.checked);}
  }
}

export function selectionArrangeDialog(api) {
  const before=api.getState(),project=before.project,ids=[...before.selectedMarkIds];
  if(!canvasEditAllowed(before)||before.screen!=="scheme") return;
  const words=strings.arrange;
  const choose=(entries)=>uiEl("select",{class:"ui-select"},entries.map(([value,label])=>uiEl("option",{value,text:label})));
  const operation=choose(["align","distribute","step","rotate","mirror","repeat"].map(key=>[key,words[key]]));
  const axis=choose([["x",words.x],["y",words.y]]);
  const step=uiNumber(1,1000000);step.value="1000";
  const angle=uiNumber(-360,360);angle.value="90";
  const count=uiNumber(2,100);count.value="2";
  const axisField=uiField(words.axis,axis);
  const stepField=uiField(words.stepMm,step);
  const angleField=uiField(words.angle,angle);
  const countField=uiField(words.count,count);
  const hint=uiEl("p",{class:"tools__note",text:words.hint});
  const expanded=uiEl("p",{class:"tools__note"});
  const status=uiEl("p",{class:"tools__note",attrs:{role:"status"}});
  const error=uiEl("p",{class:"selection-edit__error",attrs:{role:"alert"}});
  let result=null;
  const apply=uiButton(words.apply,{class:"ui-btn ui-btn--primary",on:{click:commit}});
  apply.disabled=true;
  const clear=()=>{result=null;apply.disabled=true;canvasSetArrangementPreview(null);status.textContent="";};
  const body=uiEl("div",{class:"selection-edit"},[uiField(words.operation,operation),axisField,stepField,angleField,countField,hint,expanded,status,error]);
  const modal=uiModal({title:words.title,body,onCancel:clear,actions:[
    uiButton(strings.dialog.cancel,{on:{click:()=>{clear();modal.close();}}}),
    uiButton(words.preview,{on:{click:preview}}),apply,
  ]});
  modal.card.classList.add("selection-arrange-modal");
  function parameters() {return {kind:operation.value,axis:axis.value,stepMm:Number(step.value),angle:Number(angle.value),count:Number(count.value)};}
  function fresh() {
    const state=api.getState();
    return state.project===project&&state.schemeId===before.schemeId&&state.screen===before.screen&&canvasEditAllowed(state)&&state.selectedMarkIds.join(",")===ids.join(",");
  }
  function fields() {
    clear();error.textContent="";
    axisField.hidden=operation.value==="rotate";
    stepField.hidden=!["step","repeat"].includes(operation.value);
    angleField.hidden=operation.value!=="rotate";
    countField.hidden=operation.value!=="repeat";
    hint.textContent=operation.value==="repeat"?words.repeatHint:words.hint;
  }
  for(const input of [operation,axis,step,angle,count]) input.addEventListener("input",fields);
  operation.addEventListener("change",fields);
  fields();
  function preview() {
    clear();
    if(!fresh()) {error.textContent=strings.selectionEdit.stale;return;}
    for(const input of [step,angle,count]) if(!input.closest(".ui-field").hidden&&!input.checkValidity()) {input.reportValidity();return;}
    try {
      const plan=selectionArrangement(project,ids,parameters());
      result=arrangeSelectedMarks(project,ids,parameters());
      if(!canvasSetArrangementPreview(project,result.project,before.schemeId)) {clear();error.textContent=strings.selectionEdit.stale;return;}
      expanded.textContent=text("arrange.expanded",{count:plan.ids.length});
      error.textContent="";status.textContent=words.previewReady;apply.disabled=false;
    } catch(cause) {error.textContent=cause.message;}
  }
  function commit() {
    if(!result||!fresh()) {clear();error.textContent=strings.selectionEdit.stale;return;}
    const ready=result;
    clear();
    canvasCommit(project,ready.project,words.history,{selection:ready.ids});
    modal.close();
  }
}

export function selectionEditTypeChoices(project, kind) {
  return typesInOrder(project).flatMap(group => group.types).filter(type => typeKindOf(project, type.id) === kind).map(type => [type.id, type.code + " · " + type.name]);
}
