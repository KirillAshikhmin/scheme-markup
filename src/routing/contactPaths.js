import { routingContactGraph, routingContactKey } from "./terminals.js";

export function routingContactProject(input) {
  // Сохранение ссылки позволяет использовать граф текущего прохода.
  if (input.routingNodes && input.routingTerminals && input.routingCables && input.routingLines) return input;
  if (input.routingNodes) return {...input,routingTerminals:input.routingTerminals||[],routingCables:input.routingCables||[],routingLines:input.routingLines||[]};
  const merge = (previous, current) => [...new Map([...(previous || []), ...(current || [])].map(row => [row.id, row])).values()];
  return {routingNodes:merge(input.contactNetwork?.nodes,input.nodes),routingTerminals:input.terminals || [],
    routingCables:merge(input.contactNetwork?.cables,input.cables),routingLines:merge(input.contactNetwork?.lines,input.lines)};
}
export function routingContactSnapshot(project) {
  return {nodes:(project.routingNodes||[]).map(node=>({id:node.id,kind:node.kind,ports:node.ports||[]})),
    lines:(project.routingLines||[]).map(line=>({id:line.id,system:line.system,topology:line.topology,source:line.source})),
    cables:(project.routingCables||[]).map(cable=>({id:cable.id,status:cable.status,from:cable.from,to:cable.to,roles:cable.roles,...(cable.profileSnapshot?.data?.cores?{profileSnapshot:{data:{cores:cable.profileSnapshot.data.cores}}}:{})})),
    terminals:project.routingTerminals||[]};
}
export function routingContactMode(input, line = null) {
  const project=routingContactProject(input), lines=line?[line]:project.routingLines;
  if (lines.some(row=>row.settings?.contactModelVersion===1||row.system==="ethernet"||row.settings?.contact!=null)) return true;
  if (!line) return !!project.routingTerminals.length || project.routingNodes.some(node=>node.ports?.some(port=>port.requiredSignals!=null));
  const cables=project.routingCables.filter(c=>c.status==="connected"&&c.roles?.some(role=>role.lineId===line.id));
  const ends=[line.source,...(line.members || []),...cables.flatMap(c=>[c.from,c.to,...c.roles.filter(r=>r.lineId===line.id).flatMap(r=>(r.coreMap || []).flatMap(m=>[m.from,m.to]))])].filter(Boolean);
  return project.routingTerminals.some(t=>ends.some(end=>end.nodeId===t.nodeId)) || ends.some(end=>project.routingNodes.find(n=>n.id===end.nodeId)?.ports?.some(p=>p.id===end.portId&&p.requiredSignals!=null));
}
export function routingConductorFunction(value) {
  return ({L:"phase",N:"neutral",PE:"earth",switched:"switchedPhase","+":"positive","-":"negative"})[value] || value;
}
export function routingLineContacts(input,line) {
  const project=routingContactProject(input), graph=routingContactGraph(project);
  const wires=graph.wires.filter(wire=>wire.lineId===line.id);
  const cableIds=new Set(project.routingCables.filter(c=>c.status==="connected"&&c.roles?.some(r=>r.lineId===line.id)).map(c=>c.id));
  const keys=new Set(wires.flatMap(wire=>[wire.fromKey,wire.toKey]));
  const portIds=new Set([line.source,...(line.members||[]),...wires.flatMap(wire=>[wire.from,wire.to])].map(end=>end?.portId));
  for (const end of [line.source,...(line.members||[])]) for (const [key,contact] of graph.contacts) if(contact.nodeId===end?.nodeId&&contact.portId===end?.portId) keys.add(key);
  const components=new Set([...keys].map(key=>graph.componentByContact.get(key)));
  const problems=graph.problems.filter(problem=>problem.refs?.some(ref=>ref.collection==="routingLines"&&ref.id===line.id||ref.collection==="routingCables"&&cableIds.has(ref.id)||ref.collection==="routingPorts"&&portIds.has(ref.id)) || problem.contactKeys?.some(key=>keys.has(key)||components.has(graph.componentByContact.get(key))));
  return {project,graph,wires,problems,line};
}
export function routingContactPath(graph,from,to,lineId=null) {
  const root=graph.representatives.get(routingContactKey(from)), target=graph.representatives.get(routingContactKey(to));
  if(!root||!target)return {status:"missing",wires:[]};
  const paths=new Map([[root,[]]]),queue=[root];let cycle=false;
  for(const node of queue)for(const edge of graph.adjacency.get(node)||[]){
    if(lineId!=null&&edge.wire.lineId!==lineId)continue;
    const previous=paths.get(node).at(-1);if(previous?.id===edge.wire.id)continue;
    if(paths.has(edge.to)){cycle=true;continue;}
    const forwards=node===edge.wire.fromRoot;
    paths.set(edge.to,[...paths.get(node),{...edge.wire,travelFrom:forwards?edge.wire.fromKey:edge.wire.toKey,travelTo:forwards?edge.wire.toKey:edge.wire.fromKey}]);queue.push(edge.to);
  }
  return {status:cycle?"ambiguous":paths.has(target)?"complete":"missing",wires:cycle?[]:paths.get(target)||[]};
}
export function routingPortConductors(context,end) {
  const port=context.project.routingNodes.find(node=>node.id===end?.nodeId)?.ports?.find(row=>row.id===end?.portId);
  const signals=port?.signals || [], required=port?.requiredSignals, out=new Map();
  for(const row of signals){
    if(Array.isArray(required)&&!required.includes(row.signal))continue;
    const key=routingContactKey({...end,signal:row.signal});
    const mapped=context.wires.filter(wire=>wire.fromKey===key||wire.toKey===key).map(wire=>routingConductorFunction(wire.function));
    const functions=[...new Set([...(row.purpose?[routingConductorFunction(row.purpose)]:[]),...mapped])].filter(Boolean);
    if(!functions.length)functions.push(routingConductorFunction(row.signal));
    for(const fn of functions){if(!out.has(fn))out.set(fn,[]);out.get(fn).push({...end,signal:row.signal});}
  }
  return out;
}
export function routingConductorPath(context,from,to,fn) {
  const froms=routingPortConductors(context,from).get(fn)||[];const tos=routingPortConductors(context,to).get(fn)||[];
  if(froms.length!==1||tos.length!==1)return {status:"missing",wires:[]};
  return routingContactPath(context.graph,froms[0],tos[0],context.line.id);
}
// Zero-length terminal connections between bus ports. A port is equivalent only
// when every declared conductor is equivalent; one connected wire cannot stand
// in for the whole bus. A spanning tree avoids artificial triangle cycles.
// `nodeIds` ограничивает перемычки контактной сетью самой шины: чужие коробки
// проекта в проверяемый граф не попадают.
export function routingContactPortBridges(context, { nodeIds = null } = {}) {
  const links=[];
  for(const node of context.project.routingNodes.filter(n=>n.kind==="junction" && (!nodeIds || nodeIds.has(n.id)))){
    const ports=(node.ports||[]).map(port=>({end:{nodeId:node.id,portId:port.id},conductors:routingPortConductors(context,{nodeId:node.id,portId:port.id})}));
    const parent=new Map(ports.map(p=>[p.end.portId,p.end.portId]));
    const find=id=>{while(parent.get(id)!==id)id=parent.get(id);return id;};
    for(let i=0;i<ports.length;i++)for(let j=i+1;j<ports.length;j++){
      const a=ports[i],b=ports[j],functions=[...a.conductors.keys()];
      if(!functions.length||functions.length!==b.conductors.size)continue;
      if(!functions.every(fn=>{const left=a.conductors.get(fn),right=b.conductors.get(fn);return left.length===1&&right?.length===1&&context.graph.representatives.get(routingContactKey(left[0]))===context.graph.representatives.get(routingContactKey(right[0]));}))continue;
      const ra=find(a.end.portId);const rb=find(b.end.portId);if(ra===rb)continue;
      parent.set(rb,ra);links.push({from:a.end,to:b.end});
    }
  }
  return links;
}
export function routingBusConductorPaths(context) {
  const paths=[],problems=[...context.problems];
  const expected=context.line.system==="dali"?2:context.line.system==="modbusRtu"?3:1;
  const relevant=context.project.routingCables.filter(c=>c.roles?.some(role=>role.lineId===context.line.id));const activePorts=new Set();const reservePorts=new Set();
  const portKey=end=>JSON.stringify([end?.nodeId,end?.portId]);
  for(const cable of relevant)for(const end of [cable.from,cable.to,...cable.roles.filter(role=>role.lineId===context.line.id).flatMap(role=>(role.coreMap||[]).flatMap(core=>[core.from,core.to]))]){
    if(cable.status==="connected")activePorts.add(portKey(end));else if(cable.status==="reserve")reservePorts.add(portKey(end));
  }
  const active=end=>!reservePorts.has(portKey(end))||activePorts.has(portKey(end));
  const segments=context.line.system==="modbusRtu"?context.line.settings?.modbus?.segments:null;
  const groups=segments?.length?segments.map(segment=>{const points=(segment.points||[]).filter(active),root=points.find(point=>!point.tap);return {source:root,targets:points.filter(point=>point!==root)};}):[{source:context.line.source,targets:(context.line.members||[]).filter(end=>active(end)&&context.project.routingNodes.find(n=>n.id===end.nodeId)?.kind!=="junction")}];
  for(const group of groups){
    const functions=[...routingPortConductors(context,group.source).keys()];
    if(functions.length<expected)problems.push({code:"contactSignalsMissing",severity:"incomplete",refs:[{collection:"routingLines",id:context.line.id}]});
    for(const end of group.targets){
      // Проводники считаются по самому потребителю: COM и назначенный ему
      // вход. У многоканального источника входов много, и требовать все сразу
      // от каждого датчика — это искать пути чужих входов (ТЗ герконов:
      // «считать по COM и назначенному входу конкретного датчика»).
      const targetFunctions=[...routingPortConductors(context,end).keys()];
      const perConductor=targetFunctions.map(fn=>({function:fn,...routingConductorPath(context,group.source,end,fn)}));
      if(!perConductor.length||perConductor.some(path=>path.status!=="complete"))problems.push({code:"contactPathMissing",severity:"incomplete",refs:[{collection:"routingLines",id:context.line.id},{collection:"routingPorts",id:end.portId}]});
      const cablePaths=perConductor.map(path=>JSON.stringify(path.wires.map(wire=>wire.cableId)));
      if(new Set(cablePaths).size>1)problems.push({code:"contactPathsDiffer",severity:"incomplete",refs:[{collection:"routingLines",id:context.line.id},{collection:"routingPorts",id:end.portId}]});
      paths.push({source:group.source,end,conductors:perConductor});
    }
  }
  return {paths,problems};
}
