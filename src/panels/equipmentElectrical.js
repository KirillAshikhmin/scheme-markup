import {equipmentProjectStamp} from "../equipmentProject.js";
import {appAllows} from "../app.js";
import {canvasCommit} from "../canvas.js";
import {strings,text} from "../strings.js";
import {equipmentDriverReport,equipmentUnitLoad} from "../equipmentConnections.js";
import {equipmentLoadContext} from "../equipmentLoads.js";
import {updateEquipmentUnit,updateEquipmentFunction,setEquipmentDriverBinding,applyRoutingPatch,labelOf} from "../model.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiNumber,equipmentUiChoices,equipmentUiEvidence,equipmentUiMount} from "./equipmentForm.js";
import {uiEl,uiField,uiButton,uiIconButton,uiConfirm} from "./ui.js";
const equipmentElectricWords=strings.equipmentConnections;
function equipmentElectricSnapshot(form,title,prior,family,fields,prefix) {
 const w=equipmentElectricWords;
 const box=uiEl("fieldset",{class:"equipment-project__fields equipment-project__fields--columns"});
 const active=uiEl("input",{type:"checkbox",attrs:{name:prefix+".enabled"}});active.checked=!!prior;
 const legend=uiEl("legend",{},uiEl("label",{class:"equipment-project__choice"},[active,uiEl("span",{text:title})]));
 box.append(legend);
 const controls=new Map();
 const choices={inputKind:w.inputKinds,network:w.networks,supplyKind:w.supplies,outputKind:w.supplies,fanout:w.fanouts,channelsIndependent:w.booleans};
 for(const field of fields) {
  const value=prior?.data?.[field];
  const control=choices[field]?equipmentUiSelect(equipmentUiChoices(choices[field]),value==null?"":String(value),prefix+"."+field):equipmentUiInput(value,prefix+"."+field,{type:"number",min:"0",step:field==="channelCount"?"1":"any",...(["efficiency","cosPhi","simultaneity"].includes(field)?{max:"1"}:{})});
  controls.set(field,control);box.append(uiField(w.fields[field],control));
 }
 const evidenceBox=uiEl("div",{class:"equipment-project__form equipment-project__wide"});
 const evidence=equipmentUiEvidence(evidenceBox,{status:prior?.source?.status||"owner",source:prior?.source?.document||"",sourceUrl:prior?.source?.url||""});
 box.append(evidenceBox);form.append(box);
 const refresh=()=>{for(const element of box.querySelectorAll("input,select,textarea"))if(element!==active)element.disabled=!active.checked;};
 active.addEventListener("change",refresh);refresh();
 return ()=>{
  if(!active.checked)return null;
  const data={...prior?.data};
  for(const [field,control]of controls)data[field]=choices[field]?(field==="channelsIndependent"?(control.value===""?null:control.value==="true"):(control.value||null)):equipmentUiNumber(control);
  const origin=evidence();
  return {...prior,family,data,source:{...prior?.source,status:origin.status,document:origin.source,url:origin.sourceUrl}};
 };
}
export function openEquipmentElectrical(api,unitId) {
 const project=api.getState().project,current=project.equipmentUnits?.find(row=>row.id===unitId);if(!current)return;
 const w=equipmentElectricWords;
 const form=uiEl("form",{class:"equipment-project__form equipment-project__form--columns",attrs:{"data-equipment-electrical":unitId}});
 const basis=equipmentUiSelect(equipmentUiChoices(w.inputBases),current.electrical?.inputBasis||"passport","electrical.inputBasis");
 form.append(uiEl("p",{class:"equipment-project__hint",text:w.driverHint}),uiField(w.inputBasis,basis));
 const input=equipmentElectricSnapshot(form,w.input,current.electrical?.inputSnapshot,"load",["inputKind","network","supplyKind","voltageV","powerW","currentA","cosPhi","efficiency","simultaneity","minimumVoltageV","maximumVoltageV"],"input");
 const output=equipmentElectricSnapshot(form,w.driver,current.electrical?.driverSnapshot,"powerSupply",["outputKind","outputVoltageV","outputCurrentA","minimumOutputVoltageV","maximumOutputVoltageV","ratedPowerW","ratedCurrentA","efficiency","channelCount","channelsIndependent"],"driver");
 return equipmentUiMount(api,{project,title:w.parameters+" · "+current.label,form,read:()=>updateEquipmentUnit(project,unitId,{electrical:{...current.electrical,inputBasis:basis.value,inputSnapshot:input(),driverSnapshot:output()}})});
}
export function openEquipmentFunctionElectrical(api,functionId) {
 const project=api.getState().project,current=project.equipmentFunctions?.find(row=>row.id===functionId);if(!current)return;
 const w=equipmentElectricWords;
 const form=uiEl("form",{class:"equipment-project__form",attrs:{"data-equipment-channel":functionId}});
 const output=current.kind==="output";
 form.append(uiEl("p",{class:"equipment-project__hint",text:w.parametersHint}));
 const read=equipmentElectricSnapshot(form,output?w.channel:w.input,current.electrical?.snapshot,output?"driverChannel":"load",output?["outputKind","voltageV","outputCurrentA","minimumOutputVoltageV","maximumOutputVoltageV","ratedPowerW","ratedCurrentA","fanout","simultaneity"]:["inputKind","network","supplyKind","voltageV","powerW","currentA","cosPhi","efficiency","simultaneity","minimumVoltageV","maximumVoltageV"],"function");
 return equipmentUiMount(api,{project,title:w.parameters+" · "+current.label,form,read:()=>updateEquipmentFunction(project,functionId,{electrical:{...current.electrical,snapshot:read()}})});
}
export function openEquipmentDriverAssignment(api,id=null,options={}) {
 const project=api.getState().project,current=project.driverBindings?.find(row=>row.id===id);if(id&&!current)return;
 const w=equipmentElectricWords,base=strings.equipmentProject;
 const form=uiEl("form",{class:"equipment-project__form equipment-project__form--columns",attrs:{"data-driver-binding":id||"new"}});
 const labelOfFunction=row=>(project.equipmentUnits?.find(unit=>unit.id===row.unitId)?.label||base.none)+" · "+row.label;
 const outputs=(project.equipmentFunctions||[]).filter(row=>row.kind==="output"&&(!options.unitId||row.unitId===options.unitId||row.id===current?.outputFunctionId));
 const source=equipmentUiSelect([["",base.choose],...outputs.map(row=>[row.id,labelOfFunction(row)])],current?.outputFunctionId||options.functionId,"binding.outputFunctionId");source.required=true;
 const kind=equipmentUiSelect(equipmentUiChoices(w.targets),current?.target?.kind||"inputFunction","binding.target.kind");
 const targetBox=uiEl("div",{class:"equipment-project__form equipment-project__wide"});
 const line=equipmentUiSelect([["",w.none],...(project.routingLines||[]).map(row=>[row.id,row.label||row.id])],current?.lineId,"binding.lineId");
 let readTarget;
 function renderTarget() {
  targetBox.replaceChildren();const prior=current?.target?.kind===kind.value?current.target:{};
  if(kind.value==="inputFunction") {
   const target=equipmentUiSelect([["",base.choose],...(project.equipmentFunctions||[]).filter(row=>row.kind==="input").map(row=>[row.id,labelOfFunction(row)])],prior.functionId,"binding.target.functionId");target.required=true;
   targetBox.append(uiField(w.target,target));readTarget=()=>({kind:kind.value,functionId:target.value});
  } else if(kind.value==="markPort") {
   const choices=(project.routingNodes||[]).filter(node=>node.host?.markId).map(node=>[node.id,(node.label||node.id)+" · "+labelOf(project,node.host.markId)]);
   const node=equipmentUiSelect([["",base.choose],...choices],prior.nodeId,"binding.target.nodeId");node.required=true;
   const portBox=uiEl("div");let port;
   const refreshPort=()=>{
    const ports=project.routingNodes?.find(row=>row.id===node.value)?.ports||[];
    port=equipmentUiSelect([["",base.choose],...ports.map(row=>[row.id,row.label||row.id])],node.value===prior.nodeId?prior.portId:"","binding.target.portId");port.required=true;
    portBox.replaceChildren(uiField(base.port,port));
   };
   node.addEventListener("change",refreshPort);refreshPort();targetBox.append(uiField(base.node,node),portBox);
   readTarget=()=>({kind:kind.value,markId:project.routingNodes?.find(row=>row.id===node.value)?.host?.markId,nodeId:node.value,portId:port.value});
  } else {
   const section=equipmentUiSelect([["",base.choose],...(project.routingLedSections||[]).map(row=>[row.id,row.label||labelOf(project,row.markId)||row.id])],prior.ledSectionId,"binding.target.ledSectionId");section.required=true;
   const channelBox=uiEl("div");let channel;
   const refreshChannel=()=>{
    const row=project.routingLedSections?.find(row=>row.id===section.value);
    const names=[...new Set([...(row?.profileSnapshot?.data?.channels||[]).map(item=>item.label),...(row?.channelMap||[]).map(item=>item.channel)].filter(Boolean))];
    channel=equipmentUiSelect([["",base.choose],...names.map(name=>[name,name])],section.value===prior.ledSectionId?prior.channel:"","binding.target.channel");channel.required=true;
    channelBox.replaceChildren(uiField(w.ledChannel,channel));
   };
   section.addEventListener("change",refreshChannel);refreshChannel();targetBox.append(uiField(w.section,section),channelBox);
   readTarget=()=>({kind:kind.value,ledSectionId:section.value,channel:channel.value});
  }
 }
 kind.addEventListener("change",renderTarget);renderTarget();
 form.append(uiField(w.outputFunction,source),uiField(w.targetKind,kind),targetBox,uiField(w.physicalLine,line),uiEl("p",{class:"equipment-project__hint",text:w.pathHint}));
 const evidence=equipmentUiEvidence(form,current?.evidence);
 return equipmentUiMount(api,{project,title:current?w.editAssignment:w.assign,form,read:()=>setEquipmentDriverBinding(project,{...(id?{id}:{}),outputFunctionId:source.value,lineId:line.value||null,target:readTarget(),evidence:evidence()})});
}
export function openEquipmentNodeUnit(api,nodeId) {
 const project=api.getState().project,node=project.routingNodes?.find(row=>row.id===nodeId);if(!node)return;
 const w=equipmentElectricWords;
 const form=uiEl("form",{class:"equipment-project__form"});
 const unit=equipmentUiSelect([["",w.noUnit],...(project.equipmentUnits||[]).map(row=>[row.id,row.label||row.id])],node.data?.equipmentUnitId,"node.equipmentUnitId");
 form.append(uiField(w.nodeUnit,unit));
 return equipmentUiMount(api,{project,title:w.nodeUnit+" · "+(node.label||node.id),form,read:()=>{
  const data={...node.data};if(unit.value)data.equipmentUnitId=unit.value;else delete data.equipmentUnitId;
  return applyRoutingPatch(project,{put:{routingNodes:[{...node,data}]}});
 }});
}
function equipmentElectricFormat(value) {return Number.isFinite(value)?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(value):equipmentElectricWords.none;}
export function equipmentDriverSection(api,unit) {
 const project=api.getState().project,w=equipmentElectricWords,base=strings.equipmentProject;
 const section=uiEl("section",{class:"equipment-project"});
 const functions=(project.equipmentFunctions||[]).filter(row=>row.unitId===unit.id&&row.kind==="output");
 const assignments=(project.driverBindings||[]).filter(row=>functions.some(fn=>fn.id===row.outputFunctionId));
 const context=equipmentLoadContext(project);
 const report=equipmentDriverReport(project,unit.id,context);
 const input=equipmentUnitLoad(project,unit.id,context);
 section.append(uiEl("h4",{text:unit.label}),uiEl("p",{class:"equipment-project__hint",text:w.inputPower+": "+equipmentElectricFormat(input.powerW)+" · "+w.outputPower+": "+equipmentElectricFormat(report.powerW)}),uiEl("div",{class:"equipment-project__actions"},[
  uiButton(w.parameters,{on:{click:()=>openEquipmentElectrical(api,unit.id)}}),uiButton(w.assign,{on:{click:()=>openEquipmentDriverAssignment(api,null,{unitId:unit.id})}}),
 ]));
 const table=uiEl("table",{class:"equipment-project__table"},[uiEl("thead",{},uiEl("tr",{},[base.channel,w.outputPower,w.current,w.voltageRange,""].map(label=>uiEl("th",{text:label,attrs:{scope:"col"}}))))]);
 const body=uiEl("tbody");
 for(const row of report.channels){const fn=functions.find(fn=>fn.id===row.functionId);body.append(uiEl("tr",{},[
  uiEl("th",{text:fn?.label||row.functionId,attrs:{scope:"row"}}),uiEl("td",{text:equipmentElectricFormat(row.powerW)}),uiEl("td",{text:equipmentElectricFormat(row.currentA)}),uiEl("td",{text:row.voltageRangeV?[row.voltageRangeV.min,row.voltageRangeV.max].map(equipmentElectricFormat).join(" – "):equipmentElectricFormat(fn?.electrical?.snapshot?.data?.voltageV)}),
  uiEl("td",{},uiButton(w.parameters,{on:{click:()=>openEquipmentFunctionElectrical(api,row.functionId)}})),
 ]));}
 table.append(body);if(report.channels.length)section.append(uiEl("div",{class:"equipment-project__table-scroll"},table));
 section.append(uiEl("p",{class:"equipment-project__hint",text:w.compatibility+": "+w.statuses[report.compatibility.status]+" · "+w.topology+": "+w.statuses[report.topology.status]}));
 for(const binding of assignments) {
  const target=binding.target;const label=target.kind==="inputFunction"?project.equipmentFunctions?.find(row=>row.id===target.functionId)?.label:target.kind==="markPort"?labelOf(project,target.markId):w.section+" "+target.ledSectionId+" · "+target.channel;
  section.append(uiEl("div",{class:"equipment-project__row"},[uiEl("span",{text:(functions.find(fn=>fn.id===binding.outputFunctionId)?.label||base.missing)+" → "+(label||base.missing)}),uiButton(base.edit,{on:{click:()=>openEquipmentDriverAssignment(api,binding.id)}}),uiIconButton("trash",{title:base.remove,on:{click:()=>equipmentDriverUiRemove(api,binding.id,label)}})]));
 }
 if(!assignments.length)section.append(uiEl("p",{class:"panel__empty",text:w.assignmentEmpty}));
 const problems=[...new Map(report.problems.map(issue=>[issue.messageKey+JSON.stringify(issue.args),issue])).values()];
 if(problems.length){const details=uiEl("details",{},uiEl("summary",{text:w.report}));for(const issue of problems)details.append(uiEl("p",{text:text(issue.messageKey,issue.args)}));section.append(details);}
 return section;
}

export async function equipmentDriverUiRemove(api,id,label,options={}) {
 const base=strings.equipmentProject;
 if(!appAllows("editMarks",api.getState()))return;
 const captured=api.getState().project;
 const removalStamp=equipmentProjectStamp(captured);
 if(!await (options.confirm||uiConfirm)({title:base.removeTitle,message:label||base.missing,confirmLabel:base.remove}))return;
 if(!appAllows("editMarks",api.getState())||api.getState().project!==captured||equipmentProjectStamp(captured)!==removalStamp){api.notify(text("equipmentProject.problems.stale"),"error");return;}
 const before=captured,result=setEquipmentDriverBinding(before,{id,remove:true});
 if(result.problems.length){api.notify(result.problems.map(issue=>text(issue.messageKey,issue.args)).join(" "),"error");return;}
 if(result.changed)(options.commit||canvasCommit)(before,result.project,base.remove);
}
