import {strings} from "../strings.js";
import {uiEl,uiField} from "./ui.js";
import {equipmentUiInput,equipmentUiSelect,equipmentUiNumber} from "./equipmentForm.js";
export function equipmentTrackFields(project,form,current,kind) {
 const w=strings.equipmentProject;
 const box=uiEl("fieldset",{class:"equipment-project__fields equipment-project__fields--columns"},uiEl("legend",{text:w.trackTitle}));
 const rail=uiEl("input",{type:"checkbox",attrs:{name:"track.rail"}});rail.checked=!!current?.trackRail;
 const mounted=uiEl("input",{type:"checkbox",attrs:{name:"track.mounted"}});mounted.checked=!!current?.trackMount;
 const railField=uiEl("label",{class:"equipment-project__choice"},[rail,uiEl("span",{text:w.trackRail})]);
 const mountedField=uiEl("label",{class:"equipment-project__choice"},[mounted,uiEl("span",{text:w.trackMount})]);
 const target=equipmentUiSelect([["",w.none],...(project.equipmentUnits||[]).filter(row=>row.kind==="linearMaterial"&&row.measurement?.lengthSource?.kind==="railPath"&&row.id!==current?.id).map(row=>[row.id,row.label||row.id])],current?.trackMount?.railUnitId,"track.railUnitId");
 const along=equipmentUiInput(current?.trackMount?.alongMm,"track.alongMm",{type:"number",min:"0",step:"any"});
 const turn=equipmentUiInput(current?.trackMount?.turnDeg,"track.turnDeg",{type:"number",step:"any"});
 const profile=equipmentUiInput(current?.trackRail?.interface??current?.trackMount?.interface,"track.interface");
 const voltage=equipmentUiInput(current?.trackRail?.voltageV??current?.trackMount?.voltageV,"track.voltageV",{type:"number",min:"0.001",step:"any"});
 const targetField=uiField(w.trackChoose,target);
 const alongField=uiField(w.trackAlong,along);
 const turnField=uiField(w.trackTurn,turn);
 const profileField=uiField(w.trackInterface,profile);
 const voltageField=uiField(w.trackVoltage,voltage);
 const hint=uiEl("p",{class:"equipment-project__hint",text:w.trackHint});
 const refresh=()=>{
  const linear=kind.value==="linearMaterial",active=linear?rail.checked:kind.value==="device"&&mounted.checked;
  railField.hidden=!linear;mountedField.hidden=kind.value!=="device";box.hidden=kind.value==="enclosure";
  for(const field of [targetField,alongField,turnField])field.hidden=!active||linear;
  for(const field of [profileField,voltageField,hint])field.hidden=!active;
  target.required=active&&!linear;
 };
 rail.addEventListener("change",refresh);mounted.addEventListener("change",refresh);kind.addEventListener("change",refresh);
 box.append(railField,mountedField,targetField,alongField,turnField,profileField,voltageField,hint);form.append(box);refresh();
 return ()=>({trackRail:kind.value==="linearMaterial"&&rail.checked?{...current?.trackRail,interface:profile.value.trim()||null,voltageV:equipmentUiNumber(voltage)}:null,
  trackMount:kind.value==="device"&&mounted.checked?{...current?.trackMount,railUnitId:target.value,alongMm:equipmentUiNumber(along),turnDeg:equipmentUiNumber(turn),interface:profile.value.trim()||null,voltageV:equipmentUiNumber(voltage)}:null});
}
