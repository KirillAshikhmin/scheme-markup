import {PANEL_IDS,registerPanel} from "../app.js";
import {canvasCommit,canvasEditAllowed} from "../canvas.js";
import {applyCabinetDesign} from "../model.js";
import {strings} from "../strings.js";
import {cabinetCatalog,cabinetProduct} from "../cabinetCatalog.js";
import {cabinetRead,cabinetSummary,cabinetAdd,cabinetMove,cabinetWireIssue} from "../cabinet.js";
import {cabinetCableData} from "../cabinetWires.js";
import {cabinetDrawing,cabinetColor} from "./cabinetDrawing.js";
import {uiEl,uiConfirm,uiDialogDepth} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiIssues} from "./equipmentForm.js";
import {openEquipmentBoardsWindow,openEquipmentMounting} from "./equipmentBoards.js";
import {cabButton,cabField,cabNumber,cabCheck,cabSettings,cabAutoDialog,cabWireDialog} from "./cabinetForms.js";

import {cabCombDialog} from "./cabinetForms.js";
import {cabinetPairs,cabinetConnections,cabinetPinRows,cabinetPinTemplate} from "../cabinetPorts.js";
import {cabinetCombs} from "../cabinetCombs.js";

const cabUi=strings.cabinet;
function cabBox(name,...children){return uiEl("div",{class:"cab-"+name},children);}
function cabParagraph(text,cls=""){return uiEl("p",{class:cls,text});}
function cabHeading(text){return uiEl("h4",{text});}
function cabSelect(name,title,choices,value,change){
  const node=equipmentUiSelect(choices,value,name);
  node.title=title;
  node.setAttribute("aria-label",title);
  node.addEventListener("change",()=>change(node.value));
  return node;
}
function cabFact(host,label,value){
  if(value!==undefined&&value!==null&&value!=="")host.append(cabBox("fact",uiEl("span",{text:label}),uiEl("strong",{text:value})));
}
function mountCabinets(host,api){
  const w=cabUi;
  const root=cabBox("root"),head=cabBox("head"),left=cabBox("side"),stage=cabBox("stage"),right=cabBox("inspect");
  const tools=cabBox("tools"),scroll=cabBox("scroll"),foot=cabBox("foot");
  const notice=uiEl("div",{class:"cab-notice",attrs:{role:"status"}});
  stage.append(tools,scroll,foot,notice);
  root.append(head,left,stage,right);
  host.append(root);
  let project,draft,editable,boardId,kind="power",tab="list",scene,drag,lastKey;
  let family="",make="",query="",group="",zoom=0,mode="width";
  const view={unit:null,wire:-1,devices:true,wires:true,pairs:true,filter:""};
  const tabNames=()=>editable?[["list",w.list],["catalog",w.catalog],["wires",w.wires]]:[["list",w.list],["wires",w.wires]];
  const design=()=>draft?.board.design;
  const wires=()=>design()?.wires||[];
  const byId=id=>draft.items.find(i=>i.unitId===id);
  const titleOf=id=>byId(id)?.device.tag||(id?w.missing:w.external);
  const tell=message=>{notice.textContent=message||"";};
  function clear(){
    view.unit=null;
    view.wire=-1;
    root.dataset.pane="";
    tell("");
  }
  function changeBoard(id,nextKind){
    boardId=id;
    kind=nextKind;
    query=group=view.filter="";
    zoom=0;
    clear();
    render();
  }
  function save(next,index=-1,unit=null,expected=project){
    if(!editable||api.getState().project!==expected||!canvasEditAllowed(api.getState()))return w.missing;
    const r=applyCabinetDesign(project,next);
    if(!r.changed)return equipmentUiIssues(r.problems)||w[r.code]||w.error;
    clear();
    if(boardId!==r.boardId){tab="list";query=group=family=make=view.filter="";zoom=0;}
    if(index>=0){view.wires=true;view.filter="";}
    boardId=r.boardId;
    kind=next.board.design.kind;
    view.unit=r.ids.get(unit)||unit;
    view.wire=index;
    canvasCommit(project,r.project,w.undo);
    return true;
  }
  function commitNow(next,index,unit,expected){
    const status=save(next,index,unit,expected);
    if(status!==true)tell(status);
  }
  function settings(source){
    const initial=project;
    cabSettings(source,kind,next=>save(next,-1,null,initial));
  }
  function combDialog(){
    const initial=project;
    cabCombDialog(draft,next=>save(next,-1,null,initial));
  }
  function wireDialog(index=-1){
    const initial=project;
    cabWireDialog(project,draft,view.unit,index,(next,i)=>save(next,i,null,initial));
  }
  function select(unit,index=-1,reveal=false){
    clear();
    view.unit=unit;
    view.wire=index;
    if(index>=0){
      view.wires=true;
      view.filter="";
    }
    root.dataset.pane=unit||index>=0?"inspect":"";
    renderTools();
    draw();
    inspector();
    right.scrollTop=0;
    for(const node of left.querySelectorAll("[data-ref]"))node.classList.toggle("is-on",node.dataset.ref===(unit?"u"+unit:"w"+index));
    if(reveal&&scene){
      const target=scene.svg.querySelector(unit?'[data-unit="'+unit+'"]':'[data-wire="'+index+'"]');
      target?.scrollIntoView({block:"nearest",inline:"nearest"});
    }
  }
  function showTab(value){
    if(tab!==value)query="";
    tab=value;
    renderLeft();
    root.dataset.pane="side";
  }
  function render(){
    const state=api.getState();
    if(state.screen!=="boards"||!state.project){
      if(project!==state.project){project=null;draft=null;scene=null;scroll.replaceChildren();right.replaceChildren();left.replaceChildren();head.replaceChildren();}
      return;
    }
    project=state.project;
    editable=canvasEditAllowed(state);
    if(project.id!==lastKey){
      lastKey=project.id;
      boardId=null;query=group=make=family=view.filter="";kind="power";tab="list";zoom=0;
      clear();
    }
    const boards=project.equipmentBoards||[];
    let current=boards.find(b=>b.id===boardId);
    if(!current&&boardId!==""&&boards.length)current=boards.find(b=>b.design?.kind===kind)||boards[0];
    boardId=current?.id||"";
    kind=current?.design?.kind||kind;
    draft=current?cabinetRead(project,boardId):null;
    const canEdit=editable&&design();
    if(!draft||view.unit&&!byId(view.unit)||view.wire>=wires().length)clear();
    if(view.filter&&!wires().some(wire=>wire.signal===view.filter))view.filter="";
    if(!canEdit&&tab==="catalog")tab="list";
    if(!draft?.items.length&&tab==="list"&&canEdit)tab="catalog";
    const kinds=cabBox("tabs");
    for(const k of ["power","low"]){
      const found=boards.filter(b=>b.design?.kind===k);
      kinds.append(cabButton(w[k],()=>changeBoard(found[0]?.id||"",k),kind===k&&(!draft||design())?"is-on":""));
    }
    head.replaceChildren(kinds);
    if(boards.length){
      const options=boards.map(b=>[b.id,b.label]);
      if(!draft)options.unshift(["",w.noBoard]);
      head.append(cabSelect("board",w.body,options,boardId,id=>changeBoard(id,kind)));
    }
    if(editable)head.append(cabButton(w.newBoard,()=>settings(null)));
    if(draft){
      if(editable)head.append(cabButton(w.settings,()=>settings(draft)));
      if(canEdit){
        head.append(cabButton(w.automate,()=>{
          const initial=project;
          cabAutoDialog(initial,draft,next=>save(next,-1,null,initial));
        },"ui-btn--primary"),cabButton(w.connect,()=>wireDialog()));
        if(kind==="power")head.append(cabButton(w.combs,combDialog));
      }
      const small=cabBox("compact");
      for(const [id,title] of tabNames())if(id!=="catalog"||canEdit)small.append(cabButton(title,()=>showTab(id)));
      small.append(cabButton(w.inspect,()=>{root.dataset.pane="inspect";}));
      head.append(small);
    }
    left.replaceChildren();
    right.replaceChildren();
    tools.replaceChildren();
    foot.replaceChildren();
    root.classList.toggle("cab-empty",!draft);
    if(!draft){
      scroll.replaceChildren(cabBox("start",cabHeading(w[kind]),cabParagraph(editable?w.createHint:w.noBoard),editable?cabButton(w.create,()=>settings(null),"ui-btn--primary"):null));
      return;
    }
    renderLeft();
    renderTools();
    draw();
    inspector();
  }
  function renderTools(){
    const summary=cabinetSummary(draft);
    tools.replaceChildren();
    for(const key of ["devices","wires"]){
      cabCheck(tools,w[key],view[key],value=>{
        view[key]=value;
        if(!view.wires&&!view.devices)view[key==="wires"?"devices":"wires"]=true;
        if(!view.wires)view.wire=-1;
        renderTools();draw();inspector();
      });
    }
    if(wires().some(wire=>wire.signal==="A"))cabCheck(tools,w.pairs,view.pairs,value=>{
      view.pairs=value;view.wires=true;view.filter="";renderTools();draw();inspector();
    });
    if(wires().length)tools.append(cabSelect("filter",w.signal,[["",w.viewAll],...[...new Set(wires().map(r=>r.signal))].sort().map(v=>[v,v])],view.filter,v=>{
      view.filter=v;view.wires=true;select(null);
    }));
    const scale=delta=>{
      if(!scene)return;
      zoom=Math.min(3,Math.max(.15,(scene.svg.clientWidth/scene.width)*(delta>0?1.24:1/1.24)));
      resize();
    };
    tools.append(cabBox("zoom",cabButton("−",()=>scale(-1),"",w.smaller),cabButton("+",()=>scale(1),"",w.larger),
      cabButton(w.fit,()=>{zoom=0;mode="fit";resize();}),cabButton("↔",()=>{zoom=0;mode="width";resize();},"",w.fitWidth)));
    const legend=cabBox("legend");
    for(const signal of ["L1","L2","L3","N","PE","A","B","DC","LAN","DA1","IN"]){
      if(!wires().some(wire=>wire.signal===signal))continue;
      const marker=cabButton(signal,()=>{view.filter=view.filter===signal?"":signal;view.wires=true;select(null);},view.filter===signal?"is-on":"");
      marker.style.setProperty("--wire",cabinetColor(signal));
      legend.append(marker);
    }
    foot.replaceChildren(legend,uiEl("span",{text:(summary.spacing?w.available:w.free)+" "+(summary.unknown?w.uncertain:summary.available+" / "+summary.capacity+" "+w.module),class:summary.short?"cab-error":""}),uiEl("span",{text:w.draft,class:"cab-warn"}));
  }
  function resize(){
    if(!scene||!scroll.clientWidth)return;
    const ratio=zoom||Math.min((scroll.clientWidth-26)/scene.width,mode==="fit"?(scroll.clientHeight-28)/scene.height:1.55);
    scene.svg.style.width=Math.max(50,scene.width*ratio)+"px";
  }
  function draw(){
    const x=scroll.scrollLeft,y=scroll.scrollTop;
    scene=cabinetDrawing(draft,view);
    scroll.replaceChildren(scene.svg);
    resize();
    scroll.scrollTo(x,y);
  }
  function renderLeft(){
    const initialScroll=left.querySelector(".cab-rows")?.scrollTop||0;
    const top=cabBox("tabs");
    for(const [id,title] of tabNames())if(id!=="catalog"||design())top.append(cabButton(title,()=>showTab(id),tab===id?"is-on":""));
    const search=equipmentUiInput(query,"search",{placeholder:w.search,type:"search","aria-label":w.search});
    const filters=cabBox("filters",search),list=cabBox("rows");
    left.replaceChildren(top,filters,list);
    top.append(cabButton("×",()=>{root.dataset.pane="";},"cab-hide",w.close));
    if(tab==="catalog"){
      const makers=[...new Set(cabinetCatalog.map(i=>i.make))].sort();
      filters.append(cabSelect("family",w.family,[["",w.all],["existing",w.existing],...Object.entries(w.families)],family,v=>{family=v;populate();}),
        cabSelect("maker",w.maker,[["",w.allMakers],...makers.map(m=>[m,m])],make,v=>{make=v;populate();}));
      filters.append(cabButton("+ "+w.custom,()=>appendItem("blank")));
    }else if(tab==="list"){
      const groups=[...new Set(draft.items.map(i=>i.device.group).filter(Boolean))];
      if(!groups.includes(group))group="";
      if(groups.length)filters.append(cabSelect("group",w.group,[["",w.groups],...groups.map(g=>[g,g])],group,v=>{group=v;populate();}));
    }
    function populate(){
      const old=list.scrollTop;
      list.replaceChildren();
      const normalize=s=>s.toLowerCase().replace(/в[эе]лрок/g,"welrok").replace(/[‐‑–—]/g,"-");
      const matches=(...terms)=>normalize(terms.join(" ")).includes(normalize(query.trim()));
      if(tab==="catalog"){
        const fav=kind==="power"?["protection","switching","meters","terminal"]:["hub","relay","io","light","network","supply","sensor"];
        const families=[...new Set([...fav,...Object.keys(w.families)])];
        for(const f of families){
          if(family&&family!==f)continue;
          const products=cabinetCatalog.filter(p=>p.family===f&&(!make||p.make===make)&&matches(p.make,p.label,p.ports,w.families[p.family],p.code));
          if(!products.length)continue;
          list.append(cabHeading(w.families[f]));
          for(const p of products){
            const row=cabButton("",()=>appendItem(p.code),"cab-row",p.label+" · "+p.ports+" · "+w.placeHint);
            row.append(cabBox("name",uiEl("strong",{text:p.label}),uiEl("small",{text:(p.make===w.brand?"":p.make+" · ")+p.ports})),uiEl("b",{text:p.external?w.externalWidth:"+ "+p.width+w.module}));
            list.append(row);
          }
        }
        if(!family||family==="existing"){
          const used=new Set((project.equipmentBoardAllocations||[]).map(i=>i.unitId));
          const available=(project.equipmentUnits||[]).filter(u=>u.kind==="device"&&!used.has(u.id)&&matches(u.label));
          if(available.length)list.append(cabHeading(w.existing));
          for(const u of available)list.append(cabButton("+ "+u.label,()=>appendItem("blank",{title:u.label,unitId:u.id,width:u.mounting?.widthModules||2}),"cab-row"));
        }
      }else if(tab==="list"){
        for(const rail of [...draft.rails,null]){
          const rows=draft.items.filter(i=>(rail?i.railId===rail.id:!draft.rails.some(r=>r.id===i.railId))&&(!group||group===i.device.group)&&matches(i.title,...Object.values(i.device)));
          if(!rows.length)continue;
          list.append(cabHeading(rail?.label||w.unmounted));
          for(const item of rows.sort((a,b)=>(a.startModule??a.positionMm)-(b.startModule??b.positionMm))){
            const row=cabButton("",()=>select(item.unitId,-1,true),"cab-row"+(view.unit===item.unitId?" is-on":""),item.title);
            row.dataset.ref="u"+item.unitId;
            const label=project.routingLines?.find(l=>l.id===item.device.lineId)?.label||item.title;
            row.append(uiEl("b",{text:item.device.tag}),uiEl("span",{text:label.replace(item.device.tag+" · ","")}));
            list.append(row);
          }
        }
      }else{
        wires().forEach((wire,i)=>{
          if(matches(wire.comb&&w.comb,wire.comb,wire.label,wire.signal,wire.type,query&&cabinetCableData(project,wire).type,wire.start,wire.end,titleOf(wire.from),titleOf(wire.to),wire.cableId))list.append(wireButton(wire,i));
        });
      }
      if(!list.childElementCount)list.append(cabParagraph(!draft.items.length?w.empty:w.nothing));
      list.scrollTop=old;
    }
    search.addEventListener("input",()=>{query=search.value;populate();list.scrollTop=0;});
    populate();
    list.scrollTop=initialScroll;
  }
  function appendItem(code,options){
    const next=structuredClone(draft),item=cabinetAdd(next,code,options);
    if(!item){tell(w.noRoom);return;}
    commitNow(next,-1,item.unitId);
    if(view.unit)select(view.unit,-1,true);
  }
  function wireButton(wire,i){
    const start=wire.from?titleOf(wire.from):wire.start,end=wire.to?titleOf(wire.to):wire.end;
    const row=cabButton("",()=>select(null,i,true),"cab-row"+(i===view.wire?" is-on":""),wire.label||wire.signal);
    row.dataset.ref="w"+i;
    const mark=uiEl("b",{text:wire.signal});
    mark.style.borderLeft="5px solid "+cabinetColor(wire.signal);
    row.append(mark,uiEl("span",{text:(wire.comb?wire.comb+" · ":"")+start+" → "+end}));
    return row;
  }
  function inspector(){
    right.replaceChildren();
    const item=byId(view.unit),wire=wires()[view.wire];
    const heading=cabBox("title",cabHeading(item?item.device.tag:wire?w.wire+" · "+wire.signal:w.body),
      cabButton("×",()=>select(null),item||wire?"":"cab-hide",w.close));
    right.append(heading);
    if(item)deviceCard(item);
    else if(wire)wireCard(wire);
    else overview();
  }
  function overview(){
    const d=design(),summary=cabinetSummary(draft);
    right.append(cabHeading(draft.board.label));
    if(!d)right.append(cabParagraph(w.old,"cab-warn"));
    else{
      cabFact(right,w.phases,d.phases);
      if(d.inlet)right.append(cabParagraph(d.inlet));
    }
    cabFact(right,w.equipmentCount,draft.items.length);
    cabFact(right,w.related,wires().length);
    const combs=cabinetCombs(draft);
    const runs=combs.runs.filter(r=>r.kind);
    if(runs.length)cabFact(right,w.combs,runs.length);
    if(combs.invalid.length)right.append(cabParagraph(w.combLost,"cab-warn"));
    if(summary.spacing){
      cabFact(right,w.unoccupied,summary.free+" "+w.module);
      cabFact(right,w.cooling,summary.spacing);
    }
    cabFact(right,summary.spacing?w.available:w.free,summary.unknown?w.uncertain:summary.available+" "+w.module+" · "+summary.percent+"%");
    const meter=uiEl("meter",{attrs:{value:summary.used,max:summary.capacity||1,min:0}});
    right.append(meter);
    if(summary.short)right.append(cabParagraph(w.notEnough,"cab-warn"));
    for(const rule of summary.rules){
      const rail=draft.rails.find(r=>r.id===rule.railId);
      cabFact(right,strings.equipmentBoards.reserve+(rail?" · "+rail.label:""),rule.required==null?w.uncertain:rule.required+" "+(rule.unit==="mm"?w.mm:w.module));
    }
    if(summary.spacing)right.append(cabParagraph(w.coolingHint));
    if(runs.length)right.append(cabParagraph(w.combCheck));
    if(d?.note)right.append(cabParagraph(d.note,"cab-note"));
    if(draft.items.length){
      const linked=new Set(wires().flatMap(wire=>[wire.from,wire.to]));
      const unlinked=draft.items.filter(i=>!linked.has(i.unitId));
      if(unlinked.length){
        right.append(cabHeading(w.incomplete+" · "+unlinked.length));
        for(const i of unlinked)right.append(cabButton(i.device.tag,()=>select(i.unitId,-1,true)));
      }
      const {assignments,uses}=cabinetConnections(draft);
      const missed=wires().filter(w=>w.signal!=="PATH"&&Object.values(assignments.get(w)).includes(null));
      if(missed.length){
        right.append(cabHeading(w.pinMissing+" · "+missed.length));
        for(const wire of missed)right.append(wireButton(wire,wires().indexOf(wire)));
      }
      if([...uses.values()].some(n=>n>1))right.append(cabParagraph(w.pinShared,"cab-warn"));
      const issues=wires().map((wire,i)=>({wire,i})).filter(({wire,i})=>cabinetWireIssue(draft,wire,i)||wire.cableId&&!project.routingCables?.some(c=>c.id===wire.cableId)||wire.lineId&&!project.routingLines?.some(l=>l.id===wire.lineId));
      if(issues.length){
        right.append(cabHeading(w.mismatch));
        for(const {wire,i} of issues)right.append(wireButton(wire,i));
      }
    }
    right.append(cabParagraph(w.wireWarning),cabParagraph(editable?w.pickHint:w.view),cabButton(w.spec,()=>openEquipmentBoardsWindow(api)),cabParagraph(w.safety,"cab-warn"),cabParagraph(w.reference));
  }
  function deviceCard(item){
    const unit=project.equipmentUnits.find(u=>u.id===item.unitId);
    const device=item.device,p=cabinetProduct(device.code),initial=project;
    right.append(cabHeading(item.title));
    cabFact(right,w.code,p.label);
    cabFact(right,w.maker,p.make);
    if(p.url)right.append(uiEl("a",{text:w.manufacturer,attrs:{href:p.url,target:"_blank",rel:"noreferrer"}}));
    cabFact(right,w.address,p.ports);
    if(p.external)right.append(cabParagraph(w.offRail,"cab-warn"));
    const rail=draft.rails.find(r=>r.id===item.railId);
    const rows=cabinetPinRows(item,rail?.busMount);
    if(!cabinetPinTemplate(device.code)&&!device.pins)right.append(cabParagraph(w.pinGeneric));
    const isMm=item.spanMm!=null;
    const pos=isMm?item.positionMm:item.startModule+1;
    const span=isMm?item.spanMm:item.spanModules;
    const line=project.routingLines?.find(l=>l.id===device.lineId);
    if(line)right.append(cabParagraph(line.label));
    if(design()&&editable){
      const form=uiEl("form",{class:"cab-form"});
      const details=uiEl("details",{},[uiEl("summary",{text:w.terminals})]);
      const pinFields=rows.map((row,i)=>cabField(details,i?w.bottomRow:w.topRow,"pins"+i,row));
      details.append(cabParagraph(w.pinsHint));
      form.append(details);
      const name=cabField(form,w.label,"deviceName",item.title,{required:""});
      const tag=cabField(form,w.tag,"tag",device.tag,{required:""});
      const groupInput=cabField(form,w.group,"group",device.group,{list:"cab-existing-groups"});
      form.append(uiEl("datalist",{attrs:{id:"cab-existing-groups"}},[...new Set(draft.items.map(i=>i.device.group).filter(Boolean))].map(value=>uiEl("option",{value}))));
      const rating=cabField(form,w.rating,"rating",device.rating);
      const phase=cabField(form,w.phase,"phase",device.phase||"",[["",w.none],...["L1","L2","L3"].slice(0,design().phases).map(s=>[s,s]),...(design().phases===3?[["3L","L1 + L2 + L3"]]:[])]);
      const row=cabField(form,w.rail,"rail",item.railId,draft.rails.filter(r=>Boolean(r.capacityModules)!==isMm).map(r=>[r.id,r.label]));
      const position=cabNumber(form,isMm?w.mm:w.slot,"slot",pos,isMm?0:1,9999);
      const size=cabNumber(form,isMm?w.mm:w.modules,"size",span,1,9999);
      const bus=p.rtu||device.bus?cabField(form,w.bus,"bus",device.bus):null;
      const bind=cabField(form,w.line,"line",device.lineId||"",[["",w.none],...(project.routingLines||[]).map(l=>[l.id,l.label])]);
      const extra=cabField(form,w.extraLines,"extraLines",(device.extraLineIds||[]).join(", "),{placeholder:"12, 14"});
      extra.closest("label").hidden=device.code!=="terminal";
      const code=cabField(form,w.code,"model",device.code,cabinetCatalog.map(prod=>[prod.code,prod.label]));
      code.addEventListener("change",()=>{extra.closest("label").hidden=code.value!=="terminal";});
      const note=cabField(form,w.note,"note",device.note);
      const reading=p.make==="Welrok"?cabField(form,w.reading,"display",device.display):null;
      const off=["main","breaker","rcbo","rcd","master"].includes(p.style)?cabCheck(form,w.off,Boolean(device.off)):null;
      const fixed=cabCheck(form,w.pin,device.pin||false);
      const together=cabCheck(form,w.moveGroup,false);
      const actions=cabBox("actions",cabButton(w.save,()=>form.requestSubmit(),"ui-btn--primary"),cabButton(w.connect,()=>wireDialog()));
      form.append(actions);
      form.addEventListener("submit",event=>{
        event.preventDefault();
        if(!tag.value.trim()||draft.items.some(i=>i!==item&&i.device.tag===tag.value.trim())){tell(w.invalid);return;}
        const next=structuredClone(draft),target=next.items.find(i=>i.unitId===item.unitId);
        target.title=name.value.trim();
        if(!target.title){tell(w.invalid);return;}
        Object.assign(target.device,{tag:tag.value.trim(),phase:phase.value,group:groupInput.value,rating:rating.value,code:code.value,bus:bus?.value||"",pin:fixed.checked,off:!!off?.checked,lineId:bind.value||null,note:note.value});
        if(reading)target.device.display=reading.value;
        const pins=pinFields.map(p=>p.value.trim());
        if(pins.some(line=>line.split(/\s+/).length>64))return tell(w.invalid);
        if(!pins.some(Boolean)||device.code!==code.value)delete target.device.pins;
        else if(pins.some((v,i)=>v!==rows[i]))target.device.pins=pins;
        const ids=extra.value.split(/[,\s]+/).filter(Boolean);
        if(code.value==="terminal"&&ids.some(id=>!project.routingLines?.some(l=>l.id===id))){tell(w.missing);return;}
        target.device.extraLineIds=code.value==="terminal"?[...new Set(ids)]:[];
        if(isMm)target.spanMm=Number(size.value);
        else target.spanModules=Number(size.value);
        const dest=next.rails.find(r=>r.id===row.value);
        if(!cabinetMove(next,target,dest,isMm?Number(position.value)/(dest?.modulePitchMm||18):Number(position.value)-1,together.checked)){
          tell(w.conflict);return;
        }
        const changed=["phase","bus","lineId","code"].some(key=>(target.device[key]||"")!==(device[key]||""));
        const saved=save(next,-1,item.unitId,initial);
        if(saved!==true)tell(saved);
        else if(changed&&wires().length)tell(w.updateLinks);
      });
      right.append(form);
      right.append(cabButton(w.spec,()=>openEquipmentMounting(api,item.unitId)),cabButton(w.remove,async()=>{
        if(!await uiConfirm({title:w.remove,message:w.removeHint,confirmLabel:w.remove,cancelLabel:w.cancel}))return;
        if(initial!==project)return;
        const next=structuredClone(draft);
        next.items=next.items.filter(i=>i.unitId!==item.unitId);
        next.board.design.wires=next.board.design.wires.filter(r=>r.from!==item.unitId&&r.to!==item.unitId);
        commitNow(next);
      },"ui-btn--danger"));
    }else{
      cabFact(right,w.topRow,rows[0]);
      cabFact(right,w.bottomRow,rows[1]);
      cabFact(right,w.rail,rail?.label);
      cabFact(right,w.slot,pos);
      cabFact(right,isMm?w.mm:w.modules,span);
      cabFact(right,w.rating,device.rating);
      cabFact(right,w.phase,device.phase);
      cabFact(right,w.group,device.group);
      cabFact(right,w.bus,device.bus);
      if(device.note)right.append(cabParagraph(device.note));
    }
    const functions=(project.equipmentFunctions||[]).filter(f=>f.unitId===item.unitId);
    if(functions.length)cabFact(right,w.channels,functions.map(f=>f.channelKey||f.label).join(" · "));
    const attached=wires().map((wire,i)=>({wire,i})).filter(({wire})=>[wire.from,wire.to].includes(item.unitId));
    right.append(cabHeading(w.related+" · "+attached.length));
    for(const {wire,i} of attached)right.append(wireButton(wire,i));
    if(unit?.evidence?.source)right.append(cabParagraph(unit.evidence.source));
    const data=unit?.electrical?.inputSnapshot?.data;
    cabFact(right,strings.documentation.v,data?.voltageV);
    cabFact(right,strings.documentation.w,data?.powerW);
    cabFact(right,strings.equipmentBoards.lossW,unit?.thermal?.lossW);
  }
  function wireCard(wire){
    const index=view.wire,info=cabinetCableData(project,wire);
    const {cable,line,type,section,cores,nodes}=info;
    if(wire.comb){
      const run=cabinetCombs(draft).runs.find(r=>r.wires.includes(wire));
      if(run){
        right.append(cabHeading(w.comb+" "+wire.comb+" · "+run.pattern));
        cabFact(right,w.combTerm,run.wires.length+" × "+(run.rail.modulePitchMm||18)+" "+w.mm);
        right.append(cabParagraph(run.items.map(i=>i.device.tag).join(" · ")),cabParagraph(w.combCheck));
        for(const other of run.wires)if(wire!==other)right.append(wireButton(other,wires().indexOf(other)));
      }else right.append(cabParagraph(w.combLost,"cab-warn"));
      if(editable)right.append(cabButton(w.combs,combDialog));
    }
    if(cable||line||wire.label)right.append(cabHeading(cable?.label||line?.label||wire.label));
    if(line&&line.label!==wire.label)right.append(cabParagraph(line.label));
    const resolved=cabinetConnections(draft),{assignments,uses}=resolved;
    const bundle=cabinetPairs(draft,resolved).get(wire);
    if(bundle){
      right.append(cabHeading("Modbus RTU · RS-485"));
      cabFact(right,w.sheath,bundle.length===4?"A/B + "+bundle[2].signal+"/GND":"A/B");
      for(const other of bundle)if(wire!==other)right.append(wireButton(other,wires().indexOf(other)));
      right.append(cabParagraph(w.busCaution));
    }
    for(const [id,pin,label,key] of [[wire.from,wire.start,w.source,"from"],[wire.to,wire.end,w.target,"to"]]){
      const item=byId(id);
      right.append(cabHeading(label));
      if(item)right.append(cabButton(item.device.tag+" · "+item.title,()=>select(id,-1,true),"cab-row"));
      right.append(cabParagraph(pin||w.uncertain));
      if(item&&wire.signal!=="PATH"){
        const port=assignments.get(wire)[key];
        cabFact(right,w.pinChoice,port?.key||w.uncertain);
        if(uses.get(port)>1)right.append(cabParagraph(w.pinShared,"cab-warn"));
      }
    }
    cabFact(right,w.type,type||w.uncertain);
    cabFact(right,w.section,section||w.uncertain);
    cabFact(right,w.signal,wire.signal);
    cabFact(right,w.routing,w.routes[wire.route||design().route]);
    cabFact(right,w.status,cable?.status==="reserve"?w.reservePath:wire.auto?w.auto:w.manual);
    if(editable)right.append(cabBox("actions",cabButton(w.change,()=>wireDialog(index),"ui-btn--primary"),cabButton(w.deleteWire,()=>{
      const next=structuredClone(draft);
      next.board.design.wires.splice(index,1);
      commitNow(next);
    },"ui-btn--danger")));
    if(cable){
      right.append(cabParagraph(w.wireChanged),cabHeading(w.fromProject),cabParagraph(nodes.map(n=>n?.label||w.missing).join(" → ")));
      cabFact(right,w.cableCores,cores.map(c=>[c.label,c.function,c.sectionMm2&&c.sectionMm2+" "+w.mm2].filter(Boolean).join(" ")).join(" · "));
      if(cable.review?.note)right.append(cabParagraph(cable.review.note));
      for(const [i,w2] of wires().entries())if(i!==index&&!bundle?.includes(w2)&&w2.cableId===wire.cableId)right.append(wireButton(w2,i));
    }
    if(line){
      const cables=project.routingCables?.filter(c=>c.roles.some(r=>r.lineId===line.id))||[];
      const ends=new Map(project.routingNodes?.map(n=>[n.id,n.label]));
      right.append(cabHeading(w.cableList+" · "+cables.length));
      for(const c of cables)right.append(cabParagraph([c.label,c.profileSnapshot?.label,ends.get(c.from.nodeId)+" → "+ends.get(c.to.nodeId)].filter(Boolean).join(" · "),"cab-note"));
    }
  }
  function point(event){
    const matrix=scene.svg.getScreenCTM();
    return new window.DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
  }
  scroll.addEventListener("pointerdown",event=>{
    if(event.button!==0||!draft)return;
    const unit=event.target.closest("[data-unit]")?.dataset.unit;
    if(!unit||!editable||!design()||!view.devices||event.pointerType==="touch")return;
    const p=point(event);
    const item=byId(unit);
    const offset=item.startModule!=null?scene.locate(p.x,p.y).x-item.startModule:0;
    drag={unit,offset,initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
  });
  scroll.addEventListener("pointermove",event=>{
    if(!drag||drag.id!==event.pointerId||!(event.buttons&1))return;
    if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    if(!drag.active){
      drag.active=true;
      scroll.setPointerCapture(event.pointerId);
      drag.ghost=uiEl("div",{class:"cab-ghost"});
      stage.append(drag.ghost);
    }
    const p=point(event),{rail,x}=scene.locate(p.x,p.y);
    const bounds=stage.getBoundingClientRect();
    drag.ghost.style.left=(event.clientX-bounds.left+10)+"px";
    drag.ghost.style.top=(event.clientY-bounds.top+10)+"px";
    drag.ghost.textContent=rail?rail.label+" · "+(x-drag.offset+1):w.conflict;
  });
  function drop(){drag?.ghost?.remove();drag=null;}
  scroll.addEventListener("pointercancel",drop);
  scroll.addEventListener("pointerup",event=>{
    const current=drag;
    drop();
    if(!current?.active||project!==current.initial)return;
    const next=structuredClone(draft),item=next.items.find(i=>i.unitId===current.unit);
    const p=point(event),{rail,x}=scene.locate(p.x,p.y);
    if(item&&cabinetMove(next,item,rail,x-current.offset,event.shiftKey))commitNow(next,-1,item.unitId);
    else tell(w.conflict);
  });
  function pick(event){
    if(!draft)return;
    const target=event.target.closest("[data-unit],[data-wire]");
    if(target?.dataset.unit)select(target.dataset.unit);
    else if(target?.dataset.wire)select(null,Number(target.dataset.wire));
    else if(event.target.closest("svg"))select(null);
  }
  scroll.addEventListener("click",pick);
  scroll.addEventListener("keydown",event=>{
    if(["Enter"," "].includes(event.key)){event.preventDefault();pick(event);}
  });
  host.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!uiDialogDepth()&&draft){drop();select(null);event.stopPropagation();}
  });
  api.subscribe((_state,changed)=>{
    if(["project","screen","layout","schemeId"].some(k=>k in changed)){drop();render();}
  });
  new ResizeObserver(resize).observe(scroll);
  render();
}
registerPanel(PANEL_IDS.screenBoards,mountCabinets);
