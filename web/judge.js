// Photo score out of 100, as a checklist the player can read:
//   5 items × 20 points: 안 잘림, 크기, 구도, 안 가려짐, 눈맞춤
//   each item is ✓ (20), △ (10) or ✗ (0), read from photo.js's coefficients with fixed bands.
// photo.js measures (projection, clipping, composition, occlusion); this file only turns its numbers
// into points, so the player can tell exactly which item cost how many points.
// Completely hidden (no sample ray gets through) -> 0 points, whatever the other items say.
// C눈맞춤: on the ground, angle between where the animal faces (+Z of the model) and the camera.
//          FACE_FULL degrees or less -> 1, side view (90°) or behind -> 0.
import * as THREE from 'three';
import { scorePhoto } from './photo.js';

export const JUDGE = {
  ITEM: 20,              // points for a ✓
  HALF: 10,              // points for a △
  CUT_OK: 0.95, CUT_HALF: 0.8,           // share of R inside the frame
  SIZE_OK: [0.2, 0.5],                   // share of the screen: ✓ inside this range
  SIZE_HALF: [0.1, 0.7],                 //                     △ inside this one
  COMP_OK: 0.85, COMP_HALF: 0.65,        // C구도 from photo.js (lower thirds points)
  OCC_OK: 0.8, OCC_HALF: 0.6,            // 4 of 5 sample rays get through: ✓, 3 of 5: △
  FACE_OK: 0.7, FACE_HALF: 0.3,          // C눈맞춤
  FACE_FULL: 30,         // degrees: within this the animal counts as fully facing the camera
};

// the checklist, in the order it is shown (popup, guide)
export const ITEMS = [
  { key: 'cut', label: '안 잘림' },
  { key: 'size', label: '크기' },
  { key: 'comp', label: '구도' },
  { key: 'occ', label: '안 가려짐' },
  { key: 'face', label: '눈맞춤' },
];
export const MARK = ['✗', '△', '✓'];   // level 0, 1, 2 (shape + text, never color only)

// advice for a photo with no animal in it (round.js calls the photo "빈 사진")
const NOBODY = '동물이 안 찍혔어요. 화면 안에 동물이 들어오게 찍어 보세요.';
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const band = (v, ok, half) => (v >= ok ? 2 : v >= half ? 1 : 0);
const inside = (v, [lo, hi]) => v >= lo && v <= hi;

// C눈맞춤 for one animal and the camera position
export function facing(animal, eye) {
  const h = animal.obj.rotation.y, p = animal.obj.position;
  const dx = eye.x - p.x, dz = eye.z - p.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return 0;
  const cos = (Math.sin(h) * dx + Math.cos(h) * dz) / len;    // forward · (animal -> camera)
  return clamp01(cos / Math.cos(THREE.MathUtils.degToRad(JUDGE.FACE_FULL)));
}

// coefficients (photo.js) + facing -> [{ key, label, level 0..2, mark, pts }]
export function checklist(k, face) {
  const J = JUDGE;
  const level = {
    cut: band(k.cut, J.CUT_OK, J.CUT_HALF),
    size: inside(k.area, J.SIZE_OK) ? 2 : inside(k.area, J.SIZE_HALF) ? 1 : 0,
    comp: band(k.comp, J.COMP_OK, J.COMP_HALF),
    occ: band(k.occ, J.OCC_OK, J.OCC_HALF),
    face: band(face, J.FACE_OK, J.FACE_HALF),
  };
  return ITEMS.map(({ key, label }) => ({
    key, label, level: level[key], mark: MARK[level[key]], pts: [0, J.HALF, J.ITEM][level[key]],
  }));
}

// one line of advice: the item that lost the most points (first in ITEMS order on a tie)
function adviceFor(checks, k) {
  const worst = checks.reduce((w, c) => (c.level < w.level ? c : w));
  if (worst.level === 2) return '완벽한 한 장이에요!';
  switch (worst.key) {
    case 'cut': return '몸이 조금 잘렸어요. 화면 안에 쏙 들어오게 찍어 보세요.';
    case 'size': return k.area > JUDGE.SIZE_OK[1] ? '너무 가까워요. 한 걸음 물러나 보세요.' : '너무 작아요. 더 가까이 다가가 보세요.';
    case 'comp': return '아래쪽 ◎에 맞추면 더 예뻐요.';
    case 'occ': return '뭔가에 살짝 가렸어요. 옆으로 돌아가 보세요.';
    default: return '얼굴이 보이면 더 귀여워요. 앞쪽으로 돌아가 보세요.';
  }
}

// Same shape as scorePhoto's result (so principle.js and round.js read it the same way), plus
//   score (0..100), face (C눈맞춤), checks (checklist)
export function judgePhoto(camera, animals, colliders) {
  camera.updateMatrixWorld(true);
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const stats = { rays: 0, tests: 0, cells: 0, boxes: 0, grid: false };
  const all = [];
  // one animal at a time, so each result is tied to its animal (facing needs the model's heading)
  for (const a of animals) {
    const r = scorePhoto(camera, [a], colliders);
    if (!r.coeffs) continue;                               // not on screen (or hidden panda)
    if (r.occStats) {
      stats.rays += r.occStats.rays; stats.tests += r.occStats.tests; stats.cells += r.occStats.cells;
      stats.boxes = r.occStats.boxes; stats.grid = r.occStats.grid;
    }
    const k = r.coeffs;
    r.animal = a;                                          // main.js: is the main subject doing something (action shot)
    r.face = facing(a, eye);
    r.checks = checklist(k, r.face);
    r.score = k.occ === 0 ? 0 : r.checks.reduce((s, c) => s + c.pts, 0);   // fully hidden: nothing counts
    r.advice = `${r.name} · ${k.occ === 0 ? '완전히 가려져서 안 보여요. 옆으로 돌아가 보세요.' : adviceFor(r.checks, k)}`;
    all.push(r);
  }
  if (all.length === 0) return { ...scorePhoto(camera, [], colliders), advice: NOBODY, all };   // empty photo
  // main subject: the animal with the most points
  const best = all.reduce((b, r) => (r.score > b.score ? r : b));
  best.all = all;
  best.occStats = stats;
  return best;
}
