import {cabinetMove,cabinetPosition,cabinetSize,cabinetWireIssue} from "./cabinet.js";
import {cabinetProduct} from "./cabinetCatalog.js";
import {cabinetConnections,cabinetPorts,cabinetPairs} from "./cabinetPorts.js";
import {cabinetCombs} from "./cabinetCombs.js";
import {cabContact} from "./cabinetLink.js";

export function cabinetSearch(value){
  const letters={"а":"a","в":"b","е":"e","к":"k","м":"m","н":"h","о":"o","р":"p","с":"c","т":"t","у":"y","х":"x"};
  return String(value).toLowerCase().replace(/в[эе]лрок/g,"welrok").replace(/(\d),(?=\d)/g,"$1.")
    .replace(/[\s‐‑–—_-]+/g,"").replace(/[авекмнорстух]/g,c=>letters[c]);
}

export function cabinetInOrder(draft,ids){
  const rows=new Map(draft.rails.map((r,i)=>[r.id,i]));
  return draft.items.filter(i=>!ids||ids.includes(i.unitId)).sort((a,b)=>
    (rows.get(a.railId)??Infinity)-(rows.get(b.railId)??Infinity)||
    (a.startModule??a.positionMm??0)-(b.startModule??b.positionMm??0));
}

function cabItemTag(item,tag){
  const old=item.device.tag;
  if(item.title===old||item.title.startsWith(old+" "))item.title=tag+item.title.slice(old.length);
  item.device.tag=tag;
}

// Renumber only numeric suffixes. Keep the user's separators and skip all
// unselected designations, including those on other rails.
export function cabinetRenumber(draft,ids,first=1){
  const next=structuredClone(draft),moves=[];
  const selected=cabinetInOrder(next,ids).filter(i=>/\d+$/.test(i.device.tag));
  const taken=new Set(next.items.filter(i=>!selected.includes(i)).map(i=>i.device.tag));
  const counts=new Map();
  for(const item of selected){
    const from=item.device.tag,tail=from.match(/\d+$/)[0],prefix=from.slice(0,-tail.length);
    let n=counts.get(prefix)??first,to;
    do{to=prefix+String(n++).padStart(tail.startsWith("0")?tail.length:1,"0");}while(taken.has(to));
    counts.set(prefix,n);
    taken.add(to);
    if(from===to)continue;
    cabItemTag(item,to);
    moves.push({from,to});
  }
  return {next,moves};
}

// Copy mechanical settings only. Project lines, cable references, unique
// identifiers, old group membership and installed wiring belong to originals.
export function cabinetDuplicate(draft,ids,anchor,rail,x){
  const members=cabinetInOrder(draft,ids),source=members.find(i=>i.unitId===anchor);
  if(!source?.railId||members.some(i=>i.railId!==source.railId))return null;
  const origin=draft.rails.find(r=>r.id===source.railId);
  const next=structuredClone(draft);
  const taken=new Set(next.items.map(i=>i.device.tag));
  const copies=members.map((i,k)=>{
    const device=structuredClone(i.device);
    const copy={device,title:i.title,orientation:i.orientation||"horizontal",unitId:"~copy"+k,railId:i.railId};
    if(i.spanMm!=null)copy.spanMm=i.spanMm;
    else copy.spanModules=i.spanModules;
    const prefix=device.tag.replace(/\d+$/,"")||cabinetProduct(device.code).prefix+"-";
    const tail=device.tag.match(/\d+$/)?.[0]||"00";
    let n=1,tag;
    do{tag=prefix+String(n++).padStart(tail.startsWith("0")?tail.length:1,"0");}while(taken.has(tag));
    taken.add(tag);
    cabItemTag(copy,tag);
    for(const key of ["lineId","extraLineIds","locked","pin","address","spdAuto"])delete device[key];
    device.group="";
    return copy;
  });
  const units=copies.map(i=>i.unitId);
  const offsets=members.map(i=>cabinetPosition(i,origin).x-cabinetPosition(source,origin).x);
  function tryAt(target,start){
    const moves=members.map((item,k)=>({item,rail:target,x:start+offsets[k]}));
    const fits=target&&!!target.externalRack===!!origin.externalRack&&copies.every((c,k)=>cabinetMove(next,c,target,moves[k].x));
    if(fits)next.items.push(...copies);
    return {next:fits?next:null,moves,units,unit:units[members.indexOf(source)]};
  }
  if(x!=null)return tryAt(rail,x);
  for(const target of [origin,...draft.rails.filter(r=>r!==origin)]){
    for(let n=0;n<Math.min(cabinetSize(target),500);n++){
      const plan=tryAt(target,n-offsets[0]);
      if(plan.next)return plan;
    }
  }
  return null;
}

export function cabinetReplacement(draft,id,code){
  const next=structuredClone(draft),target=next.items.find(i=>i.unitId===id);
  const p=cabinetProduct(code),old=cabinetProduct(target.device.code);
  const rail=draft.rails.find(r=>r.id===target.railId);
  const fail={error:"incompatible"};
  if(p.code!==code||!!p.external!==!!old.external||!!p.barMm!==!!rail?.busMount||
    (p.style==="clamp")!==(old.style==="clamp")||p.multi&&draft.board.design.phases<3)return fail;
  const before=cabinetConnections(draft),wires=next.board.design.wires;
  const original=draft.board.design.wires;
  const span=p.barMm||(target.spanMm!=null?p.width*18:p.width);
  if(target.device.locked)return {error:"locked"};
  if(rail){
    if(target.spanMm!=null)target.spanMm=span;
    else target.spanModules=span;
    if(!cabinetMove(next,target,rail,cabinetPosition(target,rail).x))return {error:"conflict"};
  }
  target.title=p.label;
  const device=target.device;
  Object.assign(device,{code,pins:null,phase:p.multi?"3L":device.phase==="3L"?"":device.phase||"",bus:p.rtu?device.bus||"1":""});
  if(p.style!==old.style||p.code!==old.code)device.rating="";
  if(p.style!=="spd")delete device.spdAuto;
  if(p.make!==old.make)delete device.display;
  const ports=cabinetPorts(target,rail?.busMount);
  const mappings=[],lost=[];
  for(const [index,w] of wires.entries())for(const end of ["from","to"]){
    if(w[end]!==id)continue;
    const pin=before.assignments.get(original[index])[end];
    const candidates=pin?ports.filter(q=>q.name===pin.name&&q.side===pin.side):[];
    const match=candidates.find(q=>q.key===pin.key)||(candidates.length===1?candidates[0]:null);
    const key=pin?.key||w[end+"Pin"]||w.signal;
    if(match){
      if(w[end+"Pin"]||match.key!==pin.key)w[end+"Pin"]=match.key;
      mappings.push([key,match.key]);
    }else if(w.signal!=="PATH")lost.push(key);
  }
  const bad=cabinetCombs(next).invalid.some(w=>w.to===id||w.from===id);
  const conflict=wires.some((w,i)=>(w.to===id||w.from===id)&&cabinetWireIssue(next,w,i));
  return {next,target,span,mappings,lost,error:bad?"combConflict":lost.length||conflict?"incompatible":null};
}

const cabDataSignal=s=>s==="A"||s==="B";
const cabPowerSignal=s=>["DC","+24V","+12V","GND"].includes(s);
function cabAllowedSignal(item,port,signal){
  const {signal:kind}=cabContact(item,port);
  if(!kind)return !cabDataSignal(signal)&&!cabPowerSignal(signal);
  if(kind==="DC")return ["DC","+24V","+12V"].includes(signal);
  if(kind==="L")return /^L[123]$/.test(signal);
  if(kind==="IN")return /^IN\d*$/.test(signal);
  return kind===signal;
}

// A reconnect changes just the selected end. Do not auto-allocate a
// different destination, discard cable metadata or detach a comb tooth.
export function cabinetReconnect(draft,index,end,target,single=false,whole=false){
  const wires=draft.board.design.wires,wire=wires[index],fail={error:"incompatible"};
  if(!target||!wire?.[end]||wire.combTap||wire.comb&&end==="to")return fail;
  const other=end==="from"?"to":"from";
  const c=cabinetConnections(draft),entry=c.data.get(target.unitId);
  const pin=entry?.ports.find(p=>p.key===target.pin.key);
  if(!pin||wire[other]===target.unitId&&wire.from!==wire.to)return fail;
  const bundle=cabinetPairs(draft,c).get(wire);
  let group=[wire];
  if(bundle&&!single&&(cabDataSignal(wire.signal)||cabPowerSignal(wire.signal)))group=whole?bundle:bundle.filter(w=>cabDataSignal(w.signal)===cabDataSignal(wire.signal));
  if(wire.comb)group=wires.filter(w=>w.combSet===wire.combSet&&w.signal===wire.signal&&!w.combTap);
  const next=structuredClone(draft),list=next.board.design.wires;
  const mate=cabContact(entry,pin).mate;
  const moved=[];
  for(const src of group){
    const i=wires.indexOf(src),w=list[i];
    let port=src===wire||wire.comb?pin:mate;
    if(whole&&cabPowerSignal(src.signal)!==cabPowerSignal(wire.signal)){
      const choices=entry.ports.filter(q=>q.side===pin.side&&cabAllowedSignal(entry,q,src.signal));
      // Follow the same bank on modules with repeated V+ GND A B.
      const rows=entry.ports.filter(q=>q.side===pin.side&&cabAllowedSignal(entry,q,wire.signal));
      if(!choices.length||choices.length!==rows.length)return fail;
      port=choices[rows.indexOf(pin)];
    }
    const current=c.assignments.get(src);
    const compatible=port&&current[end]&&port.side===current[end].side&&
      (port.name===current[end].name||/^K\d+_(NO|NC|C)$/.test(port.name)&&port.name.replace(/\d+/,"")===current[end].name.replace(/\d+/,""));
    if(!port||!compatible&&!cabAllowedSignal(entry,port,src.signal))return fail;
    if(current[end]!==port&&(entry.bus||entry.item.device.code==="phaseBlock")&&c.uses.has(port))return fail;
    if(current[other]&&wires.some(r=>!group.includes(r)&&
      Object.values(c.assignments.get(r)).includes(port)&&Object.values(c.assignments.get(r)).includes(current[other])))return {error:"duplicated"};
    Object.assign(w,{[end]:target.unitId,[end+"Pin"]:port.key,[end==="from"?"start":"end"]:port.name,auto:false});
    moved.push(i);
  }
  if(moved.every(i=>c.assignments.get(wires[i])[end]?.key===list[i][end+"Pin"]&&wires[i][end]===target.unitId))return {error:"noChange"};
  for(const i of moved){
    const issue=cabinetWireIssue(next,list[i],i);
    if(issue)return {error:issue};
  }
  if(cabinetCombs(next).invalid.length>cabinetCombs(draft).invalid.length)return {error:"combConflict"};
  return {next,moved};
}

// Split only an internal, identified pair. The user confirms a complete
// preview. Cross-cabinet journal cables must be split in the cable editor.
export function cabinetInsertBus(draft,index,id){
  const wire=draft.board.design.wires[index];
  const c=cabinetConnections(draft),group=cabinetPairs(draft,c).get(wire);
  const entry=c.data.get(id),fail={error:"incompatible"};
  if(!entry||!cabinetProduct(entry.item.device.code).rtu||!group||group[0].signal!=="A"||!wire.from||!wire.to||wire.cableId||[wire.from,wire.to].includes(id))return fail;
  const bus=c.data.get(wire.to).item.device.bus||c.data.get(wire.from).item.device.bus;
  if(bus&&entry.item.device.bus&&bus!==entry.item.device.bus)return fail;
  if(draft.board.design.wires.some(w=>[w.from,w.to].includes(id)&&cabDataSignal(w.signal)))return fail;
  const next=structuredClone(draft),list=next.board.design.wires;
  const added=[];
  for(const src of group){
    const choices=entry.ports.filter(p=>cabAllowedSignal(entry,p,src.signal)&&cabContact(entry,p).mate);
    if(!choices.length||choices.length>2||choices.some(p=>c.uses.has(p)||p.name!==choices[0].name))return fail;
    const input=choices[0],output=choices.at(-1),i=draft.board.design.wires.indexOf(src);
    for(const end of ["to","from"]){
      const pin=end==="to"?input:output;
      const link={...src,[end]:id,[end+"Pin"]:pin.key,[end==="to"?"end":"start"]:pin.name,auto:false};
      delete link.bends;
      if(end==="to")list[i]=link;
      else list.push(link);
      added.push(link);
    }
  }
  if(bus)next.items.find(i=>i.unitId===id).device.bus=bus;
  for(const link of added)if(cabinetWireIssue(next,link,list.indexOf(link)))return fail;
  const pairs=cabinetPairs(next);
  if(added.some(link=>pairs.get(link)?.length!==group.length))return fail;
  return {next,added};
}

export function cabinetBusNumber(draft,w,connections){
  if(!cabDataSignal(w.signal)&&!cabPowerSignal(w.signal))return "";
  const pins=connections.assignments.get(w);
  for(const end of ["from","to"]){
    const channel=pins[end]?.name.match(/^(?:A|B|V\+|GND)(\d+)$/i);
    if(channel)return channel[1];
  }
  for(const id of [w.to,w.from]){
    const device=connections.data.get(id)?.item.device;
    if(device?.bus)return device.bus;
  }
  return "";
}

export function cabinetBuses(draft,connections=cabinetConnections(draft)){
  const buses=new Map(),ws=draft.board.design?.wires||[];
  const pairs=cabinetPairs(draft,connections);
  for(const [index,w] of ws.entries()){
    if(!cabDataSignal(w.signal))continue;
    const key=cabinetBusNumber(draft,w,connections);
    if(!key)continue;
    if(!buses.has(key))buses.set(key,new Set());
    const set=buses.get(key);
    set.add(index);
    for(const strand of pairs.get(w)||[])set.add(ws.indexOf(strand));
    for(const [i,p] of ws.entries()){
      if(!cabPowerSignal(p.signal))continue;
      if(w.to&&p.to===w.to&&connections.data.get(p.from)?.item.device.code==="psu")set.add(i);
      if(p.from===w.from&&p.to===w.to&&(p.cableId||null)===(w.cableId||null)&&
        (!cabinetBusNumber(draft,p,connections)||cabinetBusNumber(draft,p,connections)===key))set.add(i);
    }
  }
  return buses;
}

// Trace upstream and downstream separately. A common supply must not
// turn a selected outgoing circuit into every circuit in the cabinet.
export function cabinetTrace(draft,index){
  const ws=draft.board.design.wires,initial=ws[index],chosen=new Set();
  if(!initial)return chosen;
  const c=cabinetConnections(draft),buses=cabinetBuses(draft,c);
  for(const ids of buses.values())if(ids.has(index))return ids;
  const pairs=cabinetPairs(draft,c);
  const stack=[];
  const push=(i,end)=>stack.push([i,end]);
  ws.forEach((w,i)=>{
    if(i===index||initial.lineId&&initial.lineId===w.lineId||initial.cableId&&initial.cableId===w.cableId||pairs.get(initial)?.includes(w)){
      push(i,"from");push(i,"to");
    }
  });
  const seen=new Set();
  while(stack.length){
    const [i,end]=stack.pop();
    if(seen.has(i+end))continue;
    seen.add(i+end);
    chosen.add(i);
    const w=ws[i],id=w[end],opposite=end==="from"?"to":"from";
    if(w.comb&&end==="from")ws.forEach((other,k)=>{
      if(other.combSet===w.combSet&&other.signal===w.signal&&other.from)push(k,"from");
    });
    if(!id)continue;
    const part=c.data.get(id),pin=c.assignments.get(w)[end];
    if(!part||!pin)continue;
    const style=cabinetProduct(part.item.device.code).style;
    const channel=p=>p.name.replace(/_(C|NO|NC)$/,"").replace(/^\d+:/,"");
    ws.forEach((other,k)=>{
      if(other[opposite]!==id||other.signal!==w.signal)return;
      const p=c.assignments.get(other)[opposite];
      if(!p)return;
      if(p===pin||["earth","neutral","phaseBlock"].includes(style)||
        (["breaker","rcbo","rcd","main","monitor","master","contactor","relay","terminal","fuse","isolator"].includes(style)&&channel(p)===channel(pin)))push(k,end);
    });
  }
  return chosen;
}

export function cabinetReview(draft,c=cabinetConnections(draft)){
  const ws=draft.board.design?.wires||[],rows=[];
  const pairs=cabinetPairs(draft,c);
  for(const [i,w] of ws.entries()){
    if(w.signal==="PATH")continue;
    if(cabDataSignal(w.signal)&&!pairs.has(w))rows.push({i,issue:"missingPair"});
    if(w.signal==="A"&&pairs.has(w)&&w.from&&w.to){
      const target=c.data.get(w.to);
      const power=target?.ports.some(p=>p.name==="V+");
      if(power&&!["GND","DC"].every(s=>ws.some(r=>r.to===w.to&&(s==="DC"?["DC","+24V","+12V"].includes(r.signal):r.signal===s))))
        rows.push({i,issue:"missingPower"});
    }
  }
  for(const {item,ports} of c.data.values()){
    const pins=ports.filter(p=>c.uses.get(p)>1);
    if(pins.length)rows.push({unit:item.unitId,issue:"shared",pins:pins.map(p=>p.key)});
  }
  for(const wire of cabinetCombs(draft).invalid)rows.push({i:ws.indexOf(wire),issue:"combLost"});
  return rows;
}

// For a rectangular multi-rail selection preserve both row and column
// offsets. Swaps stay local to a single rail.
export function cabinetTranslate(draft,ids,anchor,rail,x,copy=false){
  const origin=draft.rails.findIndex(r=>r.id===anchor.railId);
  const delta=draft.rails.indexOf(rail)-origin;
  const dx=x-cabinetPosition(anchor,draft.rails[origin]).x;
  const source=cabinetInOrder(draft,ids);
  const moves=source.map(item=>{
    const row=draft.rails.findIndex(r=>r.id===item.railId);
    return {item,rail:draft.rails[row+delta],x:cabinetPosition(item,draft.rails[row]).x+dx};
  });
  const blocked={moves,next:null};
  if(!rail||moves.some(m=>!m.rail||!m.item.railId||m.item.device.locked&&!copy))return blocked;
  const next=structuredClone(draft);
  if(!copy)next.items=next.items.filter(i=>!ids.includes(i.unitId));
  const units=[];
  let unit;
  for(const move of moves){
    const {item,rail,x}=move;
    if(copy){
      const temp={...next,items:next.items.map(i=>({...i}))};
      const plan=cabinetDuplicate(temp,[item.unitId],item.unitId,rail,x);
      if(!plan?.next)return blocked;
      const result=plan.next.items.at(-1);
      result.unitId="~clone"+units.length;
      next.items.push(result);
      units.push(result.unitId);
      if(item===anchor)unit=result.unitId;
    }else{
      const changed=structuredClone(item);
      if(!cabinetMove(next,changed,rail,x))return blocked;
      next.items.push(changed);
    }
  }
  if(!copy)next.items=draft.items.map(item=>next.items.find(i=>i.unitId===item.unitId));
  return {moves,next,units:copy?units:ids,unit:copy?unit:anchor.unitId};
}
