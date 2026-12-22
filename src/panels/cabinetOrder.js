import {strings} from "../strings.js";
import {uiEl,uiModal} from "./ui.js";
import {cabButton,cabCheck,cabNumber} from "./cabinetForms.js";
import {cabinetPurchase,cabinetOrder,cabinetTotals} from "../cabinetPurchase.js";
import {cabinetWorkbook} from "../cabinetWorkbook.js";
import {projectFileBase} from "../projectFile.js";
import {exportDownload} from "../exporter.js";

export function cabOrderDialog(project,boardId,locate){
  const w=strings.cabinet,form=uiEl("div",{class:"cab-form"});
  const scope=uiEl("div",{class:"cab-scope",attrs:{role:"group","aria-label":w.purchaseScope}});
  const boards=project.equipmentBoards;
  const checks=boards.map(b=>cabCheck(scope,b.label,b.id===boardId,refresh));
  if(checks.length>1){
    scope.append(cabButton(w.purchaseAll,()=>{
      checks.forEach(c=>{c.checked=true;});
      refresh();
    },"",w.purchaseScopeHint));
  }
  form.append(scope);
  const extra=cabNumber(form,w.purchaseExtra,"extra",10,0,100);
  const hint=uiEl("p",{text:w.purchaseHint});
  const message=uiEl("p",{class:"cab-warn",attrs:{role:"status"}});
  const list=uiEl("div",{class:"cab-orders"});
  form.append(hint,message,list);
  const download=cabButton(w.purchaseExcel,async()=>{
    if(!report||!extra.reportValidity())return;
    download.disabled=true;
    try{
      const blob=await cabinetWorkbook(project.name,report,Number(extra.value));
      exportDownload(blob,projectFileBase(project)+" — "+w.purchaseTitle+".xlsx");
    }catch{message.textContent=w.purchaseFail;}
    finally{download.disabled=!report;}
  },"ui-btn--primary");
  const modal=uiModal({title:w.purchaseTitle,body:form,actions:[cabButton(w.close,()=>modal.close()),download]});
  modal.card.classList.add("cab-modal","cab-order");
  let report,timer;
  function refresh(){
    clearTimeout(timer);
    const ids=boards.filter((b,i)=>checks[i].checked).map(b=>b.id);
    report=null;
    download.disabled=true;
    list.replaceChildren();
    message.textContent=ids.length?w.purchaseLoading:w.purchaseScope;
    if(ids.length)timer=setTimeout(()=>{
      if(!form.isConnected)return;
      try{
        report=cabinetPurchase(project,ids);
        const journal=report.rows.some(r=>r.kind==="journal");
        hint.textContent=[w.purchaseHint,w.purchaseLimit,journal?w.purchaseJournal:""].join(" ");
        message.textContent=report.warnings.join("\n");
        render();
      }catch{message.textContent=w.purchaseFail;}
    },50);
  }
  function render(){
    if(!report)return;
    const valid=extra.validity.valid;
    download.disabled=!valid;
    const cell=(tag,text,cls)=>uiEl(tag,{text,class:cls});
    const table=uiEl("table"),head=uiEl("thead"),body=uiEl("tbody");
    head.append(uiEl("tr",{},[w.purchaseHeader[1],w.purchaseHeader[4],w.purchaseHeader[5],w.purchaseHeader[6]].map(s=>cell("th",s))));
    let last;
    for(const row of report.rows){
      if(row.kind!==last)body.append(uiEl("tr",{},[uiEl("th",{text:row.label,attrs:{colspan:4}})]));
      last=row.kind;
      const cells=cabinetOrder(row,Number(extra.value));
      const amount=n=>typeof n==="number"?n.toLocaleString("ru-RU")+" "+row.unit:n;
      const name=cell("td",cabTitle(row));
      if(locate&&row.targets.length){
        const ids=[...new Set(row.targets.map(t=>t.board))];
        name.replaceChildren(...ids.map(id=>{
          const hits=row.targets.filter(t=>t.board===id);
          const title=cabTitle(row)+(ids.length===1?"":" · "+boards.find(b=>b.id===id).label);
          const show=cabButton(title,()=>{
            modal.close();
            locate(id,hits.flatMap(t=>t.units||[]),hits.flatMap(t=>t.wires||[]),title);
          },"cab-order-link",w.locate);
          return show;
        }));
      }
      if(row.note)name.append(cell("small",row.note));
      body.append(uiEl("tr",{},[name,cell("td",amount(row.base??w.purchaseUnknown)),
        cell("td",valid||last!=="wire"?amount(cells[5]):"—"),cell("td",row.ref)]));
    }
    const totals=uiEl("tbody",{class:"cab-totals"});
    totals.append(uiEl("tr",{},[uiEl("th",{text:w.purchaseTotal,attrs:{colspan:4}})]));
    for(const g of cabinetTotals(report,Number(extra.value))){
      const amount=n=>n.toLocaleString("ru-RU")+" "+g.unit;
      totals.append(uiEl("tr",{},[cell("td",g.name),cell("td",amount(g.base)),
        cell("td",valid||g.kind!=="wire"?amount(g.buy):"—"),cell("td","")]));
    }
    table.append(head,body,totals);
    list.replaceChildren(table);
  }
  function cabTitle(row){return [row.name,row.spec].filter(Boolean).join(" · ");}
  extra.addEventListener("input",render);
  refresh();
}
