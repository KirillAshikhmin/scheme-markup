import { buildCalculationInput, calculateCableQuantities } from "./calculations.js";
import { buildRoutingGeometry, routingCablePath, routingLedGeometry, routingPassageStamp, routingPointWorld } from "./geometry.js";
import { routingState } from "./model.js";
import { validateRouting, routingIssueState } from "./checks.js";

import { labelOf } from "../model.js";
import { strings, text } from "../strings.js";

/** Address shared by the warnings popover and the workspace. */
export function routingIssueTarget(project, issue) {
  const refs = issue.refs || [], ref = kind => refs.find(r => r.collection === kind)?.id;
  const section = project.routingLedSections?.find(s => s.id === ref("routingLedSections"));
  const node = project.routingNodes?.find(n => n.id === ref("routingNodes") || n.ports?.some(p => p.id === ref("routingPorts")));
  const cable = project.routingCables?.find(c => c.id === ref("routingCables")) || project.routingCables?.find(c => c.roles.some(r => r.lineId === ref("routingLines")) || c.walk.some(s => s.segmentId === ref("routingSegments")) || node && (c.from.nodeId === node.id || c.to.nodeId === node.id));
  const segment = project.routingSegments?.find(s => s.id === ref("routingSegments"));
  const firstNode = node || project.routingNodes?.find(n => n.id === (segment?.fromNodeId || cable?.from.nodeId));
  const mark = project.marks?.find(m => m.id === (section?.markId || ref("marks")));
  return { selection: section ? {kind:"ledSection",id:section.id} : node && ["powerSupply","controller","ledFeed"].includes(node.kind) ? {kind:"node",id:node.id} : cable ? {kind:"cable",id:cable.id} : node ? {kind:"node",id:node.id} : null,
    cableId:cable?.id, lineId:ref("routingLines"), segmentId:segment?.id, nodeId:node?.id,
    schemeId:firstNode?.schemeId || mark?.schemeId || ref("schemes"), field:issue.field || "", issueKey:issue.key };
}

function routingViewCheck(project, reports, kind, cable = null) {
  const matching = reports.filter(r => r.kind === kind && (!cable || !Object.keys(r.inputSnapshot?.selection || {}).length || r.inputSnapshot?.selection?.cableIds?.includes(cable.id) || r.inputSnapshot?.selection?.lineIds?.some(id => cable.roles.some(role => role.lineId === id))));
  const states = matching.map(r => routingIssueState(project, r));
  const covered = (collection,id) => matching.some(r => !Object.keys(r.inputSnapshot?.selection || {}).length || r.inputSnapshot?.[collection]?.some(item=>item.id===id));
  const complete = cable || (project.routingCables || []).every(c=>covered("cables",c.id)) && (kind!=="geometry" || (project.routingLedSections || []).every(s=>covered("sections",s.id)));
  const state = !states.length || !complete ? "idle" : states.every(s => s === "current") ? "current" : "stale";
  const issues = matching.flatMap(r => r.results?.issues || []);
  const applicable = matching.some(r => r.results?.applicable);
  return {state,issues,applicable,ready:state === "current" && applicable && !issues.some(i => i.severity === "error" || i.severity === "incomplete")};
}

export function buildRoutingView(project, selection = null, context = {}) {
  const state = routingState(project), geometry = context.geometry || buildRoutingGeometry(project), reports = context.reports || state.routingReports;
  const issued = reports.every(report=>report.kind==="publicSummary") ? reports : [];
  function check(kind, cable) {
    if (!issued.length) return routingViewCheck(project,reports,kind,cable);
    const summaries = issued.filter(report=>report.results?.checkKind===kind);
    return {state:summaries.length ? "current" : "idle",issues:[],applicable:summaries.length>0,
      ready:summaries.length>0 && summaries.every(report=>report.issuedState==="checked")};
  }
  const checks = {geometry:check("geometry"),topology:check("topology"),electrical:{state:"idle",ready:false,reason:"stageI"}};
  const findings = issued.length ? issued.flatMap(report=>report.results?.issues || []) : context.readonly ? reports.flatMap(report=>report.results?.issues || []) : validateRouting(project,{geometry});
  const problems = [...new Map(findings.map(issue => [issue.key || issue.messageKey,issue])).values()].map(issue => ({...issue,target:routingIssueTarget(project,issue)}));
  const cables = state.routingCables.map(cable => {
    const lines = state.routingLines.filter(item => cable.roles.some(role => role.lineId === item.id));
    const from = state.routingNodes.find(item => item.id === cable.from.nodeId), to = state.routingNodes.find(item => item.id === cable.to.nodeId);
    const path = routingCablePath(project,cable.id,geometry);
    const cableChecks = {geometry:check("geometry",cable),topology:check("topology",cable)};
    return {...cable,system:lines[0]?.system || null,systems:lines.map(l=>l.system),groups:lines.map(l=>l.settings.group).filter(Boolean),
      fromLabel:from?.label || null,toLabel:to?.label || null,fromMarkId:from?.host?.markId,toMarkId:to?.host?.markId,schemeId:from?.schemeId,
      schemeIds:[...new Set([from?.schemeId,to?.schemeId,...path.spans.flatMap(s=>[s.schemeId,s.toSchemeId])].filter(Boolean))],
      path,checks:cableChecks,checkStatus:cableChecks.geometry.ready && cableChecks.topology.ready ? "checked" : cableChecks.geometry.state === "stale" || cableChecks.topology.state === "stale" ? "stale" : "draft",
      selected:selection?.kind === "cable" && selection.id === cable.id};
  });
  const filters = context.filters || {}, query = (filters.query || "").trim().toLocaleLowerCase();
  const visibleCables = cables.filter(c => (!filters.schemeId || c.schemeIds.includes(filters.schemeId)) && (!filters.system || c.systems.includes(filters.system))
    && (!filters.group || c.groups.includes(filters.group)) && (!filters.reserve || c.status === filters.reserve) && (!filters.status || c.checkStatus === filters.status)
    && [c.label,c.fromLabel,c.toLabel,...c.groups,...state.routingLines.filter(l=>c.roles.some(r=>r.lineId===l.id)).map(l=>l.label)].join(" ").toLocaleLowerCase().includes(query));
  const segmentIds = new Set(visibleCables.flatMap(c=>c.walk.map(s=>s.segmentId)));
  const segmentPointsWorld = geometry.segments.filter(s=>segmentIds.has(s.id)).map(s=>({segmentId:s.id,points:s.points}));
  const ledSections = state.routingLedSections.map(s=>({...s,schemeId:project.marks?.find(mark=>mark.id===s.markId)?.schemeId,label:labelOf(project,s.markId),geometry:routingLedGeometry(project,s.id,geometry)})), nodes = state.routingNodes.filter(node=>!node.data?.connectionDraft);
  const selected = selection?.kind === "node" ? nodes.find(n=>n.id===selection.id) : selection?.kind === "ledSection" ? ledSections.find(s=>s.id===selection.id) : selection?.kind === "line" ? state.routingLines.find(l=>l.id===selection.id) : cables.find(c=>c.selected);
  const passages = state.routingConstraints.filter(c=>c.kind==="passage").map((c,index)=>{
    const g = c.geometry;
    const point = (schemeId,position)=>position && routingPointWorld(project,{id:c.id,schemeId,position},{surfaces:geometry.surfaces}).xyzMm;
    return {id:c.id,label:c.label || text("routingOutput.passageMark",{number:index+1}),schemeId:c.schemeId,toSchemeId:g.toSchemeId || c.schemeId,
      entry:point(c.schemeId,g.entry),exit:point(g.toSchemeId || c.schemeId,g.exit),wallId:g.wallId,
      widthMm:g.widthMm,heightMm:g.heightMm,confirmed:c.confirmation?.confirmed===true && c.confirmation.geometryStamp===routingPassageStamp(project,c)};
  });
  const endpoints = nodes.map(node=>({...node,hostLabel:node.host?.markId ? labelOf(project,node.host.markId) : null}));
  return {geometry,cables,visibleCables,lines:state.routingLines,nodes:endpoints,ledSections,passages,segmentPointsWorld,groups:[...new Set(cables.flatMap(c=>c.groups))],
    empty:cables.length===0 && !ledSections.length,selected:selected || null,selection,problems,checks,status:checks.geometry.ready && checks.topology.ready ? "checked":"draft"};
}

function routingSheetNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits:2 }).format(value) : "—";
}

function routingSheetXYZ(point) {
  return point ? [point.x,point.y,point.z].map(routingSheetNumber).join(" / ") : "—";
}

function routingDiagram(line, cables, nodes, cableLabel) {
  const words = strings.routingOutput;
  const endpoint = (end,index,side) => {
    const node = nodes.get(end?.nodeId);
    return node ? {id:node.id,label:node.label || node.hostLabel || words.unnamed,kind:node.kind}
      : {id:index+"/"+side,label:words.unassigned,kind:"missing"};
  };
  const edges = cables.map((cable,index)=>({from:endpoint(cable.from,index,"from"),to:endpoint(cable.to,index,"to"),
    label:cableLabel(cable),status:cable.status}));
  const pages=[];
  const perPage=9;
  for(let begin=0;begin<Math.max(1,edges.length);begin+=perPage) {
    const part=edges.slice(begin,begin+perPage);
    const contacts=part.length ? part.flatMap(edge=>[edge.from,edge.to]) : [endpoint(line.source,0,"from"),...line.members.slice(0,9).map((member,index)=>endpoint(member,index,"to"))];
    const unique=new Map(contacts.map(node=>[node.id,node]));
    const neighbours=new Map([...unique.keys()].map(id=>[id,[]]));
    for (const edge of part) {
      neighbours.get(edge.from.id).push(edge.to.id);
      neighbours.get(edge.to.id).push(edge.from.id);
    }
    const depths=new Map();
    const start=line.source?.nodeId;
    for (const root of [start,...unique.keys()]) {
      if (!unique.has(root) || depths.has(root)) continue;
      const queue=[root];
      depths.set(root,0);
      for (let i=0;i<queue.length;i++) {
        const id=queue[i];
        for (const next of neighbours.get(id)) {
          if (depths.has(next)) continue;
          depths.set(next,depths.get(id)+1);
          queue.push(next);
        }
      }
    }
    const resultNodes=[...unique.values()].map(node=>({...node,depth:depths.get(node.id),source:node.id===start}));
    const resultEdges=part.map(edge=>({...edge,from:edge.from.id,to:edge.to.id}));
    pages.push({nodes:resultNodes,edges:resultEdges,continued:begin>0 || begin+perPage<edges.length});
  }
  return pages;
}

function routingPrintContact(nodes, end) {
  if (!end?.signal) return "";
  const words=strings.routingConnections;
  const port=nodes.get(end.nodeId)?.ports?.find(p=>p.id===end.portId);
  const contact=port?.signals?.find(item=>item.signal===end.signal);
  const splice=/^splice([1-9][0-9]*)$/.exec(end.signal);
  const purpose=words.contacts[contact?.purpose];
  const name=splice ? text("routingConnections.splice",{number:splice[1],purpose:purpose || strings.routingOutput.contact})
    : words.contacts[end.signal] || strings.routingOutput.contacts[end.signal] || strings.routingOutput.contact;
  return [name,contact?.terminal].filter(Boolean).join(" · ");
}

export function buildRoutingSheets(view, schedule = null, options = {}) {
  const words = strings.routingOutput;
  const schemes = options.schemes || [];
  const schemeTitle = id => {
    const scheme = schemes.find(item=>item.id===id);
    return scheme?.title || scheme?.name || "—";
  };
  const nodes = new Map(view.nodes.map(node=>[node.id,node]));
  const physical = new Map(view.geometry.nodes.map(node=>[node.id,node]));
  const lines = new Map(view.lines.map(line=>[line.id,line]));
  const state = view.status==="checked" ? "checked" : "draft";
  const metadata = {state,madeAt:options.madeAt || "",revision:options.revision || ""};
  const pages = [];
  const rowsPerPage = 19;
  function tabulate(kind,title,headers,rows,subtitle = "") {
    for (let offset=0; offset<rows.length; offset+=rowsPerPage) {
      pages.push({...metadata,kind,title,subtitle,headers,rows:rows.slice(offset,offset+rowsPerPage)});
    }
  }
  function endpointLabel(endpoint) {
    const node=nodes.get(endpoint?.nodeId);
    const port=node?.ports?.find(port=>port.id===endpoint?.portId);
    return [...new Set([node?.label || node?.hostLabel,port?.label].filter(Boolean))].join(" · ") || words.unassigned;
  }
  const describe = cable => cable.roles.map(role=>lines.get(role.lineId)?.label).filter(Boolean).join(", ");
  const systems = cable => [...new Set(cable.roles.map(role=>lines.get(role.lineId)?.system).filter(Boolean))]
    .map(system=>strings.routing.systems[system] || system).join(", ");
  const status = cable => strings.routing[cable.status] || "—";
  const cableLabel = cable => cable.label || describe(cable) || words.unnamed;
  const selected = options.schemeIds ? new Set(options.schemeIds) : null;
  for (const geometryFloor of view.geometry.floors) {
    const {schemeId,datum,originMm}=geometryFloor;
    if (selected && !selected.has(schemeId)) continue;
    const floor = {schemeId,originMm,baseMm:datum ? datum.baseMm : view.geometry.floors.length===1 ? 0 : null};
    const subtitle = schemeTitle(schemeId);
    const routes = view.cables.flatMap(cable=>cable.path.spans.filter(span=>span.schemeId===schemeId || span.toSchemeId===schemeId)
      .map(span=>({...span,label:cableLabel(cable),status:cable.status,system:lines.get(cable.roles[0]?.lineId)?.system})));
    for (const section of view.ledSections || []) {
      if (section.schemeId !== schemeId || !section.geometry.points.length) continue;
      routes.push({schemeId,toSchemeId:schemeId,points:section.geometry.points,label:section.label,system:"ledDc",status:"connected"});
    }
    const routePoints = routes.map(route=>route.points);
    const passages = (view.passages || []).filter(p=>p.schemeId===schemeId || p.toSchemeId===schemeId)
      .map(p=>({...p,point:p.schemeId===schemeId ? p.entry : p.exit}));
    const floorNodes=view.nodes.filter(node=>node.schemeId===schemeId && node.position);
    const markIds=[...new Set([...floorNodes.map(node=>node.host?.markId),...(view.ledSections || []).filter(section=>section.schemeId===schemeId).map(section=>section.markId)].filter(Boolean))];
    const heightRows = floorNodes.map(node=>[
      node.label || strings.routing.nodeKinds?.[node.kind] || words.unnamed,
      node.hostLabel || "—",
      routingSheetXYZ(physical.get(node.id)?.xyzMm),
      strings.routing.zRefs[node.position.zRef] || "—",
      routingSheetNumber(node.position.offsetMm),
    ]);
    pages.push({...metadata,kind:"plan",title:words.plan,subtitle,floor,routes,routePoints,passages,markIds});
    tabulate("heights",words.heights,words.heightHeaders,heightRows,subtitle);
    const passageRows = passages.map(p=>[[p.label,schemeTitle(p.schemeId)].filter(Boolean).join("\n"),schemeTitle(p.toSchemeId),routingSheetXYZ(p.entry),
      routingSheetXYZ(p.exit),[p.widthMm,p.heightMm].map(routingSheetNumber).join(" × "),p.confirmed ? words.confirmed : words.unconfirmed]);
    tabulate("passages",words.passages,words.passageHeaders,passageRows,subtitle);
  }
  const outputCables = view.cables.filter(cable=>!selected || cable.schemeIds.some(id=>selected.has(id)));
  const lineIds = new Set(outputCables.flatMap(cable=>cable.roles.map(role=>role.lineId)));
  const connectionRows = [];
  for (const line of view.lines) {
    if (selected && !lineIds.has(line.id) && ![line.source,...line.members].some(end=>selected.has(nodes.get(end?.nodeId)?.schemeId))) continue;
    const name = [line.label || words.unnamed,[strings.routing.systems[line.system],strings.routing.topologies?.[line.topology]].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
    const related = outputCables.filter(cable=>cable.roles.some(role=>role.lineId===line.id));
    for (const diagram of routingDiagram(line,related,nodes,cableLabel)) {
      pages.push({...metadata,kind:"diagram",title:words.connections,subtitle:name.replace("\n"," · "),system:line.system,...diagram});
    }
    const rows = related.flatMap(cable=>cable.roles.filter(role=>role.lineId===line.id).map(role=>[
      name,endpointLabel(cable.from),cableLabel(cable),endpointLabel(cable.to),
      [status(cable),...(role.coreMap || []).map(core=>{
        const contacts=[routingPrintContact(nodes,core.from),routingPrintContact(nodes,core.to)].filter(Boolean).join(" → ");
        const purpose=strings.routingConnections.contacts[core.function] || words.contacts[core.function];
        return [core.core,contacts || purpose || words.contact].filter(Boolean).join(" · ");
      })].join("\n"),
    ]));
    if (!rows.length) rows.push([name,endpointLabel(line.source),"—",line.members.map(endpointLabel).join("\n") || words.unassigned,"—"]);
    connectionRows.push(...rows);
  }
  tabulate("connections",words.terminations,words.connectionHeaders,connectionRows);
  const supplied = schedule || outputCables.map(cable=>({label:cableLabel(cable),system:systems(cable),from:cable.fromLabel || endpointLabel(cable.from),
    to:cable.toLabel || endpointLabel(cable.to),status:status(cable),length:routingSheetNumber(cable.path.lengthMm==null ? null : cable.path.lengthMm/1000)}));
  tabulate("schedule",words.schedule,words.scheduleHeaders,supplied.map(row=>[row.label,row.system,row.from,row.to,row.status,row.length]));
  const bad = (view.problems || []).filter(issue=>["error","incomplete","warning"].includes(issue.severity));
  const problemRows = bad.map(issue=>[
    words.severity[issue.severity],
    view.cables.find(cable=>cable.id===issue.target?.cableId)?.label || nodes.get(issue.target?.nodeId)?.label || lines.get(issue.target?.lineId)?.label || schemeTitle(issue.target?.schemeId),
    issue.message || (issue.messageKey && text(issue.messageKey)!==issue.messageKey ? text(issue.messageKey,issue.args) : words.publicIssue),
  ]);
  if (state==="draft") {
    for (const kind of ["geometry","topology"]) {
      if (view.checks[kind]?.ready) continue;
      const label=strings.routing.checkKinds[kind];
      const status=strings.routing.checkStates[view.checks[kind]?.state || "idle"];
      problemRows.unshift([words.severity.incomplete,label,status]);
    }
  }
  const first = pages.length;
  tabulate("problems",words.problems,words.problemHeaders,problemRows);
  pages.unshift(...pages.splice(first));
  return pages;
}


// Количества сохраняют исходную точность. Округление принадлежит ведомости.
export function buildCableSchedule(project, results, options = {}) {
  const result=results || calculateCableQuantities(buildCalculationInput(project,options.selection).input);
  const format=value=>Number.isFinite(value)?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:3}).format(value):"—";
  const fields=["routeM","startAllowanceM","endAllowanceM","otherInstalledAllowanceM","installedM","electricalM","purchasePercent","purchaseExtraM","purchaseM"];
  const cables=result.cables.map(row=>({...row,display:Object.fromEntries(fields.map(field=>[field,format(row[field])]))}));
  const procurement=result.procurement.map(row=>{
    // Убираем только машинный шум у точного десятичного шага (12.1*10).
    const scaled=row.purchaseM*10,nearest=Math.round(scaled);
    const purchaseRoundedM=row.purchaseM==null?null:Math.ceil(Math.abs(scaled-nearest)<=Number.EPSILON*Math.max(1,Math.abs(scaled))*4?nearest:scaled)/10;
    const roundingM=purchaseRoundedM==null?null:purchaseRoundedM-row.purchaseM;
    return {...row,purchaseRoundedM,roundingM,display:{installedM:format(row.installedM),purchaseM:format(row.purchaseM),purchaseRoundedM:format(purchaseRoundedM),roundingM:format(roundingM)}};
  });
  return {cables,procurement,report:{status:result.status,methodVersion:result.methodVersion,inputStamp:result.inputStamp,electricalChecked:false},issues:result.issues};
}
