// P3 "찰칵! 동물 사진사" (three.js), built on the P3 Starter: walk around a Kenney town with
// 15 animals, the mouse turns the view (pointer lock), hold the right mouse button for the
// viewfinder, left click or Space to take a photo.
// Run a local server in the P3-Starter-Pack folder:  python -m http.server 8000
// then open http://localhost:8000/web/
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Animator, Dog, Player, headingOf } from './actors.js';
import { Ball, makeCollider, mouseRay, rayAABB, rayGround } from './physics.js';
import { Minimap, RANGE, SIZE } from './minimap.js';
import { Sound } from './sound.js';
import { benchmarkOcclusion, PHOTO, scorePhoto } from './photo.js';
import { judgePhoto, JUDGE } from './judge.js';
import { Round, RoundView } from './round.js';
import { Missions, MissionView, targetSpecies, COMP_OK, SPECIES_ICON } from './missions.js';
import { CompassBar } from './compass.js';
import { Principle } from './principle.js';
import { Music, makeAnimalCalls } from './synth.js';

const MODELS = '../assets/models/';
const params = new URLSearchParams(location.search);   // test options: cam, demo, t

// ------------------------------------------------------------ renderer and scene
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const data = await (await fetch('../' + (params.get('scene') ?? 'scene.json'), { cache: 'no-cache' })).json();   // no-cache: edits show on reload   // ?scene=other.json
// Golden hour: a sky gradient (dusk blue -> peach at the horizon), warm fog of the horizon color,
// a low warm sun (scene.json "sun") with long shadows, and a warm-sky / green-ground hemisphere fill.
const GOLDEN = { TOP: '#6f8fc4', MID: '#e9b6a0', HORIZON: '#ffd3a1', FOG: '#f4c99d', FOG_DENSITY: 0.011,
                 HEMI_SKY: '#ffd9b3', HEMI_GROUND: '#4f6b3a', HEMI: 0.45, ENV: 0.25, EXPOSURE: 1.0 };
function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, GOLDEN.TOP);
  grad.addColorStop(0.55, GOLDEN.MID);
  grad.addColorStop(1, GOLDEN.HORIZON);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
scene.background = skyTexture();
scene.fog = new THREE.FogExp2(GOLDEN.FOG, GOLDEN.FOG_DENSITY);
renderer.toneMappingExposure = GOLDEN.EXPOSURE;
scene.add(new THREE.HemisphereLight(GOLDEN.HEMI_SKY, GOLDEN.HEMI_GROUND, GOLDEN.HEMI));

// image-based ambient light from an HDRI (Poly Haven, CC0), turned down so the warm sun leads
const hdr = await new RGBELoader().loadAsync('../assets/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromEquirectangular(hdr).texture;
scene.environmentIntensity = GOLDEN.ENV;
hdr.dispose();

// sun with a shadow camera that follows the player
const sunDir = new THREE.Vector3(...data.sun.direction).normalize();
const sun = new THREE.DirectionalLight(new THREE.Color(...data.sun.color), data.sun.intensity * 1.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(data.ground.size, data.ground.size),
  new THREE.MeshStandardMaterial({ color: data.ground.color, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;     // 2 cm below y = 0, so road tiles never fight with the grass
ground.receiveShadow = true;
scene.add(ground);

// ------------------------------------------------------------ models
const loader = new GLTFLoader();
const cache = new Map();
function loadGLB(rel) {
  if (!cache.has(rel)) cache.set(rel, loader.loadAsync(MODELS + rel));
  return cache.get(rel);
}

async function place(desc) {
  const gltf = await loadGLB(desc.model);
  const kit = desc.model.split('/')[0];
  // SkeletonUtils.clone also copies bones, so skinned characters can be instanced
  const obj = SkeletonUtils.clone(gltf.scene);
  obj.name = desc.model.split('/').pop().replace('.glb', '');
  // small ground decorations (flowers, crops, ...) only receive shadows: half the shadow-pass draw calls
  const small = /flower|mushroom|grass|crop|lily|path|dirt|stone_small|rock_small/.test(desc.model);
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !small;
      o.receiveShadow = true;
      if (o.material.map) o.material.map.magFilter = THREE.NearestFilter;   // crisp color atlas
    }
  });
  obj.position.set(...(desc.pos ?? [0, 0, 0]));
  obj.rotation.y = THREE.MathUtils.degToRad(desc.rotY ?? 0);
  obj.scale.setScalar((desc.scale ?? 1) * (data.kitScale[kit] ?? 1));
  if (desc.girth) { obj.scale.x *= desc.girth; obj.scale.z *= desc.girth; }   // chubbier: wider, same height
  scene.add(obj);
  return { obj, clips: gltf.animations };
}

const props = await Promise.all(data.props.map(place));
// world-space AABBs (rest pose): picking, and ground-plane colliders (see physics.js)
for (const p of props) { p.obj.updateMatrixWorld(true); p.box = new THREE.Box3().setFromObject(p.obj); }
// props never move: freeze their matrices so the renderer skips recomputing ~450 world matrices a frame
for (const p of props) p.obj.traverse((o) => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
const colliders = props.map((p) => makeCollider(p.obj.name, p.box, p.obj.position)).filter(Boolean);

const p = await place(data.player);
const player = new Player(p.obj, new Animator(p.obj, p.clips), colliders);
p.obj.updateMatrixWorld(true);
const EYE = 0.92 * new THREE.Box3().setFromObject(p.obj).max.y;   // viewfinder eye height, m

// 15 animals (scene.json "animals"), each one a Dog state machine with its species' personality.
// Fox and deer run away inside their "flee" distance (actors.js FLEE); the panda comes and goes (below).
const animals = await Promise.all(data.animals.map(async (a, i) => {
  const sp = data.species[a.species];
  const spawn = [a.home[0] + 0.8 * Math.cos(2.4 * i), 0, a.home[2] + 0.8 * Math.sin(2.4 * i)];   // flock members do not overlap
  const { obj, clips } = await place({ model: sp.model, pos: spawn, rotY: 360 * ((i * 0.618) % 1), scale: sp.scale, girth: sp.girth });
  const brain = new Dog(obj, new Animator(obj, clips), a.home, sp.wanderRadius, colliders, 7 + 31 * i, sp);
  brain.timer = i * 0.37;              // so they do not all start walking on the same frame
  return { obj, brain, species: a.species, name: sp.name, rarity: sp.rarity, mult: data.rarity[sp.rarity].mult };
}));
const dog = animals.find((a) => a.species === 'dog').brain;   // the one that greets and plays fetch

// The panda is out for SHOW s, then hides for CYCLE - SHOW s (first out after 8 s: 8-38, 46-76, ... s).
// It used to be out 10 s in every 20 s, which was too short and too rare to find.
// While hidden it is invisible (photo.js skips it) and does not move.
const PANDA = { CYCLE: 38, SHOW: 30 };
const panda = animals.find((a) => a.species === 'panda');
let pandaClock = 0;
const hudPanda = document.getElementById('panda');
function updatePanda(dt) {
  if (!panda) return;
  pandaClock += dt;
  const shown = pandaClock % PANDA.CYCLE >= PANDA.CYCLE - PANDA.SHOW;
  if (shown !== panda.obj.visible) {
    panda.obj.visible = shown;
    if (shown) {                   // comes out at home, standing (a roll cut short by hiding does not carry on)
      panda.obj.position.set(panda.brain.home.x, 0, panda.brain.home.z);
      panda.obj.rotation.x = 0;
      if (panda.brain.reacting) panda.brain.setState('WANDER');
    }
  }
  const left = Math.ceil(PANDA.CYCLE - pandaClock % PANDA.CYCLE);                   // s until it hides
  const back = Math.ceil(PANDA.CYCLE - PANDA.SHOW - pandaClock % PANDA.CYCLE);    // s until it comes out
  hudPanda.textContent = !round.playing ? '' : shown ? `판다 출몰 중! 남동쪽 대나무숲 · ${left}초 남음` : `판다는 ${back}초 뒤에 나타나요`;
  hudPanda.classList.toggle('out', shown);
}
const d = { obj: dog.obj };

const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(Ball.RADIUS, 24, 16),
  new THREE.MeshStandardMaterial({ color: '#e0261a', roughness: 0.5 }));
ballMesh.castShadow = true;
scene.add(ballMesh);
const ball = new Ball(ballMesh);

// observers: the player waves back when greeted, the dog chases a thrown ball
dog.onGreet.push((dg) => player.wave(dg.pos));
player.onThrow.push((pl) => dog.ballThrown(ball, pl.pos));

// sound effects are observers too: they react to the same events
const sound = new Sound(scene);
sound.load().catch((e) => console.warn('sound off:', e));   // load in the background; the game starts silent
// music and animal calls are made in code (synth.js): the calls become placed sound roles "call_<species>"
const music = new Music(sound.listener.context);
const CALL = { NEAR: 5, LEAVE: 7, AGAIN: [9, 16], GAP: 1.2, GAIN: 0.6 };   // m, m, s, s, gain
for (const [sp, takes] of Object.entries(makeAnimalCalls(sound.listener.context))) sound.addRole('call_' + sp, takes, { gain: CALL.GAIN });
sound.onJingle.push(() => music.duck());
sound.onMute.push((muted) => music.setLevel(muted ? 0 : 1));
// hard ground (roads, pavements, plazas) for footstep sounds: footprints of road and tile pieces
const hardGround = props.filter((p) => p.obj.name.includes('road') || p.obj.name.includes('tile')).map((p) => p.box);
const surface = (q) => (hardGround.some((b) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z) ? 'hard' : 'grass');
const up = (q, h) => q.clone().add(new THREE.Vector3(0, h, 0));
player.onStep.push((pl) => sound.play('step_' + surface(pl.pos), pl.pos.clone()));
player.onThrow.push((pl) => sound.play('throw', up(pl.pos, 1.2)));
player.onLand.push((pl) => sound.play('step_' + surface(pl.pos), pl.pos.clone()));   // landing from a jump
ball.onHit.push((b, kind, v) => sound.play(kind === 'ground' ? 'bounce' : 'wall', b.pos.clone(), Math.min(1, v / 5)));
dog.onBark.push((dg) => sound.play('bark', up(dg.pos, 0.5)));
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { sound.resume(); music.start(); });

// Animal calls: an animal calls when the player comes within CALL.NEAR m, then now and then while the
// player stays close (until farther than CALL.LEAVE m); fox and deer call as they run away, and every
// animal calls when it answers a wave. One species calls at most once per CALL.GAP s (a flock of chicks
// is one peep, not four). The dog has no call here: it barks by itself (actors.js).
const lastCall = {};               // species -> sim time of its last call
const callAgain = () => CALL.AGAIN[0] + (CALL.AGAIN[1] - CALL.AGAIN[0]) * Math.random();
function animalCall(a) {
  if (!sound.roles['call_' + a.species] || simT - (lastCall[a.species] ?? -1e9) < CALL.GAP) return;
  lastCall[a.species] = simT;
  sound.play('call_' + a.species, a.obj.position.clone().setY(a.obj.position.y + 0.4));
}
function updateAnimalCalls(dt) {
  if (!round.playing) return;
  for (const a of animals) {
    const fled = a.brain.state === 'FLEE' && a.lastState !== 'FLEE';
    a.lastState = a.brain.state;
    if (!a.obj.visible) { a.near = false; continue; }
    const d = Math.hypot(a.obj.position.x - player.pos.x, a.obj.position.z - player.pos.z);
    if (fled) animalCall(a);
    if (!a.near && d < CALL.NEAR) { a.near = true; a.callIn = callAgain(); animalCall(a); }
    else if (a.near && d > CALL.LEAVE) a.near = false;
    else if (a.near && (a.callIn -= dt) <= 0) { a.callIn = callAgain(); animalCall(a); }
  }
}

// collider outlines for the B key
const colliderView = new THREE.Group();
colliderView.visible = false;
for (const c of colliders) {
  const box = c.type === 'box'
    ? new THREE.Box3(new THREE.Vector3(c.lo[0], 0, c.lo[1]), new THREE.Vector3(c.hi[0], c.height, c.hi[1]))
    : new THREE.Box3(new THREE.Vector3(c.c[0] - c.r, 0, c.c[1] - c.r), new THREE.Vector3(c.c[0] + c.r, c.height, c.c[1] + c.r));
  colliderView.add(new THREE.Box3Helper(box, 0xff4433));
}
scene.add(colliderView);

// ------------------------------------------------------------ picking and click-to-move
let selected = null;        // picked object
let walkTarget = null;      // click-to-move goal on the ground
let stuck = 0;
const marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.3, 24),
  new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
marker.rotation.x = -Math.PI / 2;
marker.visible = false;
scene.add(marker);

function setHighlight(obj, on) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    if (on) {               // materials are shared between copies: give this one its own
      o.userData.baseMaterial ??= o.material;
      o.material = o.material.clone();
      o.material.emissive = new THREE.Color(0.55, 0.42, 0.05);
    } else if (o.userData.baseMaterial) {
      o.material.dispose();
      o.material = o.userData.baseMaterial;
    }
  });
}
function select(obj) {
  if (selected) setHighlight(selected, false);
  selected = obj;
  if (selected) setHighlight(selected, true);
  document.getElementById('selected').textContent = selected ? selected.name : '-';
}

const minimap = new Minimap(scene);

// pick the nearest object under the mouse; if it is the ground, walk there
function click(mx, my) {
  if (minimap.contains(mx, my)) {             // a click on the minimap: walk there
    walkTarget = minimap.toWorld(mx, my);
    stuck = 0;
    sound.play('move');
    return;
  }
  const ray = mouseRay(mx, my, innerWidth, innerHeight, camera);
  let best = null, bestT = Infinity;
  const pickable = [...props, { obj: d.obj, box: new THREE.Box3().setFromObject(d.obj) }];
  for (const it of pickable) {
    const t = rayAABB(ray, it.box);
    if (t !== null && t < bestT) { best = it.obj; bestT = t; }
  }
  const tg = rayGround(ray);
  if (tg !== null && tg < bestT) {
    walkTarget = ray.at(tg, new THREE.Vector3()).setY(0);
    stuck = 0;
    select(null);
    sound.play('move');
  } else {
    select(best);
    sound.play('select');
  }
}

// ------------------------------------------------------------ follow camera
const cam = { yaw: THREE.MathUtils.degToRad(data.camera?.yaw ?? 0), pitch: 0.35, dist: 9,
              target: player.pos.clone().add(new THREE.Vector3(0, 1.4, 0)) };
if (params.get('cam')) {
  const [y, pt, r] = params.get('cam').split(',').map(Number);
  Object.assign(cam, { yaw: THREE.MathUtils.degToRad(y), pitch: pt, dist: r });
}
const camForward = () => new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));

// ------------------------------------------------------------ viewfinder (hold right mouse button)
// First person at the player's eyes, the player model hidden, field of view eased 50 -> 28 degrees.
// Selfie (C while in the viewfinder, stays until C again): the camera turns around and is held at
// SELFIE.DIST m in front of the player (a selfie stick), a little to the side and above, looking back
// past the player at what is behind, so the player stands off-centre and the background shows.
// The player model shows and faces the lens; the lens is wide (no zoom). Mouse turns both together.
const VF = { FOV: 50, ZOOM_FOV: 28, ZOOM_RATE: 12, LOOK: 0.0035, PITCH: [-0.7, 0.6] };
const SELFIE = { DIST: 2.6, SIDE: 1.4, UP: 0.5, AIM: 8, FOV: 60, PITCH: [-0.45, 0.35] };   // m in front / to the side / above the eyes, m behind the player it aims at
const vf = { on: false, pitch: 0, selfie: false };
const vfView = document.getElementById('viewfinder');
const vfLabel = vfView.querySelector('.label');
function setViewfinder(on) {
  if (vf.on === on) return;
  vf.on = on;
  if (on) {
    // look where the character faces, whatever the follow camera was looking at
    // (model forward is +Z: (sin h, cos h); camera forward is (-sin yaw, -cos yaw), so yaw = h + π)
    cam.yaw = player.obj.rotation.y + Math.PI;
    vf.pitch = vf.selfie ? -0.12 : 0;
    walkTarget = null;
  }
  player.obj.visible = !on || vf.selfie;
  vfView.classList.toggle('on', on);
  if (!on) cam.target.copy(player.pos).add(new THREE.Vector3(0, 1.4, 0));   // no swoop back
}
function setSelfie(on) {
  vf.selfie = on;
  vf.pitch = on ? -0.12 : 0;
  player.obj.visible = !vf.on || on;
  vfView.classList.toggle('selfie', on);
  vfLabel.textContent = on ? '셀카 모드 · 좌클릭으로 찍기 · C 로 돌아가기' : '뷰파인더 · 좌클릭으로 찍기 · C 셀카';
}

function updateCamera(dt) {
  const fovGoal = vf.on ? (vf.selfie ? SELFIE.FOV : VF.ZOOM_FOV) : VF.FOV;
  if (Math.abs(camera.fov - fovGoal) > 0.01) {
    camera.fov += (fovGoal - camera.fov) * (1 - Math.exp(-VF.ZOOM_RATE * dt));
    if (dt === 0) camera.fov = fovGoal;
    camera.updateProjectionMatrix();
  }
  if (vf.on && vf.selfie) {
    const fwd = camForward();
    const eye = player.pos.clone().setY(player.pos.y + EYE);
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
    camera.position.copy(eye).addScaledVector(fwd, SELFIE.DIST).addScaledVector(side, SELFIE.SIDE).setY(eye.y + SELFIE.UP);
    // aim at a point AIM m behind the player: the player ends up near a side third, the scene behind in the middle
    const aim = eye.clone().addScaledVector(fwd, -SELFIE.AIM);
    aim.y = camera.position.y + Math.tan(vf.pitch) * camera.position.distanceTo(aim);
    camera.lookAt(aim);
    player.obj.rotation.y = headingOf(camera.position.clone().sub(player.pos));   // the player looks into the lens
  } else if (vf.on) {
    const eye = player.pos.clone().setY(player.pos.y + EYE);   // + jump height
    const cp = Math.cos(vf.pitch);
    camera.position.copy(eye);
    camera.lookAt(eye.add(new THREE.Vector3(-Math.sin(cam.yaw) * cp, Math.sin(vf.pitch), -Math.cos(cam.yaw) * cp)));
  } else {
    const goal = player.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
    cam.target.lerp(goal, 1 - Math.exp(-10 * dt));
    const cp = Math.cos(cam.pitch);
    camera.position.set(Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), Math.cos(cam.yaw) * cp)
      .multiplyScalar(cam.dist).add(cam.target);
    camera.lookAt(cam.target);
  }
  camera.updateMatrixWorld();
  // keep the shadow camera centred on the player
  sun.target.position.copy(player.pos);
  sun.position.copy(player.pos).addScaledVector(sunDir, -60);
}

// ------------------------------------------------------------ shutter
// Left click in the viewfinder (Space jumps). The photo is taken right after the next render
// (the canvas keeps its pixels: preserveDrawingBuffer), kept in memory as a JPEG blob.
// Feedback: the frame border folds inward and back (no white flash).
const photos = [];                 // { blob, url, score, time }
const SELFIE_IN_FRAME = 0.5;       // a selfie needs at least half of the player's screen rectangle in the frame
let shutterWanted = false;
const hudPhotos = document.getElementById('photos');
function shutter() {
  if (!vf.on || shutterWanted || !round.canShoot()) return;
  shutterWanted = true;
  vfView.classList.remove('snap');
  void vfView.offsetWidth;         // restart the CSS animation
  vfView.classList.add('snap');
}
function takePhoto() {
  shutterWanted = false;
  if (!round.canShoot()) return;   // the round ended between the click and this frame
  const result = judgePhoto(camera, animals, colliders);
  const shot = { blob: null, url: null, result, time: simT };
  shot.ready = new Promise((done) => renderer.domElement.toBlob((b) => {
    shot.blob = b; shot.url = b ? URL.createObjectURL(b) : null; done(shot);   // b is null for a 0-size canvas
  }, 'image/jpeg', 0.9));
  photos.push(shot);
  hudPhotos.textContent = photos.length;
  // action shot: the main subject is doing something cute. fetch = the dog carrying the ball back
  // (also a request of its own); an answer to a wave (E) is tagged with its species' label ("콩콩 토끼")
  const fetch = result?.species === 'dog' && dog.state === 'RETURN';
  const react = result?.animal?.brain.reacting ? data.species[result.species].reactLabel : null;
  const action = fetch ? { tag: '공 문 강아지', hash: ['공', '공물어오는강아지'] } : react ?? false;
  // selfie: is the player in the picture? photo.js scores the player model like an animal
  // (projection, clipping, occlusion), only its C잘림 is read here
  const me = vf.selfie ? scorePhoto(camera, [{ obj: player.obj, species: 'me', name: '나', mult: 1 }], colliders) : null;
  const selfie = !!me?.coeffs && me.coeffs.cut >= SELFIE_IN_FRAME;
  sound.play('shutter');
  const entry = round.addPhoto(result, shot, action);
  if (selfie) { entry.tags.unshift('셀카'); entry.hash.unshift('#셀카'); }
  if (!round.timed) {              // photo requests: which ones did this photo complete?
    const seenBefore = missions.seen.size;
    const done = missions.check(result ?? {}, { action: fetch, selfie });
    // new in the 도감 (any animal in the photo, not only the main subject): same rule as the board
    if (missions.seen.size > seenBefore) { entry.tags.push(`새 종류 ${missions.seen.size}/${Round.SPECIES}`); entry.hash.push('#새친구'); }
    for (const c of done) { entry.tags.unshift(`의뢰 완료: ${c.mission.text}`); entry.hash.unshift(`#${c.mission.hash}의뢰완료`); }
    if (done.length && !entry.best) sound.play('jingle_best');
    if (missions.finished) round.endIn = MISSION_END_DELAY;
  }
  roundView.popup(entry);
}

// ------------------------------------------------------------ round: photo requests (main) or 60 s challenge
// ?t=, ?demo= and ?free play without the title screen, in request mode.
const freePlay = params.has('t') || params.has('demo') || params.has('free');
const round = new Round();
const roundView = new RoundView(round);
const missions = new Missions();
const missionView = new MissionView(missions, document.getElementById('missions'), document.getElementById('dex'));
const MISSION_END_DELAY = 2.5;     // s to enjoy the last stamp before the result screen
const BEST_KEY = 'p3-animal-photographer-best';                // 60 s challenge: points
const MISSION_KEY = 'p3-animal-photographer-missions-12';      // requests: { done, time }; -12: the 12-request set
                                                               // (records of the old 14-request set would never be beaten)
const loadBest = () => { try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; } };
const loadMissionBest = () => { try { return JSON.parse(localStorage.getItem(MISSION_KEY)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: no saving */ } };
// more requests done wins; the same number in less time wins (an old record without `done` counts as 0)
const betterRun = (a, b) => !b || a.done > (b.done ?? 0) || (a.done === (b.done ?? 0) && a.time < b.time);
// Lobby fit: the lobby keeps its wide layout and is zoomed down to the window; windows narrower than
// NARROW.MIN_W or not wide enough for their height get a 'make the window wider' message instead.
const NARROW = { MIN_W: 900, MIN_ASPECT: 1.2 };
const fitEl = document.querySelector('#title .fit');
function fitLobby() {
  document.getElementById('narrow').hidden = innerWidth >= NARROW.MIN_W && innerWidth / innerHeight >= NARROW.MIN_ASPECT;
  if (document.getElementById('title').hidden) return;
  fitEl.style.zoom = 1;
  const s = Math.min(1, (innerHeight - 24) / fitEl.offsetHeight, (innerWidth - 32) / fitEl.offsetWidth);
  fitEl.style.zoom = s;
}
addEventListener('resize', fitLobby);
document.fonts.ready.then(fitLobby);
const showTitle = () => {
  round.state = 'title';
  round.mode = 'mission';          // Enter on the lobby starts the requests
  roundView.showTitle();
  fitLobby();
  document.getElementById('start').focus();
};
if (params.has('debug')) document.body.classList.add('debug');
// the panda request: say when it comes out instead of pointing at an empty spot
const away = (sp) => {
  if (sp !== 'panda' || !panda || panda.obj.visible) return null;
  return `숨어 있어요 · ${Math.ceil(PANDA.CYCLE - PANDA.SHOW - pandaClock % PANDA.CYCLE)}초 뒤 남동쪽에 나타나요`;
};
const startPos = player.pos.clone();
round.onStart.push(() => {
  setSelfie(false);
  for (const s of photos) if (s.url) URL.revokeObjectURL(s.url);
  photos.length = 0;
  hudPhotos.textContent = 0;
  player.pos.copy(startPos);
  walkTarget = null;
  pandaClock = 0;
  missions.reset();
  missionView.render();
  document.body.classList.toggle('timed', round.timed);
  roundView.hideScreens();
  lockMouse();                     // the start click / Enter is the user gesture pointer lock needs
  if (!freePlay) sound.play('jingle_start');
});
// jingles always come with text on screen (popup tag, result screen), never sound alone
round.onPhoto.push((r, e) => { if (e.best) sound.play('jingle_best'); });
round.onEnd.push(() => sound.play('jingle_end'));
round.onEnd.push((r) => {
  setViewfinder(false);
  shutterWanted = false;
  if (document.pointerLockElement) document.exitPointerLock();   // free the mouse for the buttons
  if (r.timed) {
    const newRecord = r.total > loadBest();
    if (newRecord) save(BEST_KEY, String(r.total));
    roundView.showResult(newRecord && r.total > 0);
  } else {
    const run = { done: missions.done.length, time: r.time };
    const newRecord = run.done > 0 && betterRun(run, loadMissionBest());
    if (newRecord) save(MISSION_KEY, JSON.stringify(run));
    roundView.showResult(newRecord, missions);
  }
  document.getElementById('again').focus({ preventScroll: true });   // the album starts at its top
  document.getElementById('result').scrollTop = 0;
});
document.getElementById('start').addEventListener('click', () => round.start('mission'));
// lobby "?": how a photo is scored (static explanation screen)
const guide = document.getElementById('guide');
const guideOpen = () => !guide.hidden;
function setGuide(on) {
  guide.hidden = !on;
  if (on) { guide.scrollTop = 0; document.getElementById('guide-close').focus({ preventScroll: true }); }
  else document.getElementById('guide-open').focus({ preventScroll: true });
}
document.getElementById('guide-open').addEventListener('click', () => setGuide(true));
document.getElementById('guide-close').addEventListener('click', () => setGuide(false));
guide.addEventListener('click', (e) => { if (e.target === guide) setGuide(false); });
addEventListener('keydown', (e) => { if (e.code === 'Escape' && guideOpen()) setGuide(false); });
document.getElementById('again').addEventListener('click', () => round.start());
document.getElementById('to-title').addEventListener('click', showTitle);
if (freePlay) round.start('mission');
else showTitle();

// ------------------------------------------------------------ "어떤 원리일까?" (P key)
// While on and looking through the viewfinder, score the current view every frame and draw it.
const principle = new Principle(document.getElementById('principle'), document.getElementById('principle-panel'));
function updatePrinciple(live) {
  if (!principle.on) return;
  if (vf.on) principle.draw(live ?? judgePhoto(camera, animals, colliders));
  else if (principle.drawn) principle.idle();
}

// ------------------------------------------------------------ viewfinder composition guide
// ◎ at the 2 lower rule-of-thirds intersections (NDC ±1/3, -1/3), + at the centre of the main animal
// (the same centre photo.js measures C구도 from), and that ◎ turns into ● once C구도 reaches COMP_OK.
// Judges the view every frame while the viewfinder is open (the score is only kept on the shutter).
const vfPts = [...vfView.querySelectorAll('.pt')];
const vfAim = vfView.querySelector('.aim');
const vfComp = vfView.querySelector('.comp');
function updateFrameGuide() {
  if (!vf.on) return null;
  const r = judgePhoto(camera, animals, colliders);
  const has = !!r.coeffs && !!r.center;
  vfAim.hidden = !has;
  let ok = null;
  if (has) {
    vfAim.style.left = `${(r.center[0] + 1) * 50}%`;
    vfAim.style.top = `${(1 - r.center[1]) * 50}%`;
    if (r.coeffs.comp >= COMP_OK && r.thirds?.[1] < 0) ok = r.thirds;
  }
  for (const el of vfPts) el.classList.toggle('ok', !!ok && Math.sign(ok[0]) === Number(el.dataset.x) && Math.sign(ok[1]) === Number(el.dataset.y));
  const asked = round.playing && missions.active.some((m) => m.id === 'thirds');
  vfComp.textContent = ok ? '● 교차점에 맞았어요!' : has && asked ? '동물 가운데(+)를 아래쪽 ◎로 옮겨 보세요' : '';
  return r;
}

// ------------------------------------------------------------ compass bar (top of the screen)
// The view direction and the animals the open requests need, each at its bearing from the player.
const compassBar = new CompassBar(document.getElementById('compass'));
function updateCompass() {
  if (!round.playing || round.timed) return;
  const targets = [];
  for (const sp of new Set(missions.active.map(targetSpecies).filter(Boolean))) {
    let best = null, bd = Infinity;
    for (const a of animals) {
      if (a.species !== sp || !a.obj.visible) continue;         // the hidden panda is not on the bar
      const dd = Math.hypot(a.obj.position.x - player.pos.x, a.obj.position.z - player.pos.z);
      if (dd < bd) { bd = dd; best = a; }
    }
    if (best) targets.push({ icon: SPECIES_ICON[sp], dist: bd,
      bearing: CompassBar.bearing(best.obj.position.x - player.pos.x, best.obj.position.z - player.pos.z) });
  }
  compassBar.draw(-cam.yaw, targets);     // camera forward (-sin yaw, -cos yaw) has bearing -yaw
}

// ------------------------------------------------------------ input
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  // Enter starts a round on the title / result screen (a focused button already handles its own Enter)
  if (e.code === 'Enter' && !round.playing && !guideOpen() && !(e.target instanceof HTMLButtonElement)) round.start();
  // Space jumps during a round; on the album it still presses the focused button (opens a photo)
  if (e.code === 'Space' && round.playing) { e.preventDefault(); if (!e.repeat) player.jump(); }
  if (e.code === 'KeyC' && !e.repeat && round.playing && vf.on) setSelfie(!vf.selfie);
  if (e.code === 'KeyB') colliderView.visible = !colliderView.visible;
  // the live 원리 overlay is no longer part of play (the lobby's ? screen explains it); ?debug keeps it for recording
  if (e.code === 'KeyP' && !e.repeat && params.has('debug')) principle.toggle();
  if (e.code === 'KeyF' && !e.repeat) player.throw(ball, camForward());
  // E: wave. Animals close by with a "react" trait answer with a short cute move (actors.js REACT)
  if (e.code === 'KeyE' && !e.repeat) { player.wave(); for (const a of animals) if (a.obj.visible && a.brain.wavedAt(player.pos)) animalCall(a); }
  if (e.code === 'KeyM' && !e.repeat) sound.toggleMute();
  if (e.code === 'KeyN' && !e.repeat && round.playing && !round.timed && missions.skip()) { missionView.render(); sound.play('select'); }
  if (e.code === 'KeyQ' && !e.repeat && round.playing && !freePlay) round.end();   // quit: go to the result
  if (e.code === 'F12') {
    e.preventDefault();
    const a = document.createElement('a');
    a.href = renderer.domElement.toDataURL('image/png');
    a.download = `shot_${Date.now()}.png`;
    a.click();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
const canvas = renderer.domElement;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Mouse look: during a round a click on the canvas locks the pointer (hidden, stays put), and every
// mouse movement turns the view: the follow camera outside, the viewfinder inside. Esc frees it.
const LOOK = { THIRD: 0.0025, PITCH: [0.05, 1.35] };   // rad per pixel, follow-camera pitch range
const lockHint = document.getElementById('lockhint');
// Some browsers / embedded views refuse pointer lock: then the view follows the free mouse instead.
let lockRefused = false;
const locked = () => document.pointerLockElement === canvas;
const looking = () => locked() || lockRefused;
document.addEventListener('pointerlockerror', () => { lockRefused = true; updateLockHint(); });
function lockMouse() {          // also called by round.onStart, before this part of the file has run
  const c = renderer.domElement;
  if (document.pointerLockElement === c || !round.playing) return;
  try { Promise.resolve(c.requestPointerLock()).catch(() => {}); } catch { /* no pointer lock */ }
}
function updateLockHint() { lockHint.hidden = looking() || !round.playing || (freePlay && params.has('t')); }
document.addEventListener('pointerlockchange', () => {
  if (!locked()) { prevButtons = 0; setViewfinder(false); }
  updateLockHint();
});
round.onStart.push(updateLockHint);
round.onEnd.push(updateLockHint);
updateLockHint();
// A second button pressed while another is held (left click inside the viewfinder) arrives as
// pointermove, not pointerdown, so compare the `buttons` bit mask on every pointer event.
let prevButtons = 0;
function syncButtons(e) {
  const pressed = e.buttons & ~prevButtons;
  prevButtons = e.buttons;
  setViewfinder(round.playing && (e.buttons & 2) !== 0);
  if (vf.on && (pressed & 1)) shutter();
}
canvas.addEventListener('pointerdown', (e) => {
  if (!looking()) {
    // mouse free: a left click on the minimap still walks there, any other click locks the mouse
    if (e.button === 0 && minimap.contains(e.clientX, e.clientY)) { if (round.playing) click(e.clientX, e.clientY); return; }
    lockMouse();
    if (e.button === 0) return;    // this click only locks; it does not take a photo
  }
  syncButtons(e);
});
canvas.addEventListener('pointermove', (e) => {
  syncButtons(e);
  if (!looking()) return;
  if (vf.on) {                     // viewfinder: slower when zoomed in
    const k = VF.LOOK * camera.fov / VF.FOV;
    cam.yaw -= e.movementX * k;
    vf.pitch = THREE.MathUtils.clamp(vf.pitch - e.movementY * k, ...(vf.selfie ? SELFIE.PITCH : VF.PITCH));
  } else {
    cam.yaw -= e.movementX * LOOK.THIRD;
    cam.pitch = THREE.MathUtils.clamp(cam.pitch + e.movementY * LOOK.THIRD, ...LOOK.PITCH);
  }
});
canvas.addEventListener('pointerup', syncButtons);
addEventListener('blur', () => { prevButtons = 0; setViewfinder(false); });
addEventListener('wheel', (e) => {
  cam.dist = THREE.MathUtils.clamp(cam.dist * 0.9 ** (-Math.sign(e.deltaY)), 3, 30);
});

// WASD walks relative to the camera and keeps the player facing where the camera looks
// (S steps backward, A/D strafe). Click-to-move still turns toward the target.
let keyMove = false;
function moveInput() {
  keyMove = false;
  if (!round.playing) return new THREE.Vector3();       // title / result screen: stand still
  const fwd = camForward();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const m = new THREE.Vector3()
    .addScaledVector(fwd, (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0))
    .addScaledVector(right, (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0));
  if (m.lengthSq() > 0) { walkTarget = null; keyMove = true; }   // keys override click-to-move
  else if (walkTarget) {
    m.subVectors(walkTarget, player.pos).setY(0);
    if (m.length() < 0.2) { walkTarget = null; m.set(0, 0, 0); }
  }
  return m.lengthSq() > 0 ? m.normalize() : m;
}

// ------------------------------------------------------------ scripted demo (?demo=demo.json)
// same format as python/main.py Demo: {"t": 0, "walk": [x, z]}, {"throw": [x, z]}, {"click": [x, y, z]} ...
let demo = null, camGoal = null;
if (params.get('demo')) demo = (await (await fetch(params.get('demo'))).json()).sort((a, b) => a.t - b.t);
function demoStep(t, dt) {
  while (demo.length && demo[0].t <= t) {
    const e = demo.shift();
    if (e.walk) { walkTarget = new THREE.Vector3(e.walk[0], 0, e.walk[1]); stuck = 0; }
    if (e.throw) player.throw(ball, new THREE.Vector3(e.throw[0], 0, e.throw[1]));
    if (e.click) {
      const c = new THREE.Vector3(...e.click).project(camera);
      click((c.x + 1) / 2 * innerWidth, (1 - c.y) / 2 * innerHeight);
    }
    if (e.mapclick) {                                   // click the minimap where that ground point is drawn
      const r = minimap.rect(), [x, z] = e.mapclick;
      click(r.left + (x - player.pos.x + RANGE) / (2 * RANGE) * SIZE, r.top + (z - player.pos.z + RANGE) / (2 * RANGE) * SIZE);
    }
    if (e.cam) {
      camGoal = [THREE.MathUtils.degToRad(e.cam[0]), e.cam[1], e.cam[2]];
      if (e.cut) [cam.yaw, cam.pitch, cam.dist] = camGoal;
    }
    if ('boxes' in e) colliderView.visible = e.boxes;
    if (e.deselect) select(null);
  }
  if (camGoal) {                                        // ease the camera toward the goal
    const k = 1 - Math.exp(-2.5 * dt);
    let dy = (camGoal[0] - cam.yaw + Math.PI) % (2 * Math.PI);
    if (dy < 0) dy += 2 * Math.PI;
    cam.yaw += (dy - Math.PI) * k;
    cam.pitch += (camGoal[1] - cam.pitch) * k;
    cam.dist += (camGoal[2] - cam.dist) * k;
  }
}

// ------------------------------------------------------------ loop
let simT = 0;
if (params.get('soundlog')) sound.log = [];
if (params.has('debug')) window.game = { animals, colliders, photos, camera, player, round, principle, setViewfinder, cam, vf, missions, takePhoto, sound, music,
  render: () => { updateCamera(0); renderer.render(scene, camera); },
  PHOTO, JUDGE, judge: () => judgePhoto(camera, animals, colliders), benchmark: (n) => benchmarkOcclusion(camera, animals, colliders, n),   // grid vs brute force occlusion
  run: (s) => { for (let i = 0; i < Math.round(s * 60); i++) step(1 / 60); } };   // run(s): simulate s seconds now   // ?debug: inspect from the console
function step(dt) {
  simT += dt;
  sound.time = simT;
  if (demo) demoStep(simT, dt);
  // no running while looking through the camera (viewfinder or selfie): walk only
  const sprint = !vf.on && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
  const before = player.pos.clone();
  const move = moveInput();
  player.update(dt, move, sprint, keyMove ? camForward() : null);
  if (walkTarget) {                                     // blocked by a wall for a while: give up
    const moved = Math.hypot(player.pos.x - before.x, player.pos.z - before.z);
    stuck = moved < 0.3 * Player.WALK * dt ? stuck + dt : 0;
    if (stuck > 0.6) walkTarget = null;
  }
  round.update(dt);
  roundView.hud(round.timed ? null : missions);
  if (round.playing && !round.timed) missionView.update(dt, player, animals, away);
  updatePanda(dt);
  for (const a of animals) if (a.obj.visible) a.brain.update(dt, player.pos);
  updateAnimalCalls(dt);
  ball.update(dt, colliders);
  marker.visible = walkTarget !== null;
  if (walkTarget) marker.position.copy(walkTarget).setY(0.02);
  updateCamera(dt);
  updatePrinciple(updateFrameGuide());
  updateCompass();
  // third-person games put the ears on the character and turn them with the camera
  sound.setListener(up(player.pos, 1.4), camera.quaternion);
  minimap.update({ player, animals, ball, dog, walkTarget, mainCamera: camera, camYaw: cam.yaw });
}

function renderFrame() {
  renderer.render(scene, camera);
  if (shutterWanted) takePhoto();             // before the minimap: photos show only the world
  if (!vf.on && round.playing) minimap.render(renderer);   // HUD, drawn last on top (hidden in the viewfinder and menus)
}

const hudDog = document.getElementById('dogstate');
const hudFps = document.getElementById('fps');
const clock = new THREE.Clock();
let frames = 0, fpsTime = 0;
updateCamera(0);

if (params.get('t')) {
  // test mode: simulate a fixed number of 1/60 s steps, then keep showing that frame
  const n = Math.round(Number(params.get('t')) * 60);
  for (let i = 0; i < n; i++) step(1 / 60);
  renderer.setAnimationLoop(renderFrame);
  hudDog.textContent = dog.state;
  if (sound.log) document.body.dataset.sounds = JSON.stringify(sound.log.map(([t, r]) => [Math.round(t * 100) / 100, r]));
  document.title = 'READY';
} else {
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    step(dt);
    renderFrame();
    hudDog.textContent = dog.state;
    frames++; fpsTime += dt;
    if (fpsTime > 0.5) { hudFps.textContent = `${Math.round(frames / fpsTime)} fps`; frames = 0; fpsTime = 0; }
  });
}
