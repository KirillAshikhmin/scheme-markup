// Sheet-space layout only; physical point and object positions never move.
export function elevationCallouts(items,bounds,gap=4,obstacles=[]) {
 const placed=[];
 for(const item of items){
  const width=Math.min(Math.max(1,item.width),Math.max(1,bounds.right-bounds.left));
  const height=Math.max(1,item.height);
  const x=Math.max(bounds.left+width/2,Math.min(bounds.right-width/2,item.x));
  const y=Math.max(bounds.top+height/2,Math.min(bounds.bottom-height/2,item.y));
  const free=(cx,cy)=>[...placed,...obstacles].every(p=>Math.abs(p.x-cx)>=(p.width+width)/2+gap-.001||Math.abs(p.y-cy)>=(p.height+height)/2+gap-.001);
  const xs=new Set([x,bounds.left+width/2,bounds.right-width/2]);
  const ys=new Set([y,bounds.top+height/2,bounds.bottom-height/2]);
  for(let step=1;step<=items.length+2;step++){
   for(const cx of [x-step*(width+gap),x+step*(width+gap)])if(cx>=bounds.left+width/2&&cx<=bounds.right-width/2)xs.add(cx);
   for(const cy of [y-step*(height+gap),y+step*(height+gap)])if(cy>=bounds.top+height/2&&cy<=bounds.bottom-height/2)ys.add(cy);
  }
  const candidates=[...xs].flatMap(cx=>[...ys].map(cy=>({x:cx,y:cy})));
  candidates.sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y)||Math.abs(a.x-x)-Math.abs(b.x-x));
  const position=candidates.find(p=>free(p.x,p.y));
  placed.push({...item,width,height,anchor:{x:item.x,y:item.y},...(position||{x,y}),overflow:!position});
 }
 return placed;
}
export function openingSectionEdges(sections) {
 const edges=new Map();
 for(const section of sections||[]){
  const b=section.bounds;if(!b)continue;
  const points=[{x:b.u0,y:b.v0},{x:b.u1,y:b.v0},{x:b.u1,y:b.v1},{x:b.u0,y:b.v1}];
  for(let i=0;i<4;i++){const a=points[i],c=points[(i+1)%4],key=[a.x+","+a.y,c.x+","+c.y].sort().join("/");if(!edges.has(key))edges.set(key,{a,b:c});}
 }
 return [...edges.values()];
}
