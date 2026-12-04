import { volumeBasis } from "./camera.js";
import { volumeAroundReach } from "./around.js";
import { volumeGroundMm } from "./walk.js";
import { VOLUME_LOOK_DEG_PX, VOLUME_PITCH_MAX_DEG } from "./measures.js";

/** Shared free-camera movement for Volume and Cables. View state never edits the project. */
export function volumeNavigationLook(camera, dx, dy) {
  const pixel = VOLUME_LOOK_DEG_PX * Math.PI / 180;
  const limit = VOLUME_PITCH_MAX_DEG * Math.PI / 180;
  return {...camera, yaw:camera.yaw + dx * pixel,
    pitch:Math.max(-limit,Math.min(limit,camera.pitch - dy * pixel))};
}

export function volumeNavigationZoom(camera, factor, groundMm = 0) {
  const value = Number(factor) > 0 ? Number(factor) : 1;
  const step = volumeAroundReach(camera.eye, camera.pitch) * (1 - 1 / value);
  const {fwd} = volumeBasis(camera);
  return {...camera,eye:{x:camera.eye.x+fwd.x*step,y:camera.eye.y+fwd.y*step,
    z:volumeGroundMm(camera.eye.z+fwd.z*step,groundMm)}};
}

export function volumeNavigationFly(camera, {forward, side, scale, speed, lift = 0}, groundMm = 0) {
  const {fwd,right} = volumeBasis(camera);
  return {...camera,eye:{
    x:camera.eye.x+(fwd.x*forward+right.x*side)*scale,
    y:camera.eye.y+(fwd.y*forward+right.y*side)*scale,
    z:volumeGroundMm(camera.eye.z+fwd.z*forward*scale+lift*speed,groundMm),
  }};
}
