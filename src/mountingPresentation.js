import {strings,text} from "./strings.js";
export function mountingDetachMessage(before,after) {
 const number=value=>Number.isFinite(value)?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:1}).format(value):strings.mounting.unknown;
 const point=g=>text("mounting.placement",{x:number(g?.pointMm?.x),y:number(g?.pointMm?.y),z:number(g?.centerMm)});
 return text("mounting.unlinkMessage",{before:point(before),after:point(after)});
}
