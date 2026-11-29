import { strings } from "./strings.js";

export function arrangePoint(matrix, point) {
  return {x:matrix.a*point.x+matrix.c*point.y+matrix.e,y:matrix.b*point.x+matrix.d*point.y+matrix.f};
}
function arrangeIdentity(dx=0,dy=0) {return {a:1,b:0,c:0,d:1,e:dx,f:dy};}
function arrangeBounds(points) {
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return {x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
}

// Пиксели исходного плана: обе оси имеют одну физическую меру, в отличие от долей.
export function arrangeMatrices(units, options, pixelsPerMeter) {
  const {kind,axis="x"}=options || {};
  const words=strings.arrange;
  if (!["align","distribute","step","rotate","mirror","repeat"].includes(kind)||!["x","y"].includes(axis)) throw new Error(words.invalid);
  if (!units.length || units.some(unit=>!unit.points.length || unit.points.some(p=>![p.x,p.y].every(Number.isFinite)))) throw new Error(words.invalid);
  const centers=units.map(unit=>arrangeBounds(unit.points));
  const center=arrangeBounds(units.flatMap(unit=>unit.points));
  let step=0;
  if (kind==="step"||kind==="repeat") {
    if (!(pixelsPerMeter>0)) throw new Error(words.noScale);
    if (!Number.isFinite(options.stepMm)||options.stepMm<=0) throw new Error(words.invalidStep);
    step=options.stepMm*pixelsPerMeter/1000;
  }
  if (["align","step"].includes(kind)&&units.length<2) throw new Error(words.needTwo);
  if (kind==="distribute"&&units.length<3) throw new Error(words.needThree);
  let count=1;
  if (kind==="repeat") {
    count=options.count;
    if (!Number.isInteger(count)||count<2||count>100||count*units.length>2000) throw new Error(words.invalidCount);
  }
  const sorted=centers.map((point,index)=>({point,index})).sort((a,b)=>a.point[axis]-b.point[axis]||a.index-b.index);
  const rank=new Map(sorted.map((item,index)=>[item.index,index]));
  const result=[];
  for(let copy=kind==="repeat"?1:0;copy<count;copy++) {
    for(let index=0;index<units.length;index++) {
      let matrix=arrangeIdentity();
      if (["align","distribute","step"].includes(kind)) {
        const first=sorted[0].point[axis],last=sorted.at(-1).point[axis];
        const target=kind==="align" ? center[axis] : first+rank.get(index)*(kind==="step"?step:(last-first)/(units.length-1));
        matrix=arrangeIdentity(axis==="x"?target-centers[index].x:0,axis==="y"?target-centers[index].y:0);
      } else if (kind==="repeat") {
        matrix=arrangeIdentity(axis==="x"?step*copy:0,axis==="y"?step*copy:0);
      } else {
        let a=1,b=0,c=0,d=1;
        if(kind==="rotate") {
          if(!Number.isFinite(options.angle)||Math.abs(options.angle)>360) throw new Error(words.invalidAngle);
          const radians=options.angle*Math.PI/180;
          a=d=Math.cos(radians);b=Math.sin(radians);c=-b;
        } else if(axis==="x") a=-1; else d=-1;
        matrix={a,b,c,d,e:center.x-a*center.x-c*center.y,f:center.y-b*center.x-d*center.y};
      }
      result.push({index,copy,matrix});
    }
  }
  return result;
}
