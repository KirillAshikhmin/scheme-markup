import { volumeBasis } from "./camera.js";
import { gesturePinchOf, gesturePinchStep } from "../gestures.js";
import { volumeAroundReach, volumeAroundSpeed } from "./around.js";
import { volumeGroundMm } from "./walk.js";
import { VOLUME_LOOK_DEG_PX, VOLUME_PITCH_MAX_DEG, VOLUME_RUN_MM_S, VOLUME_WALK_MM_S } from "./measures.js";

/** Shared free-camera movement for Volume and Cables. View state never edits the project. */
export function volumeNavigationLook(camera, dx, dy) {
  const pixel = VOLUME_LOOK_DEG_PX * Math.PI / 180;
  const limit = VOLUME_PITCH_MAX_DEG * Math.PI / 180;
  return {...camera, yaw:camera.yaw + dx * pixel,
    pitch:Math.max(-limit,Math.min(limit,camera.pitch - dy * pixel))};
}

export function volumeNavigationZoom(camera, factor, scene = null) {
  const value = Number(factor) > 0 ? Number(factor) : 1;
  const step = volumeAroundReach(camera.eye, camera.pitch) * (1 - 1 / value);
  const {fwd} = volumeBasis(camera);
  return {...camera,eye:{x:camera.eye.x+fwd.x*step,y:camera.eye.y+fwd.y*step,
    z:volumeGroundMm(camera.eye.z+fwd.z*step,volumeNavigationGround(scene))}};
}

export function volumeNavigationFly(camera, {forward, side, scale, speed, lift = 0}, scene = null) {
  const {fwd,right} = volumeBasis(camera);
  return {...camera,eye:{
    x:camera.eye.x+(fwd.x*forward+right.x*side)*scale,
    y:camera.eye.y+(fwd.y*forward+right.y*side)*scale,
    z:volumeGroundMm(camera.eye.z+fwd.z*forward*scale+lift*speed,volumeNavigationGround(scene)),
  }};
}


// Одиночная схема и стопка могут начинаться ниже нуля. Число принимаем
// для прежних вызовов, у которых вычисленная отметка уже есть.
function volumeNavigationGround(scene) {
  return typeof scene === "number" ? scene : scene?.stackMm?.bottomMm ?? scene?.groundMm ?? 0;
}

/** Клавиша → куда шагаем: вперёд/назад и в сторону, в осях камеры. */
export function volumeNavigationDirection(code) {
  if (code === "KeyW" || code === "ArrowUp") return { forward: 1, side: 0, turn: 0 };
  if (code === "KeyS" || code === "ArrowDown") return { forward: -1, side: 0, turn: 0 };
  if (code === "KeyA") return { forward: 0, side: -1, turn: 0 };
  if (code === "KeyD") return { forward: 0, side: 1, turn: 0 };
  // Стрелки влево-вправо вертят, а не ходят: без мыши повернуться иначе нечем,
  // а боком ходят по A и D, как привыкли.
  //
  // **Q и E поворот больше не делают** (G207): E заказчик отдал двери, а Q
  // оставлять в одиночестве нельзя — пара «Q влево, E вправо» тем и была
  // хороша, что симметрична, а один Q читался бы как опечатка. Поворот остался
  // у стрелок, которыми его и делают без мыши.
  if (code === "ArrowLeft") return { forward: 0, side: 0, turn: -1 };
  if (code === "ArrowRight") return { forward: 0, side: 0, turn: 1 };
  return null;
}

/** Одна команда движения на кадр и для клавиш, и для джойстика.
 * Камера идёт по взгляду, человек — по полу. Препятствия проверяет его поле. */
export function volumeNavigationInput(keys, pad, seconds, camera = null) {
  let forward = pad?.forward || 0, side = pad?.side || 0, turn = 0;
  let run = pad?.run === true;
  for (const code of keys.keys()) {
    if (code === "ShiftLeft" || code === "ShiftRight") run = true;
    const move = volumeNavigationDirection(code);
    if (!move) continue;
    forward += move.forward;
    side += move.side;
    turn += move.turn;
  }
  const spin = Math.max(-1, Math.min(1, turn)) * seconds * 2.2;
  const lift = Number(keys.has("Space")) - Number(keys.has("ControlLeft") || keys.has("ControlRight"));
  const speed = seconds * (camera
    ? volumeAroundSpeed(volumeAroundReach(camera.eye, camera.pitch), run)
    : run ? VOLUME_RUN_MM_S : VOLUME_WALK_MM_S);
  // Нормируем только диагональ и суммарный ход свыше единицы.
  const scale = speed / Math.max(1, Math.hypot(forward, side));
  return { forward, side, speed, scale, spin, lift };
}

/** Справа один палец поворачивает камеру, два сдвигают и приближают.
 * Начало щипка поглощает оба касания независимо от порядка отпускания. */
export function volumeNavigationTouches(slop) {
  const fingers = new Map();
  let pinch = null;
  return {
    down(id, point, allowPinch = true) {
      if (fingers.has(id) || fingers.size >= (allowPinch ? 2 : 1)) return null;
      fingers.set(id, { ...point, start: point, moved: false });
      if (fingers.size === 1) return "start";
      for (const finger of fingers.values()) finger.moved = true;
      pinch = gesturePinchOf(fingers.values());
      return "pinch";
    },
    move(id, point) {
      const finger = fingers.get(id);
      if (!finger) return null;
      const from = finger.moved ? { x: finger.x, y: finger.y } : finger.start;
      Object.assign(finger, point);
      if (pinch) {
        const step = gesturePinchStep(pinch, fingers.values());
        pinch = step.pinch;
        return { kind: "pinch", ...step };
      }
      const dx = point.x - from.x, dy = point.y - from.y;
      if (!finger.moved && Math.hypot(dx, dy) <= slop) return { kind: "pending" };
      finger.moved = true;
      return { kind: "look", dx, dy };
    },
    up(id) {
      const finger = fingers.get(id);
      if (!finger) return null;
      fingers.delete(id);
      pinch = null;
      return { tap: !finger.moved, x: finger.x, y: finger.y };
    },
    clear() {
      fingers.clear();
      pinch = null;
    },
  };
}
