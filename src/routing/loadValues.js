export const electricalNumber=value=>typeof value==='number'&&Number.isFinite(value);
export const electricalPositive=value=>electricalNumber(value)&&value>0;
export const electricalNonnegative=value=>electricalNumber(value)&&value>=0;
export const electricalRef=(collection,id)=>({collection,id});
export const electricalValue=(name,value,unit)=>({name,value:value??null,unit});
export function electricalSource(snapshot){return typeof snapshot?.source?.document==='string'&&!!snapshot.source.document.trim();}

/** Active input watts only; current alone does not establish real input power. */
export function electricalInputPower(snapshot,quantity=1) {
 const data=snapshot?.data||{};
 if(!electricalNonnegative(quantity)||!electricalNonnegative(data.powerW))return null;
 if(data.inputKind==="activeInput")return data.powerW*quantity;
 if(data.inputKind==="activeOutput"&&electricalPositive(data.efficiency)&&data.efficiency<=1)return data.powerW/data.efficiency*quantity;
 return null;
}
