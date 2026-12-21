import { appAllows } from "../app.js";
import { applyRoutingPatch, applyRoutingProposal, labelOf } from "../model.js";
import { canvasCommit } from "../canvas.js";
import { ROUTING_PROFILE_FIELDS, ROUTING_ELECTRICAL_FIELDS, ROUTING_LED_CONDITIONS_FIELDS, routingLedCalculationPatch, routingLedWiringPatch, routingElectricalSettingsPatch, routingProfilePatch, routingProfileAssignmentPatch, routingReportForScope } from "../routing/model.js";
import { ROUTING_ALLOWANCE_FIELDS, buildCalculationInput, buildElectricalReport, routingElectricalReportState, buildLedSupplyReport, routingLedReportState, suggestElectricalCharacteristics } from "../routing/calculations.js";
import { buildRoutingInput, proposePowerSupplyPlacement } from "../routing/planner.js";
import { routingOutputCell, routingReportOutputState, routingCableTypeSummary } from "../routing/presentation.js";
import { routingWorkspaceChecks } from "../projectChecks.js";
import { exportRoutingDialog } from "./export.js";
import { routingRuleSet } from "../routing/rules.js";
import { routingSnapshotRequest, routingSnapshotCached, routingSnapshotCancel } from "../routingCheckClient.js";
import { routingLocalFallback } from "./routingJobs.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

const routingLedDraftSessions=new Map();

function calculationSelect(choices,value,name,change) {
  const control=uiEl("select",{class:"ui-select",attrs:{name},on:change?{change}:{}},choices.map(([key,label])=>uiEl("option",{value:key,text:label})));
  control.value=value??"";return control;
}

export function openRoutingCalculation(api,options={}) {
  const w=strings.routingCalculation,body=uiEl("div",{class:"routing-calculation",attrs:{"data-routing-calculation":""}});
  let quantityView=null;
  const placement={options:{maxAdditional:0,movableNodeIds:[],sectionIds:(api.getState().project.routingLedSections||[]).filter(s=>api.getState().project.marks.some(m=>m.id===s.markId&&m.schemeId===api.getState().schemeId)).map(s=>s.id)},result:null,base:null,index:0,job:null,notice:""};
  function stopPlacement(){placement.job?.abort();placement.job=null;}
  const ledKey=api.getState().project.id;
  if(!routingLedDraftSessions.has(ledKey))routingLedDraftSessions.set(ledKey,{drafts:new Map(),preview:null,sectionId:options.sectionId||''});
  const ledSession=routingLedDraftSessions.get(ledKey);
  const electricalDrafts=new Map();let electricalPreview=null;let electricalLineId=options.lineId||"";
  let mode=options.page||"library",family=options.family||"cable",targetValue=options.target?options.target.collection+":"+options.target.id:"",unsubscribe=()=>{},closed=false;
  const error=uiEl("p",{class:"routing-error",attrs:{role:"alert","data-passport-error":""}});
  const unsubscribeReports=routingWorkspaceChecks.subscribe(changed=>{
    if (changed===project() && !modal.card.hidden && ["summary","journal"].includes(mode)) render();
  });
  const close=()=>{stopPlacement();closed=true;unsubscribe();unsubscribeReports();if(quantityPending?.token!=null)routingSnapshotCancel(quantityPending.token);document.removeEventListener("keydown",trapCalculationFocus);modal.close();options.onClose?.();};
  const modal=uiModal({title:w.title,body,actions:[uiButton(w.close,{attrs:{"data-routing-calculation-close":""},on:{click:close}})],onCancel:close});
  modal.card.classList.add("routing-calculation-modal");
  const modalHead=uiEl("div",{class:"routing-calculation-head"});
  modalHead.append(modal.card.querySelector(".modal__title"),modal.card.querySelector(".modal__actions"));modal.card.prepend(modalHead);
  modal.card.style.width="min(920px, 94vw)";modal.card.style.maxWidth="94vw";
  modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-modal","true");modal.card.setAttribute("aria-label",w.title);
  function trapCalculationFocus(event){
    if(event.key!=="Tab"||event.defaultPrevented||modal.card.hidden||!modal.card.isConnected)return;
    const controls=[...modal.card.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex]')].filter(control=>control.tabIndex>=0&&!control.matches(':disabled')&&!control.closest('[hidden],[inert]')&&control.getClientRects().length&&window.getComputedStyle(control).visibility!=='hidden'&&(typeof control.checkVisibility!=='function'||control.checkVisibility()));
    const first=controls[0];const last=controls.at(-1);const active=document.activeElement;
    if(!controls.includes(active)||event.shiftKey&&active===first||!event.shiftKey&&active===last){event.preventDefault();(event.shiftKey?last:first)?.focus();}
  }
  document.addEventListener("keydown",trapCalculationFocus);
  modal.card.addEventListener("keydown",event=>{
    if(event.key==="Enter" && event.target.matches("button,select,summary,input")) event.stopPropagation();
  });
  function project(){return api.getState().project;}
  function editable(){return appAllows("editRouting",api.getState());}
  function commit(prepared,label,base=null){
    if(!editable()){error.textContent=w.readonly;return false;}
    const current=project();if(base&&current!==base){error.textContent=w.stale;return false;}
    if(prepared.problems?.length){error.textContent=prepared.problems.map(p=>text(p.messageKey,p.args)).join(" ");return false;}
    const result=applyRoutingPatch(current,prepared.patch);
    if(result.problems.length){error.textContent=result.problems.map(p=>text(p.messageKey,p.args)).join(" ");return false;}
    if(result.changed)canvasCommit(current,result.project,label);
    return true;
  }
  function heading(){
    body.replaceChildren(uiEl("div",{class:"routing-actions"},[
      uiButton(w.passports,{attrs:{"data-calculation-page":"library"},on:{click:()=>{mode="library";render();}}}),
      uiButton(w.summary,{attrs:{"data-calculation-page":"summary"},on:{click:()=>{mode="summary";render();}}}),
      uiButton(w.journal,{attrs:{"data-calculation-page":"journal"},on:{click:()=>{mode="journal";render();}}}),
      uiButton(w.allowances,{attrs:{"data-calculation-page":"allowances"},on:{click:()=>{mode="allowances";render();}}}),
      uiButton(w.electrical,{attrs:{"data-calculation-page":"electrical"},on:{click:()=>{mode="electrical";render();}}}),
      uiButton(w.ledSupply,{attrs:{"data-calculation-page":"led"},on:{click:()=>{mode="led";render();}}}),
      uiButton(w.placement,{attrs:{"data-calculation-page":"placement"},on:{click:()=>{mode="placement";render();}}}),
      uiButton(w.method,{attrs:{"data-calculation-page":"method"},on:{click:()=>{mode="method";render();}}}),
    ]));error.textContent="";
  }
  function targets(p){
    const nodes=p.routingNodes||[];const nodeName=id=>nodes.find(n=>n.id===id)?.label||w.nodeTarget;
    if(family==="cable")return (p.routingCables||[]).map(c=>({collection:"routingCables",id:c.id,label:c.label||w.families.cable,snapshot:c.profileSnapshot}));
    if(family==="installation")return (p.routingSegments||[]).map(s=>({collection:"routingSegments",id:s.id,label:w.segmentTarget+" · "+nodeName(s.fromNodeId)+" → "+nodeName(s.toNodeId),snapshot:s.installationProfileSnapshot}));
    if(family==="led")return (p.routingLedSections||[]).map(s=>({collection:"routingLedSections",id:s.id,label:w.sectionTarget+" · "+labelOf(p,s.markId),snapshot:s.profileSnapshot}));
    const lines=(p.routingLines||[]).map(l=>({collection:"routingLines",id:l.id,label:w.lineTarget+" · "+l.label,snapshot:family==="load"?l.settings.loadOverrideSnapshot:l.settings.protectionSnapshot}));
    if(family==="protection")return [...lines,...(p.routingCables||[]).filter(c=>c.roles.some(r=>p.routingLines?.some(l=>l.id===r.lineId&&l.system==="ledDc"))).map(c=>({collection:"routingCables",id:c.id,label:w.cable+" · "+c.label,snapshot:c.dcProtectionSnapshot}))];
    const devices=nodes.filter(n=>!n.data?.connectionDraft&&(family!=="powerSupply"||["powerSupply","controller"].includes(n.kind))).map(n=>({collection:"routingNodes",id:n.id,label:w.nodeTarget+" · "+n.label,snapshot:family==="load"?n.data?.loadSnapshot:n.data?.powerSupplySnapshot}));
    return family==="load"?[...devices,...lines]:devices;
  }
  function describeSnapshot(snapshot){
    const box=uiEl("details",{},[uiEl("summary",{text:w.assigned+": "+(snapshot?snapshot.label+" · "+w.revision+" "+snapshot.revision:w.none)})]);
    if(!snapshot)return box;
    const lines=uiEl("dl",{attrs:{"data-assigned-snapshot":""}});
    const describe=value=>value==null?w.unknown:typeof value==="boolean"?(value?w.yes:w.no):String(value);
    for(const [key,value] of Object.entries(snapshot.data||{})){
      if(!w.fields[key])continue;
      const result=Array.isArray(value)?value.map(row=>Object.entries(row).filter(([k])=>w.fields[k]).map(([k,v])=>w.fields[k]+": "+describe(v)).join(" · ")).join("; "):w.choices[key]?.[value]||describe(value);
      lines.append(uiEl("dt",{text:w.fields[key]}),uiEl("dd",{text:result}));
    }
    lines.append(uiEl("dt",{text:w.sourceTitle}),uiEl("dd",{text:[snapshot.source?.document,snapshot.source?.revision,snapshot.source?.page].filter(Boolean).join(" · ")||w.unknown}));box.append(lines);return box;
  }
  function library(){
    const p=project();body.append(uiEl("h4",{text:w.passports}),uiEl("p",{text:w.snapshotHint}));
    const chooser=calculationSelect(Object.entries(w.families),family,"passportFamily",event=>{family=event.target.value;targetValue="";render();});
    body.append(uiField(w.family,chooser));
    const available=targets(p);
    if(!targetValue&&options.cableId){const c=p.routingCables?.find(row=>row.id===options.cableId);targetValue=family==="load"?"routingNodes:"+c?.to.nodeId:family==="protection"?"routingLines:"+c?.roles[0]?.lineId:family==="installation"?"routingSegments:"+c?.walk[0]?.segmentId:family==="cable"?"routingCables:"+options.cableId:"";}
    if(!available.some(t=>t.collection+":"+t.id===targetValue))targetValue="";
    const target=available.find(t=>t.collection+":"+t.id===targetValue);
    body.append(uiField(w.target,calculationSelect([["",w.none],...available.map(t=>[t.collection+":"+t.id,t.label])],targetValue,"passportTarget",event=>{targetValue=event.target.value;render();})));
    if(!available.length)body.append(uiEl("p",{text:w.noTargets}));
    if(target){body.append(describeSnapshot(target.snapshot));
      if(family==="load"&&target.collection==="routingLines"){
        const line=p.routingLines.find(l=>l.id===target.id);
        const source=calculationSelect([["equipment",w.equipmentLoad],["circuitOverride",w.overrideLoad]],line.settings.loadSource||"equipment","lineLoadSource",event=>{
          if(commit({patch:{put:{routingLines:[{...line,settings:{...line.settings,loadSource:event.target.value}}]}}},w.loadSource,p))render();
        });source.disabled=!editable();body.append(uiField(w.loadSource,source),uiEl("p",{text:w.overrideHint}));
      }
    }
    if(editable())body.append(uiButton(w.create,{attrs:{"data-passport-create":""},on:{click:()=>editProfile(null)}}));
    const profiles=(p.routingProfiles||[]).filter(row=>row.family===family);
    if(!profiles.length)body.append(uiEl("p",{text:w.empty}));
    for(const profile of profiles){
      const row=uiEl("section",{attrs:{"data-passport-row":profile.id}},[uiEl("h4",{text:profile.label+" · "+w.revision+" "+profile.revision}),uiEl("p",{text:profile.source?.document||w.unknown})]);
      if(editable()){
        row.append(uiButton(w.edit,{attrs:{"data-passport-edit":profile.id},on:{click:()=>editProfile(profile)}}));
        const assign=uiButton(w.assign,{attrs:{"data-passport-assign":profile.id},on:{click:()=>{if(commit(routingProfileAssignmentPatch(project(),{profileId:profile.id,target}),w.assignedDone))render();}}});assign.disabled=!target;row.append(assign);
      }
      body.append(row);
    }
    body.append(error);
  }
  function dataFields(parent,schema,initial,prefix,labels={}){
    const getters=[];
    for(const [field,type] of Object.entries(schema)){
      if(typeof type==="object"){
        const box=uiEl("fieldset",{},[uiEl("legend",{text:w.fields[field]})]),rows=uiEl("div"),entries=[];
        const add=initialRow=>{
          const wrap=uiEl("fieldset"),entry={wrap,read:dataFields(wrap,type,initialRow||{},prefix+field+"."+entries.length+".")};
          wrap.append(uiButton(w.removeRow,{on:{click:()=>{entries.splice(entries.indexOf(entry),1);wrap.remove();}}}));entries.push(entry);rows.append(wrap);
        };
        for(const row of initial[field]||[])add(row);
        box.append(rows,uiButton(w.addRow,{attrs:{"data-passport-add-row":field},on:{click:()=>add({})}}));parent.append(box);
        getters.push(()=>[field,entries.map(row=>row.read())]);continue;
      }
      let control,read;
      if(type==="boolean"){
        control=calculationSelect([["",w.unknown],["true",w.yes],["false",w.no]],initial[field]==null?"":String(initial[field]),prefix+field);read=()=>control.value===""?null:control.value==="true";
      }else if(w.choices[field]){
        const choices=Object.entries(w.choices[field]);if(initial[field]&&!choices.some(([key])=>key===initial[field]))choices.push([initial[field],initial[field]]);
        control=calculationSelect([["",w.unknown],...choices],initial[field],prefix+field);read=()=>control.value||null;
      }else{
        control=uiEl("input",{class:"ui-input",type:type==="text"?"text":"number",value:initial[field]??"",attrs:{name:prefix+field,...(type!=="text"?{step:"any"}:{} )}});
        if(type!=="text"){if(!/C$/.test(field))control.min=type==="positive"||type==="fraction"?"0.000000001":"0";if(type.startsWith("fraction"))control.max="1";if(type==="percent")control.max="100";}
        read=()=>type==="text"?control.value:control.value.trim()===""?null:Number(control.value);
      }
      parent.append(uiField(labels[field]||w.fields[field],control));getters.push(()=>[field,read()]);
    }
    return ()=>({...initial,...Object.fromEntries(getters.map(get=>get()))});
  }
  function editProfile(profile){
    mode="editor";const p=project();heading();
    const form=uiEl("form",{class:"routing-form",attrs:{"data-passport-form":profile?.id||"new"}});
    const name=uiEl("input",{class:"ui-input",value:profile?.label||"",attrs:{name:"passportName",required:""}});
    form.append(uiEl("h4",{text:w.families[family]}),uiField(w.name,name));
    if(family==="led")form.append(uiEl("p",{text:w.ledProfileHint}));
    const readData=dataFields(form,ROUTING_PROFILE_FIELDS[family],profile?.data||{},"passport.");
    const source=profile?.source||{};const sourceControls={};form.append(uiEl("h4",{text:w.sourceTitle}),uiEl("p",{text:w.sourceHint}));
    for(const [key,label] of [["document",w.sourceDocument],["url",w.sourceUrl],["revision",w.sourceRevision],["page",w.sourcePage]]){
      const control=uiEl("input",{class:"ui-input",type:key==="url"?"url":"text",value:source[key]||"",attrs:{name:"source."+key}});sourceControls[key]=control;form.append(uiField(label,control));
    }
    const equipment=calculationSelect([["",w.none],...(p.equipment||[]).map(e=>[e.id,e.name])],profile?.equipmentId||options.equipmentId,"passportEquipment");form.append(uiField(w.equipment,equipment));
    form.append(error,uiEl("button",{class:"ui-btn ui-btn--primary",type:"submit",text:w.save,attrs:{"data-passport-save":""}}),uiButton(w.back,{on:{click:()=>{mode="library";render();}}}));
    form.addEventListener("submit",event=>{
      event.preventDefault();if(!form.reportValidity())return;
      const input={...(profile?{id:profile.id}:{}),label:name.value,family,data:readData(),source:{...source,...Object.fromEntries(Object.entries(sourceControls).map(([key,input])=>[key,input.value]))},...(equipment.value?{equipmentId:equipment.value}:{})};
      if(commit(routingProfilePatch(p,input),w.saved,p)){mode="library";render();}
    });body.append(form);name.focus();
  }
  function allowances(){
    const p=project(),cables=p.routingCables||[],cableId=options.cableId||"";
    const scope=calculationSelect([["",w.project],...cables.map(c=>[c.id,w.cable+" · "+c.label])],cableId,"allowanceCable",event=>{options.cableId=event.target.value;render();});
    body.append(uiEl("h4",{text:w.allowances}),uiEl("p",{text:w.allowanceHint}),uiField(w.target,scope));
    const cable=cables.find(c=>c.id===cableId),values=cable?.allowance||p.routingSettings||{},form=uiEl("form",{class:"routing-form"}),controls=[];
    for(const field of ROUTING_ALLOWANCE_FIELDS){
      const own=Object.hasOwn(values,field),state=own&&values[field]!=null?"specified":cable&&!own?"inherit":"unknown";
      const number=uiEl("input",{class:"ui-input",type:"number",value:values[field]??"",attrs:{step:"any",min:"0",name:"allowance."+field}});
      const choice=calculationSelect([...(cable?[["inherit",w.inherit]]:[]),["unknown",w.unknown],["specified",w.specified]],state,"allowanceMode."+field,()=>{number.disabled=choice.value!=="specified";});number.disabled=choice.value!=="specified";
      form.append(uiField(w.fields[field],uiEl("div",{},[choice,number])));controls.push({field,number,choice});
    }
    form.append(error,uiEl("button",{class:"ui-btn ui-btn--primary",type:"submit",text:w.apply,attrs:{"data-allowances-save":""}}));
    form.addEventListener("submit",event=>{event.preventDefault();if(!form.reportValidity())return;
      const next={...values};for(const {field,number,choice} of controls){if(choice.value==="inherit")delete next[field];else next[field]=choice.value==="unknown"||number.value.trim()===""?null:Number(number.value);}
      const patch=cable?{put:{routingCables:[{...cable,allowance:next}]}}:{settings:next};if(commit({patch},w.allowances,p))render();
    });body.append(form);
  }
  let quantityPending=null;
  function quantitySnapshot(){
    const p=project(), reports=routingWorkspaceChecks.reports(p);
    const options={reports,readonly:!appAllows("checkRouting",api.getState()),print:false};
    const matches=entry=>entry?.project===p && entry.reports===reports && entry.readonly===options.readonly;
    if(matches(quantityView))return quantityView.snapshot;
    if(matches(quantityPending))return null;
    const request={project:p,reports,readonly:options.readonly};
    quantityView=null;
    const cached=routingSnapshotCached(p,"",options);
    if(cached){quantityView={...request,snapshot:cached};return cached;}
    quantityPending=request;
    request.token=routingSnapshotRequest(p,options,result=>{
      if(closed || quantityPending!==request)return;
      quantityPending=null;
      if(project()!==p || routingWorkspaceChecks.reports(p)!==reports)return;
      quantityView={...request,snapshot:result.snapshot,error:result.error
        ? text("routingOutput.failed",{message:result.error}) : result.cancelled ? strings.routingOutput.cancelled : ""};
      if(["summary","journal"].includes(mode))render();
    },"",routingLocalFallback);
    return null;
  }
  function quantityStatus(attribute) {
    const message=quantityView?.error;
    body.append(uiEl("p",{class:message?"routing-error":"routing-note",attrs:{[attribute]:"",role:"status"},text:message||w.loading}));
    if (message) body.append(uiButton(strings.routingCalculation.retrySnapshot,{on:{click:()=>{quantityView=null;render();}}}));
  }
  function summary(){
    const snapshot=quantitySnapshot();
    if(!snapshot){quantityStatus("data-cable-summary-loading");return;}
    const schedule=snapshot.schedule;
    body.append(uiEl("p",{class:"routing-note",text:w.summaryHint}));
    if(!schedule?.cables?.length){body.append(uiEl("p",{attrs:{"data-cable-summary-empty":""},text:w.emptySummary}));return;}
    const rows=routingCableTypeSummary(schedule.cables);
    const count=kind=>schedule.cables.filter(c=>c.supply===kind).length;
    const paths=count("pathOnly");
    const factory=count("factoryOnly");
    const extensions=count("extension");
    if(paths||factory||extensions)body.append(uiEl("p",{class:"routing-note",attrs:{"data-cable-summary-supply":""},
      text:text("routingCalculation.summarySupply",{paths,factory,extensions})}));
    // Монтаж и запас — точные длины; к закупке округляем вверх до целого
    // метра в самой колонке, отдельная «Округлено» больше не нужна.
    const purchaseWholeM=row=>row.purchaseRoundedM==null?null:Math.ceil(row.purchaseRoundedM);
    const head=uiEl("thead",{},[uiEl("tr",{},w.summaryHeaders.map(label=>uiEl("th",{text:label,attrs:{scope:"col"}})))]);
    const tbody=uiEl("tbody");
    for(const row of rows){
      const purposeText=row.purposes?.length?row.purposes.slice(0,4).map(key=>w.purposes[key]||key).join(", ")+(row.purposes.length>4?"…":""):"—";
      const cells=[row.label,purposeText,row.cableIds.length,row.reserveCableIds.length,routingOutputCell(row.installedM),routingOutputCell(row.purchaseExtraM),routingOutputCell(purchaseWholeM(row))];
      const tr=uiEl("tr",{attrs:{"data-cable-type":row.key}});
      cells.forEach((value,index)=>tr.append(uiEl(index?"td":"th",{text:String(value),attrs:index?{"data-column":w.summaryHeaders[index]}:{scope:"row"}})));
      tbody.append(tr);
    }
    const table=uiEl("table",{class:"routing-led-table routing-output-table routing-procurement-table routing-cable-summary-table"},[head,tbody]);
    body.append(uiEl("div",{class:"routing-led-table-wrap",attrs:{tabindex:"0",role:"region","aria-label":w.summary}},[table]));
    const allPurchasesKnown=rows.every(row=>purchaseWholeM(row)!=null);
    const purchase=allPurchasesKnown?rows.reduce((sum,row)=>sum+purchaseWholeM(row),0):null;
    const cables=rows.reduce((sum,row)=>sum+row.cableIds.length,0);
    body.append(uiEl("p",{class:"routing-note",attrs:{"data-cable-summary-total":""},text:text("routingCalculation.summaryStatus",{types:rows.length,cables,purchase:routingOutputCell(purchase)})}));
    if(schedule.report)body.append(uiEl("p",{class:"routing-note",attrs:{"data-cable-summary-method":""},text:w.summaryMethodWhole+" · "+schedule.report.methodVersion}));
  }
  function journal(){
    const words=strings.routingOutput;
    const snapshot=quantitySnapshot();
    if(!snapshot){quantityStatus("data-cable-journal-loading");return;}
    const schedule=snapshot.schedule;
    body.append(uiEl("div",{class:"routing-actions"},[uiButton(words.title,{attrs:{"data-routing-output-open":""},on:{click:()=>exportRoutingDialog(api,snapshot,()=>{if(quantityView?.reports!==routingWorkspaceChecks.reports(project()))render();})}})]));
    if (schedule) body.append(uiEl("p",{attrs:{"data-quantity-status":schedule.report.status},text:w[schedule.report.status]}));
    if (!snapshot.tables.some(table=>table.kind==="journal" && table.rows.length)) body.append(uiEl("p",{text:w.emptyJournal}));
    for(const table of snapshot.tables){
      if(!table.rows.length)continue;
      const journalTable=table.kind==="journal";
      const fields=journalTable?[0,1,2,6,7,8,9]:table.headers.map((_,index)=>index);
      const head=uiEl("thead",{},[uiEl("tr",{},fields.map(i=>uiEl("th",{text:table.headers[i],attrs:{scope:"col"}})))]);
      const rows=uiEl("tbody");
      for(const [index,cells] of table.rows.entries()){
        const cable=journalTable?schedule?.cables[index]:null;
        const row=uiEl("tr",{attrs:cable?{"data-quantity-cable":cable.cableId}:table.kind==="procurement"?{"data-procurement-group":""}:{}});
        for(const i of fields){
          if(i || !journalTable){
            row.append(uiEl(i?"td":"th",{text:routingOutputCell(cells[i]),attrs:i?{}:{scope:"row"}}));
            continue;
          }
          const amounts=[3,4,5].map(key=>table.headers[key]+" · "+routingOutputCell(cells[key]));
          const details=uiEl("details",{},[uiEl("summary",{text:strings.routing.properties}),uiEl("div",{class:"routing-output-detail",text:[...amounts,cells[10]].filter(Boolean).join("\n")})]);
          const controls=cable?[
            uiButton(w.allowances,{on:{click:()=>{options.cableId=cable.cableId;mode="allowances";render();}}}),
            uiButton(w.passports,{on:{click:()=>{family="cable";targetValue="routingCables:"+cable.cableId;mode="library";render();}}}),
          ]:[];
          row.append(uiEl("th",{attrs:{scope:"row"}},[uiEl("strong",{text:routingOutputCell(cells[0])}),uiEl("div",{class:"routing-journal-controls"},[details,...controls])]));
        }
        rows.append(row);
      }
      const grid=uiEl("div",{class:"routing-led-table-wrap",attrs:{tabindex:"0",role:"region","aria-label":table.title}},[uiEl("table",{class:"routing-led-table routing-output-table"+(journalTable?" routing-journal-table":table.kind==="procurement"?" routing-procurement-table":"")},[head,rows])]);
      const content=[...(table.note?[uiEl("p",{class:"routing-led-note",text:table.note})]:[]),grid];
      if(["calculation","values","sources"].includes(table.kind))body.append(uiEl("details",{class:"routing-output-section"},[uiEl("summary",{text:table.title}),...content]));
      else body.append(uiEl("section",{class:"routing-output-section"},[uiEl("h4",{text:table.title}),...content]));
    }
  }
  function fieldTitle(path){const key=String(path).split('.').filter(part=>!/^[0-9]+$/.test(part)).at(-1);return w.fields[key]||w.electricalInputs[key]||w.missingField;}
  function calculationFormat(value){
    if(value==null)return w.unknown;
    if(typeof value==='number')return Number.isFinite(value)?new Intl.NumberFormat('ru-RU',{maximumFractionDigits:5}).format(value):w.unknown;
    if(typeof value==='boolean')return value?w.yes:w.no;
    if(Array.isArray(value))return value.map(calculationFormat).join(' · ');
    if(typeof value==='object')return Object.values(value).map(calculationFormat).join(' · ');
    return String(value);
  }
  function focusElectricalMissing(check){
    const missing=check.missing[0]||'';
    const controls=check.missing.map(path=>body.querySelector('[name="electrical.'+path.split('.').at(-1)+'"]'));
    const control=controls.find(Boolean);
    if(control){let parent=control.parentElement;while(parent&&parent!==body){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}control.focus();control.scrollIntoView({block:'center'});return;}
    const ref=check.refs.find(r=>r.collection==='routingCables'||r.collection==='routingSegments')||check.refs.find(r=>r.collection==='routingLines');
    family=ref?.collection==='routingSegments'?'installation':missing.startsWith('load')?'load':missing.startsWith('protection')||['overload','breakingCapacity','disconnection','rcdApplicability','shortCircuit'].includes(check.ruleId)?'protection':'cable';
    const line=project().routingLines?.find(l=>l.id===electricalLineId);
    targetValue=ref?.collection==='routingCables'&&family==='cable'?'routingCables:'+ref.id:ref?.collection==='routingSegments'?'routingSegments:'+ref.id:family==='load'&&line?.settings.loadSource!=='circuitOverride'?'routingNodes:'+(line?.members.find(m=>project().routingNodes?.find(n=>n.id===m.nodeId)?.data?.loadSnapshot)?.nodeId||line?.members[0]?.nodeId):'routingLines:'+electricalLineId;
    mode='library';render();
  }
  function electricalChecks(container,result,options={}){
    const states=w.electricalStatuses,format=options.led?ledFormat:calculationFormat;
    if(!options.led)container.append(uiEl('p',{attrs:{'data-electrical-status':result.status},text:states[result.status]}));
    for(const line of result.values.lines){
      const list=uiEl('dl',{attrs:{'data-electrical-values':line.ref.id}});
      for(const [key,unit] of [['loadA','A'],['ampacityA','A'],['voltageDropV','V'],['upstreamDropV','V'],['totalVoltageDropV','V'],['voltageDropPercent','%'],['faultMinA','A'],['disconnectionTimeS','s']])list.append(uiEl('dt',{text:w.electricalInputs[key]}),uiEl('dd',{text:format(line[key])+' '+unit}));
      container.append(uiEl('h4',{text:line.label}),list);
    }
    if(result.missing.length)container.append(uiEl('p',{class:'routing-error',text:w.missing+': '+[...new Set(result.missing.map(fieldTitle))].join(', ')}));
    for(const check of result.checks){
      const detail=uiEl('details',{attrs:{[options.led?'data-led-check':'data-electrical-check']:check.ruleId,'data-check-status':check.status,'data-check-reason':check.reason}},[uiEl('summary',{text:(w.ruleNames[check.ruleId]||check.ruleId)+' · '+states[check.status]}),uiEl('p',{text:w.electricalReasons[check.reason]||w.electricalReasons.missingInput})]);
      if(check.formula)detail.append(uiEl('p',{text:check.formula}));
      if(check.value!==null)detail.append(uiEl('p',{text:w.resultValue+': '+format(check.value)+' '+(check.unit||'')}));
      if(check.limit!==null)detail.append(uiEl('p',{text:w.limit+': '+format(check.limit)+' '+(check.unit||'')}));
      const inputs=uiEl('dl');for(const input of check.inputs)inputs.append(uiEl('dt',{text:w.fields[input.name]||w.electricalInputs[input.name]||w.sourceTitle}),uiEl('dd',{text:format(input.value)+(input.unit&& !['category','boolean','document','label','clause'].includes(input.unit)?' '+input.unit:'')}));detail.append(inputs);
      detail.append(uiEl('p',{text:w.revision+' '+check.version+' · '+check.clauses.filter(Boolean).join(', ')}));
      for(const source of check.sources||[])detail.append(/^https?:/.test(source.url)?uiEl('a',{text:source.version,attrs:{href:source.url,target:'_blank',rel:'noopener noreferrer'}}):uiEl('p',{text:source.version}));
      if(check.missing.length)detail.append(uiButton(w.fillMissing,{attrs:{[options.led?'data-led-missing':'data-electrical-missing']:check.missing[0]},on:{click:()=>options.led?ledMissing(check):focusElectricalMissing(check)}}));
      if(options.led&&check.refs.length)detail.append(uiButton(w.ledShowPlan,{attrs:{'data-led-plan':check.reason},on:{click:()=>{close();document.dispatchEvent(new window.CustomEvent('routing-issue',{detail:{refs:check.refs,field:check.missing[0]||'',messageKey:'routingCalculation.electricalReasons.'+check.reason}}));}}}));
      container.append(detail);
    }
  }
  function electrical(){
    const p=project(),lines=(p.routingLines||[]).filter(line=>line.system==='power');
    if(!lines.some(line=>line.id===electricalLineId))electricalLineId=lines[0]?.id||'';
    body.append(uiEl('h4',{text:w.electrical}),uiEl('p',{text:w.electricalHint}));
    if(!lines.length){body.append(uiEl('p',{text:w.noPowerLines}));return;}
    body.append(uiField(w.lineTarget,calculationSelect(lines.map(line=>[line.id,line.label]),electricalLineId,'electricalLine',event=>{electricalLineId=event.target.value;electricalPreview=null;render();})));
    const line=lines.find(row=>row.id===electricalLineId);const draftKey=p.id+':'+line.id;
    let draft=electricalDrafts.get(draftKey);if(!draft){draft={data:structuredClone(line.settings.electrical||{}),base:line.settings.electrical};electricalDrafts.set(draftKey,draft);}
    const form=uiEl('form',{class:'routing-form',attrs:{'data-electrical-form':line.id}}),fields=uiEl('details',{attrs:{open:''}},[uiEl('summary',{text:w.electricalConditions})]);
    const read=dataFields(fields,ROUTING_ELECTRICAL_FIELDS,draft.data,'electrical.');form.append(fields);
    const stateLabel=uiEl('p',{attrs:{'data-electrical-current':''}});const output=uiEl('section',{attrs:{'data-electrical-output':''}});const canCalculate=()=>appAllows('calculateRouting',api.getState())&&editable();
    const saved=()=>routingReportForScope(project(),'electrical',{lineIds:[line.id]});
    const show=()=>{
      output.replaceChildren();const preview=electricalPreview?.lineId===line.id?electricalPreview:null,report=preview?.report||saved();
      if(!report){stateLabel.textContent=w.notCalculated;return;}
      const current=preview?project()===preview.base&&!preview.dirty:!draft.dirty&&routingElectricalReportState(project(),report)==='current';
      stateLabel.textContent=current?(preview?w.previewCalculated:w.currentResult):w.staleResult;
      electricalChecks(output,report.results.calculation);
      if(preview&&canCalculate()){
        const save=uiButton(w.saveCalculation,{attrs:{'data-electrical-save':''},on:{click:()=>{
          if(project()!==preview.base||preview.dirty){error.textContent=w.staleResult;return;}
          const previous=saved(),next={...preview.report,...(previous?{id:previous.id}:{})};
          if(commit({patch:{put:{routingLines:[preview.line],routingReports:[next]}}},w.savedCalculation,preview.base)){electricalDrafts.delete(draftKey);electricalPreview=null;render();}
        }}});save.disabled=!current;output.append(save);
      }
    };
    form.addEventListener('input',()=>{draft.data=read();draft.dirty=true;stateLabel.textContent=w.staleResult;if(electricalPreview?.lineId===line.id){electricalPreview.dirty=true;const save=output.querySelector('[data-electrical-save]');if(save)save.disabled=true;}});
    form.addEventListener('change',()=>{draft.data=read();draft.dirty=true;stateLabel.textContent=w.staleResult;if(electricalPreview?.lineId===line.id){electricalPreview.dirty=true;const save=output.querySelector('[data-electrical-save]');if(save)save.disabled=true;}});
    form.addEventListener('submit',event=>{
      event.preventDefault();if(!canCalculate()){error.textContent=w.readonly;return;}if(!form.reportValidity())return;
      draft.data=read();const base=project(),prepared=routingElectricalSettingsPatch(base,{lineId:line.id,data:draft.data});
      if(prepared.problems.length){error.textContent=w.invalid;return;}
      const prospective=applyRoutingPatch(base,prepared.patch);if(prospective.problems.length){error.textContent=w.invalid;return;}
      electricalPreview={lineId:line.id,base,line:prepared.patch.put.routingLines[0],report:buildElectricalReport(prospective.project,{lineIds:[line.id]}),dirty:false};error.textContent='';show();
    });
    const actions=uiEl('div',{class:'routing-actions'});
    if(canCalculate())actions.append(uiEl('button',{type:'submit',class:'ui-btn ui-btn--primary',text:w.runElectrical,attrs:{'data-electrical-run':''}}),uiButton(w.suggestElectrical,{attrs:{'data-electrical-suggest':''},on:{click:()=>{
      if(!canCalculate()||!form.reportValidity())return;draft.data=read();const base=project(),prepared=routingElectricalSettingsPatch(base,{lineId:line.id,data:draft.data});if(prepared.problems.length){error.textContent=w.invalid;return;}
      const prospective=applyRoutingPatch(base,prepared.patch);if(prospective.problems.length){error.textContent=w.invalid;return;}
      const {input}=buildCalculationInput(prospective.project,{lineIds:[line.id]});const profiles=base.routingProfiles||[];
      const cableCandidates=profiles.filter(row=>row.family==='cable');const protectionCandidates=profiles.filter(row=>row.family==='protection');
      const suggestion=suggestElectricalCharacteristics({...input,candidates:{cables:cableCandidates.length?cableCandidates:input.cables.map(c=>c.profileSnapshot).filter(Boolean),protections:protectionCandidates.length?protectionCandidates:[line.settings.protectionSnapshot].filter(Boolean)}});
      output.replaceChildren(uiEl('h4',{text:w.suggestionTitle}),uiEl('p',{text:w.suggestionHint}),uiEl('p',{text:w.electricalStatuses[suggestion.status]}));
      if(!suggestion.variants.length)output.append(uiEl('p',{text:w.noCandidates}));
      for(const variant of suggestion.variants){const c=variant.characteristics,box=uiEl('details',{attrs:{'data-electrical-variant':variant.status,...(variant===suggestion.selected?{open:''}:{})}},[uiEl('summary',{text:(variant===suggestion.selected?w.selectedVariant+' · ':'')+calculationFormat(c.phaseSectionMm2)+' mm² · '+calculationFormat(c.ratedA)+' A · '+w.electricalStatuses[variant.status]}),uiEl('p',{text:variant.cable.label+' · '+variant.protection.label})]);
        if(variant.reasons.length)for(const reason of variant.reasons)box.append(uiEl('p',{text:w.ruleNames[reason.ruleId]+': '+(w.electricalReasons[reason.reason]||w.electricalReasons.missingInput)}));else box.append(uiEl('p',{text:w.allChecksPassed}));output.append(box);
      }
    }}}));else actions.append(uiEl('p',{text:w.readonlyCalculation}));
    actions.append(uiButton(w.passports,{on:{click:()=>{mode='library';family='load';targetValue='routingLines:'+line.id;render();}}}));
    form.append(error,actions);body.append(form,stateLabel,output);show();
  }

  function ledMissing(check){
    const ref=check.refs.find(r=>r.collection==='routingNodes');
    const feedControl=check.missing.some(path=>path.endsWith('feedShares'))?[...body.querySelectorAll('[name^="led.feedShare."]')].find(c=>c.value==='')||body.querySelector('[name^="led.feedShare."]'):null;
    const control=feedControl||check.missing.flatMap(path=>{const name=path.split('.').at(-1);return [body.querySelector('[name="led.'+name+'"]'),ref&&body.querySelector('[name="ledNode.'+ref.id+'.'+name+'"]')];}).find(Boolean);
    if(control){for(let node=control.parentElement;node&&node!==body;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;control.focus();control.scrollIntoView({block:'center'});return;}
    const cable=check.refs.find(r=>r.collection==='routingCables'),section=check.refs.find(r=>r.collection==='routingLedSections');
    if(check.reason==='ledPathMissing'||check.reason==='ledCoreMapping'||check.reason==='ledCoreConflict'){mode='ledWiring';options.ledCableId=cable?.id||'';render();return;}
    family=cable?(check.reason==='ledDcProtection'?'protection':'cable'):ref?'powerSupply':'led';targetValue=cable?'routingCables:'+cable.id:ref?'routingNodes:'+ref.id:section?'routingLedSections:'+section.id:'';mode='library';render();
  }
  function ledFormat(value){
    if(typeof value==='number'&&Number.isFinite(value))return new Intl.NumberFormat('ru-RU',value!==0&&Math.abs(value)<.001?{maximumSignificantDigits:3,notation:Math.abs(value)<.000001?'scientific':'standard'}:{maximumFractionDigits:3}).format(value);
    if(Array.isArray(value))return value.map(ledFormat).join(' · ');
    if(value&&typeof value==='object')return Object.values(value).map(ledFormat).join(' · ');
    return calculationFormat(value);
  }
  function ledFeedLabel(p,nodeId,index){
    const node=p.routingNodes?.find(n=>n.id===nodeId);
    const name=w.ledFeed+' '+(index+1)+(node?.label?' · '+node.label:'');
    return Number.isFinite(node?.data?.alongMm)?text('routingCalculation.ledFeedPosition',{name,position:ledFormat(node.data.alongMm)}):name;
  }
  function ledValues(parent,values,fields,attribute){
    const list=uiEl('dl',{class:'routing-led-metrics',attrs:attribute||{}});
    for(const [key,unit] of fields)list.append(uiEl('div',{},[uiEl('dt',{text:w.ledSummary[key]||w.electricalInputs[key]||w.fields[key]||key}),uiEl('dd',{text:ledFormat(values[key])+(unit?' '+unit:'')})]));parent.append(list);
  }
  function ledChannelTable(parent,channels){
    const table=uiEl('table',{class:'routing-led-table',attrs:{'aria-label':w.ledChannelTable}});
    table.append(uiEl('thead',{},[uiEl('tr',{},w.ledChannelHeaders.map(title=>uiEl('th',{text:title,attrs:{scope:'col'}})))]));
    const rows=uiEl('tbody');
    for(const channel of channels){
      const row=uiEl('tr',{attrs:{'data-led-channel':channel.label}},[uiEl('th',{text:w.ledChannelNames[channel.label]||channel.label,attrs:{scope:'row'}})]);
      for(const key of ['currentA','dropV','dropPercent'])row.append(uiEl('td',{text:ledFormat(channel[key]),attrs:Number.isFinite(channel[key])?{title:String(channel[key])}:{}}));rows.append(row);
    }
    table.append(rows);parent.append(uiEl('div',{class:'routing-led-table-wrap',attrs:{tabindex:'0',role:'region','aria-label':w.ledChannelTable}},[table]));
  }
  function ledOutput(parent,result){
    const p=project(),nodeName=id=>p.routingNodes?.find(n=>n.id===id)?.label||w.nodeTarget;
    parent.append(uiEl('p',{class:'routing-led-status',attrs:{'data-led-status':result.status},text:w.electricalStatuses[result.status]}));
    for(const row of result.values.sections){
      const section=uiEl('section',{class:'routing-led-section',attrs:{'data-led-section-result':row.ref.id}},[uiEl('h4',{text:w.sectionTarget+' · '+labelOf(p,row.markRef.id)+' · '+(w.choices.mode[row.mode]||row.mode||w.unknown)})]);
      ledValues(section,{...row,stripLengthM:row.lengthM},[['stripLengthM','m'],['powerW','W'],['commonCurrentA','A']],{'data-led-summary':''});
      ledChannelTable(section,row.channels);
      section.append(uiEl('p',{class:'routing-led-note'+(row.internalVerified?'':' routing-error'),text:row.internalVerified?w.ledStripVerified:w.ledStripUnknown}));
      const feeds=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:w.ledFeed+' · '+row.feeds.length})]);
      for(const [index,feed] of row.feeds.entries()){feeds.append(uiEl('h5',{text:ledFeedLabel(p,feed.ref.id,index)}));ledChannelTable(feeds,feed.channels);}section.append(feeds);parent.append(section);
    }
    const supplies=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:w.ledSupplyValues+' · '+result.values.supplies.length})]);
    for(const supply of result.values.supplies){supplies.append(uiEl('h5',{text:nodeName(supply.ref.id)}));ledValues(supplies,supply,[['loadW','W'],['requiredPowerW','W'],['availablePowerW','W'],['requiredCurrentA','A'],['availableCurrentA','A']]);}parent.append(supplies);
    if(result.values.controllers.length){const controllers=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:w.ledControllerValues+' · '+result.values.controllers.length})]);for(const controller of result.values.controllers){controllers.append(uiEl('h5',{text:nodeName(controller.ref.id)}));ledValues(controllers,controller,[['inputCurrentA','A'],['supplyCableDropV','V'],['controllerDropV','V']]);}parent.append(controllers);}
    const cables=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:w.ledCableValues+' · '+result.values.cables.length})]);for(const cable of result.values.cables){cables.append(uiEl('h5',{text:p.routingCables?.find(c=>c.id===cable.ref.id)?.label||w.cable}));for(const core of cable.cores)cables.append(uiEl('p',{text:core.core+' · '+ledFormat(core.currentA)+' A / '+ledFormat(core.ampacityA)+' A · '+ledFormat(core.resistanceOhm)+' Ω'}));}parent.append(cables);
    if(result.values.acCircuits.length){const ac=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:w.ledAcValues+' · '+result.values.acCircuits.length})]);for(const line of result.values.acCircuits){ac.append(uiEl('h5',{text:line.label}));ledValues(ac,line,[['loadA','A'],['ampacityA','A'],['voltageDropV','V'],['upstreamDropV','V'],['totalVoltageDropV','V'],['voltageDropPercent','%'],['faultMinA','A'],['disconnectionTimeS','s']]);}parent.append(ac);}
    for(const assumption of result.assumptions)parent.append(uiEl('p',{class:'routing-led-note routing-error',text:w.electricalReasons[assumption.reason]||w.electricalReasons.missingInput}));
    const attention=result.checks.filter(check=>['fail','incomplete'].includes(check.status)),other=result.checks.filter(check=>!['fail','incomplete'].includes(check.status));
    for(const [checks,title,open] of [[attention,w.ledChecksAttention,true],[other,w.ledChecksOther,false]])if(checks.length){
      const group=uiEl('details',{class:'routing-led-details routing-led-checks',attrs:{'data-led-check-group':open?'attention':'other',...(open?{open:''}:{})}},[uiEl('summary',{text:title+' · '+checks.length})]);
      electricalChecks(group,{...result,checks,missing:open?result.missing:[],values:{lines:[]}},{led:true});parent.append(group);
    }
  }
  function led(){
    const p=project(),sections=p.routingLedSections||[];
    body.append(uiEl('h4',{text:w.ledSupply}),uiEl('p',{text:w.ledHint}),uiEl('p',{text:w.ledDraftHint}));
    if(!sections.length){body.append(uiEl('p',{text:w.ledNoSections}));return;}
    if(!sections.some(s=>s.id===ledSession.sectionId))ledSession.sectionId=sections[0].id;
    const section=sections.find(s=>s.id===ledSession.sectionId),key=section.id;
    body.append(uiField(w.sectionTarget,calculationSelect(sections.map(s=>[s.id,labelOf(p,s.markId)]),section.id,'ledSection',event=>{ledSession.sectionId=event.target.value;render();})));
    let draft=ledSession.drafts.get(key);if(!draft||!draft.dirty&&draft.base!==section.calculation){draft={base:section.calculation,data:structuredClone(section.calculation||{}),conditions:Object.fromEntries([section.powerSupplyNodeId,section.controllerNodeId].filter(Boolean).map(id=>[id,structuredClone(p.routingNodes?.find(n=>n.id===id)?.data?.ledConditions||{})])),dirty:false};ledSession.drafts.set(key,draft);}
    const form=uiEl('form',{class:'routing-form',attrs:{'data-led-form':section.id}}),fields=uiEl('details',{attrs:{open:''}},[uiEl('summary',{text:w.ledConditions})]);
    const readMain=dataFields(fields,{feedScheme:'text',distributionMode:'text',source:'text'},draft.data,'led.',{source:w.ledDistributionSource});const shares=[];
    for(const [index,nodeId] of section.feedNodeIds.entries()){const value=draft.data.feedShares?.find(r=>r.nodeId===nodeId)?.fraction;
      const control=uiEl('input',{class:'ui-input',type:'number',value:value??'',attrs:{name:'led.feedShare.'+nodeId,min:'0',max:'1',step:'any'}});fields.append(uiField(ledFeedLabel(p,nodeId,index)+' · '+w.fields.fraction,control));shares.push({nodeId,control});}
    const conditions=[];for(const nodeId of [section.powerSupplyNodeId,section.controllerNodeId].filter(Boolean)){const node=p.routingNodes?.find(n=>n.id===nodeId),box=uiEl('fieldset',{},[uiEl('legend',{text:w.ledActualConditions+' · '+(node?.label||w.nodeTarget)})]);const read=dataFields(box,ROUTING_LED_CONDITIONS_FIELDS,draft.conditions[nodeId]||{},'ledNode.'+nodeId+'.');conditions.push({nodeId,read});fields.append(box);}
    const read=()=>({data:{...readMain(),feedShares:shares.map(({nodeId,control})=>({nodeId,fraction:control.value===''?null:Number(control.value)}))},nodeConditions:conditions.map(c=>({nodeId:c.nodeId,data:c.read()}))});
    const retain=()=>{const values=read();draft.data=values.data;draft.conditions=Object.fromEntries(values.nodeConditions.map(c=>[c.nodeId,c.data]));};
    const status=uiEl('p',{attrs:{'data-led-current':''}}),output=uiEl('section',{class:'routing-led-output',attrs:{'data-led-output':''}}),can=()=>editable()&&appAllows('calculateRouting',api.getState());
    const saved=()=>[...(project().routingReports||[])].filter(r=>r.kind==='ledSupply'&&r.inputSnapshot?.sections?.some(row=>row.id===section.id)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
    const show=()=>{output.replaceChildren();const preview=ledSession.preview,report=preview?.report||saved();if(!report){status.textContent=w.notCalculated;return;}
      const current=preview?project()===preview.base&&!preview.dirty:!draft.dirty&&routingLedReportState(project(),report)==='current';status.textContent=current?(preview?w.previewCalculated:strings.routingOutput.states[routingReportOutputState(project(),report)]):w.staleResult;ledOutput(output,report.results.calculation);
      if(preview&&can()){const save=uiButton(w.saveCalculation,{attrs:{'data-led-save':''},on:{click:()=>{if(!current||project()!==preview.base){error.textContent=w.staleResult;return;}const previous=routingReportForScope(project(),'ledSupply'),report={...preview.report,...(previous?{id:previous.id}:{})};if(commit({patch:{...preview.patch,put:{...preview.patch.put,routingReports:[report]}}},w.ledSaved,preview.base)){ledSession.preview=null;ledSession.drafts.clear();render();}}}});save.disabled=!current;output.prepend(save);}
    };
    const change=()=>{retain();draft.dirty=true;status.textContent=w.staleResult;if(ledSession.preview)ledSession.preview.dirty=true;const save=output.querySelector('[data-led-save]');if(save)save.disabled=true;};form.addEventListener('input',change);form.addEventListener('change',change);
    form.addEventListener('submit',event=>{event.preventDefault();if(!can()){error.textContent=w.readonly;return;}if(!form.reportValidity())return;retain();const base=project(),prepared=routingLedCalculationPatch(base,{sectionId:section.id,...read()});if(prepared.problems.length){error.textContent=w.invalid;return;}const prospective=applyRoutingPatch(base,prepared.patch);if(prospective.problems.length){error.textContent=w.invalid;return;}ledSession.preview={base,patch:prepared.patch,report:buildLedSupplyReport(prospective.project),dirty:false};show();});
    const actions=uiEl('div',{class:'routing-actions'});if(can())actions.append(uiEl('button',{class:'ui-btn ui-btn--primary',type:'submit',text:w.ledRun,attrs:{'data-led-run':''}}));else actions.append(uiEl('p',{text:w.readonlyCalculation}));
    actions.append(uiButton(w.passports,{on:{click:()=>{retain();mode='library';family='led';targetValue='routingLedSections:'+section.id;render();}}}),uiButton(w.ledWiring,{attrs:{'data-led-wiring-open':''},on:{click:()=>{retain();mode='ledWiring';render();}}}));form.append(fields,error,actions);body.append(form,status,output);show();
  }
  function ledWiring(){
    const p=project(),cables=(p.routingCables||[]).filter(c=>c.roles.some(r=>p.routingLines?.some(l=>l.id===r.lineId&&l.system==='ledDc')));
    body.append(uiEl('h4',{text:w.ledWiring}),uiEl('p',{text:w.ledWiringHint}),uiButton(w.ledSupply,{on:{click:()=>{mode='led';render();}}}));
    if(!cables.length){body.append(uiEl('p',{text:w.ledWiringNone}));return;}
    const cable=cables.find(c=>c.id===options.ledCableId)||cables[0];options.ledCableId=cable.id;
    body.append(uiField(w.cable,calculationSelect(cables.map(c=>[c.id,c.label]),cable.id,'ledWiringCable',e=>{options.ledCableId=e.target.value;render();})));
    const roles=cable.roles.filter(r=>p.routingLines?.some(l=>l.id===r.lineId&&l.system==='ledDc')),role=roles.find(r=>r.lineId===options.ledLineId)||roles[0];
    if(roles.length>1)body.append(uiField(w.lineTarget,calculationSelect(roles.map(r=>[r.lineId,p.routingLines.find(l=>l.id===r.lineId).label]),role.lineId,'ledWiringLine',e=>{options.ledLineId=e.target.value;render();})));
    const form=uiEl('form',{class:'routing-form',attrs:{'data-led-wiring-form':cable.id}});const readers=[];
    for(const core of cable.profileSnapshot?.data?.cores||[]){const mapping=role.coreMap.find(m=>m.core===core.label),box=uiEl('fieldset',{},[uiEl('legend',{text:w.ledCore+' · '+core.label})]);
      const from=uiEl('input',{class:'ui-input',value:mapping?.from.signal||core.function||'',attrs:{name:'ledWire.'+core.label+'.from'}}),to=uiEl('input',{class:'ui-input',value:mapping?.to.signal||core.function||'',attrs:{name:'ledWire.'+core.label+'.to'}});box.append(uiField(w.ledSourceSignal,from),uiField(w.ledTargetSignal,to));form.append(box);readers.push(()=>({core:core.label,function:from.value,fromSignal:from.value,toSignal:to.value}));}
    const readProtection=dataFields(form,{dcProtectionEnd:'text',dcFaultCurrentA:'positive'},cable,'ledWire.');
    if(!readers.length)form.append(uiEl('p',{text:w.none}));if(editable())form.append(uiEl('button',{type:'submit',class:'ui-btn ui-btn--primary',text:w.apply,attrs:{'data-led-wire-save':''}}));form.append(error);
    form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;const values=readProtection();if(commit(routingLedWiringPatch(p,{cableId:cable.id,lineId:role.lineId,cores:readers.map(read=>read()).filter(c=>c.fromSignal||c.toSignal),dcProtectionEnd:values.dcProtectionEnd,dcFaultCurrentA:values.dcFaultCurrentA}),w.ledWireSaved,p)){mode='led';render();}});body.append(form);
  }

  function method(){
    const set=routingRuleSet();body.append(uiEl("h4",{text:w.method+" · "+set.version}),uiEl("p",{text:w.methodsHint}));
    for(const rule of set.rules){const box=uiEl("details",{},[uiEl("summary",{text:w.ruleNames[rule.id]+" · "+rule.clauses.join(", ")}),uiEl("p",{text:rule.scope}),uiEl("p",{text:rule.unknown})]);
      for(const id of rule.sourceIds){const source=set.sources.find(s=>s.id===id);box.append(/^https?:/.test(source.url)?uiEl("a",{text:source.version,attrs:{href:source.url,target:"_blank",rel:"noopener noreferrer"}}):uiEl("p",{text:source.version}));}body.append(box);}
  }
  function powerSupplyPlacement(){
    const pw=strings.routingPlacement,p=project(),can=()=>editable()&&appAllows('calculateRouting',api.getState());
    body.append(uiEl('h4',{text:pw.title}),uiEl('p',{text:pw.hint}));
    const supplies=(p.routingNodes||[]).filter(n=>n.kind==='powerSupply'),zones=(p.routingConstraints||[]).filter(z=>z.kind==='equipmentZone'),sections=p.routingLedSections||[];
    if(!supplies.length||!sections.length){body.append(uiEl('p',{text:pw.noSupplies}));return;}
    const sectionLabel=id=>{const s=p.routingLedSections.find(s=>s.id===id);return labelOf(p,s.markId)+' · '+ledFormat(s.start.alongMm)+'–'+ledFormat(s.end.alongMm)+' mm';};
    const nodeLabel=id=>supplies.find(n=>n.id===id)?.label||w.none;
    const table=(title,headers,rows)=>{const tbody=uiEl('tbody');for(const cells of rows)tbody.append(uiEl('tr',{},cells.map((cell,index)=>uiEl(index?'td':'th',{attrs:index?{}:{scope:'row'},...(typeof cell==='string'?{text:cell}:{})},typeof cell==='string'?[]:[cell]))));
      return uiEl('div',{class:'routing-led-table-wrap',attrs:{tabindex:'0',role:'region','aria-label':title}},[uiEl('table',{class:'routing-led-table'},[uiEl('thead',{},[uiEl('tr',{},headers.map(text=>uiEl('th',{text,attrs:{scope:'col'}})))]),tbody])]);};
    const inputs=uiEl('details',{class:'routing-led-details',attrs:{...(!placement.result?{open:''}:{})}},[uiEl('summary',{text:pw.inputs})]),form=uiEl('form',{class:'routing-form',attrs:{'data-placement-form':''}});
    const template=calculationSelect([['',pw.noAdditional],...supplies.map(n=>[n.id,n.label])],placement.options.templateNodeId||'','placement.template');
    const additional=uiEl('input',{class:'ui-input',type:'number',value:placement.options.maxAdditional,attrs:{min:'0',max:String(sections.length),step:'1',name:'placement.maxAdditional'}});
    const profiles=(p.routingProfiles||[]).filter(row=>row.family==='powerSupply');
    const profile=calculationSelect([['',pw.existingPassport],...profiles.map(row=>[row.id,row.label+' · '+row.revision])],placement.options.profileIds?.[0]||'','placement.profile');
    form.append(uiField(pw.template,template),uiField(pw.additional,additional),uiField(pw.profiles,profile),uiEl('p',{class:'routing-led-note',text:pw.preserve}));
    const checkField=(label,control)=>uiEl('label',{class:'ui-check'},[control,uiEl('span',{text:label})]);
    const sectionRows=[];form.append(uiEl('h5',{text:pw.sections}));
    for(const section of sections){const check=uiEl('input',{type:'checkbox',attrs:{name:'placement.section.'+section.id}});check.checked=placement.options.sectionIds.includes(section.id);sectionRows.push({section,check});form.append(checkField(sectionLabel(section.id),check));}
    const zoneRows=[];form.append(uiEl('h5',{text:pw.places}));
    if(!zones.length)form.append(uiEl('p',{class:'routing-error',text:pw.noPlaces}));
    for(const zone of zones){const check=uiEl('input',{type:'checkbox',attrs:{name:'placement.zone.'+zone.id}});check.checked=!placement.options.zoneIds||placement.options.zoneIds.includes(zone.id);zoneRows.push({zone,check});form.append(checkField(zone.label||pw.places,check));}
    const movable=[];
    for(const node of supplies){const check=uiEl('input',{type:'checkbox',attrs:{name:'placement.move.'+node.id}});check.checked=placement.options.movableNodeIds.includes(node.id);check.disabled=node.data?.placementLocked===true;movable.push({node,check});form.append(checkField(node.label+' · '+pw.movable,check));}
    const retain=()=>{placement.options={sectionIds:sectionRows.filter(row=>row.check.checked).map(row=>row.section.id),templateNodeId:template.value||null,maxAdditional:Number(additional.value),profileIds:profile.value?[profile.value]:[],zoneIds:zoneRows.filter(row=>row.check.checked).map(row=>row.zone.id),movableNodeIds:movable.filter(row=>row.check.checked&&!row.node.data?.placementLocked).map(row=>row.node.id)};};
    const invalidate=()=>{retain();stopPlacement();placement.result=null;placement.notice=pw.changed;output.replaceChildren();status.textContent=pw.changed;run.disabled=!can();};
    form.addEventListener('input',invalidate);form.addEventListener('change',invalidate);
    const locks=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:pw.sections})]);
    for(const section of sections){const check=uiEl('input',{type:'checkbox',attrs:{'data-placement-lock-section':section.id}});check.checked=section.powerSupplyLocked===true;check.disabled=!can();check.addEventListener('change',()=>{stopPlacement();placement.result=null;commit({patch:{put:{routingLedSections:[{...section,powerSupplyLocked:check.checked}]}}},pw.fixed,p);});locks.append(checkField(sectionLabel(section.id)+' → '+nodeLabel(section.powerSupplyNodeId)+' · '+pw.fixed,check));}
    for(const node of supplies){const check=uiEl('input',{type:'checkbox',attrs:{'data-placement-lock-node':node.id}});check.checked=node.data?.placementLocked===true;check.disabled=!can();check.addEventListener('change',()=>{stopPlacement();placement.result=null;commit({patch:{put:{routingNodes:[{...node,data:{...node.data,placementLocked:check.checked}}]}}},pw.fixedNode,p);});locks.append(checkField(node.label+' · '+pw.fixedNode,check));}
    inputs.append(form);body.append(inputs,locks);
    const status=uiEl('p',{attrs:{role:'status','data-placement-status':''},text:placement.notice}),output=uiEl('section',{class:'routing-led-output',attrs:{'data-placement-output':''}});
    const run=uiButton(pw.run,{attrs:{'data-placement-run':''},on:{click:async()=>{if(!can())return;retain();if(!form.reportValidity())return;stopPlacement();placement.result=null;placement.base=project();placement.index=0;placement.notice=pw.running;status.textContent=pw.running;output.replaceChildren();const controller=new AbortController();placement.job=controller;run.disabled=true;
      try{const result=await proposePowerSupplyPlacement(buildRoutingInput(placement.base,{sectionIds:placement.options.sectionIds,powerSupplyPlacement:placement.options}).input,{signal:controller.signal,onProgress:()=>{if(placement.job===controller)status.textContent=pw.running;}});
        if(closed||placement.job!==controller)return;placement.job=null;if(project()!==placement.base){placement.notice=w.staleResult;render();return;}placement.result=result;placement.notice=result.status==='ready'?pw.ready:result.status==='cancelled'?strings.routing.plannerCancelled:pw.empty;render();
      }catch(failure){if(placement.job===controller){placement.job=null;placement.notice=failure.message;render();}}}}});
    run.disabled=!can()||!!placement.job;
    const cancel=uiButton(placement.job?pw.stop:pw.cancel,{attrs:{'data-placement-cancel':''},on:{click:()=>{stopPlacement();placement.result=null;placement.notice=strings.routing.plannerCancelled;render();}}});
    body.append(uiEl('div',{class:'routing-actions'},[run,cancel,uiButton(w.passports,{on:{click:()=>{retain();stopPlacement();family='powerSupply';mode='library';render();}}})]),status,output);
    if(!can())body.append(uiEl('p',{text:w.readonlyCalculation}));
    const result=placement.result;if(!result)return;
    const current=project()===placement.base;
    if(!current){status.textContent=w.staleResult;stopPlacement();}
    function showIssue(parent,issue){const check=issue.check,ref=issue.refs?.[0],label=ref?.collection==='routingConstraints'?zones.find(z=>z.id===ref.id)?.label:ref?.collection==='routingNodes'?nodeLabel(ref.id):ref?.collection==='routingLedSections'?sections.some(s=>s.id===ref.id)?sectionLabel(ref.id):'':p.routingCables?.find(c=>c.id===ref?.id)?.label;
      const message=check?(w.electricalReasons[check.reason]||w.electricalReasons.missingInput):text(issue.messageKey,issue.args);
      const row=uiEl('div',{},[uiEl('p',{class:'routing-error',text:[label,message,check?.missing.map(field=>w.fields[field.split('.').at(-1)]||field).join(', ')].filter(Boolean).join(' · ')})]);
      if(check)row.append(uiButton(w.fillMissing,{on:{click:()=>ledMissing(check)}}));
      if(issue.refs?.length)row.append(uiButton(pw.plan,{on:{click:()=>{close();document.dispatchEvent(new window.CustomEvent('routing-issue',{detail:issue}));}}}));parent.append(row);
    }
    if(result.status!=='ready'){for(const issue of result.diagnostics)showIssue(output,issue);return;}
    const variants=result.variants||[result],chosen=variants[placement.index]||variants[0];
    if(chosen.preview.afterConfirmationsStatus==='draft'||chosen.preview.placementStatus==='draft')output.append(uiEl('p',{class:'routing-error',attrs:{'data-placement-draft':''},text:pw.draft}));
    output.append(uiEl('h4',{text:pw.variants}),table(pw.variants,pw.variantHeaders,variants.map((variant,index)=>[pw.variant+' '+(index+1),String(variant.preview.cost[0]),ledFormat(variant.preview.cost[1]/1000),ledFormat(variant.preview.cost[2]/1000),uiButton(index===placement.index?pw.selected:pw.choose,{attrs:{'data-placement-variant':String(index),'aria-pressed':String(index===placement.index)},on:{click:()=>{placement.index=index;render();}}})])));
    if(chosen.requiredConfirmations.length)output.append(uiEl('p',{class:'routing-error',text:pw.pendingConfirmations}));
    const confirmations=[];
    for(const required of chosen.requiredConfirmations){const check=uiEl('input',{type:'checkbox'}),width=uiEl('input',{class:'ui-input',type:'number',attrs:{min:'.001',step:'any'}}),height=uiEl('input',{class:'ui-input',type:'number',attrs:{min:'.001',step:'any'}});confirmations.push({required,check,width,height});output.append(uiField(strings.routing.confirmPassage,check),uiField(strings.routing.passageWidth,width),uiField(strings.routing.passageHeight,height));}
    const apply=uiButton(text((chosen.preview.afterConfirmationsStatus==='draft'||chosen.preview.placementStatus==='draft')?'routingPlacement.applyDraft':'routingPlacement.applyVariant',{number:placement.index+1}),{class:'ui-btn ui-btn--primary',attrs:{'data-placement-apply':''},on:{click:()=>{if(!can()||project()!==placement.base)return;apply.disabled=true;const accepted=applyRoutingProposal(project(),{...chosen,confirmations:confirmations.map(c=>({constraintId:c.required.constraintId,confirmed:c.check.checked,widthMm:Number(c.width.value),heightMm:Number(c.height.value)}))});if(accepted.problems.length){accepted.problems.forEach(issue=>showIssue(output,issue));apply.disabled=false;return;}const before=project();if(accepted.changed){
      const selection={placement:true,sectionIds:[...chosen.preview.scopeSectionIds].sort()};
      const report=buildLedSupplyReport(accepted.project,selection);
      const previous=routingReportForScope(accepted.project,'ledSupply',selection);
      const saved=applyRoutingPatch(accepted.project,{put:{routingReports:[{...report,...(previous?{id:previous.id}:{})}]}});
      if(saved.problems.length){saved.problems.forEach(issue=>showIssue(output,issue));apply.disabled=false;return;}
      placement.result=null;placement.notice=pw.saved;canvasCommit(before,saved.project,pw.saved);
    }else {placement.result=null;placement.notice=pw.saved;render();}}}});apply.disabled=!current||!can();output.prepend(uiEl('div',{class:'routing-actions'},[apply]));
    output.append(uiEl('h4',{text:pw.result}),table(pw.result,pw.supplyHeaders,chosen.preview.powerSupplies.map(node=>[uiEl('div',{},[uiEl('strong',{text:node.label+' · '+(node.additional?pw.newUnit:pw.existing)}),uiEl('p',{class:'routing-led-note',text:node.profileLabel+' · '+(zones.find(z=>z.id===node.zoneId)?.label||pw.places)}),uiEl('p',{class:'routing-led-note',text:ledFormat(node.position.xMm)+' / '+ledFormat(node.position.yMm)+' mm · '+strings.routing.zRefs[node.position.zRef]+' '+ledFormat(node.position.offsetMm)+' mm'})]),node.sectionIds.map(sectionLabel).join('; '),ledFormat(node.loadW)+' / '+ledFormat(node.capacityW),ledFormat(node.profileSnapshot.data.outputVoltageV)])));
    const routeRows=chosen.preview.routes.map(route=>[chosen.patch.put.routingCables.find(c=>c.id===route.cableId)?.label||p.routingCables?.find(c=>c.id===route.cableId)?.label||w.cable,route.system==='power'?'AC':'DC',ledFormat(route.lengthMm/1000)]);output.append(uiEl('h4',{text:pw.routes}),table(pw.routes,pw.routeHeaders,routeRows));
    const calculation=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:pw.calculation})]);ledOutput(calculation,chosen.preview.calculation);output.append(calculation);
    if(chosen.preview.rejections.length){const rejected=uiEl('details',{class:'routing-led-details'},[uiEl('summary',{text:pw.rejected})]);chosen.preview.rejections.forEach(issue=>showIssue(rejected,issue));output.append(rejected);}
  }
  function readonlyFields(){
    if(editable())return;
    for(const element of body.querySelectorAll('form input, form select, form button'))element.disabled=true;
    if(!body.querySelector('[data-calculation-readonly]'))body.append(uiEl("p",{attrs:{"data-calculation-readonly":""},text:w.readonly}));
  }
  function render(){if(closed)return;if(placement.job&&(mode!=='placement'||project()!==placement.base||!editable())){stopPlacement();placement.notice=w.staleResult;}heading();if(mode==="summary")summary();else if(mode==="journal")journal();else if(mode==="allowances")allowances();else if(mode==="method")method();else if(mode==="electrical")electrical();else if(mode==="led")led();else if(mode==="ledWiring")ledWiring();else if(mode==="placement")powerSupplyPlacement();else library();readonlyFields();}
  unsubscribe=api.subscribe((state,changed)=>{if(("project" in changed||"layout" in changed)&&mode!=="editor")render();else if("layout" in changed&&mode==="editor"){if(editable()){for(const element of body.querySelectorAll("form input, form select, form button"))element.disabled=false;body.querySelector("[data-calculation-readonly]")?.remove();}else readonlyFields();}});render();modal.card.querySelector("[data-routing-calculation-close]").focus({preventScroll:true});return {close};
}
