// 사진 판정: 셔터를 누른 순간 화면에 찍힌 동물마다 점수를 매기고, 가장 높은 동물을 주인공으로 고릅니다.
//   1) 투영 (W09)  : 동물 AABB 꼭짓점 8개 → 클립 좌표 (x, y, z, w) → w로 나눠 NDC → 화면 사각형 R
//                    near 평면(w = near) 뒤로 넘어가는 모서리는 그 평면에서 잘라서 씁니다 (클리핑).
//   2) 잘림 (W09)  : R 중 화면 [-1, 1]² 안에 들어온 넓이 비율. 0.3 미만이면 "피사체 없음"으로 제외
//   3) 크기, 구도  : 화면 차지 비율, 화면 안에 남은 R의 중심과 아래쪽 교차점 (±1/3, −1/3) 사이 거리
//   4) 가림 (W10)  : 카메라 → 동물 샘플 점 5개로 ray를 쏘고, 충돌체 상자와 slab 방법으로 교차 검사
//      + 격자 가속   : 바닥(x, z)을 8 m 칸으로 나눠 칸마다 걸친 상자 목록을 미리 만들고, ray가 지나가는
//                      칸만 DDA로 따라가며 그 칸의 상자만 검사합니다. 결과는 전부 검사(brute force)와 같습니다.
// three.js의 project / Frustum / Raycaster / Ray.intersectBox 같은 내장 판정은 쓰지 않습니다.
// 쓰는 것: 행렬 값(projectionMatrix, matrixWorldInverse, matrixWorld)과 Box3.setFromObject(상자 얻기)뿐.
import * as THREE from 'three';

// SIZE_*와 base·score는 초기 곱셈 판정의 계산값으로 남겨 두었습니다.
// 최종 사진 품질은 judge.js가 area와 다섯 항목을 읽어 다시 계산합니다.
export const PHOTO = {
  MIN_CUT: 0.3,          // R이 이 비율 미만으로 화면에 들어오면 피사체 없음
  SIZE_ZERO: 0.005,      // 화면의 0.5% 이하: 크기 0점
  SIZE_LO: 0.08,         // 8% ~ 25%: 크기 1점
  SIZE_HI: 0.25,
  SIZE_BIG: 0.5,         // 25% ~ 50%: 1 → 0.85 로 조금씩, 50% 넘으면 크게 감소
  SIZE_FULL: 0.3,        // 화면을 꽉 채우면(100%) 0.3
  COMP_MIN: 0.3,         // 구도 최저점
  COMP_TOL: 0.3,       // 구도 허용 거리 = 화면 안 R 높이의 절반 × 이 값 (동물이 클수록 넓어짐)
  SAMPLES: 5,            // 가림 판정 샘플 점 수 (중심, 위, 아래, 왼쪽, 오른쪽)
  EPS: 1e-9,
  GRID: true,            // 가림 판정에 균일 격자 사용 (false면 상자 전부 검사, 성능 비교용)
  CELL: 8,               // m, 격자 한 칸
};

// 마지막 판정의 가림 검사 통계 (원리 보기·성능 비교용)
export const occStats = { rays: 0, tests: 0, boxes: 0, cells: 0 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------ 1) 투영: 상자 → 화면 사각형 R
// M = P · V (투영 행렬 × 뷰 행렬). 점 p를 동차 좌표 (x, y, z, 1)로 곱하면 클립 좌표가 나옵니다.
function toClip(p, M) {
  return new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(M);
}

// 상자 꼭짓점 8개 (월드 좌표)
function boxCorners(box) {
  const out = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}
// 상자 모서리 12개 (꼭짓점 인덱스 쌍): 인덱스 비트 = (x, y, z), 한 비트만 다른 두 점이 모서리
const EDGES = [];
for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) EDGES.push([a, a | bit]);

// 클립 좌표 꼭짓점들을 near 평면(w = near)에서 잘라 NDC 사각형 R을 구합니다.
// w ≤ 0 인 점을 그대로 w로 나누면 부호가 뒤집혀 R이 엉뚱하게 커지므로, 그런 모서리는
// near 평면과 만나는 점으로 바꿔 씁니다. 모든 점이 near 뒤면 null.
function screenRect(clips, near) {
  const pts = [];
  const keep = (c) => pts.push([c.x / c.w, c.y / c.w]);     // 원근 나눗셈 → NDC
  for (const c of clips) if (c.w >= near) keep(c);
  for (const [i, j] of EDGES) {
    const a = clips[i], b = clips[j];
    if ((a.w >= near) !== (b.w >= near)) {                    // 모서리가 near 평면을 가로지름
      const t = (near - a.w) / (b.w - a.w);
      keep(new THREE.Vector4().lerpVectors(a, b, t));
    }
  }
  if (pts.length === 0) return null;
  const R = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
  for (const [x, y] of pts) {
    R.left = Math.min(R.left, x); R.right = Math.max(R.right, x);
    R.bottom = Math.min(R.bottom, y); R.top = Math.max(R.top, y);
  }
  return R;
}

// ------------------------------------------------------------ 2) 3) 잘림, 크기, 구도 계수
function coefficients(R) {
  const w = R.right - R.left, h = R.top - R.bottom;
  if (w <= 0 || h <= 0) return null;
  // 화면 [-1, 1]² 와 R의 겹친 사각형
  const iw = Math.max(0, Math.min(1, R.right) - Math.max(-1, R.left));
  const ih = Math.max(0, Math.min(1, R.top) - Math.max(-1, R.bottom));
  const cut = (iw * ih) / (w * h);

  // 화면 차지 비율 (NDC 화면 넓이는 2 × 2 = 4)
  const area = (iw * ih) / 4;
  let size;
  if (area <= PHOTO.SIZE_ZERO) size = 0;
  else if (area < PHOTO.SIZE_LO) size = (area - PHOTO.SIZE_ZERO) / (PHOTO.SIZE_LO - PHOTO.SIZE_ZERO);
  else if (area <= PHOTO.SIZE_HI) size = 1;
  else if (area <= PHOTO.SIZE_BIG) size = lerp(1, 0.85, (area - PHOTO.SIZE_HI) / (PHOTO.SIZE_BIG - PHOTO.SIZE_HI));
  else size = lerp(0.85, PHOTO.SIZE_FULL, (area - PHOTO.SIZE_BIG) / (1 - PHOTO.SIZE_BIG));

  // 구도: 화면 안에 보이는 부분의 중심과 가까운 '아래쪽' 3분할 교차점 (±1/3, −1/3) 사이 거리 d.
  // 동물이 크면 중심을 교차점에 딱 맞추기 어려우니, 허용 거리 tol 만큼은 빼고 셉니다.
  // tol = 화면 안 R 높이의 절반 × COMP_TOL.  d' = max(0, d − tol)
  // d' = 0 이면 1점, d' = √2/3 (작은 동물이 화면 한가운데)면 0.5점이 되도록 선형으로 줄입니다.
  const cx = (Math.max(-1, R.left) + Math.min(1, R.right)) / 2;
  const cy = (Math.max(-1, R.bottom) + Math.min(1, R.top)) / 2;
  let d = Infinity, thirds = null;
  for (const px of [-1 / 3, 1 / 3]) for (const py of [-1 / 3]) {
    const di = Math.hypot(cx - px, cy - py);
    if (di < d) { d = di; thirds = [px, py]; }
  }
  const tol = (ih / 2) * PHOTO.COMP_TOL;
  const comp = clamp(1 - 0.5 * Math.max(0, d - tol) / (Math.SQRT2 / 3), PHOTO.COMP_MIN, 1);

  return { cut, size, comp, area, center: [cx, cy], thirds };
}

// ------------------------------------------------------------ 4) 가림: slab ray–AABB
// ray o + t·d 와 상자 [lo, hi] (각각 [x, y, z]). 축마다 두 평면까지의 t를 구해
// tNear = 들어가는 t 중 가장 늦은 것, tFar = 나가는 t 중 가장 이른 것.
// tNear ≤ tFar 이고 tFar ≥ 0 이면 맞음. 맞으면 처음 닿는 t(카메라가 상자 안이면 0), 아니면 null.
export function rayBox(o, d, lo, hi) {
  let tNear = -Infinity, tFar = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < PHOTO.EPS) {                 // 이 축과 평행: 두 평면 사이에 있어야만 맞을 수 있음
      if (o[k] < lo[k] || o[k] > hi[k]) return null;
      continue;
    }
    let t1 = (lo[k] - o[k]) / d[k], t2 = (hi[k] - o[k]) / d[k];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tNear = Math.max(tNear, t1);
    tFar = Math.min(tFar, t2);
    if (tNear > tFar || tFar < 0) return null;
  }
  return Math.max(tNear, 0);
}

// 바닥 충돌체 { box: lo/hi [x, z], height } / { circle: c, r } → 3D 상자 [x, y, z]. 원은 외접 정사각형 기둥으로 근사.
function colliderBox(c) {
  if (c.type === 'box') return { lo: [c.lo[0], 0, c.lo[1]], hi: [c.hi[0], c.height, c.hi[1]] };
  return { lo: [c.c[0] - c.r, 0, c.c[1] - c.r], hi: [c.c[0] + c.r, c.height, c.c[1] + c.r] };
}

// 동물 상자 안의 샘플 점 5개: 중심, 위, 아래, 그리고 카메라 기준 왼쪽·오른쪽
function samplePoints(box, right) {
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  const side = 0.3 * Math.max(s.x, s.z);
  return [
    c.clone(),
    c.clone().setY(c.y + 0.3 * s.y),
    c.clone().setY(c.y - 0.25 * s.y),
    c.clone().addScaledVector(right, -side),
    c.clone().addScaledVector(right, side),
  ];
}

// ------------------------------------------------------------ 격자 가속 (Should)
// 바닥 평면 (x, z)을 CELL × CELL 칸으로 나눈 균일 격자. 상자는 걸친 칸 모두에 들어갑니다.
// 충돌체(건물, 나무)는 움직이지 않으므로 처음 한 번만 만들고 재사용합니다.
const gridCache = new WeakMap();
function buildGrid(boxes, S) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.lo[0]); maxX = Math.max(maxX, b.hi[0]);
    minZ = Math.min(minZ, b.lo[2]); maxZ = Math.max(maxZ, b.hi[2]);
  }
  const nx = Math.max(1, Math.ceil((maxX - minX) / S)), nz = Math.max(1, Math.ceil((maxZ - minZ) / S));
  const cells = Array.from({ length: nx * nz }, () => []);
  const cx = (x) => clamp(Math.floor((x - minX) / S), 0, nx - 1);
  const cz = (z) => clamp(Math.floor((z - minZ) / S), 0, nz - 1);
  boxes.forEach((b, i) => {
    for (let ix = cx(b.lo[0]); ix <= cx(b.hi[0]); ix++)
      for (let iz = cz(b.lo[2]); iz <= cz(b.hi[2]); iz++) cells[iz * nx + ix].push(i);
  });
  return { boxes, S, minX, minZ, maxX, maxZ, nx, nz, cells, stamp: new Int32Array(boxes.length), rayId: 0 };
}
function gridFor(colliders) {
  let g = gridCache.get(colliders);
  if (!g || g.S !== PHOTO.CELL || g.boxes.length !== colliders.length) {
    g = buildGrid(colliders.map(colliderBox), PHOTO.CELL);
    gridCache.set(colliders, g);
  }
  return g;
}

// 상자 하나 검사: 동물보다 앞(카메라 쪽)에서 맞으면 가림
function blocks(o, dir, dist, b) {
  occStats.tests++;
  const t = rayBox(o, dir, b.lo, b.hi);
  return t !== null && t < dist - 0.01;
}

// 전부 검사: 상자 N개를 하나씩 (ray 하나에 최대 N번)
function occludedBrute(o, dir, dist, boxes) {
  return boxes.some((b) => blocks(o, dir, dist, b));
}

// 격자 검사: ray가 지나가는 칸만 차례로 방문 (2D DDA, Amanatides & Woo)
//   tMax = 다음 x(또는 z) 칸 경계에 닿는 t, tDelta = 칸 하나를 건너는 데 드는 t
//   둘 중 작은 쪽 축으로 한 칸씩 나아가며, t가 동물까지 거리(dist)를 넘으면 멈춤
function occludedGrid(o, dir, dist, g) {
  const id = ++g.rayId;
  // ray가 격자 바닥 사각형에 들어가고 나오는 t (y는 무한히 높은 기둥으로 보고 2D slab)
  const t01 = rayBox(o, dir, [g.minX, -1e9, g.minZ], [g.maxX, 1e9, g.maxZ]);
  if (t01 === null || t01 > dist) return false;
  const [dx, , dz] = dir, S = g.S;
  const px = o[0] + dx * t01, pz = o[2] + dz * t01;
  let ix = clamp(Math.floor((px - g.minX) / S), 0, g.nx - 1);
  let iz = clamp(Math.floor((pz - g.minZ) / S), 0, g.nz - 1);
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = Math.abs(dx) < PHOTO.EPS ? Infinity : S / Math.abs(dx);
  const tDeltaZ = Math.abs(dz) < PHOTO.EPS ? Infinity : S / Math.abs(dz);
  let tMaxX = Math.abs(dx) < PHOTO.EPS ? Infinity : (g.minX + (ix + (dx > 0 ? 1 : 0)) * S - o[0]) / dx;
  let tMaxZ = Math.abs(dz) < PHOTO.EPS ? Infinity : (g.minZ + (iz + (dz > 0 ? 1 : 0)) * S - o[2]) / dz;
  for (;;) {
    occStats.cells++;
    for (const i of g.cells[iz * g.nx + ix]) {
      if (g.stamp[i] === id) continue;          // 여러 칸에 걸친 상자는 ray 하나당 한 번만 검사
      g.stamp[i] = id;
      if (blocks(o, dir, dist, g.boxes[i])) return true;
    }
    if (tMaxX < tMaxZ) {
      if (tMaxX > dist) return false;
      ix += stepX; tMaxX += tDeltaX;
    } else {
      if (tMaxZ > dist) return false;
      iz += stepZ; tMaxZ += tDeltaZ;
    }
    if (ix < 0 || iz < 0 || ix >= g.nx || iz >= g.nz) return false;   // 격자 밖으로 나감
  }
}

// 샘플 점마다 안 가려졌는지 (true / false). 안 가려진 비율이 C가림.
function visibility(points, eye, colliders) {
  const g = PHOTO.GRID ? gridFor(colliders) : null;
  const boxes = g ? g.boxes : colliders.map(colliderBox);
  occStats.boxes = boxes.length;
  return points.map((p) => {
    const d = [p.x - eye.x, p.y - eye.y, p.z - eye.z];
    const dist = Math.hypot(...d);
    if (dist < PHOTO.EPS) return true;
    const dir = d.map((v) => v / dist);
    const o = [eye.x, eye.y, eye.z];
    occStats.rays++;
    return !(g ? occludedGrid(o, dir, dist, g) : occludedBrute(o, dir, dist, boxes));
  });
}

// 성능 비교: 같은 장면을 격자 없이 / 격자로 n번씩 판정해서 셔터 1회 평균 ms와 상자 검사 수를 잽니다.
// 콘솔에서 (?debug) game.benchmark() 로 부릅니다. 두 방식의 점수가 같은지도 확인합니다.
export function benchmarkOcclusion(camera, animals, colliders, n = 200) {
  const saved = PHOTO.GRID, out = {};
  for (const mode of [false, true]) {
    PHOTO.GRID = mode;
    scorePhoto(camera, animals, colliders);   // 격자를 미리 만들어 둠 (첫 판정 비용 제외)
    const t0 = performance.now();
    let r;
    for (let i = 0; i < n; i++) r = scorePhoto(camera, animals, colliders);
    out[mode ? 'grid' : 'brute'] = {
      ms: (performance.now() - t0) / n, rays: occStats.rays, tests: occStats.tests, cells: occStats.cells,
      scores: (r.all ?? []).map((a) => a.base),
    };
  }
  PHOTO.GRID = saved;
  out.same = JSON.stringify(out.grid.scores) === JSON.stringify(out.brute.scores);
  out.boxes = occStats.boxes;
  return out;
}

// ------------------------------------------------------------ 조언: 가장 낮은 계수 기준
function adviceFor(k) {
  const items = [
    [k.cut, '잘렸어요. 동물이 화면 안에 다 들어오게 찍어 보세요.'],
    [k.size, k.area > PHOTO.SIZE_HI ? '너무 가까워요. 조금 뒤로 물러나 보세요.' : '너무 작아요. 더 가까이 가거나 줌을 써 보세요.'],
    [k.comp, '3분할 교차점에 맞춰 보세요.'],
    [k.occ, '가려졌어요. 옆으로 돌아가서 찍어 보세요.'],
  ];
  items.sort((a, b) => a[0] - b[0]);
  return items[0][0] >= 0.9 ? '좋은 사진이에요!' : items[0][1];
}

// ------------------------------------------------------------ 메인
// 반환: 주인공 { score, base, advice, name, species, mult, coeffs: { cut, size, comp, occ }, rect,
//              center, thirds, samples: [{ ndc: [x, y], visible }] } + all (화면에 들어온 동물 전부, 같은 모양)
//   base  = 초기 곱셈 계수의 곱 × 100 (진단용으로 보존한 값)
//   score = base × 희귀도 배수 (초기 값). 최종 품질 점수·주인공·인생샷은 judge.js/round.js가 다시 결정합니다.
// center, thirds, samples 는 "원리 보기" 오버레이가 그리는 데만 씁니다.
export function scorePhoto(camera, animals, colliders) {
  camera.updateMatrixWorld(true);
  const M = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();   // 카메라 x축
  occStats.rays = occStats.tests = occStats.cells = 0;

  let best = null;
  const all = [];
  for (const a of animals) {
    let shown = true;
    for (let o = a.obj; o; o = o.parent) if (!o.visible) shown = false;
    if (!shown) continue;

    const box = new THREE.Box3().setFromObject(a.obj);
    const R = screenRect(boxCorners(box).map((p) => toClip(p, M)), camera.near);
    if (!R) continue;
    const k = coefficients(R);
    // 화면 밖(잘림 < 0.3)인 동물은 ray를 쏘기 전에 제외 (15마리 × 5 ray = 최대 75개)
    if (!k || k.cut < PHOTO.MIN_CUT) continue;

    const pts = samplePoints(box, right);
    const vis = visibility(pts, eye, colliders);
    k.occ = vis.filter(Boolean).length / vis.length;

    const base = 100 * k.cut * k.size * k.comp * k.occ;
    const mult = Number.isFinite(a.mult) && a.mult > 0 ? a.mult : 1;
    const result = {
      score: Math.round(base * mult),
      base: Math.round(base),
      name: a.name ?? a.species,
      species: a.species,
      mult,
      coeffs: { cut: k.cut, size: k.size, comp: k.comp, occ: k.occ, area: k.area },   // area: 화면 차지 비율 (judge.js 크기 구간)
      rect: R,
      center: k.center,
      thirds: k.thirds,
      // 그리기용: near 앞에 있는 샘플만 화면 좌표가 있음
      samples: pts.map((p, i) => { const c = toClip(p, M); return { ndc: c.w >= camera.near ? [c.x / c.w, c.y / c.w] : null, visible: vis[i] }; }),
    };
    result.advice = `${result.name} · ${adviceFor(k)}`;
    all.push(result);
    if (!best || result.score > best.score) best = result;
  }

  if (!best) return { score: 0, base: 0, advice: '피사체 없음 · 동물이 화면에 들어오게 찍어 보세요.', all };
  best.all = all;
  best.occStats = { ...occStats, grid: PHOTO.GRID };   // 원리 보기: 상자 검사 수 (격자 vs 전부)
  return best;
}
