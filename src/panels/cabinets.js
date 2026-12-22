import {createPlanNav} from "../planNav.js";
import {PANEL_IDS,registerPanel} from "../app.js";
import {canvasCommit,canvasEditAllowed} from "../canvas.js";
import {applyCabinetDesign} from "../model.js";
import {strings} from "../strings.js";
import {cabinetCatalog,cabinetProduct} from "../cabinetCatalog.js";
import {cabinetRead,cabinetSummary,cabinetAdd,cabinetMove,cabinetDrop,cabinetCombDrop,cabinetPosition,cabinetWireIssue,cabinetRemoveWire} from "../cabinet.js";
import {routingPathOnly} from "../routing/model.js";
import {cabinetProjectLines,cabinetCableData,cabinetClamp,cabinetConnectSpd,cabinetSpdStatus} from "../cabinetWires.js";
import {cabinetLink} from "../cabinetLink.js";
import {cabinetDrawing,cabinetColor} from "./cabinetDrawing.js";
import {uiEl,uiConfirm,uiDialogDepth} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiIssues} from "./equipmentForm.js";
import {openEquipmentBoardsWindow,openEquipmentMounting} from "./equipmentBoards.js";
import {cabButton,cabField,cabNumber,cabCheck,cabSettings,cabAutoDialog,cabWireDialog} from "./cabinetForms.js";

import {cabOrderDialog} from "./cabinetOrder.js";
import {cabCombDialog,cabOptimizeDialog} from "./cabinetForms.js";
import {cabTwistedWire,cabinetPairs,cabinetConnections,cabinetPinRows,cabinetPinTemplate} from "../cabinetPorts.js";
import {cabinetCombs,cabinetCombPoles,cabinetCombTag,cabinetCombPlan,cabinetSetComb} from "../cabinetCombs.js";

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
  const view={unit:null,units:[],wire:-1,devices:true,wires:true,pairs:true,filter:""};
  const tabNames=()=>editable?[["list",w.list],["catalog",w.catalog],["wires",w.wires]]:[["list",w.list],["wires",w.wires]];
  const design=()=>draft?.board.design;
  const wires=()=>design()?.wires||[];
  const byId=id=>draft.items.find(i=>i.unitId===id);
  const filterOf=signal=>signal==="A"||signal==="B"?"RS-485":signal;
  const titleOf=id=>byId(id)?.device.tag||(id?w.missing:w.external);
  const tell=message=>{notice.textContent=message||"";};
  // A wire has no persistent id. An index is only valid in the list it came from.
  let wireList;
  function selectWire(source,index,bar=false){
    view.wire=index;
    view.bar=bar;
    wireList=index>=0?source.equipmentBoards.find(b=>b.id===boardId)?.design?.wires:null;
    if(index>=0){view.wires=true;view.filter="";}
  }
  function clear(){
    view.drawing=false;
    view.unit=null;
    view.units=[];
    selectWire(project,-1);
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
  function save(next,index=-1,unit=null,expected=project,units=[],bar=false){
    if(!editable||api.getState().project!==expected||!canvasEditAllowed(api.getState()))return w.missing;
    const r=applyCabinetDesign(project,next);
    if(!r.changed)return equipmentUiIssues(r.problems)||w[r.code]||w.error;
    clear();
    if(boardId!==r.boardId){tab="list";query=group=family=make=view.filter="";zoom=0;}
    boardId=r.boardId;
    kind=next.board.design.kind;
    view.unit=r.ids.get(unit)||unit;
    view.units=units;
    selectWire(r.project,index,bar);
    canvasCommit(project,r.project,w.undo);
    return true;
  }
  function commitNow(next,index,unit,expected,bar=false){
    const status=save(next,index,unit,expected,[],bar);
    if(status!==true)tell(status);
  }
  function settings(source){
    const initial=project;
    cabSettings(source,kind,next=>save(next,-1,null,initial));
  }
  function combMode(active){
    if(active)clear();
    view.drawing=active;
    if(active){
      view.devices=view.wires=true;
      view.filter="";
      root.dataset.pane="";
    }
    render();
    tell(active?w.combHint:"");
  }
  function removeWire(bar=false){
    const next=cabinetRemoveWire(draft,view.wire,bar);
    if(next)commitNow(next);
  }
  function changeComb(run,kind){
    const next=structuredClone(draft);
    const set=run.wires[0].combSet;
    const members=next.board.design.wires.filter(c=>c.combSet===set);
    cabinetSetComb(next,{wires:members},kind);
    commitNow(next,view.wire,null,project,true);
  }
  function combDialog(){
    const initial=project;
    cabCombDialog(draft,next=>save(next,-1,null,initial));
  }
  function wireDialog(index=-1,seed){
    const initial=project;
    cabWireDialog(project,draft,view.unit,index,(next,i)=>save(next,i,null,initial),seed);
  }
  const chosen=id=>view.unit===id||view.units.includes(id);
  function pickUnit(event,id,reveal=false){
    if(!(event.ctrlKey||event.metaKey)||!byId(id)?.railId)return select(id,-1,reveal);
    const same=view.unit&&byId(view.unit)?.railId===byId(id).railId;
    const ids=same?(view.units.length?view.units:[view.unit]):[];
    const units=ids.includes(id)?ids.filter(i=>i!==id):[...ids,id];
    select(units.at(-1)||null,-1,reveal,units);
  }
  function select(unit,index=-1,reveal=false,units=null,bar=false){
    clear();
    if(units?.length>1)view.units=units;
    view.unit=unit;
    selectWire(project,index,bar);
    root.dataset.pane=units?reveal?"side":"":unit||index>=0?"inspect":"";
    renderTools();
    draw();
    inspector();
    right.scrollTop=0;
    for(const node of left.querySelectorAll("[data-ref]"))node.classList.toggle("is-on",node.dataset.ref.startsWith("u")?chosen(node.dataset.ref.slice(1)):node.dataset.ref==="w"+index);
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
    view.editCombs=!!canEdit&&kind==="power";
    if(!view.editCombs)view.drawing=false;
    if(!draft||view.unit&&!byId(view.unit)||view.wire>=wires().length||wireList&&wireList!==current.design?.wires)clear();
    if(view.units.some(id=>!byId(id)||byId(id).railId!==byId(view.unit)?.railId))view.units=[];
    if(view.filter&&!wires().some(wire=>filterOf(wire.signal)===view.filter))view.filter="";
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
        },"ui-btn--primary"),cabButton(w.connect,()=>wireDialog(),"",w.pinDrag));
        if(kind==="power"){
          const draw=cabButton(w.combDraw,()=>combMode(!view.drawing),view.drawing?"is-on":"",w.combHint);
          draw.setAttribute("aria-pressed",String(!!view.drawing));
          const list=cabButton("▾",combDialog,"",w.combs);
          list.setAttribute("aria-label",w.combs);
          head.append(cabBox("comb-tools",draw,list));
        }
        if(draft.items.length)head.append(cabButton(w.optimize,()=>{
          const initial=project;
          cabOptimizeDialog(draft,next=>save(next,-1,null,initial),initial);
        }));
      }
      head.append(cabButton(w.purchase,()=>cabOrderDialog(project,boardId)));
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
      scene=null;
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
        if(!view.wires&&view.wire>=0){select(null);return;}
        renderTools();draw();inspector();
      });
    }
    if(wires().some(wire=>wire.signal==="A"||wire.type===cabTwistedWire))cabCheck(tools,w.pairs,view.pairs,value=>{
      view.pairs=value;view.wires=true;view.filter="";renderTools();draw();inspector();
    });
    if(wires().length)tools.append(cabSelect("filter",w.signal,[["",w.viewAll],...[...new Set(wires().map(r=>filterOf(r.signal)))].sort().map(v=>[v,v])],view.filter,v=>{
      view.filter=v;view.wires=true;select(null);
    }));
    tools.append(cabBox("zoom",cabButton("−",()=>nav.zoomBy(1/1.24),"",w.smaller),cabButton("+",()=>nav.zoomBy(1.24),"",w.larger),
      cabButton(w.fit,()=>fit("fit")),cabButton("↔",()=>fit("width"),"",w.fitWidth)));
    const legend=cabBox("legend");
    for(const signal of ["L1","L2","L3","N","PE","RS-485","DC","LAN","DA1","IN"]){
      if(!wires().some(wire=>filterOf(wire.signal)===signal))continue;
      const marker=cabButton(signal,()=>{view.filter=view.filter===signal?"":signal;view.wires=true;select(null);},view.filter===signal?"is-on":"");
      marker.style.setProperty("--wire",signal==="RS-485"?"#7ebbd7":cabinetColor(signal));
      legend.append(marker);
    }
    foot.replaceChildren(legend,uiEl("span",{text:(summary.spacing?w.available:w.free)+" "+(summary.unknown?w.uncertain:summary.available+" / "+summary.capacity+" "+w.module),class:summary.short?"cab-error":""}),uiEl("span",{text:w.draft,class:"cab-warn"}));
  }
  // A margin around the drawing keeps native scrollbars usable even at
  // fit-to-width. Navigation uses the same screen-space view as the plan.
  const world=cabBox("world");
  scroll.tabIndex=0;
  let lastBoard;
  let padX=0,padY=0;
  function readView(){
    if(!scene||!world.isConnected||!scroll.clientWidth)return null;
    return {zoom:zoom||scene.svg.getBoundingClientRect().width/scene.width,
      offsetX:padX-scroll.scrollLeft,offsetY:padY-scroll.scrollTop};
  }
  function position(v){
    const x=padX-v.offsetX,y=padY-v.offsetY;
    scroll.scrollTo(x,y);
  }
  function layout(ratio){
    padX=Math.round(scroll.clientWidth*.86);
    padY=Math.round(scroll.clientHeight*.86);
    world.style.padding=padY+"px "+padX+"px";
    scene.svg.style.width=scene.width*ratio+"px";
    scene.svg.style.height=scene.height*ratio+"px";
  }
  const nav=createPlanNav({
    getView:readView,
    setView:(v,how)=>{
      if(how==="zoom"){
        zoom=v.zoom;
        layout(zoom);
      }
      position(v);
    },
    box:()=>({width:scroll.clientWidth,height:scroll.clientHeight})
  });
  function resize(keep){
    if(!scene||!scroll.clientWidth)return;
    const auto=Math.min((scroll.clientWidth-26)/scene.width,mode==="fit"?(scroll.clientHeight-28)/scene.height:1.55);
    const ratio=zoom||Math.max(.01,auto);
    layout(ratio);
    position(keep||{offsetX:(scroll.clientWidth-scene.width*ratio)/2,
      offsetY:mode==="fit"?(scroll.clientHeight-scene.height*ratio)/2:12});
  }
  function fit(value){
    zoom=0;
    mode=value;
    resize();
  }
  function draw(){
    const keep=lastBoard===draft.board.id?readView():null;
    lastBoard=draft.board.id;
    scene=cabinetDrawing(draft,view,project);
    world.classList.toggle("cab-draw-comb",!!view.drawing);
    world.replaceChildren(scene.svg);
    scroll.replaceChildren(world);
    resize(keep);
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
            row.append(cabBox("name",uiEl("strong",{text:p.label}),uiEl("small",{text:(p.make===w.brand?"":p.make+" · ")+p.ports})),uiEl("b",{text:p.barMm?p.barMm+" "+w.mm:p.style==="clamp"?w.onWire:p.external?w.externalWidth:"+ "+p.width+w.module}));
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
          list.append(cabHeading(rail?.label||(rows.every(i=>cabinetProduct(i.device.code).style==="clamp")?w.onWire:w.unmounted)));
          for(const item of rows.sort((a,b)=>(a.startModule??a.positionMm)-(b.startModule??b.positionMm))){
            const row=cabButton("",event=>pickUnit(event,item.unitId,true),"cab-row"+(chosen(item.unitId)?" is-on":""),item.title+" · "+w.multiHint);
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
    if(item.device.spdAuto)cabinetConnectSpd(next,item);
    commitNow(next,-1,item.unitId);
    if(view.unit)select(view.unit,-1,true);
  }
  function wireButton(wire,i){
    const start=wire.combTap?w.comb:wire.from?titleOf(wire.from):wire.start,end=wire.to?titleOf(wire.to):wire.end;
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
    const heading=cabBox("title",cabHeading(view.units.length?w.multi+" · "+view.units.length:item?item.device.tag:wire?((view.bar||wire.combTap)?w.comb:w.wire)+" · "+wire.signal:w.body),
      cabButton("×",()=>select(null),item||wire?"":"cab-hide",w.close));
    right.append(heading);
    if(view.units.length){
      right.append(cabParagraph(w.multiHint));
      const items=view.units.map(byId).sort((a,b)=>(a.startModule??a.positionMm)-(b.startModule??b.positionMm));
      for(const i of items)right.append(cabButton(i.device.tag+" · "+i.title.replace(i.device.tag+" · ",""),event=>pickUnit(event,i.unitId,true),"cab-row"));
      if(editable&&design())right.append(cabButton(w.remove,()=>removeDevice(item,project),"ui-btn--danger"));
    }else if(item)deviceCard(item);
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
    for(const run of combs.runs)if(run.open?.length)right.append(cabButton(run.items[0].device.tag+" · "+w.combOpen+" · "+run.open.join("/"),()=>select(null,wires().indexOf(run.wires[0])),"cab-warn"));
    if(combs.invalid.length)right.append(cabParagraph(w.combLost,"cab-warn"));
    if(summary.spacing){
      cabFact(right,w.unoccupied,summary.free+" "+w.module);
      cabFact(right,w.cooling,summary.spacing);
    }
    cabFact(right,summary.spacing?w.available:w.free,summary.unknown?w.uncertain:summary.available+" "+w.module+" · "+summary.percent+"%");
    const meter=uiEl("meter",{attrs:{value:summary.used,max:summary.capacity||1,min:0}});
    right.append(meter);
    if(summary.short)right.append(cabParagraph(w.notEnough,"cab-warn"));
    for(const i of draft.items){
      const status=cabinetSpdStatus(draft,i);
      if(status)right.append(cabButton(i.device.tag+" · "+w[status],()=>select(i.unitId,-1,true),"cab-warn"));
    }
    for(const rule of summary.rules){
      const rail=draft.rails.find(r=>r.id===rule.railId);
      cabFact(right,strings.equipmentBoards.reserve+(rail?" · "+rail.label:""),rule.required==null?w.uncertain:rule.required+" "+(rule.unit==="mm"?w.mm:w.module));
    }
    if(summary.spacing)right.append(cabParagraph(w.coolingHint));
    if(runs.length)right.append(cabParagraph(w.combCheck));
    if(d?.note)right.append(cabParagraph(d.note,"cab-note"));
    if(draft.items.length){
      const linked=new Set(wires().flatMap(wire=>[wire.from,wire.to]));
      const unlinked=draft.items.filter(i=>!linked.has(i.unitId)&&cabinetProduct(i.device.code).style!=="spd");
      if(unlinked.length){
        right.append(cabHeading(w.incomplete+" · "+unlinked.length));
        for(const i of unlinked)right.append(cabButton(i.device.tag,()=>select(i.unitId,-1,true)));
      }
      for(const item of draft.items.filter(i=>cabinetProduct(i.device.code).style==="clamp")){
        if(!wires().some(w=>w.clampId===item.unitId)||wires().filter(w=>w.signal==="CT"&&[w.from,w.to].includes(item.unitId)).length!==2)
          right.append(cabButton(item.device.tag+" · "+w.ctCheck,()=>select(item.unitId,-1,true),"cab-warn"));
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
  async function removeDevice(item,initial){
    if(!item||!editable||!design()||!canvasEditAllowed(api.getState()))return;
    const ids=view.units.length?view.units:[item.unitId];
    const tags=ids.map(titleOf).join(", ");
    if(!await uiConfirm({title:w.remove+" · "+(ids.length>1?ids.length:tags),message:ids.length>1?tags+" — "+w.removeMany:w.removeHint,confirmLabel:w.remove,cancelLabel:w.cancel}))return;
    if(initial!==project||api.getState().screen!=="boards"||draft?.board.id!==item.boardId)return;
    const next=structuredClone(draft);
    next.items=next.items.filter(i=>!ids.includes(i.unitId));
    for(const wire of next.board.design.wires)if(ids.includes(wire.clampId))delete wire.clampId;
    next.board.design.wires=next.board.design.wires.filter(r=>!ids.includes(r.from)&&!ids.includes(r.to));
    commitNow(next);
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
    const clamp=p.style==="clamp";
    if(clamp)right.append(cabParagraph(w.ctHelp));
    if(p.style==="spd"){
      const status=cabinetSpdStatus(draft,item);
      if(status)right.append(cabParagraph(w[status],"cab-warn"));
      right.append(cabParagraph(w.spdCheck));
    }
    if(!clamp&&!p.barMm&&!cabinetPinTemplate(device.code)&&!device.pins)right.append(cabParagraph(w.pinGeneric));
    const isMm=item.spanMm!=null;
    const pos=isMm?item.positionMm:item.startModule+1;
    const span=isMm?item.spanMm:item.spanModules;
    const line=project.routingLines?.find(l=>l.id===device.lineId);
    if(line)right.append(cabParagraph(line.label));
    if(design()&&editable){
      const form=uiEl("form",{class:"cab-form"});
      const spd=cabCheck(form,w.spdAuto,!!device.spdAuto);
      spd.name="spdAuto";
      spd.closest("label").hidden=p.style!=="spd";
      const details=uiEl("details",{},[uiEl("summary",{text:w.terminals})]);
      const pinFields=rows.map((row,i)=>cabField(details,i?w.bottomRow:w.topRow,"pins"+i,row));
      details.append(cabParagraph(w.pinsHint));
      if(!clamp)form.append(details);
      let primary,meter,channel;
      if(clamp){
        const lead=wires().find(w=>w.from===item.unitId&&w.signal==="CT");
        const choices=wires().flatMap((wire,i)=>/^L[123]$/.test(wire.signal)&&!wire.comb&&(!wire.clampId||wire.clampId===item.unitId)?
          [[String(i),wire.signal+" · "+(wire.from?titleOf(wire.from):wire.start)+" → "+(wire.to?titleOf(wire.to):wire.end)]]:[]);
        primary=cabField(form,w.ctPrimary,"primary",String(wires().findIndex(w=>w.clampId===item.unitId)),[["-1",w.none],...choices]);
        meter=cabField(form,w.ctMeter,"meter",lead?.to||"",[["",w.none],...draft.items.filter(i=>i.device.code==="WB-MAP6S").map(i=>[i.unitId,i.device.tag+" · WB-MAP6S"])]);
        channel=cabField(form,w.ctChannel,"channel",lead?.end?.match(/^CT([1-6]) /)?.[1]||"1",Array.from({length:6},(_,i)=>[String(i+1),(i+1)+"+ / "+(i+1)+"−"]));
      }
      if(clamp)for(const field of [primary,meter,channel])field.dataset.original=field.value;
      const name=cabField(form,w.label,"deviceName",item.title,{required:""});
      const tag=cabField(form,w.tag,"tag",device.tag,{required:""});
      const groupInput=cabField(form,w.group,"group",device.group,{list:"cab-existing-groups"});
      form.append(uiEl("datalist",{attrs:{id:"cab-existing-groups"}},[...new Set(draft.items.map(i=>i.device.group).filter(Boolean))].map(value=>uiEl("option",{value}))));
      const rating=cabField(form,w.rating,"rating",device.rating);
      const phase=cabField(form,w.phase,"phase",device.phase||"",[["",w.none],...["L1","L2","L3"].slice(0,design().phases).map(s=>[s,s]),...(design().phases===3?[["3L","L1 + L2 + L3"]]:[])]);
      const row=cabField(form,w.rail,"rail",item.railId,draft.rails.filter(r=>Boolean(r.capacityModules)!==isMm&&!!r.busMount===!!rail?.busMount).map(r=>[r.id,r.label]));
      const position=cabNumber(form,isMm?w.mm:w.slot,"slot",pos,isMm?0:1,9999);
      const size=cabNumber(form,isMm?w.mm:w.modules,"size",span,1,9999);
      if(clamp)for(const field of [phase,row,position,size]){
        field.disabled=true;
        field.closest("label").hidden=true;
      }
      const bus=p.rtu||device.bus?cabField(form,w.bus,"bus",device.bus):null;
      const lines=cabinetProjectLines(project,routingPathOnly,[device.lineId,...(device.extraLineIds||[])]);
      const bind=cabField(form,w.line,"line",device.lineId||"",[["",w.none],...lines.map(l=>[l.id,l.label])]);
      const extra=cabField(form,w.extraLines,"extraLines",(device.extraLineIds||[]).join(", "),{placeholder:"12, 14"});
      extra.closest("label").hidden=device.code!=="terminal";
      const code=cabField(form,w.code,"model",device.code,cabinetCatalog.filter(prod=>(prod.style==="clamp")===clamp&&(rail?.busMount?prod.barMm||prod.code===device.code:!prod.barMm)).map(prod=>[prod.code,prod.label]));
      code.addEventListener("change",()=>{
        extra.closest("label").hidden=code.value!=="terminal";
        const product=cabinetProduct(code.value);
        spd.closest("label").hidden=product.style!=="spd";
        if(product.style==="spd"&&device.code!==code.value){
          spd.checked=true;
          size.value=Math.max(Number(size.value),product.width);
        }
        const length=product.barMm;
        if(length)size.value=length;
      });
      const note=cabField(form,w.note,"note",device.note);
      const reading=p.make==="Welrok"?cabField(form,w.reading,"display",device.display):null;
      const off=["main","breaker","rcbo","rcd","master"].includes(p.style)?cabCheck(form,w.off,Boolean(device.off)):null;
      const fixed=clamp?null:cabCheck(form,w.pin,device.pin||false);
      const together=clamp?null:cabCheck(form,w.moveGroup,false);
      const actions=cabBox("actions",cabButton(w.save,()=>form.requestSubmit(),"ui-btn--primary"),cabButton(w.connect,()=>wireDialog(),"",w.pinDrag));
      form.append(actions);
      form.addEventListener("submit",event=>{
        event.preventDefault();
        if(!tag.value.trim()||draft.items.some(i=>i!==item&&i.device.tag===tag.value.trim())){tell(w.invalid);return;}
        const next=structuredClone(draft),target=next.items.find(i=>i.unitId===item.unitId);
        target.title=name.value.trim();
        if(!target.title){tell(w.invalid);return;}
        Object.assign(target.device,{tag:tag.value.trim(),phase:phase.value,group:groupInput.value,rating:rating.value,code:code.value,bus:bus?.value||"",pin:!!fixed?.checked,off:!!off?.checked,lineId:bind.value||null,note:note.value});
        if(reading)target.device.display=reading.value;
        const pins=pinFields.map(p=>p.value.trim());
        if(pins.some(line=>line.split(/\s+/).length>64))return tell(w.invalid);
        if(!pins.some(Boolean)||device.code!==code.value)target.device.pins=null;
        else if(pins.some((v,i)=>v!==rows[i]))target.device.pins=pins;
        const ids=extra.value.split(/[,\s]+/).filter(Boolean);
        if(code.value==="terminal"&&ids.some(id=>!lines.some(l=>l.id===id))){tell(w.missing);return;}
        target.device.extraLineIds=code.value==="terminal"?[...new Set(ids)]:[];
        if(clamp){
          if([primary,meter,channel].some(field=>field.value!==field.dataset.original)){
            const issue=cabinetClamp(next,target,next.board.design.wires[Number(primary.value)],next.items.find(i=>i.unitId===meter.value),Number(channel.value));
            if(issue)return tell(w[issue]);
          }
        }else{
          if(isMm)target.spanMm=Number(size.value);
          else target.spanModules=Number(size.value);
          const dest=next.rails.find(r=>r.id===row.value);
          if(!cabinetMove(next,target,dest,isMm?Number(position.value)/(dest?.modulePitchMm||18):Number(position.value)-1,together.checked)){
            tell(w.conflict);return;
          }
        }
        if(p.style==="spd"||cabinetProduct(code.value).style==="spd"){
          const auto=target.device.spdAuto=spd.checked&&cabinetProduct(code.value).style==="spd";
          if(p.style==="spd"&&(device.code!==code.value||!auto&&device.spdAuto)){
            const design=next.board.design;
            design.wires=design.wires.filter(w=>!(w.to===item.unitId&&w.auto&&!w.cableId));
          }
          if(auto)cabinetConnectSpd(next,target);
        }
        const changed=["phase","bus","lineId","code"].some(key=>(target.device[key]||"")!==(device[key]||""));
        const saved=save(next,-1,item.unitId,initial);
        if(saved!==true)tell(saved);
        else if(changed&&wires().length)tell(w.updateLinks);
      });
      right.append(form);
      right.append(cabButton(w.spec,()=>openEquipmentMounting(api,item.unitId)),cabButton(w.remove,()=>removeDevice(item,initial),"ui-btn--danger"));
    }else{
      cabFact(right,w.topRow,rows[0]);
      cabFact(right,w.bottomRow,rows[1]);
      cabFact(right,w.rail,rail?.label);
      if(!clamp)cabFact(right,w.slot,pos);
      cabFact(right,isMm?w.mm:w.modules,span);
      cabFact(right,w.rating,device.rating);
      cabFact(right,w.phase,device.phase);
      cabFact(right,w.group,device.group);
      cabFact(right,w.bus,device.bus);
      if(device.note)right.append(cabParagraph(device.note));
    }
    const functions=(project.equipmentFunctions||[]).filter(f=>f.unitId===item.unitId);
    if(functions.length)cabFact(right,w.channels,functions.map(f=>f.channelKey||f.label).join(" · "));
    const attached=wires().map((wire,i)=>({wire,i})).filter(({wire})=>[wire.from,wire.to,wire.clampId].includes(item.unitId));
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
    if(wire.clampId&&byId(wire.clampId))right.append(cabButton(byId(wire.clampId).device.tag+" · "+w.onWire,()=>select(wire.clampId,-1,true),"cab-row"));
    if(wire.comb){
      const run=cabinetCombs(draft).runs.find(r=>r.wires.includes(wire));
      if(run){
        right.append(cabHeading(w.comb+" "+wire.comb+" · "+run.pattern));
        cabFact(right,w.combTerm,run.wires.length);
        cabFact(right,w.combSpan,(run.teeth?run.teeth.at(-1)+1:run.wires.length)+" × "+(run.rail.modulePitchMm||18)+" "+w.mm);
        if(run.open.length)right.append(cabParagraph(w.combOpen+" · "+run.open.join("/")+". "+w.combFeed,"cab-warn"));
        if(editable)right.append(cabParagraph(w.combResize),cabBox("actions",...Object.keys(w.combTypes).map(k=>cabButton(k,()=>changeComb(run,k),k===run.kind?"is-on":"",w.combTypes[k])),cabButton(w.combRemove,()=>removeWire(true),"ui-btn--danger")));
        if(run.teeth&&run.items.some(i=>i.spanModules===2))right.append(cabParagraph(w.combNeutral));
        right.append(cabParagraph(run.items.map(i=>cabinetCombTag(run,i)).join(" · ")),cabParagraph(w.combCheck));
        for(const other of [...run.wires].sort((a,b)=>+!!a.combTap-+!!b.combTap))if(wire!==other)right.append(wireButton(other,wires().indexOf(other)));
      }else right.append(cabParagraph(w.combLost,"cab-warn"));
      if(editable)right.append(cabButton(w.combs,combDialog));
      if(wire.combTap)return;
    }
    if(cable||line||wire.label)right.append(cabHeading(cable?.label||line?.label||wire.label));
    if(line&&line.label!==wire.label)right.append(cabParagraph(line.label));
    const resolved=cabinetConnections(draft),{assignments,uses}=resolved;
    const bundle=cabinetPairs(draft,resolved).get(wire);
    if(bundle){
      const data=bundle[0].signal==="A";
      right.append(cabHeading(data?"Modbus RTU · RS-485":w.purchaseData));
      cabFact(right,w.sheath,bundle.length===4?"A/B + "+bundle[2].signal+"/GND":data?"A/B":bundle[0].signal+"/GND");
      for(const other of bundle)if(wire!==other)right.append(wireButton(other,wires().indexOf(other)));
      if(data)right.append(cabParagraph(w.busCaution));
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
    if(wire.sectionNote)right.append(cabParagraph(wire.sectionNote,"cab-warn"));
    cabFact(right,w.signal,wire.signal);
    cabFact(right,w.routing,w.routes[wire.route||design().route]);
    cabFact(right,w.status,cable?.status==="reserve"?w.reservePath:wire.auto?w.auto:w.manual);
    if(editable)right.append(cabBox("actions",cabButton(w.change,()=>wireDialog(index),"ui-btn--primary"),cabButton(w.deleteWire,()=>removeWire(),"ui-btn--danger")));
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
  const touches=new Map();
  let hand=false,panId=null,suppress=false;
  function local(event){
    const rect=scroll.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  }
  scroll.addEventListener("wheel",event=>{
    if(!draft||!scene)return;
    nav.wheel(event,local(event));
    if(drag?.active)previewMove(event);
  },{passive:false});
  function reset(){
    drop();
    nav.dispose();
    hand=false;
    panId=null;
    touches.clear();
    scroll.classList.remove("cab-panning");
  }
  function drop(){
    scene?.highlight(null);
    drag?.ghost?.remove();
    drag?.face?.remove();
    drag?.bar?.classList.remove("cab-trimming");
    drag=null;
  }
  // macOS may replace a primary Ctrl-click with contextmenu at mouse-down.
  // Wait for release on the drawing so a drag still uses the original set.
  root.addEventListener("contextmenu",event=>{
    if(!event.ctrlKey||event.button!==0)return;
    const row=event.target.closest('.cab-side [data-ref^="u"]');
    const unit=event.target.closest("[data-unit]")?.dataset.unit;
    if(!unit&&!row)return;
    event.preventDefault();
    if(row)pickUnit(event,row.dataset.ref.slice(1),true);
    else if(drag)drag.ctrlClick=event;
    else if(!hand)pickUnit(event,unit);
  });
  scroll.addEventListener("pointerdown",event=>{
    if(!draft||!scene||![0,1].includes(event.button))return;
    if(event.target===scroll&&(event.offsetX>=scroll.clientWidth||event.offsetY>=scroll.clientHeight))return;
    scroll.focus({preventScroll:true});
    const touch=event.pointerType==="touch";
    const p=local(event);
    suppress=false;
    if(touch){
      touches.set(event.pointerId,p);
      if(touches.size>=2){
        drop();
        panId=null;
        suppress=true;
        nav.pinchStart(touches.values());
        return;
      }
    }
    const pt=point(event);
    const bar=event.target.closest("[data-comb]");
    const comb=bar&&scene.comb(Number(bar.dataset.wire));
    const edge=Number(event.target.closest("[data-comb-edge]")?.dataset.combEdge);
    const handle=event.target.closest("[data-comb-start]");
    if(!hand&&event.button===0&&editable&&design()&&(edge||handle||view.drawing)){
      const anchor=edge?comb.items.at(edge<0?-1:0):handle?byId(handle.dataset.combStart):scene.rangeItem(pt);
      if(!cabinetCombPoles(anchor)){tell(w.combRow);return;}
      scene.highlight(null);
      drag={anchor,edge,bar,comb:edge?comb:null,initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
      return;
    }
    const pin=!hand&&event.button===0&&!event.ctrlKey&&!event.metaKey&&design()&&editable&&scene.contact(pt);
    if(pin){
      scene.highlight(null);
      drag={pin,unit:pin.unitId,initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
      return;
    }
    const unit=comb?.items[0].unitId||event.target.closest("[data-unit]")?.dataset.unit;
    const item=unit&&byId(unit);
    if(hand||touch||event.button===1||!item||!editable||!design()||!view.devices&&!comb||cabinetProduct(item.device.code).style==="clamp"){
      if(event.button===1)event.preventDefault();
      panId=event.pointerId;
      nav.dragStart(p,{touch});
      return;
    }
    const origin=draft.rails.find(r=>r.id===item.railId);
    const offset=scene.locate(pt.x,pt.y).x-cabinetPosition(item,origin).x;
    drag={unit,offset,bar,comb,initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
  });
  function previewRange(event,p){
    const {anchor,edge,comb}=drag;
    const target=scene.rangeItem(p);
    if(!drag.plan||target!==drag.target){
      drag.face?.remove();
      drag.target=target;
      const beyond=edge&&target&&(target.startModule-anchor.startModule)*edge<0;
      const plan=drag.plan=cabinetCombPlan(draft,anchor,beyond?null:target,comb);
      if(comb)drag.bar.classList.toggle("cab-trimming",!plan.error);
      drag.face=scene.previewComb(plan);
      const r=plan.run;
      const tags=plan.items.map(i=>cabinetCombTag(r,i));
      const info=r?[r.kind,tags[0]+" → "+tags.at(-1),r.pattern,r.open.length?w.combOpen:""].filter(Boolean).join(" · "):w.combRemove;
      drag.ghost.textContent=plan.error?w[plan.error]:info;
    }
    positionGhost(event,!!drag.plan.error);
    return drag.plan;
  }
  function previewLead(event,p){
    const start=drag.pin,target=scene.contact(p,true);
    const plan=target?cabinetLink(draft,start,target,event.shiftKey,scene.connections):null;
    drag.face?.remove();
    drag.face=scene.lead(start,target||p,plan);
    const describe=t=>titleOf(t.unitId)+" "+t.pin.key;
    const hint=!plan?w.pinDrag:plan.error?plan.error==="incompatible"?w.pinBlocked:w[plan.error]:
      plan.manual?w.pinTarget:plan.extra.map(wire=>wire.signal).join(" / ")+" · "+plan.extra[0].type;
    drag.ghost.textContent=describe(start)+(target?" → "+describe(target):"")+" · "+hint;
    positionGhost(event,!!plan?.error);
    return plan;
  }
  function previewMove(event){
    const p=point(event);
    if(drag.anchor)return previewRange(event,p);
    if(drag.pin)return previewLead(event,p);
    const {rail,x}=scene.locate(p.x,p.y);
    const start=x-drag.offset;
    const item=byId(drag.unit);
    const together=!!(!drag.comb&&event.shiftKey&&item.device.group);
    const key=[rail?.id,start,together].join("/");
    if(drag.key!==key){
      drag.face?.remove();
      drag.units=!together&&view.units.includes(drag.unit)?view.units:[];
      drag.plan=drag.comb?cabinetCombDrop(draft,drag.comb,rail,start,x):cabinetDrop(draft,item,rail,start,drag.units,together,x);
      if(drag.comb)drag.units=drag.plan.units;
      drag.face=scene.preview(drag.plan,drag.bar,drag.comb);
      drag.key=key;
    }
    const {moves,swap,next}=drag.plan;
    const first=Math.min(...moves.filter(m=>!m.back).map(m=>m.x));
    const at=rail?.capacityModules?first+1:Math.round(first*(rail?.modulePitchMm||18))+" "+w.mm;
    const label=next&&swap?w.swap+" ↔ "+moves.filter(m=>m.back).map(m=>m.item.device.tag).join(", ")+" · ":"";
    drag.ghost.textContent=next?label+rail.label+" · "+at:w.conflict;
    positionGhost(event,!next);
    return next;
  }
  function positionGhost(event,blocked){
    const bounds=stage.getBoundingClientRect();
    drag.ghost.classList.toggle("cab-blocked",blocked);
    drag.ghost.style.left=Math.max(0,Math.min(event.clientX-bounds.left+14,bounds.width-drag.ghost.offsetWidth))+"px";
    drag.ghost.style.top=Math.max(0,Math.min(event.clientY-bounds.top-drag.ghost.offsetHeight-23,bounds.height-drag.ghost.offsetHeight))+"px";
  }
  scroll.addEventListener("pointerleave",()=>scene?.highlight(null));
  scroll.addEventListener("pointermove",event=>{
    if(!drag&&!view.drawing&&!event.buttons&&scene&&draft&&editable&&design()){
      scene.highlight(!hand&&scene.contact(point(event)));
    }
    if(touches.has(event.pointerId)){
      touches.set(event.pointerId,local(event));
      if(nav.pinchMove(touches.values()))return;
    }
    if(panId===event.pointerId){
      if(nav.dragMove(local(event))){
        scroll.setPointerCapture(event.pointerId);
        scroll.classList.add("cab-panning");
        suppress=true;
      }
      return;
    }
    if(!drag||drag.id!==event.pointerId||!(event.buttons&1))return;
    if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    if(!drag.active){
      tell("");
      drag.active=suppress=true;
      scroll.setPointerCapture(event.pointerId);
      drag.ghost=uiEl("div",{class:"cab-ghost"});
      stage.append(drag.ghost);
    }
    previewMove(event);
  });
  scroll.addEventListener("pointercancel",reset);
  scroll.addEventListener("pointerup",event=>{
    if(touches.delete(event.pointerId)&&touches.size<2)nav.pinchEnd();
    if(event.pointerId===panId){
      nav.dragEnd();
      panId=null;
      scroll.classList.toggle("cab-panning",hand);
      return;
    }
    if(!drag||drag.id!==event.pointerId)return;
    const {unit,initial,active,ctrlClick,pin,anchor,edge}=drag;
    const next=active&&initial===project?previewMove(event):null;
    const units=drag.units;
    drop();
    if(project!==initial)return;
    if(anchor){
      if(!active){
        if(!edge){suppress=true;tell(w.combHint);}
        return;
      }
      if(next.error)return tell(w[next.error]);
      right.scrollTop=0;
      if(next.unchanged){combMode(false);select(null,next.index,false,null,true);}
      else commitNow(next.next,next.index,null,initial,!!next.run);
      return;
    }
    if(!active){
      if(ctrlClick){suppress=true;pickUnit(ctrlClick,unit);}
      return;
    }
    if(pin){
      if(!next)return;
      if(next.error)return tell(next.error==="incompatible"?w.pinBlocked:w[next.error]);
      if(next.manual)return wireDialog(-1,next.manual);
      const copy=structuredClone(draft);
      const list=copy.board.design.wires;
      for(const wire of next.extra){
        const at=wire.comb?list.findIndex(c=>c.combSet===wire.combSet&&c.to===wire.to&&c.signal===wire.signal):-1;
        if(at>=0)list[at]=wire;
        else list.push(wire);
      }
      right.scrollTop=0;
      commitNow(copy,list.indexOf(next.extra[0]),null,initial);
      return;
    }
    if(!next)return tell(w.conflict);
    if(!next.items.some((i,k)=>i.railId!==draft.items[k].railId||i.startModule!==draft.items[k].startModule||i.positionMm!==draft.items[k].positionMm))return;
    const prior=cabinetCombs(draft).invalid.length;
    const status=save(next,-1,unit,initial,units);
    if(status!==true)tell(status);
    else if(cabinetCombs(next).invalid.length>prior)tell(w.combLost);
  });
  function pick(event){
    if(!draft)return;
    const target=event.target.closest("[data-unit],[data-wire]");
    if(target?.dataset.unit)pickUnit(event,target.dataset.unit);
    else if(target?.dataset.wire)select(null,Number(target.dataset.wire),false,null,!!target.closest("[data-comb]"));
    else select(null);
  }
  scroll.addEventListener("click",event=>{
    if(suppress&&event.detail){suppress=false;return;}
    pick(event);
  });
  scroll.addEventListener("keydown",event=>{
    if(event.target.closest("[data-wire],[data-unit]")&&["Enter"," "].includes(event.key)){event.preventDefault();pick(event);}
  });
  document.addEventListener("keydown",event=>{
    if(event.defaultPrevented||!draft||api.getState().screen!=="boards"||uiDialogDepth()||event.isComposing)return;
    if(event.target.isContentEditable||event.target.closest?.("input,textarea,select,[role=textbox]"))return;
    if(event.key==="Escape"){
      const moving=drag?.active;
      reset();
      if(view.drawing)combMode(false);
      else if(!moving)select(null);
      event.stopPropagation();
      return;
    }
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    if(["Delete","Backspace"].includes(event.key)&&editable&&design()&&(view.unit||wires()[view.wire])){
      event.preventDefault();
      if(event.repeat||drag||panId!==null||touches.size)return;
      if(view.unit)removeDevice(byId(view.unit),project);
      else removeWire(view.bar);
      return;
    }
    if(event.code==="Space"&&!event.target.closest?.("button,a,summary,[role=button]")){
      hand=true;
      scroll.classList.add("cab-panning");
    }else if(!nav.panKeyDown(event.code)&&!nav.zoomKey(event))return;
    event.preventDefault();
  });
  document.addEventListener("keyup",event=>{
    nav.panKeyUp(event.code);
    if(hand&&event.code==="Space"){
      event.preventDefault();
      hand=false;
      scroll.classList.remove("cab-panning");
    }
  });
  window.addEventListener("blur",reset);
  api.subscribe((_state,changed)=>{
    if(["project","screen","layout","schemeId"].some(k=>k in changed)){reset();render();}
  });
  new ResizeObserver(()=>resize(zoom?readView():null)).observe(scroll);
  render();
}
registerPanel(PANEL_IDS.screenBoards,mountCabinets);
