import {appAllows} from "../app.js";
import {canvasCommit} from "../canvas.js";
import {strings,text} from "../strings.js";
import {equipmentProjectStamp} from "../equipmentProject.js";
import {findEquipment} from "../model.js";
import {uiEl,uiField,uiButton,uiModal} from "./ui.js";
import {openEquipmentPicker} from "./equipmentPicker.js";
const equipmentFormWords=strings.equipmentProject;
export function equipmentUiInput(value,name,options={}) {
  return uiEl("input",{class:"ui-input",value:value??"",attrs:{name,...options}});
}
export function equipmentUiSelect(choices,value,name) {
  const select=uiEl("select",{class:"ui-select",attrs:{name}},choices.map(([id,label])=>uiEl("option",{value:id,text:label})));
  if(value!=null&&value!==""&&!choices.some(([id])=>id===value))select.append(uiEl("option",{value,text:equipmentFormWords.missing+" "+value}));
  select.value=value??"";return select;
}
export function equipmentUiNumber(input) {return input.value.trim()===""?null:Number(input.value);}
export function equipmentUiChoices(values) {return Object.entries(values);}
export function equipmentUiIssues(problems) {return [...new Set(problems.map(issue=>text(issue.messageKey,issue.args)))].join(" ");}
export function equipmentUiQuantity(value,unit) {
  return value==null?equipmentFormWords.unknown:new Intl.NumberFormat("ru-RU",{maximumFractionDigits:3}).format(unit==="lengthMm"?value/1000:value)+" "+(unit==="lengthMm"?equipmentFormWords.metres:unit==="kit"?equipmentFormWords.kitUnit:equipmentFormWords.pieces);
}
export function equipmentUiModelField(project,id,onChange) {
  let selected=id||"";
  let current=project;
  const button=uiButton(findEquipment(current,selected)?.name||equipmentFormWords.chooseModel,{class:"ui-btn ui-btn--wide",on:{click:async()=>{
    const result=await openEquipmentPicker(current,{activeId:selected});
    if(!result)return;selected=result.equipmentId;current=result.project;button.textContent=findEquipment(current,selected)?.name||equipmentFormWords.missing;onChange?.(selected,current);
  }}});
  return {field:uiField(equipmentFormWords.model,button),id:()=>selected,project:()=>current};
}
export function equipmentUiEvidence(form,prior={}) {
  const status=equipmentUiSelect(equipmentUiChoices(equipmentFormWords.evidenceKinds),prior?.status||"owner","evidence.status");
  const source=equipmentUiInput(prior?.source,"evidence.source");
  const url=equipmentUiInput(prior?.sourceUrl,"evidence.sourceUrl");
  form.append(uiField(equipmentFormWords.evidence,status),uiField(equipmentFormWords.source,source),uiField(equipmentFormWords.sourceUrl,url));
  return ()=>({...prior,status:status.value,source:source.value.trim(),sourceUrl:url.value.trim()});
}
export function equipmentUiMount(api,options) {
  const {title,form,read}=options;
  const project=options.project||api.getState().project;
  const saveLabel=options.saveLabel||equipmentFormWords.save;
  const stamp=equipmentProjectStamp(project);
  const error=uiEl("p",{class:"equipment-project__error",attrs:{role:"alert"}});
  form.append(error);
  let modal;
  const save=()=>{
    if(!appAllows("editMarks",api.getState())){error.textContent=equipmentFormWords.readonly;return;}
    if(equipmentProjectStamp(api.getState().project)!==stamp){error.textContent=text("equipmentProject.problems.stale");return;}
    if(!form.reportValidity())return;
    const result=read();
    if(result?.problems?.length){error.textContent=equipmentUiIssues(result.problems);return;}
    if(!result)return;
    if(result.changed)canvasCommit(project,result.project,title);
    modal.close();
  };
  form.addEventListener("submit",event=>{event.preventDefault();save();});
  const saveButton=uiButton(saveLabel,{class:"ui-btn ui-btn--accent",on:{click:save}});
  const editable=appAllows("editMarks",api.getState());
  saveButton.disabled=!editable;
  if(!editable)for(const field of form.querySelectorAll("input,select,textarea,button"))field.disabled=true;
  modal=uiModal({title,body:form,actions:[uiButton(equipmentFormWords.cancel,{on:{click:()=>modal.close()}}),saveButton]});
  modal.card.classList.add("equipment-project-modal");
  modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-label",title);modal.card.setAttribute("aria-modal","true");
  return {...modal,saveButton};
}
