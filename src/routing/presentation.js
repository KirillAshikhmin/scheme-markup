import { buildRoutingGeometry, routingCablePath, routingLedGeometry } from "./geometry.js";
import { routingState } from "./model.js";
import { validateRouting, routingIssueState } from "./checks.js";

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
  const checks = {geometry:routingViewCheck(project,reports,"geometry"),topology:routingViewCheck(project,reports,"topology"),electrical:{state:"idle",ready:false,reason:"stageI"}};
  const problems = [...new Map(validateRouting(project,{geometry}).map(issue => [issue.key,issue])).values()].map(issue => ({...issue,target:routingIssueTarget(project,issue)}));
  const cables = state.routingCables.map(cable => {
    const lines = state.routingLines.filter(item => cable.roles.some(role => role.lineId === item.id));
    const from = state.routingNodes.find(item => item.id === cable.from.nodeId), to = state.routingNodes.find(item => item.id === cable.to.nodeId);
    const path = routingCablePath(project,cable.id,geometry);
    const cableChecks = {geometry:routingViewCheck(project,reports,"geometry",cable),topology:routingViewCheck(project,reports,"topology",cable)};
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
  const ledSections = state.routingLedSections.map(s=>({...s,geometry:routingLedGeometry(project,s.id,geometry)})), nodes = state.routingNodes.filter(node=>!node.data?.connectionDraft);
  const selected = selection?.kind === "node" ? nodes.find(n=>n.id===selection.id) : selection?.kind === "ledSection" ? ledSections.find(s=>s.id===selection.id) : selection?.kind === "line" ? state.routingLines.find(l=>l.id===selection.id) : cables.find(c=>c.selected);
  return {geometry,cables,visibleCables,lines:state.routingLines,nodes,ledSections,segmentPointsWorld,groups:[...new Set(cables.flatMap(c=>c.groups))],
    empty:cables.length===0 && !ledSections.length,selected:selected || null,selection,problems,checks,status:checks.geometry.ready && checks.topology.ready ? "checked":"draft"};
}
