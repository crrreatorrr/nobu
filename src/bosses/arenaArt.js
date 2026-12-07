import * as THREE from 'three';
import { Assets } from '../art/assets.js';
import { Entity } from '../entities/entity.js';
import { onCatStageDispose } from './catResources.js';

// Add painted lines over the boss's existing UV artwork. The caller supplies
// an encounter-owned material so the same model can still appear elsewhere.
export function paintBossMaterial(material, stage) {
  const id = stage.theme?.bossInk;
  if (!id || !material?.color || material.userData.arenaPaint === id) return;
  const detail = Assets.tiled(id);
  material.userData.arenaPaint = id;
  if (material.map) {
    material.onBeforeCompile = shader => {
      shader.uniforms.uArenaInk = { value: detail };
      shader.fragmentShader = 'uniform sampler2D uArenaInk;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float ink = texture2D(uArenaInk, vMapUv * 3.0).g;
         diffuseColor.rgb *= mix(0.66, 1.12, smoothstep(0.14, 0.78, ink));`
      );
    };
    material.customProgramCacheKey = () => 'arena-painted-detail-v1';
  } else {
    material.map = detail;
  }
  material.needsUpdate = true;
}

// Summons borrow the same model materials as campaign enemies. Keep one
// painted copy per source material for this encounter, including respawns.
export function paintSummon(root, stage) {
  if (!root || !stage.theme?.bossInk) return;
  if (!stage.arenaMaterials) {
    stage.arenaMaterials = new Map();
    onCatStageDispose(stage, () => {
      for (const material of stage.arenaMaterials.values()) material.dispose();
      stage.arenaMaterials.clear();
    });
  }
  const painted = source => {
    if (!source?.emissive || source.transparent) return source;
    if (!stage.arenaMaterials.has(source)) {
      const material = source.clone();
      paintBossMaterial(material, stage);
      stage.arenaMaterials.set(source, material);
    }
    return stage.arenaMaterials.get(source);
  };
  root.traverse(o => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(painted) : painted(o.material);
  });
}

class ArenaImpacts extends Entity {
  constructor(stage) {
    super(stage, 0, 0, 0);
    this.alwaysActive = true;
    this.interactive = false;
    this.cards = [];
    onCatStageDispose(stage, () => {
      for (const { sprite } of this.cards) sprite.material.dispose();
      this.obj.removeFromParent();
    });
  }

  play(x, y, z, size, color) {
    let card = this.cards.find(c => !c.sprite.visible);
    if (!card && this.cards.length < 8) {
      const map = this.stage.ownTexture(Assets.tex('arena_impact_frames').clone());
      map.repeat.set(0.25, 0.5);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
      this.obj.add(sprite);
      card = { sprite, age: 0 };
      this.cards.push(card);
    }
    card ??= this.cards.reduce((oldest, c) => c.age > oldest.age ? c : oldest);
    card.age = 0;
    card.sprite.position.set(x, y, z);
    card.sprite.scale.setScalar(size);
    card.sprite.material.color.setHex(color);
    card.sprite.material.map.offset.set(0, 0.5);
    card.sprite.visible = true;
  }

  update(dt) {
    for (const card of this.cards) {
      if (!card.sprite.visible) continue;
      card.age += dt;
      const frame = Math.floor(card.age * 16);
      card.sprite.visible = frame < 8;
      if (frame < 8) card.sprite.material.map.offset.set((frame % 4) / 4, frame < 4 ? 0.5 : 0);
    }
  }

  onRespawn() { for (const { sprite } of this.cards) sprite.visible = false; }
}

export function arenaImpact(stage, x, y, z, size, color) {
  if (!stage.theme?.bossInk || !Assets.has('arena_impact_frames')) return;
  stage.arenaImpacts ??= stage.add(new ArenaImpacts(stage));
  stage.arenaImpacts.play(x, y, z, size, color);
}
