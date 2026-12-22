import {cabDryTwists,cabParkedCore} from "../twistedPairs.js";
import {createPlanNav} from "../planNav.js";
import {PANEL_IDS,registerPanel,setScreen} from "../app.js";
import {canvasCommit,canvasEditAllowed} from "../canvas.js";
import {applyCabinetDesign} from "../model.js";
import {strings} from "../strings.js";
import {cabinetCatalog,cabinetProduct} from "../cabinetCatalog.js";
import {cabinetRead,cabinetSummary,cabinetAdd,cabinetMove,cabinetDrop,cabinetCombDrop,cabinetPosition,cabinetWireIssue,cabinetRemoveWire} from "../cabinet.js";
import {routingPathOnly} from "../routing/model.js";
import {cabinetProjectLines,cabinetCableData,cabinetClamp,cabinetConnectSpd,cabinetSpdStatus} from "../cabinetWires.js";
import {cabinetLink,cabinetOutlet} from "../cabinetLink.js";
import {cabinetDrawing,cabinetColor} from "./cabinetDrawing.js";
import {uiEl,uiConfirm,uiDialogDepth,uiModal} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiIssues} from "./equipmentForm.js";
import {openEquipmentBoardsWindow,openEquipmentMounting} from "./equipmentBoards.js";
import {cabButton,cabField,cabNumber,cabCheck,cabSettings,cabAutoDialog,cabWireDialog} from "./cabinetForms.js";

import {cabinetBend,cabinetEdges} from "../cabinetLayout.js";
import {cabinetSearch,cabinetTranslate,cabinetInOrder,cabinetDuplicate,cabinetReplacement,cabinetReconnect,cabinetInsertBus,cabinetBuses,cabinetReview,cabinetTrace} from "../cabinetEdits.js";
import {cabNumberDialog,cabBulkDialog,cabReviewDialog} from "./cabinetForms.js";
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
  let dirty,menu,frameMode=false;
  const view={indices:[],unit:null,units:[],wire:-1,devices:true,wires:true,pairs:true,filter:""};
  const tabNames=()=>editable?[["list",w.list],["catalog",w.catalog],["wires",w.wires]]:[["list",w.list],["wires",w.wires]];
  const design=()=>draft?.board.design;
  const wires=()=>design()?.wires||[];
  const byId=id=>draft.items.find(i=>i.unitId===id);
  const hasDry=()=>wires().some(wire=>cabDryTwists(draft,wire));
  const filterOf=signal=>signal==="A"||signal==="B"?"RS-485":signal;
  const titleOf=id=>byId(id)?.device.tag||(id?w.missing:w.external);
  const tell=message=>{notice.textContent=message||"";};
  // A wire has no persistent id. An index is only valid in the list it came from.
  let wireList;
  let buses=new Map();
  const busLabel=v=>"RS-485 · "+v;
  const busKey=()=>[...buses.keys()].find(v=>busLabel(v)===view.filter);
  const selectedIds=()=>view.units.length?view.units:view.unit?[view.unit]:[];
  const selectedWires=()=>view.indices.length?view.indices:view.wire>=0?[view.wire]:[];
  const describeWire=c=>[c.signal,c.from?titleOf(c.from):c.start,c.fromPin,"→",c.to?titleOf(c.to):c.end,c.toPin].filter(Boolean).join(" ");
  function help(){
    const body=cabBox("help",...w.keys.map(text=>cabParagraph(text)));
    const modal=uiModal({title:w.gestures,body,actions:[cabButton(w.close,()=>modal.close())]});
  }
  function showResults(id,units,indices,title){
    if(id!==boardId)changeBoard(id,kind);
    if(!draft||boardId!==id)return;
    const marked=units.filter(byId);
    select(null,-1,false,null,false,{results:title,marked,trace:new Set(indices),devices:true,wires:true,filter:""});
    focusSelection();
  }
  document.addEventListener("cabinet-cable",event=>{
    if(api.getState().screen!=="boards"||!project)return;
    const {board,cable}=event.detail;
    const source=cabinetRead(project,board);
    if(!source?.board.design)return;
    const indices=source.board.design.wires.flatMap((c,i)=>c.cableId===cable?[i]:[]);
    if(indices.length)showResults(board,[],indices,project.routingCables.find(c=>c.id===cable)?.label||w.cable);
  });
  function goCable(cable){
    const node=project.routingNodes?.find(n=>n.id===cable.from.nodeId);
    setScreen("routing");
    api.setState({routingSelection:{kind:"cable",id:cable.id},...(node?.schemeId&&node.schemeId!=="0"?{schemeId:node.schemeId}:{})});
    document.dispatchEvent(new window.CustomEvent("routing-from-board"));
  }
  function pickWire(event,index,reveal=false,bundle=false){
    const wire=wires()[index];
    if(!wire)return;
    const paired=bundle&&scene.busLines.get(wire);
    const add=paired?paired.map(c=>wires().indexOf(c)):[index];
    const multi=(event.ctrlKey||event.metaKey)&&!view.bar&&!wire.comb&&!selectedWires().some(i=>wires()[i].comb);
    const prev=multi?selectedWires():[];
    const indices=add.every(i=>prev.includes(i))?prev.filter(i=>!add.includes(i)):[...new Set([...prev,...add])];
    const whole=!!paired&&indices.length===add.length&&indices.includes(index);
    select(null,whole?index:indices.at(-1)??-1,reveal,null,false,{indices:indices.length>1?indices:[],bundle:whole});
  }
  function trace(index){
    const trace=cabinetTrace(draft,index);
    select(null,index,false,null,false,{trace});
    focusSelection();
  }
  function pinCard(pin){
    select(pin.unitId,-1,false,null,false,{pin:pin.pin.key});
  }
  function changeDevices(fields){
    const ids=selectedIds(),next=structuredClone(draft);
    for(const i of next.items)if(ids.includes(i.unitId))Object.assign(i.device,fields);
    const status=save(next,-1,view.unit,project,ids);
    if(status!==true)tell(status);
  }
  function groupDialog(groupOnly=false){
    const initial=project,ids=selectedIds(),indices=selectedWires();
    cabBulkDialog(draft,ids,indices,next=>save(next,indices[0]??-1,view.unit,initial,ids),groupOnly);
  }
  function numbering(){
    const initial=project,ids=selectedIds();
    cabNumberDialog(draft,ids.length?ids:null,next=>save(next,-1,view.unit,initial,ids));
  }
  function duplicate(plan){
    if(!plan&&sameRail())plan=cabinetDuplicate(draft,selectedIds(),view.unit);
    if(!plan){
      const anchor=byId(view.unit);
      for(const row of draft.rails){
        for(let x=0;x<(row.capacityModules||0)&&x<200;x++){
          plan=cabinetTranslate(draft,selectedIds(),anchor,row,x,true);
          if(plan.next)break;
        }
        if(plan?.next)break;
      }
    }
    if(!plan?.next)return tell(w.noRoom);
    const result=save(plan.next,-1,plan.unit,project,plan.units);
    if(result!==true)return tell(result);
    focusSelection();
  }
  function switchModel(id,code){
    const {target,next,mappings,lost,error}=cabinetReplacement(draft,id,code);
    if(!target)return tell(w[error]);
    const old=byId(id),initial=project;
    const lines=[old.device.tag+" · "+old.title+" → "+target.title,
      (old.spanModules??old.spanMm)+" → "+(target.spanModules??target.spanMm)+" "+(target.spanModules?w.module:w.mm),
      ...mappings.map(([a,b])=>a+" → "+b),...lost.map(key=>key+" · "+w.lost),w.replaceHint];
    cabReviewDialog(w.replace,next,[id],initial,lines,()=>save(next,-1,id,initial),error);
  }
  function visibleBox(){
    const r=scroll.getBoundingClientRect();
    const card=right.getBoundingClientRect();
    const overlap=card.width&&card.left<r.right-2&&card.right>r.left;
    const bottom=overlap&&card.width>r.width*.7;
    return {left:r.left,top:r.top,width:overlap&&!bottom?card.left-r.left:r.width,height:bottom?card.top-r.top:r.height};
  }
  function revealNode(node){
    const r=node.getBoundingClientRect(),box=visibleBox();
    if(r.left<box.left||r.right>box.left+box.width||r.top<box.top||r.bottom>box.top+box.height)
      scroll.scrollBy(r.left+r.width/2-box.left-box.width/2,r.top+r.height/2-box.top-box.height/2);
  }
  function focusSelection(){
    if(!scene)return;
    const points=[];
    for(const id of [...selectedIds(),...(view.marked||[])]){
      const s=scene.slots.get(id);
      if(s)points.push([s.x,s.y-35],[s.x+s.w,s.y+s.h]);
    }
    for(const i of view.trace||selectedWires()){
      const c=wires()[i];
      if(c)points.push(...(scene.paths.get(c)||[]));
      const sleeve=scene.svg.querySelector('[data-sleeve][data-wire="'+i+'"]')?.getBBox();
      if(sleeve)points.push([sleeve.x,sleeve.y],[sleeve.x+sleeve.width,sleeve.y+sleeve.height]);
      for(const id of [c?.from,c?.to]){
        const s=scene.slots.get(id);
        if(s)points.push([s.x,s.y],[s.x+s.w,s.y+s.h]);
      }
    }
    if(!points.length)return fit("fit");
    const box=visibleBox();
    const bounds=axis=>{
      const xs=points.map(p=>p[axis]);
      return [Math.min(...xs),Math.max(...xs)];
    };
    const [x,x2]=bounds(0),[y,y2]=bounds(1);
    zoom=Math.max(.04,Math.min(2.4,(box.width-44)/(x2-x+30),(box.height-44)/(y2-y+30)));
    layout(zoom);
    position({offsetX:(box.width-zoom*(x+x2))/2,offsetY:(box.height-zoom*(y+y2-2*scene.svg.viewBox.baseVal.y))/2});
  }
  function closeMenu(){menu?.remove();menu=null;}
  function popup(event,actions){
    closeMenu();
    menu=cabBox("menu");
    for(const [label,action] of actions){
      if(!action)continue;
      menu.append(cabButton(label,()=>{closeMenu();action();}));
    }
    if(!menu.childElementCount)return closeMenu();
    root.append(menu);
    menu.style.left=Math.max(0,Math.min(event.clientX,window.innerWidth-menu.offsetWidth-6))+"px";
    menu.style.top=Math.max(0,Math.min(event.clientY,window.innerHeight-menu.offsetHeight-6))+"px";
    menu.querySelector("button")?.focus({preventScroll:true});
  }
  function flush(){
    if(!dirty?.isConnected){dirty=null;return true;}
    if(dirty.dataset.model==="changed"){tell(w.dirty);return false;}
    dirty.requestSubmit();
    return !dirty?.isConnected;
  }
  document.addEventListener("click",event=>{
    if(!dirty||api.getState().screen!=="boards"||uiDialogDepth()||dirty.contains(event.target)||event.target.closest(".cab-title .cab-save,.cab-reset"))return;
    if(!flush()){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  document.addEventListener("pointerdown",event=>{
    if(menu&&!menu.contains(event.target))closeMenu();
  },true);
  function selectWire(source,index,bar=false){
    view.wire=index;
    view.bar=bar;
    wireList=index>=0?source.equipmentBoards.find(b=>b.id===boardId)?.design?.wires:null;
    if(index>=0){
      view.wires=true;
      if(!view.busOnly?.has(index))view.filter="";
    }
  }
  function clear(){
    closeMenu();
    frameMode=false;
    view.pin=view.trace=view.marked=view.results=null;
    view.indices=[];
    view.bundle=false;
    view.drawing=false;
    view.unit=null;
    view.units=[];
    selectWire(project,-1);
    root.dataset.pane="";
    tell("");
  }
  function changeBoard(id,nextKind){
    if(!flush()){head.querySelector("[name=board]").value=boardId;return;}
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
    view.units=units.length>1?units.map(id=>r.ids.get(id)||id):[];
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
  async function removeWire(bar=false){
    if(view.indices.length>1){
      const initial=project,id=boardId;
      const indices=[...view.indices].sort((a,b)=>b-a);
      const message=indices.map(i=>describeWire(wires()[i])).join("\n");
      if(!await uiConfirm({title:w.confirmWires,message,confirmLabel:w.deleteWire,cancelLabel:w.cancel})||project!==initial||id!==boardId)return;
      const next=structuredClone(draft);
      for(const i of indices)next.board.design.wires.splice(i,1);
      return commitNow(next);
    }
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
    if(event.shiftKey&&view.unit&&byId(id)?.railId&&byId(view.unit)?.railId===byId(id).railId){
      const row=cabinetInOrder(draft).filter(i=>i.railId===byId(id).railId).map(i=>i.unitId);
      const a=row.indexOf(view.unit),b=row.indexOf(id);
      return select(id,-1,reveal,row.slice(Math.min(a,b),Math.max(a,b)+1));
    }
    if(!(event.ctrlKey||event.metaKey)||!byId(id)?.railId)return select(id,-1,reveal);
    const same=view.unit&&byId(view.unit)?.railId===byId(id).railId;
    const ids=same?(view.units.length?view.units:[view.unit]):[];
    const units=ids.includes(id)?ids.filter(i=>i!==id):[...ids,id];
    select(units.at(-1)||null,-1,reveal,units);
  }
  function select(unit,index=-1,reveal=false,units=null,bar=false,options={}){
    if(!flush())return;
    clear();
    if(units?.length>1)view.units=units;
    view.unit=unit;
    selectWire(project,index,bar);
    Object.assign(view,options);
    if(view.results)wireList=project.equipmentBoards.find(b=>b.id===boardId)?.design?.wires;
    root.dataset.pane=unit||index>=0||view.results?"inspect":"";
    renderTools();
    draw();
    inspector();
    right.scrollTop=0;
    for(const node of left.querySelectorAll("[data-ref]"))node.classList.toggle("is-on",node.dataset.ref.startsWith("u")?chosen(node.dataset.ref.slice(1)):view.indices.includes(Number(node.dataset.ref.slice(1)))||node.dataset.ref==="w"+index);
    if((reveal||window.innerWidth<=990)&&scene){
      const target=scene.svg.querySelector(unit?'[data-unit="'+unit+'"]':'[data-wire="'+index+'"]');
      if(target)revealNode(target);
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
    dirty=null;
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
    view.edit=!!canEdit;
    view.editCombs=!!canEdit&&kind==="power";
    if(!view.editCombs)view.drawing=false;
    if(!draft||view.unit&&!byId(view.unit)||view.wire>=wires().length||wireList&&wireList!==current.design?.wires)clear();
    if(view.units.some(id=>!byId(id)))view.units=[];
    if(view.results&&wireList!==current?.design?.wires)clear();
    buses=cabinetBuses(draft||{board:{},items:[],rails:[]});
    if(view.filter&&!busKey()&&!(view.filter===w.dryContact&&hasDry())&&!wires().some(wire=>filterOf(wire.signal)===view.filter))view.filter="";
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
      head.append(cabButton(w.purchase,()=>cabOrderDialog(project,boardId,showResults)));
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
    view.busOnly=buses.get(busKey());
    tools.replaceChildren();
    for(const key of ["devices","wires"]){
      cabCheck(tools,w[key],view[key],value=>{
        view[key]=value;
        if(!view.wires&&!view.devices)view[key==="wires"?"devices":"wires"]=true;
        if(!view.wires&&view.wire>=0){select(null);return;}
        renderTools();draw();inspector();
      });
    }
    if(wires().some(wire=>wire.signal==="A"||wire.type===cabTwistedWire||cabDryTwists(draft,wire)))cabCheck(tools,w.pairs,view.pairs,value=>{
      view.pairs=value;view.wires=true;view.filter="";renderTools();draw();inspector();
    });
    if(wires().length)tools.append(cabSelect("filter",w.signal,[["",w.viewAll],...(hasDry()?[[w.dryContact,w.dryContact]]:[]),...[...new Set(wires().map(r=>filterOf(r.signal)))].sort().map(v=>[v,v]),...[...buses.keys()].map(v=>[busLabel(v),busLabel(v)])],view.filter,v=>{
      view.filter=v;view.wires=true;select(null);
    }));
    tools.append(cabBox("zoom",cabButton("−",()=>nav.zoomBy(1/1.24),"",w.smaller),cabButton("+",()=>nav.zoomBy(1.24),"",w.larger),
      cabButton(w.fit,()=>fit("fit")),cabButton("↔",()=>fit("width"),"",w.fitWidth)));
    if(view.trace||view.results)tools.append(cabButton(w.viewAll,()=>select(null),"is-on"));
    if(draft.items.length)tools.append(cabButton("⬚",()=>{frameMode=!frameMode;renderTools();tell(frameMode?w.frame:"");},frameMode?"is-on":"",w.frame));
    tools.append(cabButton("?",help,"",w.gestures));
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
      const key=cabinetSearch(query.trim());
      const sizeSearch=tab==="wires"&&query.trim().match(/^(\d+(?:[.,]\d+)?)\s*(мм|mm)[²2]?$/i);
      const matches=(...terms)=>!key||cabinetSearch(terms.join(" ")).includes(key);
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
            row.dataset.product=p.code;
            row.title+=" · "+w.placeDrag;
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
          if(sizeSearch){
            const section=cabinetCableData(project,wire).section;
            if(String(section).split(" / ").some(n=>cabinetSearch(n)===cabinetSearch(sizeSearch[1])))list.append(wireButton(wire,i));
            return;
          }
          if(matches(wire.comb&&w.comb,wire.comb,wire.label,wire.signal,wire.type,wire.section,wire.fromPin,wire.toPin,query&&cabinetCableData(project,wire).type,query&&cabinetCableData(project,wire).section,wire.start,wire.end,titleOf(wire.from),titleOf(wire.to),wire.cableId))list.append(wireButton(wire,i));
        });
      }
      if(!list.childElementCount)list.append(cabParagraph(!draft.items.length?w.empty:w.nothing));
      list.scrollTop=old;
    }
    search.addEventListener("keydown",event=>{
      if(event.key==="Enter"){event.preventDefault();list.querySelector(".cab-row")?.click();scroll.focus({preventScroll:true});}
      if(event.key==="Escape"){event.preventDefault();query=search.value="";populate();scroll.focus({preventScroll:true});}
    });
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
    const parked=wire.cableId&&/^IN\d+$/.test(wire.signal)&&cabParkedCore(project.routingLines?.find(l=>l.id===wire.lineId),wire.signal);
    const start=wire.combTap?w.comb:wire.from?titleOf(wire.from):wire.start,end=wire.to?titleOf(wire.to):parked?w.parkedCore:wire.end;
    const row=cabButton("",event=>pickWire(event,i,true),"cab-row"+(i===view.wire||view.indices.includes(i)?" is-on":""),wire.label||wire.signal);
    row.dataset.ref="w"+i;
    row.title=describeWire(wire);
    const mark=uiEl("b",{text:wire.signal});
    mark.style.borderLeft="5px solid "+cabinetColor(wire.signal);
    const pin=view.unit&&scene?.connections.assignments.get(wire);
    const local=pin&&(wire.from===view.unit?pin.from:pin.to)?.key;
    if(wire.core&&cabDryTwists(draft,wire))mark.textContent=wire.core+" · "+wire.signal;
    row.append(mark,uiEl("span",{text:(wire.comb?wire.comb+" · ":"")+(local?local+" → "+(wire.from===view.unit?end:start):start+" → "+end)}));
    return row;
  }
  function inspector(){
    right.replaceChildren();
    const item=byId(view.unit),wire=wires()[view.wire];
    const heading=cabBox("title",cabHeading(view.units.length?w.multi+" · "+view.units.length:item?item.device.tag:wire?((view.bar||wire.combTap)?w.comb:w.wire)+" · "+wire.signal:w.body),
      cabButton("×",()=>select(null),item||wire?"":"cab-hide",w.close));
    right.append(heading);
    if(view.results||view.trace){
      heading.querySelector("h4").textContent=view.results||w.showCircuit;
      right.append(cabButton(w.viewAll,()=>select(null)),cabButton(w.focus,focusSelection));
      for(const id of view.marked||[])right.append(cabButton(titleOf(id)+" · "+byId(id).title,()=>select(id,-1,true),"cab-row"));
      for(const i of view.trace)right.append(wireButton(wires()[i],i));
      if(!view.trace.size&&!view.marked?.length)overview();
    }else if(view.indices.length>1){
      heading.querySelector("h4").textContent=(view.bundle?w.wholeBus:w.wireGroup)+" · "+view.indices.length;
      const actions=cabBox("actions",cabButton(w.showCircuit,()=>trace(view.wire)));
      if(editable)actions.append(cabButton(w.common,()=>groupDialog(),"ui-btn--primary"),cabButton(w.deleteWire,()=>removeWire(),"ui-btn--danger"));
      right.append(actions);
      if(view.bundle){
        const info=cabinetCableData(project,wire);
        if(info.cable){
          right.append(cabHeading(info.cable.label),cabButton(w.findCable,()=>goCable(info.cable)));
        }
        cabFact(right,w.type,info.type);
        cabFact(right,w.section,info.section);
        right.append(cabParagraph(w.moveEnd));
        if(editable&&wire.bends)right.append(cabButton(w.autoPath,resetPath));
      }
      for(const i of view.indices)right.append(wireButton(wires()[i],i));
    }else if(view.units.length){
      if(editable&&design()){
        const buttons=cabBox("actions",cabButton(w.common,()=>groupDialog(),"ui-btn--primary"),cabButton(w.groupEdit,()=>groupDialog(true)),
          cabButton(w.number,numbering),lockButton());
        buttons.append(cabButton(w.copy,()=>duplicate(),"",w.copyHint));
        right.append(buttons);
      }
      right.append(cabParagraph(w.multiHint));
      const items=view.units.map(byId).sort((a,b)=>(a.startModule??a.positionMm)-(b.startModule??b.positionMm));
      for(const i of items)right.append(cabButton(i.device.tag+" · "+i.title.replace(i.device.tag+" · ",""),event=>pickUnit(event,i.unitId,true),"cab-row"));
      if(editable&&design())right.append(cabButton(w.remove,()=>removeDevice(item,project),"ui-btn--danger"));
    }else if(item&&view.pin){
      const links=wires().flatMap((c,i)=>["from","to"].some(k=>c[k]===item.unitId&&scene.connections.assignments.get(c)[k]?.key===view.pin)?[i]:[]);
      right.append(cabHeading(view.pin),cabButton(item.title,()=>select(item.unitId),"cab-row"));
      if(links.length)for(const i of links)right.append(wireButton(wires()[i],i));
      else right.append(cabParagraph(w.noPinLinks));
      if(editable)right.append(cabButton(w.pinOut,()=>{
        const start=scene.contacts.find(p=>p.unitId===item.unitId&&p.pin.key===view.pin);
        if(start)wireDialog(-1,cabinetOutlet(draft,start,design().outEdge||"bottom",null,scene.connections).manual);
      }));
      right.append(cabParagraph(w.pinDrag));
    }else if(item)deviceCard(item);
    else if(wire)wireCard(wire);
    else overview();
  }
  function sameRail(){return selectedIds().every(id=>byId(id)?.railId===byId(view.unit)?.railId);}
  function lockButton(){
    const locked=selectedIds().every(id=>byId(id).device.locked);
    return cabButton(locked?w.unlock:w.lock,()=>changeDevices({locked:!locked}));
  }
  function overview(){
    const d=design(),summary=cabinetSummary(draft);
    right.append(cabHeading(draft.board.label));
    if(editable&&d&&draft.items.length)right.append(cabButton(w.number,numbering));
    const review=d?cabinetReview(draft,scene.connections):[];
    if(review.length){
      const list=uiEl("details",{class:"cab-review"},[uiEl("summary",{text:w.review+" · "+review.length})]);
      for(const r of review){
        const c=wires()[r.i];
        const text=w[r.issue]+" · "+(c?describeWire(c):titleOf(r.unit)+" · "+r.pins.join(", "));
        list.append(cabButton(text,()=>select(r.unit||null,r.i??-1,true),"cab-row"));
      }
      right.append(list);
    }
    if(!d)right.append(cabParagraph(w.old,"cab-warn"));
    else{
      cabFact(right,w.phases,d.phases);
      if(d.inlet)right.append(cabParagraph(d.inlet));
    }
    cabFact(right,w.equipmentCount,draft.items.length);
    cabFact(right,w.related,wires().length);
    const entries=[...new Set(cabinetEdges(d,scene.width).values())];
    if(entries.length)cabFact(right,w.entryCount,[true,false].map(top=>w.edges[top?"top":"bottom"]+" "+entries.filter(e=>e.top===top).length).join(" · "));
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
      const unlinked=draft.items.filter(i=>!linked.has(i.unitId)&&cabinetProduct(i.device.code).style!=="spd"&&i.device.code!=="divider");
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
    const identification=cabBox("identity");
    right.append(identification);
    const connections=cabBox("connections");
    const advanced=cabBox("advanced");
    const titleNode=cabHeading(item.title);
    identification.append(titleNode);
    cabFact(advanced,w.code,p.label);
    cabFact(advanced,w.maker,p.make);
    if(p.url)advanced.append(uiEl("a",{text:w.manufacturer,attrs:{href:p.url,target:"_blank",rel:"noreferrer"}}));
    cabFact(advanced,w.address,p.ports);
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
      const lock=clamp?null:cabCheck(form,w.lock,!!device.locked);
      const reset=cabButton(w.resetChanges,()=>{dirty=null;inspector();tell("");},"cab-reset");
      actions.firstChild.classList.add("cab-save");
      actions.lastChild.textContent="+";
      actions.lastChild.setAttribute("aria-label",w.connect);
      actions.lastChild.title=w.connect;
      right.querySelector(".cab-title").insertBefore(actions,right.querySelector(".cab-title button"));
      const detailsBox=uiEl("details",{class:"cab-more"},[uiEl("summary",{text:w.details})]);
      const fields=cabBox("form");
      const preview=cabBox("replace");
      const primaryFields=[tag,rating,name,code].map(el=>el.closest("label"));
      fields.append(...form.children);
      detailsBox.append(fields,advanced,cabButton(w.spec,()=>openEquipmentMounting(api,item.unitId)));
      form.append(...primaryFields,preview,reset,connections,detailsBox);
      form.addEventListener("input",()=>{
        dirty=form;
        form.dataset.model=code.value!==device.code?"changed":"";
        form.classList.add("is-dirty");
      });
      form.addEventListener("keydown",event=>{
        if(event.key==="Escape"){event.preventDefault();event.stopPropagation();reset.click();scroll.focus({preventScroll:true});}
        if(event.key==="Enter"&&event.target.matches("input")){event.preventDefault();form.requestSubmit();}
      });
      let replacement;
      code.addEventListener("change",()=>{
        dirty=form;
        form.dataset.model=code.value!==device.code?"changed":"";
        preview.replaceChildren();
        replacement=null;
        if(code.value===device.code){
          name.value=titleNode.textContent=item.title;
          size.value=span;
          rating.value=device.rating||"";
          pinFields.forEach((f,i)=>{f.value=rows[i];});
          return;
        }
        replacement=cabinetReplacement(draft,item.unitId,code.value);
        const {target,mappings,lost,error}=replacement;
        const product=cabinetProduct(code.value);
        name.value=titleNode.textContent=product.label;
        size.value=product.barMm||product.width*(isMm?18:1);
        rating.value="";
        const updated=cabinetPinRows(target||{...item,device:{code:code.value}},rail?.busMount);
        pinFields.forEach((f,i)=>{f.value=updated[i];});
        if(target)phase.value=target.device.phase;
        preview.append(cabHeading(product.label+" · "+size.value+" "+(isMm?w.mm:w.module)),cabParagraph(updated.join(" / ")));
        if(mappings?.length)preview.append(cabParagraph(mappings.map(m=>m.join(" → ")).join("\n")));
        if(lost?.length)preview.append(cabParagraph(w.lost+" · "+lost.join(", "),"cab-error"));
        if(error)preview.append(cabParagraph(w[error],"cab-error"));
        preview.append(cabParagraph(w.replaceHint,"cab-warn"));
      });
      form.addEventListener("submit",event=>{
        event.preventDefault();
        if(!tag.value.trim()||draft.items.some(i=>i!==item&&i.device.tag===tag.value.trim())){tell(w.invalid);return;}
        if(replacement?.error)return tell(w[replacement.error]);
        const next=structuredClone(replacement?.next||draft),target=next.items.find(i=>i.unitId===item.unitId);
        if(lock)target.device.locked=lock.checked;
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
        if(saved===w.noChange){dirty=null;inspector();return;}
        if(saved!==true)tell(saved);
        else if(changed&&wires().length)tell(w.updateLinks);
      });
      right.append(form);
      right.append(cabButton(w.remove,()=>removeDevice(item,project),"ui-btn--danger"));
      if(!clamp)right.append(cabButton(w.copy,()=>duplicate(),"",w.copyHint));
      right.append(cabButton(w.replace,replacePicker,"",w.placeDrag));
    }else{
      right.append(advanced,connections);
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
    connections.append(cabHeading(w.connectedPins+" · "+attached.length));
    for(const {wire,i} of attached)connections.append(wireButton(wire,i));
    if(!attached.length)connections.append(cabParagraph(w.pinDrag));
    if(unit?.evidence?.source)right.append(cabParagraph(unit.evidence.source));
    const data=unit?.electrical?.inputSnapshot?.data;
    cabFact(right,strings.documentation.v,data?.voltageV);
    cabFact(right,strings.documentation.w,data?.powerW);
    cabFact(right,strings.equipmentBoards.lossW,unit?.thermal?.lossW);
  }
  function wireCard(wire){
    const index=view.wire,info=cabinetCableData(project,wire);
    const {cable,line,type,section,cores,nodes}=info;
    const tools=cabBox("actions",cabButton(w.showCircuit,()=>trace(index)),cabButton(w.focus,focusSelection));
    if(cable)tools.append(cabButton(w.findCable,()=>goCable(cable)));
    if(editable&&!wire.combTap&&!view.bar){
      tools.append(cabButton(w.change,()=>wireDialog(index),"ui-btn--primary"));
      if(wire.bends)tools.append(cabButton(w.autoPath,resetPath));
    }
    right.append(tools);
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
      const dry=cabDryTwists(draft,wire);
      cabFact(right,w.sheath,dry?w.pairs+" × "+dry.length+" · "+bundle.map(c=>c.signal).join("/"):bundle.length===4?"A/B + "+bundle[2].signal+"/GND":data?"A/B":bundle[0].signal+"/GND");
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
    cabFact(right,w.routing,wire.bends?w.manualPath:w.routes[wire.route||design().route]);
    cabFact(right,w.status,cable&&cabParkedCore(line,wire.signal)?w.parkedCore:cable?.status==="reserve"?w.reservePath:wire.auto?w.auto:w.manual);
    if(editable)right.append(cabButton(w.deleteWire,()=>removeWire(),"ui-btn--danger"));
    if(cable){
      right.append(cabParagraph(w.wireChanged),cabHeading(w.fromProject),cabParagraph(nodes.map(n=>n?.label||w.missing).join(" → ")));
      cabFact(right,w.cableCores,cores.map(c=>[c.label,c.color,c.function,c.sectionMm2&&c.sectionMm2+" "+w.mm2].filter(Boolean).join(" ")).join(" · "));
      if(cable.review?.note)right.append(cabParagraph(cable.review.note));
      for(const [i,w2] of wires().entries())if(i!==index&&!bundle?.includes(w2)&&w2.cableId===wire.cableId)right.append(wireButton(w2,i));
    }
    if(line){
      const cables=project.routingCables?.filter(c=>c.roles.some(r=>r.lineId===line.id))||[];
      const ends=new Map(project.routingNodes?.map(n=>[n.id,n.label]));
      right.append(cabHeading(w.cableList+" · "+cables.length));
      for(const c of cables)right.append(cabButton([c.label,c.profileSnapshot?.label,ends.get(c.from.nodeId)+" → "+ends.get(c.to.nodeId)].filter(Boolean).join(" · "),()=>goCable(c),"cab-row",w.findCable));
    }
  }
  function point(event){
    const matrix=scene.svg.getScreenCTM();
    return new window.DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
  }
  const touches=new Map();
  let hand=false,panId=null,suppress=false;
  let pendingProduct;
  let lastTap;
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
    closeMenu();
    pendingProduct=null;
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
    root.classList.remove("cab-placing");
    drag?.bar?.classList.remove("cab-trimming");
    drag=null;
  }
  // macOS may replace a primary Ctrl-click with contextmenu at mouse-down.
  // Wait for release on the drawing so a drag still uses the original set.
  root.addEventListener("contextmenu",event=>{
    if(!event.ctrlKey||event.button!==0){
      const target=event.target.closest("[data-unit],[data-wire],[data-ref]");
      if(!draft||!target||!flush())return;
      event.preventDefault();
      const {unit,wire,ref}=target.dataset;
      const id=unit||(ref?.startsWith("u")?ref.slice(1):null);
      const index=Number(wire??ref?.slice(1));
      if(id){
        if(!chosen(id))select(id);
        const locked=selectedIds().every(i=>byId(i).device.locked);
        const edit=editable&&design();
        popup(event,[[w.focus,focusSelection],[w.copy,edit&&byId(id)?.railId&&(()=>duplicate())],
          [w.replace,edit&&!view.units.length&&replacePicker],[w.common,edit&&view.units.length&&(()=>groupDialog())],
          [w.groupEdit,edit&&view.units.length&&(()=>groupDialog(true))],[w.ungroup,edit&&selectedIds().some(i=>byId(i).device.group)&&(()=>changeDevices({group:""}))],
          [locked?w.unlock:w.lock,edit&&byId(id)?.railId&&(()=>changeDevices({locked:!locked}))],
          [w.number,edit&&numbering],[w.remove,edit&&(()=>removeDevice(byId(id),project))]]);
      }else if(wires()[index]){
        if(!selectedWires().includes(index)||event.target.closest("[data-comb]"))pick(event);
        if(!selectedWires().includes(index))pickWire(event,index);
        const edit=editable&&design();
        popup(event,[[w.showCircuit,()=>trace(index)],[w.focus,focusSelection],
          [w.change,edit&&!view.bar&&!wires()[index].combTap&&(()=>view.indices.length?groupDialog():wireDialog(index))],
          [w.autoPath,edit&&wires()[index].bends&&resetPath],
          [view.bar?w.combRemove:w.deleteWire,edit&&(()=>removeWire(view.bar))]]);
      }
      return;
    }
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
    const corner=event.target.closest("[data-end],[data-segment]");
    const section=event.target.closest("[data-wire]");
    const base={initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
    if(!hand&&event.button===0&&!touch){
      if((frameMode||event.shiftKey&&!event.target.closest("[data-unit],[data-wire]")&&!scene.contact(pt))&&!view.drawing){
        drag={...base,frame:pt};
        return;
      }
      if(editable&&view.wire>=0&&!view.bar&&!view.trace&&!view.drawing){
        const index=view.wire,wire=wires()[index],path=scene.paths.get(wire);
        if(corner?.dataset.end){
          drag={...base,index,end:corner.dataset.end,path};
          return;
        }
        if(path&&(!view.indices.length||view.bundle)&&!event.ctrlKey&&!event.metaKey&&
          (corner||Number(section?.dataset.wire)===index&&!event.target.closest("[data-comb]")&&!scene.contact(pt)&&(!scene.busLines.has(wire)||view.bundle||!view.pairs))){
          const seg=corner?Number(corner.dataset.segment):closestSegment(path,pt);
          drag={...base,index,path,seg,pt,handle:!!corner};
          return;
        }
      }
    }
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
    drag={unit,offset,bar,comb,copy:event.altKey&&!comb,initial:project,x:event.clientX,y:event.clientY,id:event.pointerId};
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
    const sleeve=document.elementFromPoint(event.clientX,event.clientY)?.closest("[data-sleeve]");
    const peer=scene.svg.contains(sleeve)?wires()[Number(sleeve.dataset.wire)]:null;
    const edge=!target&&p.x>=0&&p.x<=scene.width&&(
      peer?(p.y<scene.caseHeight/2?"top":"bottom"):p.y<=45&&p.y>=-182?"top":
      p.y>=scene.caseHeight-45&&p.y<=scene.caseHeight+182?"bottom":null);
    const plan=target?cabinetLink(draft,start,target,event.shiftKey,scene.connections):
      edge?cabinetOutlet(draft,start,edge,peer,scene.connections):null;
    drag.face?.remove();
    const at=edge?{x:p.x,y:edge==="top"?18:scene.caseHeight-18}:p;
    drag.face=scene.lead(start,target||at,plan);
    const describe=t=>titleOf(t.unitId)+" "+t.pin.key;
    const hint=!plan?w.pinDrag:plan.error?plan.error==="incompatible"?w.pinBlocked:w[plan.error]:
      edge?(peer?.cableId?"К-"+peer.cableId:w.pinOut)+" · "+w.edges[edge]:plan.manual?w.pinTarget:plan.extra.map(wire=>wire.signal).join(" / ")+" · "+plan.extra[0].type;
    drag.ghost.textContent=describe(start)+(target?" → "+describe(target):"")+" · "+hint;
    positionGhost(event,!!plan?.error);
    return plan;
  }
  function isDouble(event,i,kind){
    if(event.ctrlKey||event.metaKey||event.shiftKey){lastTap=null;return false;}
    const now={i,kind,at:event.timeStamp,x:event.clientX,y:event.clientY};
    const same=lastTap&&lastTap.i===i&&lastTap.kind===kind&&now.at-lastTap.at<460&&Math.hypot(now.x-lastTap.x,now.y-lastTap.y)<6;
    lastTap=same?null:now;
    return same;
  }
  function busAt(event){
    const target=document.elementFromPoint(event.clientX,event.clientY);
    const bus=target?.closest("[data-sheath]")?.closest("[data-bus]");
    return bus?Number(bus.dataset.wire):null;
  }
  function closestSegment(path,p){
    let best=0,distance=Infinity;
    for(let i=0;i<path.length-1;i++){
      const [x,y]=path[i],dx=path[i+1][0]-x,dy=path[i+1][1]-y;
      const t=Math.min(1,Math.max(0,((p.x-x)*dx+(p.y-y)*dy)/(dx*dx+dy*dy||1)));
      const d=Math.hypot(p.x-x-t*dx,p.y-y-t*dy);
      if(d<distance){distance=d;best=i;}
    }
    return best;
  }
  function setPath(bends){
    const next=structuredClone(draft);
    for(const i of selectedWires()){
      const c=next.board.design.wires[i];
      if(bends)c.bends=bends;
      else delete c.bends;
      c.auto=false;
    }
    const index=view.wire,whole=view.bundle;
    const result=save(next,index);
    if(result!==true)tell(result);
    else if(whole)pickWire({},index,false,true);
  }
  function resetPath(){setPath(null);}
  function replacePicker(){
    const id=view.unit;
    const body=cabBox("picker"),list=cabBox("rows");
    const search=equipmentUiInput("","replace-search",{placeholder:w.search,type:"search"});
    body.append(search,list);
    const modal=uiModal({title:w.replace+" · "+titleOf(id),body,actions:[cabButton(w.cancel,()=>modal.close())]});
    const old=cabinetProduct(byId(id).device.code);
    const refresh=()=>{
      list.replaceChildren();
      for(const p of cabinetCatalog){
        const label=p.make+" · "+p.label;
        if(p.code===old.code||!!p.external!==!!old.external||!!p.barMm!==!!old.barMm||(p.style==="clamp")!==(old.style==="clamp")||
          !cabinetSearch(label+" "+p.code).includes(cabinetSearch(search.value)))continue;
        list.append(cabButton(label+" · "+(p.barMm?p.barMm+" "+w.mm:p.width+w.module),()=>{
          modal.close();switchModel(id,p.code);
        },"cab-row"));
      }
    };
    refresh();
    search.addEventListener("input",refresh);
    search.focus();
  }
  // Start capture only after crossing the threshold. A normal click still
  // places the item at the first free position.
  left.addEventListener("pointerdown",event=>{
    const row=event.target.closest("[data-product]");
    if(!row||event.button!==0||event.pointerType==="touch"||!editable||!design())return;
    pendingProduct={product:row.dataset.product,x:event.clientX,y:event.clientY,id:event.pointerId,initial:project};
  });
  document.addEventListener("pointermove",event=>{
    if(!pendingProduct||pendingProduct.id!==event.pointerId||!(event.buttons&1)||Math.hypot(event.clientX-pendingProduct.x,event.clientY-pendingProduct.y)<6)return;
    const selected=pendingProduct;
    pendingProduct=null;
    if(!flush())return;
    drag={...selected,initial:project,active:true,ghost:uiEl("div",{class:"cab-ghost"})};
    stage.append(drag.ghost);
    root.classList.add("cab-placing");
    scroll.setPointerCapture(event.pointerId);
    previewMove(event);
  },true);
  document.addEventListener("pointerup",()=>{pendingProduct=null;},true);
  function productPlan(event,p){
    const {rail,x}=scene.locate(p.x,p.y);
    const code=drag.product,product=cabinetProduct(code);
    const bus=busAt(event);
    const next=structuredClone(draft);
    if(bus!=null&&product.rtu){
      const item=cabinetAdd(next,code);
      if(!item)return {error:"noRoom"};
      const cable=next.board.design.wires[bus];
      item.device.bus=byId(cable.to)?.device.bus||byId(cable.from)?.device.bus||"1";
      const plan=cabinetInsertBus(next,bus,item.unitId);
      return {...plan,insert:true,unit:item.unitId};
    }
    const hit=[...scene.slots].find(([,s])=>p.x>=s.x&&p.x<s.x+s.w&&p.y>=s.y&&p.y<=s.y+s.h);
    if(hit){
      const id=hit[0];
      if(drag.hover?.replace===id)return drag.hover;
      const plan=cabinetReplacement(draft,id,code);
      return drag.hover={...plan,replace:id,label:w.replace+" · "+titleOf(id)};
    }
    const box=visibleBox();
    if(event.clientX<box.left||event.clientY<box.top||event.clientX>box.left+box.width||event.clientY>box.top+box.height)return {error:"conflict"};
    const item=cabinetAdd(next,code);
    if(!item)return {error:"noRoom"};
    const auto=product.style==="clamp"||product.barMm&&!draft.rails.some(r=>r.busMount)||product.external&&!rail?.externalRack;
    if(!auto&&!cabinetMove(next,item,rail,x))return {error:"conflict"};
    if(item.device.spdAuto)cabinetConnectSpd(next,item);
    return {next,unit:item.unitId,target:item,label:product.label+(rail&&!auto?" · "+rail.label+" · "+(x+1):"")};
  }
  function previewEdit(event,p){
    drag.face?.remove();
    let plan;
    if(drag.product){
      plan=productPlan(event,p);
      if(plan.target){
        const item=plan.target,rail=draft.rails.find(r=>r.id===item.railId);
        if(rail)drag.face=scene.preview({moves:[{item:{...item,unitId:"~preview"},rail,x:cabinetPosition(item,rail).x}],next:!plan.error});
      }
    }else if(drag.frame){
      const {face,units}=scene.frame(drag.frame,p);
      drag.face=face;
      plan={units,label:w.multi+" · "+units.length};
    }else if(drag.end){
      const target=scene.contact(p,true);
      plan=target?cabinetReconnect(draft,drag.index,drag.end,target,event.shiftKey,view.bundle):{error:"moveEnd"};
      const at=target||p;
      const pts=drag.path.map(point=>[...point]);
      const first=drag.end==="from",k=first?0:pts.length-1;
      pts[k]=[at.x,at.y];
      if(pts.length>2)pts[first?1:k-1][0]=at.x;
      drag.face=scene.previewPath(pts,!plan.error);
      if(target)plan.label=titleOf(target.unitId)+" · "+target.pin.key+(plan.moved?.length>1?" × "+plan.moved.length:"");
    }else{
      const bends=cabinetBend(drag.path,drag.seg,[Math.min(scene.width,Math.max(0,p.x)),Math.min(scene.caseHeight,Math.max(0,p.y))]);
      if(bends)drag.face=scene.previewPath([drag.path[0],...bends,drag.path.at(-1)]);
      plan=bends?{bends,label:w.manualPath}:{error:"invalid"};
    }
    drag.ghost.textContent=[plan.label||(plan.insert?w.splitBus:""),plan.error?w[plan.error]:""].filter(Boolean).join(" · ");
    positionGhost(event,!!plan.error);
    return plan;
  }
  function finishEdit(g,plan,event){
    if(!g.active){
      if(g.frame){frameMode=false;renderTools();tell("");return;}
      suppress=true;
      if(g.end){
        const pin=scene.contact(g.pt||point(event),true);
        if(pin)pinCard(pin);
      }else if(g.seg!=null){
        const kind=g.handle&&!(lastTap?.kind==="wire"&&event.timeStamp-lastTap.at<460)?"handle":"wire";
        if(!isDouble(event,g.index,kind))return;
        if(kind==="handle"){
          const bends=cabinetBend(g.path,g.seg,[g.pt.x,g.pt.y],true);
          if(bends)setPath(bends);
        }else trace(g.index);
      }
      return;
    }
    if(g.copy)return duplicate(g.plan);
    if(g.frame)return select(plan.units.at(-1)||null,-1,false,plan.units);
    if(plan?.replace)return switchModel(plan.replace,g.product);
    const change=g.insert||plan;
    if(!change||change.error)return tell(w[change?.error]||w.conflict);
    if(g.insert||plan.insert){
      const id=g.unit||plan.unit;
      const name=u=>change.next.items.find(i=>i.unitId===u).device.tag;
      const lines=[w.splitHint,...change.added.map(c=>name(c.from)+" "+(c.fromPin||c.start)+" → "+name(c.to)+" "+(c.toPin||c.end))];
      return cabReviewDialog(w.splitBus,change.next,[id],g.initial,lines,()=>save(change.next,-1,id,g.initial));
    }
    if(g.product)return commitNow(plan.next,-1,plan.unit);
    if(g.end){
      const whole=view.bundle&&!event.shiftKey;
      commitNow(plan.next,g.index);
      if(whole)pickWire({},g.index,false,true);
    }else if(plan.bends)setPath(plan.bends);
  }
  function previewMove(event){
    const p=point(event);
    if(drag.frame||drag.end||drag.seg!=null||drag.product)return previewEdit(event,p);
    if(drag.anchor)return previewRange(event,p);
    if(drag.pin)return previewLead(event,p);
    const {rail,x}=scene.locate(p.x,p.y);
    const start=x-drag.offset;
    const item=byId(drag.unit);
    const together=!!(!drag.comb&&event.shiftKey&&item.device.group);
    const bus=!drag.comb&&!drag.copy&&busAt(event);
    if(bus!=null&&bus!==false&&cabinetProduct(item.device.code).rtu){
      drag.face?.remove();
      const plan=cabinetInsertBus(draft,bus,drag.unit);
      drag.insert=plan;
      drag.key=null;
      drag.ghost.textContent=plan.error?w[plan.error]:w.splitBus;
      positionGhost(event,!!plan.error);
      if(plan.next)drag.face=scene.previewPath(scene.paths.get(wires()[bus]));
      return plan.next;
    }
    drag.insert=null;
    const key=[rail?.id,start,together].join("/");
    if(drag.key!==key){
      drag.face?.remove();
      drag.units=!together&&view.units.includes(drag.unit)?view.units:[];
      if(drag.units.length&&!sameRail())drag.plan=cabinetTranslate(draft,drag.units,item,rail,start,drag.copy);
      else if(drag.copy)drag.plan=cabinetDuplicate(draft,drag.units.length?drag.units:[drag.unit],drag.unit,rail,start);
      else drag.plan=drag.comb?cabinetCombDrop(draft,drag.comb,rail,start,x):cabinetDrop(draft,item,rail,start,drag.units,together,x);
      if(drag.comb)drag.units=drag.plan.units;
      drag.face=scene.preview(drag.plan,drag.bar,drag.comb);
      drag.key=key;
    }
    const {moves,swap,next}=drag.plan;
    const first=Math.min(...moves.filter(m=>!m.back).map(m=>m.x));
    const at=rail?.capacityModules?first+1:Math.round(first*(rail?.modulePitchMm||18))+" "+w.mm;
    const label=drag.copy?w.copy+" · ":next&&swap?w.swap+" ↔ "+moves.filter(m=>m.back).map(m=>m.item.device.tag).join(", ")+" · ":"";
    drag.ghost.textContent=next?label+rail.label+" · "+at:moves.some(m=>m.item.device.locked)?w.locked:w.conflict;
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
      if(dirty){drop();suppress=true;flush();return;}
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
    const units=drag.units,gesture=drag;
    drop();
    if(project!==initial)return;
    if(gesture.frame||gesture.end||gesture.seg!=null||gesture.product||gesture.insert||gesture.copy&&active){
      return finishEdit(gesture,next,event);
    }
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
      if(pin){suppress=true;pinCard(pin);}
      else if(ctrlClick){suppress=true;pickUnit(ctrlClick,unit);}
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
    if(!next)return tell(gesture.plan?.moves.some(m=>m.item.device.locked)?w.locked:w.conflict);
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
    else if(target?.dataset.wire){
      const i=Number(target.dataset.wire);
      if(target.closest("[data-comb]"))select(null,i,false,null,true);
      else if(isDouble(event,i,"wire"))trace(i);
      else pickWire(event,i,false,!!event.target.closest("[data-sheath]"));
    }
    else select(null);
  }
  scroll.addEventListener("click",event=>{
    if(suppress&&event.detail){suppress=false;return;}
    pick(event);
  });
  scroll.addEventListener("keydown",event=>{
    if(event.target.closest("[data-wire],[data-unit]")&&["Enter"," "].includes(event.key)){event.preventDefault();pick(event);}
  });
  function nudge(key){
    const item=byId(view.unit);
    if(!item?.railId)return;
    const r=draft.rails.findIndex(row=>row.id===item.railId),source=draft.rails[r];
    const y=key==="ArrowUp"?-1:key==="ArrowDown"?1:0;
    const row=draft.rails[r+y];
    const dx=key==="ArrowLeft"?-1:key==="ArrowRight"?1:0;
    const x=cabinetPosition(item,source).x+dx/(item.spanMm?source.modulePitchMm||18:1);
    const plan=sameRail()?cabinetDrop(draft,item,row,x,view.units):cabinetTranslate(draft,view.units,item,row,x);
    if(!plan.next)return tell(item.device.locked?w.locked:w.conflict);
    if(cabinetCombs(plan.next).invalid.length>cabinetCombs(draft).invalid.length)return tell(w.combLost);
    const result=save(plan.next,-1,view.unit,project,view.units);
    if(result!==true)tell(result);
    else revealNode(scene.svg.querySelector('[data-unit="'+view.unit+'"]'));
  }
  document.addEventListener("keydown",event=>{
    if(event.defaultPrevented||!draft||api.getState().screen!=="boards"||uiDialogDepth()||event.isComposing)return;
    if(event.target.isContentEditable||event.target.closest?.("input,textarea,select,[role=textbox]"))return;
    if(event.key==="Escape"){
      if(menu){event.preventDefault();closeMenu();return;}
      if(dirty){dirty=null;inspector();tell("");return;}
      const moving=drag?.active;
      reset();
      if(view.drawing)combMode(false);
      else if(!moving)select(null);
      event.stopPropagation();
      return;
    }
    if(event.altKey||drag||panId!==null||touches.size)return;
    const shortcut=event.metaKey||event.ctrlKey;
    if(shortcut&&event.code==="KeyF"){
      event.preventDefault();
      showTab(tab);
      const search=left.querySelector("input");
      search?.focus();search?.select();return;
    }
    if(!shortcut&&event.code==="KeyF"){
      event.preventDefault();focusSelection();return;
    }
    if(editable&&design()&&view.unit){
      if(shortcut&&["KeyD","KeyG"].includes(event.code)){
        event.preventDefault();
        if(!event.repeat&&flush())event.code==="KeyD"?duplicate():groupDialog(true);
        return;
      }
      if(!shortcut&&event.key.startsWith("Arrow")){
        event.preventDefault();
        if(flush())nudge(event.key);
        return;
      }
    }
    if(shortcut)return;
    if(["Delete","Backspace"].includes(event.key)&&editable&&design()&&!view.pin&&(view.unit||wires()[view.wire])){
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
