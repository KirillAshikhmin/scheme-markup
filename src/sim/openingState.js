export function openingSectionKey(openingId,sectionId){return openingId+"#"+sectionId;}
export function openingSectionIsOpen(open,openingId,sectionId) {
 if(!open)return false;
 const has=k=>typeof open.has==="function"?open.has(k):Array.isArray(open)&&open.includes(k);
 return has(openingId+"#sections")?has(openingSectionKey(openingId,sectionId)):has(openingId)||has(openingSectionKey(openingId,sectionId));
}
export function openingSectionAction(rows,previous,sectionId,open) {
 const active=new Set(previous||[]),movable=rows.filter(s=>s.operation!=="fixed");
 const targets=sectionId?movable.filter(s=>s.id===sectionId):movable;
 for(const s of targets){if(open)active.add(s.id);else active.delete(s.id);}
 for(const id of active)if(!movable.some(s=>s.id===id))active.delete(id);
 return active;
}
