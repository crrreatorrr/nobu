// Freeing what a spawned object alone owns. Most geometry in play is shared (module caches, asset
// models), and a shared geometry disposed during play can vanish for good (see Stage.dispose), so
// only geometry marked with own() is freed here. A skinned model is always a clone with its own
// skeleton, whose bone texture stays on the GPU until the skeleton is disposed.

/** Marks a geometry as made for one object only. Returns it. */
export function own(geometry) {
  geometry.userData.owned = true;
  return geometry;
}

/** Takes `root` out of its scene and frees its own geometry and bone textures. */
export function releaseObject(root) {
  root.removeFromParent();
  root.traverse((o) => {
    if (o.geometry?.userData.owned) o.geometry.dispose();
    if (o.isSkinnedMesh) o.skeleton?.dispose();
  });
}

/** Adds an entity a fight makes on the go: Stage.update takes it out for good once it is dead. */
export function summon(stage, entity) {
  entity.summoned = true;
  return stage.add(entity);
}
