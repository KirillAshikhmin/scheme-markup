export function documentCellLines(value,width,measure) {
 const result=[];
 for(const raw of String(value??"").split("\n")){
  let rest=raw;
  if(!rest){result.push("");continue;}
  while(rest&&measure(rest)>width){
   let end=1;while(end<rest.length&&measure(rest.slice(0,end+1))<=width)end++;
   const space=rest.lastIndexOf(" ",end);
   if(space>0)end=space;
   result.push(rest.slice(0,end));rest=rest.slice(end).replace(/^ +/,"");
  }
  if(rest)result.push(rest);
 }
 return result;
}
export function documentPrintTable(table,widths,measure) {
 const expand=rows=>(rows||[]).flatMap(row=>{
  const cells=row.cells.map((cell,i)=>documentCellLines(cell,widths[i],measure));
  const count=Math.max(...cells.map(c=>c.length),1);
  return Array.from({length:count},(_,i)=>({...row,id:row.id+":"+i,recordId:row.id,continuation:i>0,last:i===count-1,cells:cells.map(lines=>lines[i]||"")}));
 });
 return {...table,...(Array.isArray(table.groups)?{groups:table.groups.map(g=>({...g,rows:expand(g.rows)}))}:{rows:expand(table.rows)})};
}
