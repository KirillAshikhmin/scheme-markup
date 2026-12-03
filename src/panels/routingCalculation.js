import { appAllows } from "../app.js";
import { applyRoutingPatch, labelOf } from "../model.js";
import { canvasCommit } from "../canvas.js";
import { ROUTING_PROFILE_FIELDS, ROUTING_ELECTRICAL_FIELDS, routingElectricalSettingsPatch, routingProfilePatch, routingProfileAssignmentPatch } from "../routing/model.js";
import { ROUTING_ALLOWANCE_FIELDS, buildCalculationInput, calculateCableQuantities, buildElectricalReport, routingElectricalReportState, suggestElectricalCharacteristics } from "../routing/calculations.js";
import { buildCableSchedule } from "../routing/presentation.js";
import { routingRuleSet } from "../routing/rules.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

function calculationSelect(choices,value,name,change) {
  const control=uiEl("select",{class:"ui-select",attrs:{name},on:change?{change}:{}},choices.map(([key,label])=>uiEl("option",{value:key,text:label})));
  control.value=value??"";return control;
}

export function openRoutingCalculation(api,options={}) {
  const w=strings.routingCalculation,body=uiEl("div",{class:"routing-calculation",attrs:{"data-routing-calculation":""}});
  let quantityView=null;
  const electricalDrafts=new Map();let electricalPreview=null;let electricalLineId=options.lineId||"";
  let mode=options.page||"library",family=options.family||"cable",targetValue=options.target?options.target.collection+":"+options.target.id:"",unsubscribe=()=>{},closed=false;
  const error=uiEl("p",{class:"routing-error",attrs:{role:"alert","data-passport-error":""}});
  const close=()=>{closed=true;unsubscribe();modal.close();};
  const modal=uiModal({title:w.title,body,actions:[uiButton(w.close,{on:{click:close}})],onCancel:close});
  modal.card.style.width="min(920px, 94vw)";modal.card.style.maxWidth="94vw";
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
      uiButton(w.journal,{attrs:{"data-calculation-page":"journal"},on:{click:()=>{mode="journal";render();}}}),
      uiButton(w.allowances,{attrs:{"data-calculation-page":"allowances"},on:{click:()=>{mode="allowances";render();}}}),
      uiButton(w.electrical,{attrs:{"data-calculation-page":"electrical"},on:{click:()=>{mode="electrical";render();}}}),
      uiButton(w.method,{attrs:{"data-calculation-page":"method"},on:{click:()=>{mode="method";render();}}}),
    ]));error.textContent="";
  }
  function targets(p){
    const nodes=p.routingNodes||[];const nodeName=id=>nodes.find(n=>n.id===id)?.label||w.nodeTarget;
    if(family==="cable")return (p.routingCables||[]).map(c=>({collection:"routingCables",id:c.id,label:c.label||w.families.cable,snapshot:c.profileSnapshot}));
    if(family==="installation")return (p.routingSegments||[]).map(s=>({collection:"routingSegments",id:s.id,label:w.segmentTarget+" · "+nodeName(s.fromNodeId)+" → "+nodeName(s.toNodeId),snapshot:s.installationProfileSnapshot}));
    if(family==="led")return (p.routingLedSections||[]).map(s=>({collection:"routingLedSections",id:s.id,label:w.sectionTarget+" · "+labelOf(p,s.markId),snapshot:s.profileSnapshot}));
    const lines=(p.routingLines||[]).map(l=>({collection:"routingLines",id:l.id,label:w.lineTarget+" · "+l.label,snapshot:family==="load"?l.settings.loadOverrideSnapshot:l.settings.protectionSnapshot}));
    if(family==="protection")return lines;
    const devices=nodes.filter(n=>!n.data?.connectionDraft&&(family!=="powerSupply"||n.kind==="powerSupply")).map(n=>({collection:"routingNodes",id:n.id,label:w.nodeTarget+" · "+n.label,snapshot:family==="load"?n.data?.loadSnapshot:n.data?.powerSupplySnapshot}));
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
  function dataFields(parent,schema,initial,prefix){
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
      parent.append(uiField(w.fields[field],control));getters.push(()=>[field,read()]);
    }
    return ()=>({...initial,...Object.fromEntries(getters.map(get=>get()))});
  }
  function editProfile(profile){
    mode="editor";const p=project();heading();
    const form=uiEl("form",{class:"routing-form",attrs:{"data-passport-form":profile?.id||"new"}});
    const name=uiEl("input",{class:"ui-input",value:profile?.label||"",attrs:{name:"passportName",required:""}});
    form.append(uiEl("h4",{text:w.families[family]}),uiField(w.name,name));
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
  function journal(){
    const p=project();
    if(appAllows("calculateRouting",api.getState())){
      const built=buildCalculationInput(p),result=calculateCableQuantities(built.input);
      quantityView={project:p,result,schedule:buildCableSchedule(p,result)};
    }
    if(quantityView?.project!==p){body.append(uiEl("p",{text:w.calculateDesktop}));return;}
    const result=quantityView.result,schedule=quantityView.schedule;
    body.append(uiEl("h4",{text:w.journal}),uiEl("p",{text:w.quantityHint}),uiEl("p",{attrs:{"data-quantity-status":result.status},text:w[result.status]}));
    if(!schedule.cables.length)body.append(uiEl("p",{text:w.emptyJournal}));
    for(const cable of schedule.cables){
      const box=uiEl("details",{attrs:{"data-quantity-cable":cable.cableId,open:""}},[uiEl("summary",{text:cable.label+" · "+w[cable.status]+" · "+cable.display.installedM+" "+w.metre})]);
      const list=uiEl("dl");for(const [field,value] of Object.entries(cable.display))list.append(uiEl("dt",{text:w.fields[field]}),uiEl("dd",{text:value}));box.append(list);
      if(cable.missing.length)box.append(uiEl("p",{class:"routing-error",text:w.missing+": "+cable.missing.map(field=>w.fields[field]||field).join(", ")}));
      box.append(uiButton(w.allowances,{on:{click:()=>{options.cableId=cable.cableId;mode="allowances";render();}}}),uiButton(w.passports,{on:{click:()=>{family="cable";targetValue="routingCables:"+cable.cableId;mode="library";render();}}}));body.append(box);
    }
    body.append(uiEl("h4",{text:w.procurement}));
    for(const group of schedule.procurement){
      const data=group.profileSnapshot?.data;
      const name=data?[data.execution,w.choices.material[data.material]||data.material,(data.cores||[]).map(c=>(c.label?c.label+": ":"")+c.sectionMm2+" mm²").join("; ")].join(" · "):w.none;
      const box=uiEl("section",{attrs:{"data-procurement-group":""}},[uiEl("h4",{text:name})]);
      for(const [field,value] of Object.entries(group.display))box.append(uiEl("p",{text:w.fields[field]+": "+value}));body.append(box);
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
  function electricalChecks(container,result){
    const states=w.electricalStatuses;
    container.append(uiEl('p',{attrs:{'data-electrical-status':result.status},text:states[result.status]}));
    for(const line of result.values.lines){
      const list=uiEl('dl',{attrs:{'data-electrical-values':line.ref.id}});
      for(const [key,unit] of [['loadA','A'],['ampacityA','A'],['voltageDropV','V'],['upstreamDropV','V'],['totalVoltageDropV','V'],['voltageDropPercent','%'],['faultMinA','A'],['disconnectionTimeS','s']])list.append(uiEl('dt',{text:w.electricalInputs[key]}),uiEl('dd',{text:calculationFormat(line[key])+' '+unit}));
      container.append(uiEl('h4',{text:line.label}),list);
    }
    if(result.missing.length)container.append(uiEl('p',{class:'routing-error',text:w.missing+': '+[...new Set(result.missing.map(fieldTitle))].join(', ')}));
    for(const check of result.checks){
      const detail=uiEl('details',{attrs:{'data-electrical-check':check.ruleId,'data-check-status':check.status}},[uiEl('summary',{text:(w.ruleNames[check.ruleId]||check.ruleId)+' · '+states[check.status]}),uiEl('p',{text:w.electricalReasons[check.reason]||w.electricalReasons.missingInput})]);
      if(check.formula)detail.append(uiEl('p',{text:check.formula}));
      if(check.value!==null)detail.append(uiEl('p',{text:w.resultValue+': '+calculationFormat(check.value)+' '+(check.unit||'')}));
      if(check.limit!==null)detail.append(uiEl('p',{text:w.limit+': '+calculationFormat(check.limit)+' '+(check.unit||'')}));
      const inputs=uiEl('dl');for(const input of check.inputs)inputs.append(uiEl('dt',{text:w.fields[input.name]||w.electricalInputs[input.name]||w.sourceTitle}),uiEl('dd',{text:calculationFormat(input.value)+(input.unit&& !['category','boolean','document','label','clause'].includes(input.unit)?' '+input.unit:'')}));detail.append(inputs);
      detail.append(uiEl('p',{text:w.revision+' '+check.version+' · '+check.clauses.filter(Boolean).join(', ')}));
      for(const source of check.sources||[])detail.append(/^https?:/.test(source.url)?uiEl('a',{text:source.version,attrs:{href:source.url,target:'_blank',rel:'noopener noreferrer'}}):uiEl('p',{text:source.version}));
      if(check.missing.length)detail.append(uiButton(w.fillMissing,{attrs:{'data-electrical-missing':check.missing[0]},on:{click:()=>focusElectricalMissing(check)}}));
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
    const saved=()=>project().routingReports?.find(report=>report.kind==='electrical'&&report.inputSnapshot?.selection?.lineIds?.length===1&&report.inputSnapshot.selection.lineIds[0]===line.id);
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

  function method(){
    const set=routingRuleSet();body.append(uiEl("h4",{text:w.method+" · "+set.version}),uiEl("p",{text:w.methodsHint}));
    for(const rule of set.rules){const box=uiEl("details",{},[uiEl("summary",{text:w.ruleNames[rule.id]+" · "+rule.clauses.join(", ")}),uiEl("p",{text:rule.scope}),uiEl("p",{text:rule.unknown})]);
      for(const id of rule.sourceIds){const source=set.sources.find(s=>s.id===id);box.append(/^https?:/.test(source.url)?uiEl("a",{text:source.version,attrs:{href:source.url,target:"_blank",rel:"noopener noreferrer"}}):uiEl("p",{text:source.version}));}body.append(box);}
  }
  function readonlyFields(){
    if(editable())return;
    for(const element of body.querySelectorAll('form input, form select, form button'))element.disabled=true;
    if(!body.querySelector('[data-calculation-readonly]'))body.append(uiEl("p",{attrs:{"data-calculation-readonly":""},text:w.readonly}));
  }
  function render(){if(closed)return;heading();if(mode==="journal")journal();else if(mode==="allowances")allowances();else if(mode==="method")method();else if(mode==="electrical")electrical();else library();readonlyFields();}
  unsubscribe=api.subscribe((state,changed)=>{if(("project" in changed||"layout" in changed)&&mode!=="editor")render();else if("layout" in changed&&mode==="editor"){if(editable()){for(const element of body.querySelectorAll("form input, form select, form button"))element.disabled=false;body.querySelector("[data-calculation-readonly]")?.remove();}else readonlyFields();}});render();return {close};
}
