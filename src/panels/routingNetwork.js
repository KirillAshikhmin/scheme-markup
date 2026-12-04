import { appAllows } from "../app.js";
import { applyRoutingPatch, routingInputStamp } from "../model.js";
import { ROUTING_SYSTEMS } from "../routing/model.js";
import { canvasCommit } from "../canvas.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

function routingNetworkChoose(choices,value,name) {
  const input=uiEl("select",{class:"ui-select",attrs:{name}},choices.map(([value,text])=>uiEl("option",{value,text})));
  input.value=value??"";return input;
}
function routingNetworkInput(value,name,type="text") {
  return uiEl("input",{class:"ui-input",type,value:value??"",attrs:{name,...(type==="number"?{min:"0",step:"any"}:{})}});
}
function routingNetworkModal(api,title,build) {
  const p=api.getState().project,stamp=routingInputStamp(p),w=strings.routingNetwork;
  const form=uiEl("form",{class:"routing-network-form"}),err=uiEl("p",{class:"routing-error",attrs:{role:"alert"}});
  const read=build(form,p);
  let closed=false;
  const close=()=>{closed=true;modal.close();};
  const save=uiButton(w.save,{class:"ui-btn ui-btn--primary",attrs:{"data-network-save":""},on:{click:()=>form.requestSubmit()}});
  const cancel=uiButton(w.cancel,{attrs:{"data-network-cancel":""},on:{click:close}});
  form.append(err);
  const modal=uiModal({title,body:form,actions:[cancel,save],onCancel:close});
  modal.card.classList.add("routing-calculation-modal","routing-network-modal");
  modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-label",title);modal.card.setAttribute("aria-modal","true");
  if(!appAllows("editRouting",api.getState())) {
    save.disabled=true;
    for(const control of form.querySelectorAll("input,select,button"))control.disabled=true;
  }
  form.addEventListener("submit",event=>{
    event.preventDefault();if(closed||!form.reportValidity())return;
    if(api.getState().project!==p||!appAllows("editRouting",api.getState())){err.textContent=strings.routing.problems.stale;return;}
    const patch=read();if(!patch)return;
    const result=applyRoutingPatch(p,patch,{expectedStamp:stamp});
    if(result.problems.length){err.textContent=result.problems.map(issue=>text(issue.messageKey,issue.args)).join(" ");return;}
    if(result.changed)canvasCommit(p,result.project,w.saved);close();
  });
  return modal;
}
export function routingNetworkDialog(api,lineId) {
  const line=api.getState().project?.routingLines?.find(l=>l.id===lineId);
  if(!line||!["ethernet","signal"].includes(line.system))return null;
  const w=strings.routingNetwork,ethernet=line.system==="ethernet",key=ethernet?"ethernet":"contact",data=line.settings?.[key]||{};
  return routingNetworkModal(api,(ethernet?w.ethernet:w.contact)+" · "+line.label,(form)=>{
    form.dataset.networkLine=lineId;
    form.append(uiEl("p",{text:ethernet?w.ethernetHint:w.contactHint}));
    const controls=new Map(),add=(name,input,label=w[name])=>{controls.set(name,input);form.append(uiField(label,input));return input;};
    const choose=(name,choices,value=data[name]??"unknown")=>add(name,routingNetworkChoose(Object.entries(choices),value,name));
    if(ethernet) {
      choose("medium",w.media);choose("linkMode",w.links);
      add("speedMbps",routingNetworkInput(data.speedMbps,"speedMbps","number"));
      const pairs=add("pairs",routingNetworkInput(data.pairs,"pairs","number"));pairs.step="1";pairs.min="1";
      add("category",routingNetworkInput(data.category,"category"));
      choose("shield",w.shields);choose("poe",w.poeModes);
      add("maxChannelLengthMm",routingNetworkInput(data.maxChannelLengthMm==null?null:data.maxChannelLengthMm/1000,"maxChannelLengthMm","number"));
    } else {
      choose("type",w.contactTypes,data.type??"");
      choose("currentKind",w.currentKinds);
      for(const name of ["voltageV","maxCurrentA"])add(name,routingNetworkInput(data[name],name,"number"));
      add("maxLengthMm",routingNetworkInput(data.maxLengthMm==null?null:data.maxLengthMm/1000,"maxLengthMm","number"));
    }
    add("source",routingNetworkInput(data.source,"source"));
    choose("status",w.statuses,data.status||"draft");
    return ()=>{
      const next={};
      for(const [name,input] of controls) {
        if(input.value==="")continue;
        next[name]=input.type==="number"?Number(input.value)*(name==="maxChannelLengthMm"||name==="maxLengthMm"?1000:1):input.value;
      }
      const settings={...line.settings};if(!ethernet&&!next.type)delete settings.contact;else settings[key]=next;
      return {put:{routingLines:[{...line,settings}]}};
    };
  });
}
export function routingSeparationDialog(api) {
  const w=strings.routingNetwork;
  return routingNetworkModal(api,w.separation,(form,p)=>{
    form.dataset.networkSeparation="";
    form.append(uiEl("p",{text:w.separationHint}));
    const rows=uiEl("div",{class:"routing-network-rule-list"}),drafts=[];
    const systems=ROUTING_SYSTEMS.map(system=>[system,strings.routing.systems[system]]);
    const add=initial=>{
      const row=uiEl("fieldset",{class:"routing-network-rule"}),head=uiEl("legend",{text:w.rule});
      const a=routingNetworkChoose(systems,initial?.systems?.[0]||"power","systemA");
      const b=routingNetworkChoose(systems,initial?.systems?.[1]||"signal","systemB");
      const distance=routingNetworkInput(initial?.distanceMm,"distanceMm","number");
      const sharedPath=routingNetworkChoose(Object.entries(w.permission),initial?.sharedPath||"unknown","sharedPath");
      const sharedCable=routingNetworkChoose(Object.entries(w.permission),initial?.sharedCable||"unknown","sharedCable");
      const source=routingNetworkInput(initial?.source,"source");
      const status=routingNetworkChoose(Object.entries(w.statuses),initial?.status||"draft","status");
      const read=()=>({systems:[a.value,b.value],distanceMm:distance.value===""?null:Number(distance.value),sharedPath:sharedPath.value,sharedCable:sharedCable.value,source:source.value,status:status.value});
      const grid=uiEl("div",{class:"electrical-field-grid"},[uiField(w.systemA,a),uiField(w.systemB,b),uiField(w.distanceMm,distance),uiField(w.sharedPath,sharedPath),uiField(w.sharedCable,sharedCable),uiField(w.status,status)]);
      row.append(head,grid,uiField(w.source,source),uiButton(w.remove,{class:"ui-btn ui-btn--danger",on:{click:()=>{drafts.splice(drafts.indexOf(read),1);row.remove();}}}));
      drafts.push(read);rows.append(row);
    };
    for(const rule of p.routingSettings?.separationRules||[])add(rule);
    form.append(rows,uiButton(w.addRule,{attrs:{"data-network-add-rule":""},on:{click:()=>add()}}));
    return ()=>({settings:{...p.routingSettings,separationRules:drafts.map(read=>read())}});
  });
}
