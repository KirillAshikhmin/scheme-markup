// A physical jacket can serve several independent circuits. Pair ownership
// comes from the cable passport, never from the order of roles or channels.
export function cableTwists(cable){
  const data=cable?.profileSnapshot?.data,cores=data?.cores;
  if(!Array.isArray(cores)||!cores.length||cores.length!==2*data.pairs||cores.some(c=>!c?.label))return [];
  const palette={"синий":"#257ad4","оранжевый":"#f07e22","зелёный":"#169b60","коричневый":"#915336"};
  const groups=new Map();
  for(const core of cores){
    const color=String(core.color||"").toLowerCase().replace("зелен","зелён");
    const name=color.replace(/^бело[- ]/,"");
    const hue=Object.hasOwn(palette,name)&&palette[name];
    if(!hue)return [];
    if(!groups.has(hue))groups.set(hue,[]);
    groups.get(hue).push({core:core.label,hue,white:color.startsWith("бело")});
  }
  const pairs=[...groups.values()];
  return pairs.every(g=>g.length===2&&g[0].white!==g[1].white)?pairs:[];
}

export function cabParkedCore(line,signal){
  const inputs=line?.settings?.twistedPairPlan?.inputs;
  return Array.isArray(inputs)&&inputs.some(input=>input.usage==="reserve"&&signal==="IN"+input.input);
}

export function cabinetCableTwists(project){
  const out=new Map();
  for(const cable of project.routingCables||[]){
    if(!cable.roles?.some(role=>role.coreMap?.some(c=>c?.function==="COM")))continue;
    const pairs=cableTwists(cable);
    if(pairs.length)out.set(cable.id,pairs);
  }
  return out;
}

// Internal jumpers have no journal entry. Require an explicit cable type,
// a circuit and numbered cores, so loose wires are never silently merged.
export function cabDryTwists(draft,wire){
  if(!/^(COM|IN\d*)$/.test(wire.signal))return;
  if(wire.cableId)return draft.cableTwists?.get(wire.cableId);
  if(!wire.lineId||!wire.from||!wire.to)return;
  const count=Number(wire.type?.match(/([1-4])\s*[xх×]\s*2(?:$|\D)/i)?.[1]);
  if(count)return ["#257ad4","#f07e22","#169b60","#915336"].slice(0,count).map((hue,i)=>
    [0,1].map(j=>({hue,white:!j,core:String(2*i+1+j)})));
}
