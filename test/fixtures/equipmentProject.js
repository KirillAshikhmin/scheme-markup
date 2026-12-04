import * as model from "../../src/model.js";
export function equipmentProjectFixture() {
  const scheme = model.addScheme(model.createProject({name:"Equipment QA"}),{name:"Floor",width:1000,height:1000});
  let project=scheme.project;
  const typeId=project.markTypes.find(type=>type.code==="Р").id;
  for(const x of [0.2,0.8])project=model.addMark(project,{schemeId:scheme.scheme.id,typeId,kind:"point",points:[{x,y:0.5}]}).project;
  project=model.addEquipment(project,{name:"Controller"}).project;
  project=model.addEquipment(project,{name:"Material"}).project;
  project=model.addPlacement(project,{equipmentId:"1",markId:"1",links:["2"]}).project;
  const end=(x,markId)=>({schemeId:scheme.scheme.id,label:"Port "+markId,host:{markId},position:{xMm:x,yMm:0,zRef:"floor",offsetMm:1000}});
  project=model.createRoutingLine(project,{label:"QF1",system:"power",source:end(0,"1"),recipients:[end(1000,"2")]}).project;
  const evidence={status:"owner",source:"PRIVATE SOURCE"};
  const unit={id:"1",key:"unit-a",label:"U1",kind:"device",equipmentId:"1",location:{markId:"1"},measurement:{kind:"piece"},procurement:{mode:"included",reserve:{kind:"pieces",value:0}},evidence};
  return {...project,equipmentUnits:[unit,{id:"2",key:"unit-b",label:"U2",kind:"linearMaterial",equipmentId:"2",location:{routingNodeId:"2"},measurement:{kind:"length",lengthMm:2350},procurement:{mode:"separate",reserve:{kind:"lengthMm",value:150},packaging:{unit:"lengthMm",size:5000}},evidence}],
    equipmentFunctions:[{id:"1",key:"function-a",label:"Channel 1",kind:"output",unitId:"1",channelKey:"out1",endpoints:[{nodeId:"1",portId:"1"}],markIds:["2"]}],
    equipmentKits:[{id:"1",key:"kit-a",label:"Kit",equipmentId:"1",members:[{unitId:"1",includedInDelivery:true}],procurementMode:"kit",evidence}],
    equipmentSelections:[{id:"1",key:"selection-a",label:"Material selection",requiredKind:"linearMaterial",requirements:{note:"PRIVATE REQUIREMENTS"},requiredQuantity:{unit:"lengthMm",value:3000},candidateEquipmentIds:["2"],selectedEquipmentId:"2",modelStatus:"selected",fulfilledUnitIds:["2"],evidence}],
    placements:project.placements.map(placement=>({...placement,unitId:"1",functionId:"1",bindingRole:"function"}))};
}
