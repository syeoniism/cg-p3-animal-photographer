// Photo scoring. TEMPORARY STUB: always 0 points.
// The real judge (vertex projection -> NDC, screen rectangle, clipping/size/composition,
// ray-AABB occlusion) is written by hand on 12/1; this file is only a placeholder so
// main.js can call it.
//
// What main.js passes in (at the moment the shutter is pressed):
//   camera    THREE.PerspectiveCamera, matrices already updated for this frame
//   animals   array of { obj, species, name, rarity, mult }   (obj = THREE.Object3D of the animal)
//   colliders ground colliders from physics.js ({ type: 'box', lo, hi, height } or { type: 'circle', c, r, height })
export function scorePhoto(camera, animals, colliders) {
  return 0;
}
