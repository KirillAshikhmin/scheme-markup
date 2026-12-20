import {openEquipmentCheck} from "./equipmentChecks.js";
import {equipmentRefLabel} from "../equipmentChecks.js";
import {openEquipmentBoardsWindow,openEquipmentMounting} from "./equipmentBoards.js";
import {openEquipmentNodeUnit} from "./equipmentElectrical.js";
import { routingTerminalDialog, routingPortSignalsDialog, routingTraceDialog } from "./routingTerminals.js";
import { appAllows } from "../app.js";
import { applyRoutingPatch, setMarkElectrical, labelOf, findType, findRoom, findScheme, routingInputStamp } from "../model.js";
import { electricalGroupPatch, electricalGroupRows, electricalNodeAccessPatch, electricalPortBindingPatch, electricalAccessOf, electricalProjectIssues, electricalPointRow, electricalMarkIsPhysical, ELECTRICAL_PROTOCOLS } from "../routing/electricalProject.js";
import { canvasCommit } from "../canvas.js";
import { openRoutingCalculation } from "./routingCalculation.js";
import { routingBusDialog } from "./routingConnections.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

function projectElectricalSelect(choices,value,name) {
  const select=uiEl("select",{class:"ui-select",attrs:{name}},choices.map(([value,text])=>uiEl("option",{value,text})));
  select.value=value??"";return select;
}
function projectElectricalFunctionOptions(project,moduleMarkId,direction,currentId) {
  const w=strings.electricalProject;
  const choices=[["",w.functionUnbound]];
  for(const fn of project.equipmentFunctions||[]){
    if(fn.kind!==direction)continue;
    const unit=project.equipmentUnits?.find(row=>row.id===fn.unitId);if(!unit)continue;
    const located=project.routingNodes?.find(node=>node.id===unit.location?.routingNodeId);
    if(unit.location?.markId&&!electricalMarkIsPhysical(project,unit.location.markId)||unit.location?.routingNodeId!=null&&!located||located?.host?.markId&&!electricalMarkIsPhysical(project,located.host.markId))continue;
    const marks=new Set([unit.location?.markId,project.routingNodes?.find(node=>node.id===unit.location?.routingNodeId)?.host?.markId,...(project.routingNodes||[]).filter(node=>node.data?.equipmentUnitId===unit.id).map(node=>node.host?.markId),...(fn.endpoints||[]).map(end=>project.routingNodes?.find(node=>node.id===end.nodeId)?.host?.markId)]);
    if(marks.has(moduleMarkId)&&electricalMarkIsPhysical(project,moduleMarkId))choices.push([fn.id,unit.label+" · "+fn.label+" (#"+fn.id+")"]);
  }
  if(currentId&&!choices.some(([id])=>id===currentId))choices.push([currentId,text("electricalProject.functionMissing",{id:currentId})]);
  return choices;
}

const projectElectricalNumber = value => value==null?"—":new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(value);
// Редакции объекта неизменяемы. Возврат по истории восстанавливает и её индекс.
const projectElectricalIndex = new WeakMap();
export function projectElectricalMark(project, id) {
  if (!project) return null;
  let index = projectElectricalIndex.get(project);
  if (!index) {
    index = new Map();
    for (const mark of project.marks) if (!index.has(mark.id)) index.set(mark.id, mark);
    projectElectricalIndex.set(project, index);
  }
  return index.get(id) || null;
}

export function electricalMarkButton(state,api,markId) {
  const mark = projectElectricalMark(state.project, markId);
  if(!mark||mark.kind==="comment"||!appAllows("editMarks",state))return null;
  return uiButton(strings.electricalProject.markTitle,{attrs:{"data-mark-electrical":markId},on:{click:()=>openElectricalProject(api,{page:"consumers",markId})}});
}
export function openElectricalProject(api,options={}) {
  const w=strings.electricalProject;
  let page=options.page||"groups",closed=false,unsubscribe=()=>{};
  const body=uiEl("div",{class:"electrical-project",attrs:{"data-electrical-project":""}});
  const close=()=>{closed=true;unsubscribe();modal.close();};
  const modal=uiModal({title:w.title,body,actions:[uiButton(w.close,{on:{click:close}})],onCancel:close});
  modal.card.classList.add("routing-calculation-modal","electrical-project-modal");
  modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-modal","true");modal.card.setAttribute("aria-label",w.title);
  const project=()=>api.getState().project;
  const editable=()=>appAllows("editRouting",api.getState())||appAllows("editMarks",api.getState());
  const markLabel=(p,id)=>{const mark=projectElectricalMark(p,id);return mark?[labelOf(p,id),findType(p,mark.typeId)?.name,findRoom(p,mark.roomId)?.name].filter(Boolean).join(" · "):w.unknown;};
  const nodeLabel=(p,node)=>node.label||[labelOf(p,node.host?.markId||node.data?.markId),strings.routing.nodeKinds[node.kind]].filter(Boolean).join(" · ")||w.unknown;
  const marks=p=>p.marks.filter(m=>m.kind!=="comment");
  const markOptions=p=>[["",w.none],...marks(p).filter(mark=>electricalMarkIsPhysical(p,mark)).map(m=>[m.id,markLabel(p,m.id)])];
  const error=()=>uiEl("p",{class:"routing-error",attrs:{role:"alert","data-electrical-error":""}});
  const field=(label,control,parent)=>{parent.append(uiField(label,control));return control;};
  const input=(value,name,type="text")=>uiEl("input",{class:"ui-input",type,value:value??"",attrs:{name,...(type==="number"?{step:"any",min:"0"}:{})}});
  const numeric=control=>control.value.trim()===""?undefined:Number(control.value);
  const hint=(value,parent=body)=>parent.append(uiEl("p",{class:"electrical-project-hint",text:value}));
  const go=(next)=>{page=next;render();};
  function header(title) {
    const scroller=modal.card.querySelector(".modal__body");if(scroller)scroller.scrollTop=0;
    body.replaceChildren(uiEl("nav",{class:"electrical-project-tabs",attrs:{"aria-label":w.title}},["groups","consumers","nodes","io","checks"].map(key=>uiButton(w[key],{class:"ui-btn"+(key===page?" is-on":""),attrs:{"aria-pressed":String(key===page),"data-electrical-page":key},on:{click:()=>go(key)}}))),uiEl("h4",{text:title}));
  }
  function commit(base,result,label,err) {
    if(closed)return false;
    if(!editable()){err.textContent=w.readonly;return false;}
    if(project()!==base){err.textContent=w.stale;return false;}
    if(result.problems?.length){err.textContent=result.problems.map(p=>text(p.messageKey,p.args)).join(" ");return false;}
    const saved=result.patch?applyRoutingPatch(base,result.patch,{expectedStamp:routingInputStamp(base)}):result;
    if(saved.problems?.length){err.textContent=saved.problems.map(p=>text(p.messageKey,p.args)).join(" ");return false;}
    if(saved.changed)(options.commit||canvasCommit)(base,saved.project,label);
    return true;
  }
  function actions(form,save) {
    const row=uiEl("div",{class:"routing-actions electrical-form-actions"});
    if(editable())row.append(uiEl("button",{class:"ui-btn ui-btn--primary",type:"submit",text:save||w.save}));
    row.append(uiButton(w.back,{on:{click:render}}));form.append(row);
    if(!editable())for(const control of form.querySelectorAll("input,select,textarea"))control.disabled=true;
  }
  function listTable(headers,rows,title) {
    const head=uiEl("thead",{},[uiEl("tr",{},headers.map(label=>uiEl("th",{text:label,attrs:{scope:"col"}})))]);
    const tbody=uiEl("tbody");
    for(const row of rows)tbody.append(uiEl("tr",{},row.map((value,i)=>uiEl(i===0?"th":"td",{...(i===0?{attrs:{scope:"row"}}:{})},typeof value==="object"&&value!==null?value:uiEl("span",{text:value??w.none})))));
    const wrap=uiEl("div",{class:"routing-led-table-wrap",attrs:{tabindex:"0",role:"region","aria-label":title}},[uiEl("table",{class:"routing-led-table routing-output-table"},[head,tbody])]);
    body.append(wrap);
  }
  function openLibrary() {openRoutingCalculation(api,{family:"protection",onClose:render});}
  function groupForm(lineId=null,draft=null) {
    const p=project(),line=p.routingLines?.find(l=>l.id===lineId),group=line?.settings.powerGroup;
    header(w.groups);
    const form=uiEl("form",{class:"electrical-project-form",attrs:{"data-electrical-group-form":lineId||"new"}}),err=error();
    if(!group&&(p.routingLines||[]).some(l=>l.system==="power"&&!l.settings.powerGroup)) {
      const chooser=projectElectricalSelect([["",w.newLine],...(p.routingLines||[]).filter(l=>l.system==="power"&&!l.settings.powerGroup).map(l=>[l.id,l.label])],lineId,"powerLine");
      chooser.addEventListener("change",()=>groupForm(chooser.value||null));field(w.line,chooser,form);
    }
    const mainFields=uiEl("div",{class:"electrical-field-grid"});
    const name=field(w.designation,input(draft?.designation??group?.designation??line?.label??"","designation"),mainFields);name.required=true;
    const source=field(w.sourceMark,projectElectricalSelect(markOptions(p),draft?.sourceMarkId??group?.sourceMarkId??p.routingNodes?.find(n=>n.id===line?.source.nodeId)?.host?.markId,"sourceMarkId"),mainFields);source.required=true;form.append(mainFields);
    const selected=new Set(draft?.consumerMarkIds||group?.consumerMarkIds||(line?.members||[]).filter(m=>{
      const node=p.routingNodes?.find(n=>n.id===m.nodeId),port=node?.ports?.find(port=>port.id===m.portId);return node?.kind!=="junction"&&["power","load","acInput"].includes(port?.kind);
    }).map(m=>p.routingNodes?.find(n=>n.id===m.nodeId)?.host?.markId).filter(Boolean));
    const box=uiEl("fieldset",{class:"electrical-consumer-choice"},[uiEl("legend",{text:w.members})]),filter=input("","consumerSearch","search"),choices=uiEl("div",{class:"electrical-choice-list"});
    filter.placeholder=w.search;filter.setAttribute("aria-label",w.search);
    const checkRows=marks(p).filter(mark=>electricalMarkIsPhysical(p,mark)||selected.has(mark.id)).sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id))).map(mark=>{
      const control=uiEl("input",{type:"checkbox",attrs:{value:mark.id,name:"consumerMarkId"}});control.checked=selected.has(mark.id);
      const label=markLabel(p,mark.id);
      const row=uiEl("label",{class:"electrical-choice"},[control,uiEl("span",{text:label})]);
      choices.append(row);return {row,control,mark,query:label.toLowerCase()};
    });
    const filterRows=()=>{
      const query=filter.value.trim().toLowerCase();
      const disabled=!editable();
      for(const item of checkRows){
        const same=item.mark.id===source.value;
        item.row.hidden=same||!item.query.includes(query);
        item.control.disabled=same||disabled;
        if(same)item.control.checked=false;
      }
    };
    filter.addEventListener("input",filterRows);source.addEventListener("change",filterRows);filterRows();box.append(filter,choices);form.append(box);
    const protectionUnit=field(strings.equipmentBoards.protectionUnit,projectElectricalSelect([["",w.none],...(p.equipmentUnits||[]).filter(unit=>unit.kind==="device").map(unit=>[unit.id,unit.label||unit.id])],draft?.protectionUnitId??line?.settings?.protectionUnitId,"protectionUnitId"),form);
    const profiles=(p.routingProfiles||[]).filter(profile=>profile.family==="protection");
    const protection=field(w.protection,projectElectricalSelect([[line?.settings.protectionSnapshot?"keep":"",line?.settings.protectionSnapshot?w.keepProtection:w.noProtection],...(line?.settings.protectionSnapshot?[["",w.noProtection]]:[]),...profiles.map(profile=>[profile.id,profile.label])],draft?.protectionProfileId??(line?.settings.protectionSnapshot?"keep":""),"protectionProfileId"),form);
    form.append(uiButton(w.passports,{on:{click:()=>{
      const kept={designation:name.value,sourceMarkId:source.value,consumerMarkIds:checkRows.filter(row=>row.control.checked).map(row=>row.mark.id),protectionProfileId:protection.value,protectionUnitId:protectionUnit.value};
      openRoutingCalculation(api,{family:"protection",onClose:()=>groupForm(lineId,kept)});
    }}}));hint(w.routeHint,form);form.append(err);
    form.addEventListener("submit",event=>{
      event.preventDefault();if(!form.reportValidity())return;
      const prepared=electricalGroupPatch(p,{lineId,protectionUnitId:protectionUnit.value,designation:name.value,sourceMarkId:source.value,consumerMarkIds:checkRows.filter(r=>r.control.checked&&!r.control.disabled).map(r=>r.mark.id),...(protection.value==="keep"?{}:{protectionProfileId:protection.value})});
      if(commit(p,prepared,w.groupSaved,err))render();
    });
    actions(form);
    if(group&&editable())form.append(uiButton(w.removeGroup,{class:"ui-btn ui-btn--danger",title:w.removeHint,on:{click:()=>{if(commit(p,electricalGroupPatch(p,{lineId,remove:true}),w.groupSaved,err))render();}}}));
    body.append(form);
  }
  function groups() {
    header(w.groups);hint(w.groupHint);
    const p=project(),rows=electricalGroupRows(p);
    const commands=uiEl("div",{class:"routing-actions"});
    if(editable())commands.append(uiButton(w.createGroup,{class:"ui-btn ui-btn--primary",attrs:{"data-electrical-create-group":""},on:{click:()=>groupForm()}}));
    commands.append(uiButton(w.passports,{on:{click:openLibrary}}));body.append(commands);
    if(!rows.length)hint(w.empty);
    for(const row of rows) {
      const card=uiEl("section",{class:"electrical-group-card",attrs:{"data-power-group":row.lineId}});
      card.append(uiEl("h4",{text:row.designation}),uiEl("p",{text:markLabel(p,row.sourceMarkId)}),uiEl("strong",{text:text("electricalProject.knownW",{value:projectElectricalNumber(row.knownPowerW)})}));
      if(row.unknownCount)card.append(uiEl("p",{class:"electrical-project-attention",text:text("electricalProject.missingLoads",{count:row.unknownCount})}));
      if(row.controlledIssueCount)card.append(uiEl("p",{class:"electrical-project-attention",text:text("electricalProject.controlledIssues",{count:row.controlledIssueCount})}));
      if(row.unverifiedCount)card.append(uiEl("p",{text:text("electricalProject.unverified",{count:row.unverifiedCount})}));
      card.append(uiEl("p",{text:w.protection+": "+(row.protection?.label||w.noProtection)}),uiEl("p",{text:row.consumers.map(consumer=>labelOf(p,consumer.markId)+(consumer.supply?" "+text("electricalProject.through",{label:labelOf(p,consumer.supply.fromMarkId)}):"")).join(", ")}));
      const controls=uiEl("div",{class:"routing-actions"},[uiButton(w.edit,{on:{click:()=>groupForm(row.lineId)}})]);
      const protectionUnitId=p.routingLines?.find(line=>line.id===row.lineId)?.settings?.protectionUnitId;
      if(protectionUnitId)controls.append(uiButton(strings.equipmentBoards.openBoard,{on:{click:()=>openEquipmentBoardsWindow(api,{unitId:protectionUnitId,onGroup:lineId=>openElectricalProject(api,{lineId})})}}),uiButton(strings.equipmentBoards.shortMounting,{on:{click:()=>openEquipmentMounting(api,protectionUnitId)}}));
      controls.append(uiButton(strings.routingTerminals.traceTitle,{attrs:{"data-routing-trace-group":row.lineId},on:{click:()=>{close();routingTraceDialog(api,{lineId:row.lineId});}}}));
      if(editable()&&options.onRouteGroup)controls.append(uiButton(w.routeGroup,{attrs:{"data-power-group-route":row.lineId},on:{click:()=>{close();options.onRouteGroup(row.lineId);}}}));
      controls.append(uiButton(strings.routingCalculation.electrical,{on:{click:()=>{close();openRoutingCalculation(api,{page:"electrical",lineId:row.lineId});}}}));
      card.append(controls);body.append(card);
    }
  }
  function markForm(markId) {
    const p=project(),mark=projectElectricalMark(p,markId);if(!mark||mark.kind==="comment")return render();
    header(w.markTitle+" · "+labelOf(p,markId));
    body.append(uiButton(strings.routingTerminals.traceTitle,{attrs:{"data-routing-trace-mark":markId},on:{click:()=>{close();routingTraceDialog(api,{markId});}}}));
    const data=mark.electrical||{},form=uiEl("form",{class:"electrical-project-form",attrs:{"data-electrical-mark-form":markId}}),grid=uiEl("div",{class:"electrical-field-grid"}),err=error(),fields={};
    const effective=electricalPointRow(p,markId);
    if(effective.loadOrigin==="passport")hint(w.passportPriority,form);
    hint(text("electricalProject.effectivePower",{value:projectElectricalNumber(effective.inputPowerW)}),form);
    // Противоречие проектного значения и паспорта показывается обоими
    // числами; одно не подменяет другое.
    const designPower=Number.isFinite(data.designPowerW)?data.designPowerW:null;
    const passportPower=Number.isFinite(effective.passportPowerW)?effective.passportPowerW:null;
    if(designPower!=null&&passportPower!=null&&Math.abs(designPower-passportPower)>Math.max(1,Math.abs(passportPower)*.01))
      hint(text("electricalProject.sourcesConflict",{design:projectElectricalNumber(designPower),passport:projectElectricalNumber(passportPower)}),form);
    fields.nature=field(w.nature,projectElectricalSelect([["",text("electricalProject.legacyNature",{value:w.natures[effective.nature]})],...Object.entries(w.natures)],data.nature,"nature"),grid);
    fields.role=field(w.pointRole,projectElectricalSelect([["",w.unknown],...Object.entries(w.roles)],data.role,"role"),grid);
    fields.purpose=field(w.purpose,input(data.purpose,"purpose"),grid);
    fields.currentKind=field(w.currentKind,projectElectricalSelect([["",w.unknown],...Object.entries(w.currentKinds)],data.currentKind,"currentKind"),grid);
    fields.inputKind=field(w.inputKind,projectElectricalSelect(Object.entries(w.inputKinds),data.inputKind||"activeInput","inputKind"),grid);
    for(const name of ["powerW","voltageV"])fields[name]=field(w[name],input(data[name],name,"number"),grid);
    fields.powerBasis=field(w.powerBasis,projectElectricalSelect([["",w.unknown],...Object.entries(w.powerBases)],data.powerBasis||(data.designPowerW==null&&data.powerW!=null?"passport":""),"powerBasis"),grid);
    fields.designPowerW=field(w.designPowerW,input(data.designPowerW,"designPowerW","number"),grid);

    fields.network=field(w.network,projectElectricalSelect([["",w.unknown],...Object.entries(w.networks)],data.network,"network"),grid);
    fields.balanced=field(w.balanced,projectElectricalSelect([["",w.unknown],["true",w.yes],["false",w.no]],data.balanced==null?"":String(data.balanced),"balanced"),grid);
    const showBalance=()=>{fields.balanced.closest(".ui-field").hidden=fields.network.value!=="balancedThreePhaseAC";};fields.network.addEventListener("change",showBalance);showBalance();
    fields.connection=field(w.connection,input(data.connection,"connection"),grid);
    fields.ip=field(w.ip,input(data.ip,"ip"),grid);fields.ip.placeholder=w.ipExample;
    form.append(grid);
    const protocols=uiEl("fieldset",{class:"electrical-protocols"},[uiEl("legend",{text:w.protocols})]);const protocolFields=[];
    for(const key of ELECTRICAL_PROTOCOLS) {
      const control=uiEl("input",{type:"checkbox",attrs:{name:"protocol",value:key}});control.checked=Array.isArray(data.protocols)&&data.protocols.includes(key);
      protocols.append(uiEl("label",{class:"electrical-choice"},[control,uiEl("span",{text:w.protocolNames[key]})]));protocolFields.push(control);
    }
    form.append(protocols);
    hint(w.ownLoadHint,form);
    const controlled=uiEl("fieldset",{class:"electrical-controlled-load"},[uiEl("legend",{text:w.controlledLoad})]);
    fields.controlledLoadState=field(w.controlledLoadState,projectElectricalSelect(Object.entries(w.controlledStates),data.controlledLoadState||(data.controlledMarkIds?.length?"linked":"unknown"),"controlledLoadState"),controlled);
    fields.controlledPowerW=field(w.controlledPowerW,input(data.controlledPowerW,"controlledPowerW","number"),controlled);
    const controlledIds=new Set(data.controlledMarkIds||[]);const controlledInputs=[];
    const controlSearch=input("","controlledSearch","search");controlSearch.placeholder=w.search;controlSearch.setAttribute("aria-label",w.search);
    const controlSearchField=uiField(w.findConsumer,controlSearch);
    const controlChoices=uiEl("div",{class:"electrical-choice-list"});
    const controlMarks=marks(p).filter(mark=>mark.id!==markId&&(electricalMarkIsPhysical(p,mark)||controlledIds.has(mark.id)));
    for(const id of controlledIds)if(!controlMarks.some(mark=>mark.id===id))controlMarks.push({id,missing:true});
    for(const mark of controlMarks.sort((a,b)=>Number(controlledIds.has(b.id))-Number(controlledIds.has(a.id)))) {
      const checkbox=uiEl("input",{type:"checkbox",attrs:{name:"controlledMarkId",value:mark.id}});checkbox.checked=controlledIds.has(mark.id);
      controlChoices.append(uiEl("label",{class:"electrical-choice"},[checkbox,uiEl("span",{text:mark.missing?text("electricalProject.missingPoint",{id:mark.id}):markLabel(p,mark.id)})]));controlledInputs.push(checkbox);
    }
    controlSearch.addEventListener("input",()=>{const query=controlSearch.value.trim().toLowerCase();for(const row of controlChoices.children)row.hidden=!row.textContent.toLowerCase().includes(query);});
    const showControlChoices=()=>{const hidden=fields.controlledLoadState.value!=="linked";controlSearchField.hidden=hidden;controlChoices.hidden=hidden;};fields.controlledLoadState.addEventListener("change",showControlChoices);showControlChoices();
    controlled.append(controlSearchField,controlChoices);hint(w.controlledHint,controlled);form.append(controlled);
    const controlVisibility=()=>{controlled.hidden=fields.role.value!=="control"&&data.controlledLoadState==null&&data.controlledPowerW==null&&!data.controlledMarkIds?.length;};
    fields.role.addEventListener("change",controlVisibility);controlVisibility();
    const selection=uiEl("details",{class:"electrical-model-selection"},[uiEl("summary",{text:w.modelSelection})]);
    const selectionGrid=uiEl("div",{class:"electrical-field-grid"});
    const modelOptions=[["",w.none],...(p.equipment||[]).map(item=>[item.id,[item.vendor,item.name,item.code].filter(Boolean).join(" · ")])];
    if(data.modelEquipmentId&&!p.equipment?.some(item=>item.id===data.modelEquipmentId))modelOptions.push([data.modelEquipmentId,w.problems.modelMissing]);
    fields.modelEquipmentId=field(w.modelEquipment,projectElectricalSelect(modelOptions,data.modelEquipmentId,"modelEquipmentId"),selectionGrid);
    fields.modelName=field(w.modelName,input(data.modelName,"modelName"),selectionGrid);
    fields.modelStatus=field(w.modelStatus,projectElectricalSelect([["",w.unknown],...Object.entries(w.statuses)],data.modelStatus,"modelStatus"),selectionGrid);
    selection.append(selectionGrid);hint(w.modelHint,selection);form.append(selection);

    const advanced=uiEl("details",{},[uiEl("summary",{text:w.calculation})]);const advancedGrid=uiEl("div",{class:"electrical-field-grid"});
    for(const name of ["currentA","cosPhi","efficiency","simultaneity"])fields[name]=field(w[name],input(data[name],name,"number"),advancedGrid);
    advanced.append(advancedGrid);form.append(advanced);hint(w.loadHint,form);
    const source=field(w.dataSource,input(data.source,"source"),form);source.placeholder=w.sourceHint;
    const sourceUrl=field(w.sourceUrl,input(data.sourceUrl,"sourceUrl","url"),form);
    const status=field(w.dataStatus,projectElectricalSelect(Object.entries(w.statuses),data.status||"owner","status"),form);hint(w.statusHint,form);
    form.append(err);form.addEventListener("submit",event=>{
      event.preventDefault();if(!form.reportValidity())return;
      const value={...Object.fromEntries(Object.entries(fields).map(([key,control])=>[key,key==="balanced"?(control.value===""?undefined:control.value==="true"):control.type==="number"?numeric(control):control.value])),source:source.value,sourceUrl:sourceUrl.value,status:status.value,protocols:protocolFields.filter(c=>c.checked).map(c=>c.value)};
      if(controlled.hidden){delete value.controlledLoadState;delete value.controlledPowerW;}else value.controlledMarkIds=fields.controlledLoadState.value==="none"?[]:controlledInputs.filter(c=>c.checked).map(c=>c.value);
      if(commit(p,setMarkElectrical(p,markId,value),w.markSaved,err))render();
    });
    actions(form);
    if(editable()&&mark.electrical)form.append(uiButton(w.clearMark,{class:"ui-btn ui-btn--danger",on:{click:()=>{if(commit(p,setMarkElectrical(p,markId,{}),w.markSaved,err))render();}}}));
    body.append(form);
  }
  function consumers() {
    header(w.consumers);const p=project(),search=input("","markSearch","search");search.placeholder=w.search;search.setAttribute("aria-label",w.search);body.append(search);
    const list=uiEl("div");body.append(list);
    const rows = marks(p).map(mark => {
      const label = markLabel(p, mark.id);
      const data=electricalPointRow(p,mark.id),row=uiEl("div",{class:"electrical-consumer-row"});
      row.append(uiButton(label,{class:"ui-btn electrical-consumer-name",attrs:{"data-electrical-consumer":mark.id},on:{click:()=>markForm(mark.id)}}),uiEl("span",{text:text("electricalProject.consumerPower",{value:projectElectricalNumber(data.inputPowerW),status:data.nature==="virtual"?w.natures.virtual:w.statuses[data.loadStatus]||w.unknown})}));list.append(row);
      return { row, query: label.toLowerCase() };
    });
    search.addEventListener("input", () => {
      const query = search.value.trim().toLowerCase();
      for (const item of rows) item.row.hidden = !item.query.includes(query);
    });
  }
  function accessForm(nodeId) {
    const p=project(),node=p.routingNodes?.find(n=>n.id===nodeId);if(!node)return render();
    header(w.nodes+" · "+nodeLabel(p,node));
    if(node.kind==="junction")body.append(uiButton(strings.routingTerminals.terminalsTitle,{attrs:{"data-routing-terminals-open":node.id},on:{click:()=>{close();routingTerminalDialog(api,node.id);}}}));
    if(node.ports?.length)body.append(uiButton(strings.routingTerminals.requiredTitle,{attrs:{"data-routing-required-open":node.id},on:{click:()=>{close();routingPortSignalsDialog(api,node.id);}}}));
    body.append(uiButton(strings.equipmentConnections.nodeUnit,{on:{click:()=>openEquipmentNodeUnit(api,node.id)}}));
    const current=electricalAccessOf(node),form=uiEl("form",{class:"electrical-project-form",attrs:{"data-electrical-access-form":nodeId}}),err=error();
    const status=field(w.access,projectElectricalSelect(Object.entries(w.accessStates),current.status,"accessStatus"),form);
    const location=field(w.accessLocation,input(current.location,"accessLocation"),form),note=field(w.accessNote,input(current.note,"accessNote"),form);
    hint(w.accessHint,form);form.append(err);
    form.addEventListener("submit",event=>{event.preventDefault();if(commit(p,electricalNodeAccessPatch(p,{nodeId,access:{status:status.value,location:location.value,note:note.value}}),w.accessSaved,err))render();});
    actions(form);body.append(form);
  }
  function nodes() {
    header(w.nodes);const p=project(),nodes=(p.routingNodes||[]).filter(n=>["junction","powerSupply","controller"].includes(n.kind));
    if(!nodes.length)hint(w.empty);
    listTable([w.nodeHeaders[0],w.nodeHeaders[1],w.access,w.accessLocation,w.edit],nodes.map(node=>{
      const actions=uiEl("div",{class:"routing-actions"},[uiButton(w.edit,{on:{click:()=>accessForm(node.id)}})]);
      if(options.onNode)actions.append(uiButton(w.showPlan,{on:{click:()=>{close();options.onNode(node.id);}}}));
      if(options.onBranch&&node.kind==="junction"&&editable())actions.append(uiButton(w.branch,{on:{click:()=>{close();options.onBranch(node.id);}}}));
      const access=electricalAccessOf(node);return [nodeLabel(p,node),findScheme(p,node.schemeId)?.name,w.accessStates[access.status],access.location||w.none,actions];
    }),w.nodes);
  }
  function bindingForm(nodeId,portId) {
    const p=project(),node=p.routingNodes?.find(n=>n.id===nodeId),port=node?.ports?.find(p=>p.id===portId);if(!port)return render();
    header(w.io+" · "+nodeLabel(p,node)+" / "+(port.label||port.kind||w.unknown));
    const binding=port.ioBinding||{},form=uiEl("form",{class:"electrical-project-form",attrs:{"data-electrical-binding-form":portId}}),err=error();
    const module=field(w.module,projectElectricalSelect(markOptions(p),binding.moduleMarkId,"moduleMarkId"),form);module.required=true;
    const direction=field(w.direction,projectElectricalSelect(Object.entries(w.directions),binding.direction||"output","direction"),form);
    const equipmentFunction=field(w.equipmentFunction,projectElectricalSelect(projectElectricalFunctionOptions(p,module.value,direction.value,binding.equipmentFunctionId),binding.equipmentFunctionId,"equipmentFunctionId"),form);
    const refreshFunction=()=>{const value=equipmentFunction.value;equipmentFunction.replaceChildren(...projectElectricalFunctionOptions(p,module.value,direction.value,value).map(([value,text])=>uiEl("option",{value,text})));equipmentFunction.value=value;};
    module.addEventListener("change",refreshFunction);direction.addEventListener("change",refreshFunction);hint(w.functionHint,form);
    const channel=field(w.channel,input(binding.channel,"channel"),form);channel.required=true;
    const terminal=field(w.terminal,input(binding.terminal,"terminal"),form);
    const source=field(w.dataSource,input(binding.source,"bindingSource"),form);
    const status=field(w.dataStatus,projectElectricalSelect(["draft","verified"].map(key=>[key,w.statuses[key]]),binding.status||"draft","bindingStatus"),form);
    hint(w.ioHint,form);form.append(err);
    form.addEventListener("submit",event=>{event.preventDefault();if(!form.reportValidity())return;if(commit(p,electricalPortBindingPatch(p,{nodeId,portId,binding:{moduleMarkId:module.value,direction:direction.value,channel:channel.value,terminal:terminal.value,source:source.value,status:status.value,equipmentFunctionId:equipmentFunction.value||null}}),w.bindingSaved,err))render();});
    actions(form);if(editable()&&port.ioBinding)form.append(uiButton(w.bindingClear,{on:{click:()=>{if(commit(p,electricalPortBindingPatch(p,{nodeId,portId,binding:null}),w.bindingSaved,err))render();}}}));
    body.append(form);
  }
  function io() {
    header(w.io);hint(w.ioHint);const p=project(),ports=(p.routingNodes||[]).flatMap(node=>(node.ports||[]).map(port=>({node,port})));
    const buses=(p.routingLines||[]).filter(line=>["dali","modbusRtu"].includes(line.system));
    if(buses.length) {
      const busActions=uiEl("div",{class:"routing-actions"});
      for(const line of buses)busActions.append(uiButton(w.busSettings+" · "+line.label,{attrs:{"data-electrical-bus":line.id},on:{click:()=>{close();routingBusDialog(api,line.id);}}}));
      body.append(busActions);
    }
    if(!ports.length)hint(w.empty);
    listTable([...w.ioHeaders,w.edit],ports.map(({node,port})=>{
      const b=port.ioBinding;
      return [nodeLabel(p,node)+" / "+(port.label||port.kind||w.unknown),b?markLabel(p,b.moduleMarkId):w.none,b?w.directions[b.direction]:w.none,b?.channel,b?.terminal,b?w.statuses[b.status]:w.none,uiButton(w.edit,{attrs:{"data-electrical-io":port.id},on:{click:()=>bindingForm(node.id,port.id)}})];
    }),w.io);
  }
  function checks() {
    header(w.checks);hint(w.checkHint);const p=project(),issues=electricalProjectIssues(p);
    hint(issues.length?text("electricalProject.checkCount",{count:issues.length}):w.noIssues);
    listTable(w.checkHeaders,issues.map(issue=>{
      const ref=issue.refs[0];let label=ref?equipmentRefLabel(p,ref):w.unknown;
      if(ref?.collection==="routingLines")label=p.routingLines.find(l=>l.id===ref.id)?.settings.powerGroup?.designation||p.routingLines.find(l=>l.id===ref.id)?.label||label;
      if(ref?.collection==="routingNodes")label=p.routingNodes.find(n=>n.id===ref.id)?.label||label;
      const mark=issue.refs.find(r=>r.collection==="marks");
      if(mark)label+=" · "+(labelOf(p,mark.id)||w.unknown);
      return [uiButton(label,{on:{click:()=>{if(openEquipmentCheck(api,issue))return;const portRef=issue.refs.find(r=>r.collection==="routingPorts"),owner=portRef&&p.routingNodes.find(node=>node.ports?.some(port=>port.id===portRef.id));if(owner){page="io";bindingForm(owner.id,portRef.id);}else if(mark){page="consumers";markForm(mark.id);}else if(ref?.collection==="routingLines"){page="groups";groupForm(ref.id);}else if(ref?.collection==="routingNodes"){page="nodes";accessForm(ref.id);}}}}),w.severity[issue.severity]||issue.severity,text(issue.messageKey,issue.args)];
    }),w.checks);
  }
  function render() {if(closed)return;if(page==="consumers")consumers();else if(page==="nodes")nodes();else if(page==="io")io();else if(page==="checks")checks();else groups();}
  // Смена объекта не оставляет форму, способную записать данные в другой проект.
  const projectId=project().id;
  unsubscribe=api.subscribe(()=>{if(!closed&&project()?.id!==projectId)close();});
  // Из карточки сразу открываем её форму. Общий список потребителей и
  // расчёт их мощностей понадобятся только при переходе к списку.
  if(options.markId)markForm(options.markId);
  else if(options.nodeId)accessForm(options.nodeId);
  else if(options.lineId)groupForm(options.lineId);
  else render();
}
