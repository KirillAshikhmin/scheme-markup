import test from "node:test";
import assert from "node:assert/strict";
import { viewLinkPack, viewLinkRead } from "../src/viewLink.js";
import { appAllows, screenAllowed, screensFor, viewMemoryPatch } from "../src/app.js";
import { createProject } from "../src/model.js";

const secret = "PRIVATE-INPUT-873";
const stamp = JSON.stringify({profile:{source:secret}});
const publicProject = {
  ...createProject("Тест"), formatVersion:11, routingVersion:1,
  markTypes:[{id:"1",routingPreset:{source:secret}}],
  routingProfiles:[{id:"1",data:{source:secret}}],
  routingNodes:[{id:"1",label:"Щит",schemeId:"1",kind:"port",position:{xMm:0,yMm:20,zRef:"absolute",offsetMm:300},ports:[{id:"1",label:"Выход",kind:"power",signals:[{signal:"phase",purpose:"phase",terminal:secret,passport:secret}]}],host:{geometryStamp:stamp},data:{passport:secret,sourceStamp:stamp}}],
  routingSegments:[{id:"1",fromNodeId:"1",toNodeId:"1",installationProfileId:"1",locked:true}],
  routingLines:[{id:"1",label:"Освещение",system:"power",topology:"star",source:{nodeId:"1",portId:"1"},members:[],settings:{group:"Первый этаж",profileSnapshot:{source:secret}},review:{routeStamp:stamp,proposalStamp:stamp}}],
  routingCables:[{id:"1",label:"К1",from:{nodeId:"1",portId:"1"},to:{nodeId:"1"},walk:[{segmentId:"1",reverse:false}],roles:[{lineId:"1",coreMap:[{function:"L",core:"1",passport:secret}]}],status:"reserve",profileSnapshot:{source:secret},review:{routeStamp:stamp,proposalStamp:stamp}}],
  routingReports:[{id:"1",kind:"electrical",createdAt:"2026-12-03",inputStamp:stamp,sourceVersions:{source:secret},inputSnapshot:{profile:secret},issuedState:"draft",results:{issues:[{code:"datum",severity:"incomplete",message:secret}],tables:[{cableId:"1",label:"К1",profile:secret}]}}],
  counters:{"#routingNodes":1},
};
const codec = {compress:bytes=>bytes,decompress:bytes=>bytes};

test("галка меняет сам payload v2 и не копирует канонический вход или паспорт", async () => {
  const unpack = async includeRouting => {
    const packed = await viewLinkPack(publicProject,{...codec,includeRouting});
    const payload = JSON.parse(Buffer.from(packed.bytes).toString());
    assert.equal(payload.v,2);
    assert.equal(JSON.stringify(payload).includes(secret),false);
    assert.deepEqual((await viewLinkRead(packed.text,codec)).project,payload.p);
    return payload.p;
  };
  const without = await unpack(false);
  assert.equal(JSON.stringify(without).includes("routing"),false);
  const withRoutes = await unpack(true);
  assert.equal(withRoutes.routingNodes?.[0].position.offsetMm,300);
  assert.deepEqual(withRoutes.routingNodes[0].ports[0].signals,[{signal:"phase",purpose:"phase"}]);
  assert.equal(withRoutes.routingCables[0].status,"reserve");
  assert.equal(withRoutes.routingLines[0].settings.group,"Первый этаж");
  assert.deepEqual(withRoutes.routingReports.map(r=>[r.kind,r.issuedState]),[["publicSummary","draft"]]);
  assert.equal(withRoutes.routingReports[0].inputSnapshot,undefined);
  assert.equal(withRoutes.routingProfiles,undefined);
});

test("режим просмотра включается по содержимому во всех раскладках и допускает замечания", () => {
  for (const layout of ["desktop","mobile"]) {
    const viewer = {layout,app:"view",project:publicProject};
    assert.equal(screenAllowed("routing",viewer),true);
    assert.ok(screensFor(viewer).includes("routing"));
    assert.equal(viewMemoryPatch({screen:"routing"},publicProject,viewer).screen,"routing");
    assert.equal(appAllows("editRouting",viewer),false);
    assert.equal(appAllows("reviewNotes",viewer),true);
    assert.equal(screenAllowed("routing",{...viewer,project:createProject("Старый")}),false);
  }
});

test("локальный редактор может запустить новую проверку проекции, а просмотр сохраняет выданный отчёт", async () => {
  const { buildRoutingView } = await import("../src/routing/presentation.js");
  const { buildRoutingReport, routingIssueState } = await import("../src/routing/checks.js");
  const { canvasCommitAllowed } = await import("../src/canvas.js");
  const { reviewDraftRecord } = await import("../src/reviewNotes.js");
  const packed = await viewLinkPack(publicProject,{...codec,includeRouting:true});
  const {project} = await viewLinkRead(packed.text,codec);
  const editor = {layout:"mobile",app:"edit",project:publicProject};
  const viewer = {layout:"desktop",app:"view",project};
  assert.equal(appAllows("checkRouting",editor),true);
  assert.equal(appAllows("checkRouting",viewer),false);
  assert.equal(appAllows("checkRouting",{...editor,project}),true);
  assert.equal(canvasCommitAllowed(viewer,project,{...project,routingCables:[]}),false);
  assert.equal(reviewDraftRecord(null,{key:"comment",text:"Замечание"}).notes[0].text,"Замечание");
  assert.equal(routingIssueState(project,project.routingReports[0]),"stale");
  assert.deepEqual(buildRoutingView(project).problems.map(issue=>issue.messageKey),["routingOutput.publicIssue"]);
  const calculated = buildRoutingReport(project,"topology");
  assert.equal(calculated.kind,"topology");
  assert.ok(Object.hasOwn(calculated,"inputSnapshot"));
  assert.equal(routingIssueState(project,calculated),"current");
  assert.equal(buildRoutingView(project,null,{reports:[calculated]}).checks.topology.state,"current");
});

test("ZIP с публичным снимком сохраняет publicSummary без локального входа", async () => {
  const { packProject, unpackProject } = await import("../src/projectFile.js");
  const packed = await viewLinkPack({...publicProject,markTypes:createProject().markTypes},{...codec,includeRouting:true});
  const read = await viewLinkRead(packed.text,codec);
  const zip = await packProject(read.project,new Map());
  const {project} = await unpackProject(zip);
  assert.equal(project.routingReports[0].kind,"publicSummary");
  assert.equal(project.routingReports[0].issuedState,"draft");
  assert.equal(project.routingReports[0].inputSnapshot,undefined);
  assert.equal(JSON.stringify(project.routingReports).includes(secret),false);
  assert.equal(appAllows("checkRouting",{app:"view",layout:"desktop",project}),false);
});
