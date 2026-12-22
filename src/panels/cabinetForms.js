import {cabinetAvailableCores} from "../cabinetLink.js";
import {strings} from "../strings.js";
import {uiEl,uiButton,uiField,uiModal} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect} from "./equipmentForm.js";
import {cabinetNew,cabinetAddRow,cabinetSummary,cabinetWireIssue} from "../cabinet.js";
import {routingPathOnly} from "../routing/model.js";
import {cabinetPreview,cabinetSignals,cabinetSpdStatus,cabinetProjectLines} from "../cabinetWires.js";
import {cabinetOptimize} from "../cabinetOptimize.js";
import {cabinetDrawing} from "./cabinetDrawing.js";

import {cabinetCombs,cabinetSetComb,cabinetCombFeed} from "../cabinetCombs.js";
import {cabinetConnections} from "../cabinetPorts.js";
import {cabinetRenumber} from "../cabinetEdits.js";
import {cabinetBuiltInBars} from "../cabinet.js";

const cabForms=strings.cabinet;
export function cabButton(label,action,style="",title=label){
  return uiButton(label,{class:"ui-btn cab-button "+style,title,on:{click:action}});
}
export function cabField(host,label,name,value,options={}){
  const control=Array.isArray(options)?equipmentUiSelect(options,value,name):equipmentUiInput(value,name,options);
  const field=uiField(label,control);
  host.append(field);
  return control;
}
export function cabNumber(host,label,name,value,min,max){
  return cabField(host,label,name,value,{type:"number",min,max,step:"1",required:""});
}
export function cabCheck(host,label,value,onChange){
  const input=uiEl("input",{type:"checkbox"});
  input.checked=value;
  if(onChange)input.addEventListener("change",()=>onChange(input.checked));
  host.append(uiEl("label",{class:"cab-check"},[input,uiEl("span",{text:label})]));
  return input;
}
function cabForm(title,build,action=cabForms.save){
  let modal;
  const form=uiEl("form",{class:"cab-form"}),error=uiEl("p",{class:"cab-error",attrs:{role:"alert"}});
  const submit=cabButton(action,()=>form.requestSubmit(),"ui-btn--primary");
  const save=build(form,submit);
  form.append(error);
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const result=save();
    if(result===true)modal.close();
    else error.textContent=result??cabForms.invalid;
  });
  modal=uiModal({title,body:form,actions:[cabButton(cabForms.cancel,()=>modal.close()),submit]});
  modal.card.classList.add("cab-modal");
}
export function cabSettings(source,kind,commit){
  const w=cabForms,d=source?structuredClone(source):null,design=d?.board.design;
  cabForm(d?w.settings:w.newTitle,form=>{
    const title=cabField(form,w.label,"board",d?.board.label||w[kind],{required:""});
    const type=cabField(form,w.kind,"kind",design?.kind||kind,[["power",w.power],["low",w.low]]);
    const phases=cabField(form,w.phases,"phases",String(design?.phases||1),[["1",w.one],["2",w.two],["3",w.three]]);
    const target=d?.board.reserve?.find(r=>r.scope==="board"&&r.kind==="percent");
    const reserve=cabNumber(form,w.reserve,"reserve",target?.value??25,0,100);
    if(d&&!target&&d.board.reserve?.length){reserve.value="";reserve.required=false;reserve.placeholder=w.keep;}
    const rows=cabNumber(form,w.rows,"rows",d?d.rails.filter(r=>r.capacityModules!=null).length:4,1,32);
    const width=cabNumber(form,w.width,"width",d?.rails.find(r=>r.capacityModules)?.capacityModules||24,1,96);
    const cooling=cabNumber(form,w.cooling,"cooling",d?cabinetSummary(d).spacing:0,0,3072);
    const bars=!d?.rails.some(r=>r.busMount)?cabCheck(form,w.builtIn,false):null;
    const inlet=cabField(form,w.inlet,"inlet",design?.inlet);
    const route=cabField(form,w.routing,"route",design?.route||"duct",Object.entries(w.routes));
    const inEdge=cabField(form,w.inEdge,"inEdge",design?.inEdge||"top",Object.entries(w.edges));
    const outEdge=cabField(form,w.outEdge,"outEdge",design?.outEdge||"bottom",Object.entries(w.edges));
    const note=uiEl("textarea",{class:"ui-input",value:design?.note||"",attrs:{rows:"4"}});
    form.append(uiField(w.note,note),uiEl("p",{text:w.safety}));
    return ()=>{
      if(!title.value.trim())return w.invalid;
      const next=d?structuredClone(d):cabinetNew(type.value,title.value.trim(),Number(rows.value),Number(width.value),Number(phases.value),Number(reserve.value));
      if(d){
        const d=next;
        const target=d.board.reserve?.find(r=>r.scope==="board"&&r.kind==="percent");
        const rails=d.rails.filter(r=>r.capacityModules!=null);
        const removed=rails.slice(Number(rows.value));
        if(removed.some(r=>d.items.some(i=>i.railId===r.id)||r.keepouts?.length||d.board.reserve?.some(rule=>rule.railId===r.id)))return w.conflict;
        d.rails=d.rails.filter(r=>!removed.includes(r));
        for(let i=rails.length;i<Number(rows.value);i++)cabinetAddRow(d,Number(width.value));
        if(rails[0]&&Number(width.value)!==rails[0].capacityModules){
          for(const rail of rails){
            if(d.items.some(i=>i.railId===rail.id&&i.startModule+i.spanModules>Number(width.value))||rail.keepouts?.some(b=>b.end>Number(width.value)*(b.unit==="mm"?rail.modulePitchMm||18:1)))return w.conflict;
            rail.capacityModules=Number(width.value);
            rail.usableLengthMm=rail.capacityModules*(rail.modulePitchMm||18);
          }
        }
        if(target&&target.value!==Number(reserve.value)){
          target.value=Number(reserve.value);
          target.evidence={status:"draft"};
        }else if(!target&&reserve.value!==""){
          d.board.reserve=[...(d.board.reserve||[]),{scope:"board",kind:"percent",rounding:"ceil",value:Number(reserve.value)}];
        }
        if(design?.wires.some(wire=>/^L[123]$/.test(wire.signal)&&Number(wire.signal[1])>Number(phases.value)))return w.incompatible;
      }
      next.board.label=title.value.trim();
      next.board.design={wires:[],...next.board.design,kind:type.value,phases:Number(phases.value),inlet:inlet.value,note:note.value,route:route.value,inEdge:inEdge.value,outEdge:outEdge.value,cooling:Number(cooling.value)};
      if(bars?.checked&&!cabinetBuiltInBars(next))return w.noRoom;
      return commit(next);
    };
  },source?w.save:w.create);
}
export function cabAutoDialog(project,source,commit){
  const w=cabForms,power=source.board.design.kind==="power";
  cabForm(w.automate,(form,submit)=>{
    const description=uiEl("textarea",{class:"ui-input",attrs:{rows:"4",placeholder:power?w.demoPower:w.demoLow}});
    const example=cabButton(w.demo,()=>{description.value=description.placeholder;reset();});
    form.append(uiField(w.description,description),example,uiEl("p",{text:w.autoHint}));
    const base=cabCheck(form,power?w.autoPower:w.autoLow,!source.items.length);
    const arrange=cabCheck(form,w.autoLayout,!source.items.length);
    const wires=cabCheck(form,w.autoWires,true);
    const supply=!power?cabCheck(form,w.busSupply,source.board.design.busSupply??true):null;
    if(supply)form.append(uiEl("p",{text:w.busCaution}));
    const comb=power?cabCheck(form,w.useComb,true):null;
    const lines=cabinetProjectLines(project).length?cabCheck(form,w.fromLines,false):null;
    const result=uiEl("div",{class:"cab-preview"});
    form.append(uiEl("p",{text:w.keepManual}),result);
    let next;
    function reset(){next=null;submit.textContent=w.preview;result.replaceChildren();}
    form.addEventListener("input",reset);
    return ()=>{
      if(next)return commit(next);
      const built=cabinetPreview(project,source,{description:description.value,base:base.checked,arrange:arrange.checked,lines:lines?.checked,wires:wires.checked,comb:comb?.checked,busSupply:supply?.checked});
      if(built.error)return built.error;
      next=built.draft;
      if(!next.items.length){next=null;return w.empty;}
      const summary=cabinetSummary(next);
      const count=next.board.design.wires.length;
      const info=[w.phases+" "+next.board.design.phases,w.equipmentCount+" "+next.items.length,w.wires+" "+count,w.available+" "+summary.available+" "+w.module];
      for(const i of next.items.filter(i=>i.device.spdAuto))result.append(uiEl("p",{class:"cab-warn",text:i.device.tag+" · "+w[cabinetSpdStatus(next,i)||"spdCheck"]}));
      result.append(uiEl("strong",{text:info.join(" · ")}),uiEl("p",{text:(summary.short?w.notEnough+" · ":"")+w.safety}),cabinetDrawing(next,{devices:true,wires:true},project).svg);
      submit.textContent=w.accept;
      result.scrollIntoView({block:"nearest"});
      return "";
    };
  },w.preview);
}
export function cabOptimizeDialog(source,commit,project){
  const w=cabForms;
  cabForm(w.optimization,(form,submit)=>{
    const thermal=cabinetSummary(source).spacing>0;
    const keep=cabCheck(form,w.keepGaps,thermal);
    const result=uiEl("div",{class:"cab-preview"});
    form.append(result);
    let proposal;
    function preview(){
      const {before,after,next,moved}=cabinetOptimize(source,keep.checked);
      proposal=next;
      submit.disabled=!next;
      result.replaceChildren();
      const metric=(label,a,b)=>result.append(uiEl("div",{class:"cab-fact"},[
        uiEl("span",{text:label}),uiEl("strong",{text:a+" → "+b})]));
      const meters=v=>(v/1000).toFixed(2).replace(".",",");
      metric(w.insideLength,meters(before.length),meters(after.length));
      if(source.board.design.kind==="power"){
        metric(w.combs,before.combs,after.combs);
        metric(w.onCombs,before.covered,after.covered);
      }
      result.append(uiEl("p",{text:w.optimizeHint}));
      const summary=cabinetSummary(next||source);
      if(summary.short){
        const limits=[];
        for(const rule of summary.rules){
          const free=rule.scope==="rail"?rule.free:summary.available;
          if(free==null||rule.unit!=="modules"||free>=rule.required)continue;
          const name=source.rails.find(r=>r.id===rule.railId)?.label||w.available;
          limits.push(name+" · "+free+" / "+rule.required+" "+w.module);
        }
        result.append(uiEl("p",{text:[w.notEnough,...limits].join(" · "),class:"cab-warn"}));
      }
      if(!next){result.append(uiEl("p",{text:w.optimizeNone,class:"cab-warn"}));return;}
      if(thermal)result.append(uiEl("p",{text:w.optimizeCooling,class:"cab-warn"}));
      const bars=cabinetCombs(next).runs.filter(r=>r.kind&&r.wires.some(wire=>!source.board.design.wires[next.board.design.wires.indexOf(wire)].comb));
      if(bars.length)result.append(uiEl("p",{text:w.optimizedBars+" · "+bars.map(r=>r.items.map(i=>i.device.tag).join(", ")).join(" / ")}),uiEl("p",{text:w.combCheck,class:"cab-warn"}));
      if(moved.length){
        const address=i=>next.rails.find(r=>r.id===i.railId).label+" · "+(i.startModule+1);
        result.append(uiEl("details",{},[uiEl("summary",{text:w.moved+" · "+moved.length}),
          ...moved.map(i=>uiEl("p",{text:i.device.tag+"   "+address(source.items[next.items.indexOf(i)])+" → "+address(i)}))]));
      }
      const comparison=uiEl("div",{class:"cab-compare"});
      const canvas=uiEl("div");
      const marked=[...new Set([...moved,...bars.flatMap(r=>r.items)].map(i=>i.unitId))];
      const choices=[source,next].map((d,i)=>cabButton(i?w.after:w.before,()=>show(i)));
      function show(i){
        choices.forEach((b,k)=>b.classList.toggle("is-on",k===i));
        canvas.replaceChildren(cabinetDrawing(i?next:source,{devices:true,wires:true,marked},project).svg);
      }
      comparison.append(...choices,canvas);
      result.append(comparison);
      show(1);
    }
    keep.addEventListener("change",preview);
    preview();
    return ()=>proposal?commit(proposal):w.optimizeNone;
  },w.accept);
}
export function cabCombDialog(source,commit){
  const w=cabForms,draft=structuredClone(source);
  const {runs,extensions,invalid}=cabinetCombs(draft);
  cabForm(w.combs,(form,submit)=>{
    if(!runs.length&&!extensions.length)form.append(uiEl("p",{text:w.combNone}));
    if(invalid.length)form.append(uiEl("p",{text:w.combLost,class:"cab-warn"}));
    submit.disabled=!runs.length&&!extensions.length&&!invalid.length;
    const options=[["",w.noComb],...Object.entries(w.combTypes)];
    const fields=runs.map((r,i)=>{
      const label=[r.teeth?w.combPhase:r.rail.label,r.items.map(item=>item.device.tag).join(" / "),r.pattern,(r.teeth?r.teeth.at(-1)+1:r.wires.length)+" × "+(r.rail.modulePitchMm||18)+" "+w.mm].join(" · ");
      return cabField(form,label,"comb"+i,r.kind||"",options);
    });
    const combined=extensions.map((r,i)=>{
      const label=[w.combPhase,r.items.map(item=>item.device.tag).join(" / "),r.pattern].join(" · ");
      const control=cabField(form,label,"phaseComb"+i,"",[["",w.combSeparate],...Object.entries(w.combTypes)]);
      control.addEventListener("change",()=>runs.forEach((partial,j)=>{
        if(partial.wires.some(wire=>r.wires.includes(wire)))fields[j].disabled=!!control.value;
      }));
      return control;
    });
    if([...runs,...extensions].some(r=>r.teeth&&r.items.some(item=>item.spanModules===2)))form.append(uiEl("p",{text:w.combNeutral}));
    form.append(uiEl("p",{text:w.combCheck}));
    return ()=>{
      cabinetSetComb(draft,{wires:invalid},"");
      runs.forEach((r,i)=>{if((r.kind||"")!==fields[i].value)cabinetSetComb(draft,r,fields[i].value);});
      extensions.forEach((r,i)=>{if(combined[i].value)cabinetSetComb(draft,r,combined[i].value);});
      return commit(draft);
    };
  });
}
export function cabWireDialog(project,source,unit,index,commit,seed){
  const w=cabForms,draft=structuredClone(source);
  const wires=draft.board.design.wires,existing=wires[index]||seed;
  const choices=[["",w.external],...draft.items.map(i=>[i.unitId,i.device.tag+" · "+i.title])];
  cabForm(index>=0?w.change:w.connect,form=>{
    const ports=cabinetConnections(draft).data;
    function pinSelect(control,field){
      const choice=cabField(form,w.pinChoice,field,"",[["",w.pinAuto]]);
      function set(value){
        const pins=ports.get(control.value)?.ports||[];
        choice.replaceChildren(uiEl("option",{value:"",text:w.pinAuto}),...pins.map(p=>uiEl("option",{value:p.key,text:p.key})));
        choice.closest("label").hidden=!control.value;
        choice.value=value||"";
      }
      set(existing?.[field]);
      control.addEventListener("change",()=>set(""));
      return choice;
    }
    const from=cabField(form,w.source,"from",existing?existing.from||"":unit||"",choices);
    const fromPin=pinSelect(from,"fromPin");
    const start=cabField(form,seed?.edge&&!seed.from?w.pinSource:w.address,"start",existing?.start);
    const to=cabField(form,w.target,"to",existing?.to||"",choices);
    const toPin=pinSelect(to,"toPin");
    const end=cabField(form,seed?.edge&&seed.from?w.pinTo:w.address,"end",existing?.end);
    const signals=[...new Set([...cabinetSignals,existing?.signal].filter(Boolean))];
    const signal=cabField(form,w.signal,"signal",seed?seed.signal||"":existing?.signal||(draft.board.design.kind==="low"?"A":"L1"),{list:"cab-signals",required:""});
    if(seed)signal.placeholder=w.pinTarget;
    form.append(uiEl("datalist",{attrs:{id:"cab-signals"}},signals.filter(s=>!/^L[123]$/.test(s)||Number(s[1])<=draft.board.design.phases).map(value=>uiEl("option",{value}))));
    const route=cabField(form,w.routing,"route",existing?.route||"",[["",w.routesDefault],...Object.entries(w.routes)]);
    const edge=cabField(form,w.edge,"edge",existing?.edge||"",[["",w.routesDefault],...Object.entries(w.edges)]);
    const showEdge=()=>{edge.closest("label").hidden=!!(from.value&&to.value);};
    for(const input of [from,to])input.addEventListener("change",showEdge);
    showEdge();
    const type=cabField(form,w.type,"type",existing?.type,{list:"cab-wire-types"});
    form.append(uiEl("datalist",{attrs:{id:"cab-wire-types"}},w.wireTypes.map(value=>uiEl("option",{value}))));
    const section=cabField(form,w.section,"section",existing?.section?.replace(",", "."),{type:"number",step:"any",min:"0.001"});
    const label=cabField(form,w.label,"label",existing?.label);
    const cable=cabField(form,w.cable,"cable",existing?.cableId||"",[["",w.none],...(project.routingCables||[]).filter(c=>!routingPathOnly(c)||c.id===existing?.cableId).map(c=>[c.id,c.label||c.id])]);
    const core=cabField(form,w.freeCore,"core","",[]);
    let available=[];
    let needsCore=false;
    const refresh=event=>{
      const c=project.routingCables?.find(c=>c.id===cable.value);
      const previous=event?.target===signal?core.value:"";
      available=cabinetAvailableCores(c,wires,index);
      needsCore=!!(c&&(!from.value||!to.value)&&signal.value!=="LAN"&&
        (c.profileSnapshot?.data?.cores?.length||c.roles.some(r=>r.coreMap.some(m=>m.core))));
      core.closest("label").hidden=!needsCore;
      core.replaceChildren(uiEl("option",{value:"",text:available.length?w.chooseCore:w.noCores}),
        ...available.map(a=>uiEl("option",{value:a.core,text:[a.core,a.color,a.signal,project.routingLines?.find(l=>l.id===a.lineId)?.label].filter(Boolean).join(" · ")})));
      const match=available.filter(a=>a.signal===signal.value||a.signal==="L"&&/^L[123]$/.test(signal.value)||signal.value==="IN"&&/^IN\d+$/.test(a.signal));
      core.value=previous||(c&&existing?.cableId===c.id&&existing.core)||(match.length===1?match[0].core:"");
      if(signal.value==="IN"&&match.length===1&&core.value===match[0].core&&/^IN\d+$/.test(match[0].signal))signal.value=match[0].signal;
      if(seed?.edge&&event?.target===cable&&!c){
        if(!to.value)end.value="";
        if(!from.value)start.value="";
        type.value=seed.type||"";
      }
      if(c&&seed?.edge&&(!event||event.target===cable)){
        const peer=wires.find(o=>o.cableId===c.id&&(!o.from||!o.to));
        if(!to.value)end.value=peer?.end||c.label;
        if(!from.value)start.value=peer?.start||c.label;
        edge.value=peer?.edge||(peer?(peer.from?draft.board.design.outEdge||"bottom":draft.board.design.inEdge||"top"):seed.edge);
        type.value=section.value="";
      }
    };
    for(const field of [cable,from,to,signal])field.addEventListener("change",refresh);
    core.addEventListener("change",()=>{
      const s=available.find(a=>a.core===core.value)?.signal;
      if(s&&(!signal.value||signal.value==="IN"&&/^IN\d+$/.test(s)))signal.value=s;
    });
    refresh();
    if(seed?.edge){
      const destination=seed.from?end:start;
      destination.placeholder=seed.from?w.pinTo:w.pinSource;
      form.prepend(destination.closest("label"),signal.closest("label"),cable.closest("label"),core.closest("label"));
      cable.options[0].textContent=w.newOutlet;
    }
    form.append(uiEl("p",{text:w.linkHint}));
    return ()=>{
      signal.value=signal.value.trim();
      if(!signal.value)return w.invalid;
      const canonical=signals.find(s=>s.toLowerCase()===signal.value.toLowerCase());
      if(canonical)signal.value=canonical;
      const cableId=cable.value||null;
      const picked=needsCore&&available.find(a=>a.core===core.value);
      const retained=index>=0&&existing.cableId===cableId&&!existing.core;
      if(needsCore&&!picked&&!retained)return available.length?w.chooseCore:w.noCores;
      const mapped=picked?.signal;
      if(seed?.edge&&mapped&&mapped!==signal.value&&!(mapped==="L"&&/^L[123]$/.test(signal.value)))return w.coreConflict;
      const lineId=picked?picked.lineId||null:existing&&cableId===(existing.cableId||null)?existing.lineId??null:project.routingCables?.find(c=>c.id===cableId)?.roles?.[0]?.lineId||null;
      const wire={from:from.value||null,to:to.value||null,start:start.value.trim()||(!from.value?"":signal.value),end:end.value.trim()||(!to.value?"":signal.value),signal:signal.value,type:type.value,section:section.value,label:label.value,route:route.value,cableId,lineId,auto:false};
      if((!wire.from||!wire.to)&&edge.value)wire.edge=edge.value;
      if(existing?.clampId)wire.clampId=existing.clampId;
      if(existing?.bends&&wire.route===(existing.route||""))wire.bends=existing.bends;
      if(existing?.sectionNote&&existing.from===wire.from&&existing.to===wire.to&&existing.signal===wire.signal&&existing.section===wire.section&&existing.type===wire.type)wire.sectionNote=existing.sectionNote;
      if(fromPin.value)wire.fromPin=fromPin.value;
      if(toPin.value)wire.toPin=toPin.value;
      if(picked){
        wire.core=picked.core;
        if(seed?.edge&&lineId){
          const c=project.routingCables.find(c=>c.id===cableId);
          const title=project.routingLines?.find(l=>l.id===lineId)?.label;
          const peer=wires.find(o=>o.cableId===cableId&&(!o.from||!o.to));
          const field=wire.from?"end":"start";
          if(title&&!wire.label)wire.label=title;
          if(c.roles.length>1&&title&&(wire[field]===peer?.[field]||wire[field]===c.label))wire[field]=c.label+" · "+title;
        }
      }
      else if(existing?.core&&(existing.cableId||null)===cableId)wire.core=existing.core;
      if(existing?.comb&&cabinetCombs(draft).runs.some(r=>r.wires.includes(existing))){
        if(wire.to!==existing.to||wire.signal!==existing.signal||!wire.from||cableId)return w.combConflict;
        wire.comb=existing.comb;
        wire.combSet=existing.combSet;
        const copy=structuredClone(draft);
        copy.board.design.wires[index]=wire;
        if(!cabinetCombs(copy).runs.some(r=>r.wires.includes(wire)&&!r.items.some(i=>i.unitId===wire.from)))return w.combConflict;
      }
      const feed=index<0?cabinetCombFeed(draft,wire):-1;
      if(feed===-2)return w.combConflict;
      const issue=cabinetWireIssue(draft,wire,index);
      if(issue)return w[issue];
      if(cableId&&(!wire.from||!wire.to))for(const other of wires)if(other.cableId===cableId){
        if(wire.edge)other.edge=wire.edge;
        else delete other.edge;
      }
      const at=index>=0?index:feed>=0?feed:wires.length;
      wires[at]=wire;
      return commit(draft,at);
    };
  });
}

export function cabNumberDialog(source,ids,commit){
  const w=cabForms;
  cabForm(w.number,(form,submit)=>{
    const start=cabNumber(form,w.numberStart,"first",1,0,9999);
    const list=uiEl("div",{class:"cab-number-list"});
    form.append(uiEl("p",{text:w.numberHint}),list);
    let plan;
    function preview(){
      plan=cabinetRenumber(source,ids,Number(start.value));
      list.replaceChildren(...plan.moves.map(m=>uiEl("div",{text:m.from+"  →  "+m.to})));
      if(!plan.moves.length)list.textContent=w.noChange;
      submit.disabled=!plan.moves.length;
    }
    start.addEventListener("input",preview);
    preview();
    return ()=>commit(plan.next);
  },w.accept);
}

export function cabBulkDialog(source,ids,indices,commit,groupOnly=false){
  const w=cabForms;
  const wire=indices.length>0;
  cabForm(groupOnly?w.groupEdit:wire?w.wireGroup:w.common,form=>{
    const choose=(label,key,options)=>cabField(form,label,key,"",[["",w.unchanged],...options]);
    const field=(label,key,options={})=>cabField(form,label,key,"",{placeholder:w.unchanged,...options});
    const fields={};
    if(wire){
      fields.type=field(w.type,"type",{list:"cab-bulk-types"});
      form.append(uiEl("datalist",{attrs:{id:"cab-bulk-types"}},w.wireTypes.map(value=>uiEl("option",{value}))));
      fields.section=field(w.section,"section",{type:"number",min:"0.001",step:"any"});
      fields.route=choose(w.routing,"route",Object.entries(w.routes));
      form.append(uiEl("p",{text:w.wireGroupHint}));
    }else{
      const names=[...new Set(source.items.map(i=>i.device.group).filter(Boolean))];
      fields.group=field(w.group,"group",{list:"cab-bulk-groups"});
      form.append(uiEl("datalist",{attrs:{id:"cab-bulk-groups"}},names.map(value=>uiEl("option",{value}))));
      if(groupOnly){
        let n=1;
        while(names.includes(w.group+" "+n))n++;
        fields.group.value=w.group+" "+n;
        fields.group.required=true;
      }else{
        fields.rating=field(w.rating,"rating");
        fields.phase=choose(w.phase,"phase",["L1","L2","L3"].slice(0,source.board.design.phases).map(v=>[v,v]));
        fields.bus=field(w.bus,"bus");
        fields.pin=choose(w.pin,"pin",[["yes","✓"],["no","—"]]);
      }
    }
    return ()=>{
      const changes=Object.fromEntries(Object.entries(fields).filter(([,el])=>el.value.trim()).map(([k,el])=>[k,k==="pin"?el.value==="yes":el.value.trim()]));
      if(!Object.keys(changes).length)return w.noChange;
      const next=structuredClone(source);
      if(wire){
        for(const i of indices){
          const c=next.board.design.wires[i];
          if(changes.route)delete c.bends;
          Object.assign(c,changes,{auto:false});
        }
      }else{
        for(const i of next.items)if(ids.includes(i.unitId))Object.assign(i.device,changes);
        if(changes.phase&&next.board.design.wires.some((c,k)=>(ids.includes(c.from)||ids.includes(c.to))&&cabinetWireIssue(next,c,k)))return w.incompatible;
        if(cabinetCombs(next).invalid.length>cabinetCombs(source).invalid.length)return w.combConflict;
      }
      return commit(next);
    };
  });
}

export function cabReviewDialog(title,next,marked,project,lines,commit,error){
  cabForm(title,(form,submit)=>{
    const result=uiEl("div",{class:"cab-preview"});
    form.append(result);
    for(const text of lines)result.append(uiEl("p",{text}));
    if(next)result.append(cabinetDrawing(next,{devices:true,wires:true,marked},project).svg);
    if(error){
      result.append(uiEl("p",{class:"cab-error",text:cabForms[error]}));
      submit.disabled=true;
    }
    return ()=>error?cabForms[error]:commit();
  },cabForms.accept);
}
