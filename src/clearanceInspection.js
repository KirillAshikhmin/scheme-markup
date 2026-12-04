import {clearanceMaterialOverlap,CLEARANCE_TOLERANCE_MM} from "./clearanceGeometry.js";
function clearanceBoundsMeet(a,b) {
 if(!a||!b)return true;
 return ["x","y","z"].every(k=>Math.min(a.max[k],b.max[k])-Math.max(a.min[k],b.min[k])>CLEARANCE_TOLERANCE_MM);
}
export function inspectClearance(required,obstacles) {
 if(!required?.length||required.some(v=>!v))return {status:"unknown",hits:[],unknown:[]};
 const hits=[],unknown=[];
 for(const obstacle of obstacles||[]){
  if(obstacle.completeness!=="known"){
   if(required.some(v=>clearanceBoundsMeet(v.bounds,obstacle.bounds)))unknown.push(obstacle);
   continue;
  }
  if(required.some(v=>(obstacle.solids||[]).some(s=>clearanceMaterialOverlap(v,s,obstacle.free||[]))))hits.push(obstacle);
 }
 return {status:hits.length?"blocked":unknown.length?"unknown":"clear",hits,unknown};
}
