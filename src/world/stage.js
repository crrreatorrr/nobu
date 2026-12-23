// A Stage is one playable space (a level path or a boss arena): scene, collision world, entities.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Assets } from '../art/assets.js';
import { World, Solid } from './physics.js';
import { releaseObject } from './release.js';
import { advanceBeatClocks } from '../entities/boxes.js';
import { audio } from '../audio/audio.js';
import { TIERS, graphics } from '../core/graphics.js';

// Particle emitter kinds that also keep a 3D loop alive (SOUND_ARCHITECTURE.md §5.4).
const EMITTER_LOOPS = Object.freeze({ steam: 'sfx_world_steam_loop', bubble: 'sfx_world_vat_bubble_loop' });
// The point on a polyline nearest (px, py, pz), written into `out`.
function nearestOnLine(line, px, py, pz, out) {
  let best = Infinity;
  for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[i + 1] || a;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, len = abx * abx + aby * aby + abz * abz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / len)) : 0;
    const x = a.x + abx * t, y = a.y + aby * t, z = a.z + abz * t;
    const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; out.x = x; out.y = y; out.z = z; }
  }
  return out;
}

const colorRamp = (...stops) => stops.map(hex => new THREE.Color(hex));

// Opening Bell steel, Pump Field teal, Smog Wave copper, Trading Floor violet,
// green chimney enamel, icy Rug Pull steel, then the Liquidation Line's red oxide.
const pipelineDeckColors = colorRamp(
  0x94c9ff, 0x68e9cc, 0xffb88f, 0xcba0ff, 0x9be594, 0xb7e5f8, 0xf39592,
);

// In route order: Drain Mouth, Gutter Run, The Lock, Whirlpool Bend, Barge Yard,
// Crate Drift, Slick Rapids, Floodgate Crates and Intake Channel.
const riverColors = colorRamp(
  0xffe6bd, 0x99d9ba, 0x9ec7df, 0xb6acdf, 0xffbf91, 0xe8cc83, 0x85d7d5, 0xd8977f, 0xa9b7dc,
);

export const THEMES = {
  5: {
    name: 'Pump & Dump Pipeline', ground: 'pipeline_plate', wall: 'pipeline_manifold', platform: 'pipeline_tread',
    wallLayerSize: 4.5, terrainColorsBySection: true,
    terrainColors: { ground: pipelineDeckColors, platform: pipelineDeckColors, bank: pipelineDeckColors },
    sky: 'pipeline_harbor', fog: 0x160a24, fogNear: 30, fogFar: 95, hemiSky: 0x8affc8, hemiGround: 0x2a0830,
    sun: 0xffd0f0, sunI: 1.3, hemiI: 1.2, rimI: .5, dust: 0xc8ffd8, music: 'level5', bpm: 128,
  },
  boss5: {
    bossInk: 'arena_queen_ink', skyHorizon: 0.50,
    name: 'The Candle Chart', ground: 'arena_queen_floor', wall: 'arena_queen_wall', platform: 'arena_queen_deck',
    sky: 'arena_queen_sky', fog: 0x1a0828, fogNear: 40, fogFar: 120, hemiSky: 0xffa0d0, hemiGround: 0x062014, sun: 0xc8ffd8, sunI: 1.3, hemiI: 1.2,
    dust: 0xc8ffd8, music: 'boss5',
  },
  river: {
    name: 'Smog Rapids', sky: 'rapids_wetlands',
    skyTransition: { sky: 'rapids_barge_yard', start: 205, end: 246 }, fog: 0x8fa89a, fogNear: 38, fogFar: 110,
    hemiSky: 0xd0e4d8, hemiGround: 0x4a5a3a, sun: 0xf0e8c8, sunI: 1.35, hemiI: 1.15,
    ground: 'rapids_quay', wall: 'rapids_lockstone', platform: 'rapids_deck',
    trackFloors: { grating: 'rapids_grate' }, wallLayerSize: 4, terrainColorsBySection: true,
    terrainColors: { ground: riverColors, platform: riverColors, grating: riverColors, wall: riverColors, bank: riverColors },
    tint: { ground: 0x9a9a7a }, dust: 0x9a8aa8, music: 'level6',
  },
  boss4: {
    bossInk: 'arena_titan_ink', skyHorizon: 0.50,
    name: 'Titan Living Room', ground: 'arena_titan_floor', wall: 'arena_titan_wall', platform: 'arena_titan_deck',
    sky: 'arena_titan_sky', fog: 0xd8b890, fogNear: 45, fogFar: 125, hemiSky: 0xfff0d8, hemiGround: 0x8a5a32, sun: 0xffe0b0, sunI: 1.3, hemiI: 1.1,
    dust: 0xf2e6d0, music: 'boss4',
  },
  4: {
    name: 'Laundry Day', ground: 'laundry_parquet', wall: 'laundry_bottle_tile', platform: 'laundry_ticking',
    wallLayerSize: 2.6,
    trackFloors: { ceramic: 'laundry_checker' },
    terrainColors: {
      ground: colorRamp(0xffe6be, 0xe8ede2, 0xffdda8, 0xf5c4b3, 0x9eaec5, 0xb99686),
      wall:   colorRamp(0xddffff, 0xd2f9ff, 0xf0fff8, 0xd3f8fa, 0xbacfe8, 0xe4eee8),
      bank:   colorRamp(0xeed1ae, 0xd5dfcc, 0xf9ce96, 0xe3c6ad, 0xaab6c9, 0xc9ab91),
    },
    sky: 'laundry_washroom', fog: 0xf0d6ae, fogNear: 45, fogFar: 125, hemiSky: 0xfff0d8, hemiGround: 0x8a5a32, sun: 0xffe0b0, sunI: 1.45, hemiI: 1.25,
    dust: 0xf2e6d0, music: 'level4', bpm: 112,
  },
  1: {
    name: 'Bark Jungle', ground: 'bark_jungle_grass', wall: 'bark_jungle_cliff', platform: 'bark_jungle_planks',
    sky: 'bark_jungle_valley', fog: 0xa8dcff, fogNear: 45, fogFar: 120, hemiSky: 0xd8f0ff, hemiGround: 0x5a7a3a, sun: 0xfff1d0, sunI: 1.5, hemiI: 1.25,
    dust: 0xf2ecd8, music: 'level1',
  },
  boss1: {
    bossInk: 'arena_bird_ink', skyHorizon: 0.50,
    name: 'Clifftop Nest', ground: 'arena_bird_floor', wall: 'arena_bird_wall', platform: 'arena_bird_deck',
    sky: 'arena_bird_sky', fog: 0xc98a8a, fogNear: 40, fogFar: 110, hemiSky: 0xffd0b0, hemiGround: 0x4a3a5a, sun: 0xffc090, sunI: 1.4, hemiI: 1.1,
    dust: 0xf0e0cc, music: 'boss',
  },
  2: {
    name: 'Scratchpost Canyon', ground: 'canyon_trail', wall: 'canyon_strata', platform: 'canyon_boards',
    wallLayerSize: 5,
    // From the canyon mouth to the exit: ochre, sage, rose, honey, blue shale, then red clay.
    terrainColors: {
      ground: colorRamp(0xffdd9c, 0x83ddc8, 0xdeb8e3, 0xffdfa7, 0x7bbcff, 0xf3b596),
      wall:   colorRamp(0xe6c5de, 0xf5c6a4, 0xbac2ed, 0xdcac94, 0x96cfe5, 0xebbac2),
      bank:   colorRamp(0xaaceb0, 0xc4cab7, 0xf2cdab, 0xbac7d7, 0xb4c6a0, 0xb9b5d0),
    },
    sky: 'canyon_mesas', fog: 0xf5b98a, fogNear: 40, fogFar: 115, hemiSky: 0xffe0c0, hemiGround: 0x8a4a2a, sun: 0xffd8a0, sunI: 1.5, hemiI: 1.2,
    dust: 0xf6d2a8, music: 'level2',
  },
  boss2: {
    bossInk: 'arena_cat_ink', skyHorizon: 0.50,
    name: 'Moonlit Litterbox', ground: 'arena_cat_floor', wall: 'arena_cat_wall', platform: 'arena_cat_deck',
    sky: 'arena_cat_sky', fog: 0x3a2a6a, fogNear: 40, fogFar: 120, hemiSky: 0xa0a0ff, hemiGround: 0x3a2040, sun: 0xd8d8ff, sunI: 1.3, hemiI: 1.15,
    dust: 0xd8d2f0, music: 'boss',
  },
  3: {
    name: 'Cone Factory', ground: 'factory_plate_floor', wall: 'factory_service_wall', platform: 'factory_tread_deck',
    conveyor: 'factory_belt',
    terrainColors: {
      ground: colorRamp(0xbcece0, 0xaac9fa, 0xffdaa0, 0xe8bbdf, 0x9ad7dd, 0xffbd99),
      bank:   colorRamp(0xb8d9ce, 0x94afd0, 0xe2bc8d, 0xc3a4ca, 0x9bc8c8, 0xe2b09d),
      wall:   colorRamp(0xc1dbed, 0xb8ace0, 0xfbd9ba, 0xdebad9, 0xabdfdc, 0xf8c1a0),
    },
    sky: 'factory_skyline', fog: 0x2a1440, fogNear: 30, fogFar: 95, hemiSky: 0xc8a0ff, hemiGround: 0x2a1030, sun: 0xffe0f0, sunI: 1.35, hemiI: 1.25,
    dust: 0xd4cce8, music: 'level3',
  },
  // bonus stages (procedural textures, see art/procedural.js)
  house: {
    name: 'The Owner\'s House', ground: 'tex_house_ground', wall: 'tex_house_wall', platform: 'tex_house_platform',
    sky: 'bg_house', fog: 0xf0d6ae, fogNear: 45, fogFar: 125, hemiSky: 0xfff0d8, hemiGround: 0x8a5a32, sun: 0xffe0b0, sunI: 1.45, hemiI: 1.25,
    dust: 0xf2e6d0, music: 'level1',
  },
  cave: {
    name: 'Glowworm Grotto', ground: 'tex_cave_ground', wall: 'tex_cave_wall', platform: 'tex_cave_platform',
    sky: 'bg_cave', fog: 0x05040a, fogNear: 7, fogFar: 34, hemiSky: 0x3a3a66, hemiGround: 0x0a0812, sun: 0x8a8acc, sunI: 0.12, hemiI: 0.32, rimI: 0.08,
    dust: 0x8a8098, music: 'level3',
  },
  boss3: {
    bossInk: 'arena_cone_ink', skyHorizon: 0.50,
    name: 'Throne of Shame', ground: 'arena_cone_floor', wall: 'arena_cone_wall', platform: 'arena_cone_deck',
    sky: 'arena_cone_sky', fog: 0x2a0a30, fogNear: 40, fogFar: 120, hemiSky: 0xffa0d0, hemiGround: 0x200820, sun: 0xffd0e0, sunI: 1.3, hemiI: 1.2,
    dust: 0xe8d0e4, music: 'finalBoss',
  },
};

export class Stage {
  constructor(game, themeKey, scenery) {
    this.game = game;
    // Textures made for this stage alone (sign boards, gate labels, conveyor clones): dispose() frees them.
    this.ownedTextures = new Set();
    this.theme = scenery ? { ...THEMES[themeKey], ...scenery } : THEMES[themeKey];
    this.remix = !!game.session?.remix && game.session.phase !== 'boss';
    if (this.remix) {
      const original = this.theme;
      this.theme = { ...original, tint: original.tint && { ...original.tint },
        fog: new THREE.Color(original.fog).lerp(new THREE.Color(0x62516c), .6).getHex(),
        fogNear: original.fogNear * .85, fogFar: original.fogFar * .9 };
    }
    this.themeKey = themeKey;
    this.scene = new THREE.Scene();
    this.world = new World();
    this.entities = [];
    this._cursor = -1; // index update() is on
    this.blocks = [];
    this.decorParts = [];
    this.emitters = [];
    this.wind = { value: 0 };
    this.killY = -14;
    this.spawn = new THREE.Vector3(0, 0, 0);
    this.cameraMode = 'behind';
    this.defaultCamera = null;
    this.time = 0;
    this.activeRange = 75;
    this.track = null;
    this._setupScene();
  }

  setTrack(track) {
    this.track = track;
    this.world.track = track;
  }

  // Falling this far below the path (or the arena floor) is a pit death.
  killYAt(pos, body) {
    if (this.track) {
      const s = body?.s ?? 0;
      const wy = this.track.waterAt(s);
      return wy !== null ? wy - 0.5 : this.track.heightAt(s) - 12;
    }
    return this.killY;
  }

  _setupScene() {
    const t = this.theme;
    this.scene.background = new THREE.Color(t.fog);
    this.scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);
    const hemi = new THREE.HemisphereLight(t.hemiSky, t.hemiGround, t.hemiI);
    this.hemi = hemi;
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(t.sun, t.sunI);
    sun.position.set(-0.5, 1, 0.6);
    const sc = sun.shadow.camera;
    sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 70;
    sun.shadow.bias = -0.0008;
    this.sun = sun;
    this._sunShadow(TIERS[graphics.forStage()].shadow);
    this.scene.add(sun);
    this.scene.add(sun.target);
    // soft rim light from behind so characters pop off the background
    const rim = new THREE.DirectionalLight(0xbfd8ff, t.rimI ?? 0.45);
    rim.position.set(0.4, 0.6, -1);
    this.rim = rim;
    this.scene.add(rim);

    // Mirror the painted panorama around a closed sky, including overhead and below pits.
    const panorama = (id) => {
      const tex = this.ownTexture(Assets.tex(id).clone());
      tex.wrapS = THREE.MirroredRepeatWrapping;
      tex.repeat.set(2, 1);
      tex.needsUpdate = true;
      return tex;
    };
    const skyTex = panorama(t.sky);
    const skyGeo = new THREE.SphereGeometry(1, 64, 48);
    // The paintings put the horizon low in the frame. Allocate the lower portion
    // to the downward hemisphere while preserving detail around eye level.
    const uv = skyGeo.getAttribute('uv');
    const horizon = t.skyHorizon ?? 0.28;
    for (let i = 0; i < uv.count; i++) {
      const v = uv.getY(i);
      const span = v < 0.5 ? horizon : 1 - horizon;
      const fromPole = Math.min(v, 1 - v) * 2;
      const height = span * Math.pow(fromPole, 1 / span);
      uv.setY(i, v < 0.5 ? height : 1 - height);
    }
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false });
    if (t.skyTransition) {
      const downstream = panorama(t.skyTransition.sky);
      this.skyBlend = { value: 0 };
      skyMat.onBeforeCompile = (shader) => {
        shader.uniforms.uDownstream = { value: downstream };
        shader.uniforms.uSkyBlend = this.skyBlend;
        shader.fragmentShader = 'uniform sampler2D uDownstream;\nuniform float uSkyBlend;\n' + shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uDownstream, vMapUv).rgb, uSkyBlend);'
        );
      };
    }
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.renderOrder = -10;
    this.sky.rotation.y = Math.PI + (t.skyYaw ?? 0);
    this.sky.frustumCulled = false;
    this.sky.onBeforeRender = (_renderer, _scene, camera) => {
      this.sky.position.setFromMatrixPosition(camera.matrixWorld);
      this.sky.scale.setScalar(camera.far * 0.5);
      this.sky.updateMatrixWorld();
    };
    this.scene.add(this.sky);
  }

  /** The sun's shadow map, `size` pixels square, or no sun shadows (0). */
  _sunShadow(size) {
    const { sun } = this, { shadow } = sun;
    if (sun.castShadow === size > 0 && (!size || shadow.mapSize.x === size)) return;
    // The old map would stay on the GPU; three.js makes one of the new size for the next frame.
    shadow.dispose();
    shadow.map = shadow.mapPass = null;
    sun.castShadow = size > 0;
    if (!size) return;
    shadow.mapSize.set(size, size);
    shadow.normalBias = 0.03 * 2048 / size; // larger shadow pixels need more room before they stripe a wall
  }

  /** Picture quality changed. The player's own choice shows at once, in the stage that is running. */
  applyGraphics() {
    // A step 'auto' made itself waits for the next stage: new shadows recompile the shaders, which hitches.
    if (graphics.stepping) return;
    const { shadow, fewer } = TIERS[graphics.tier()];
    this._sunShadow(shadow);
    if (this.game.fx) this.game.fx.fewer = fewer;
  }

  // ---------- geometry authoring ----------
  // style: 'ground' (top uses ground tex, sides wall tex), 'platform', 'wall', 'invisible'
  block(x0, y0, z0, x1, y1, z1, style = 'ground', opts = {}) {
    const b = {
      x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1), z0: Math.min(z0, z1), z1: Math.max(z0, z1),
      style,
    };
    if (style !== 'invisible') this.blocks.push(b);
    if (opts.solid !== false) {
      b.solid = this.world.add(new Solid({ x: b.x0, y: b.y0, z: b.z0 }, { x: b.x1, y: b.y1, z: b.z1 }, opts));
      b.solid.style = style; // footstep surfaces tell ground blocks from platforms (audio/surfaces.js)
    }
    return b;
  }

  // Ground slab whose top is at y, spanning z from zStart to zEnd (zEnd < zStart), centered on x.
  slab(zStart, zEnd, { x = 0, width = 8, y = 0, depth = 8, style = 'ground' } = {}) {
    return this.block(x - width / 2, y - depth, zEnd, x + width / 2, y, zStart, style);
  }

  add(entity) {
    this.entities.push(entity);
    if (entity.obj) {
      this.scene.add(entity.obj);
      entity.obj.traverse((o) => { if (o.isMesh && !o.userData.noShadow && !(o.material && o.material.transparent && o.material.depthWrite === false)) o.castShadow = true; });
    }
    return entity;
  }

  /** Takes an entity out for good: update list, scene and collision, with what only it owns. */
  remove(entity) {
    const i = this.entities.indexOf(entity);
    if (i >= 0) {
      this.entities.splice(i, 1);
      if (i <= this._cursor) this._cursor--; // removed during update(): do not skip the next one
    }
    entity.dead = true;
    if (entity.solid) this.world.remove(entity.solid);
    if (entity.obj) releaseObject(entity.obj);
    entity.shadow?.material?.dispose();
  }

  // Decor geometry is merged into one vertex-colored mesh.
  // A geometry may carry baked `color` multipliers and `sway` wind weights (see world/decor.js).
  // opts: sway (scales the baked weights, or a constant weight), grad (vertical shading), paint(x, y, z, ny, color)
  decor(geometry, color, position, rotation = null, scale = null, opts = {}) {
    const g = geometry.clone();
    // Keep shared vertices through the level merge (including wind and baked colour).
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'sway') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    if (rotation) q.setFromEuler(rotation instanceof THREE.Euler ? rotation : new THREE.Euler(rotation.x || 0, rotation.y || 0, rotation.z || 0));
    const s = scale ? (typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : scale) : new THREE.Vector3(1, 1, 1);
    m.compose(position, q, s);
    g.applyMatrix4(m);
    const c = new THREE.Color(color);
    const pos = g.attributes.position, nrm = g.attributes.normal;
    const n = pos.count;
    const base = g.attributes.color, baseSway = g.attributes.sway;
    const cols = new Float32Array(n * 3);
    const sway = new Float32Array(n);
    // subtle vertical shading for depth (geometry with baked colours already has its own)
    const grad = opts.grad ?? !base;
    let minY = Infinity, maxY = -Infinity;
    if (grad) for (let i = 0; i < n; i++) { const y = pos.getY(i); if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const swayK = opts.sway ?? (baseSway ? 1 : 0);
    for (let i = 0; i < n; i++) {
      let k = grad ? 0.72 + 0.28 * ((pos.getY(i) - minY) / Math.max(0.001, maxY - minY)) : 1;
      _pc.setRGB(c.r * k, c.g * k, c.b * k);
      if (base) { _pc.r *= base.getX(i); _pc.g *= base.getY(i); _pc.b *= base.getZ(i); }
      if (opts.paint) opts.paint(pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getY(i), _pc);
      cols[i * 3] = _pc.r; cols[i * 3 + 1] = _pc.g; cols[i * 3 + 2] = _pc.b;
      sway[i] = (baseSway ? baseSway.getX(i) : 1) * swayK;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
    this.decorParts.push(g);
  }

  // Ambient particle source (steam vents, bubbling vats). Only runs near the player.
  // Kind 'sound' spawns no particles: it keeps the loop `opts.sound` alive at the point, or, with
  // `opts.line: [{x,y,z}, ...]`, at the point of that polyline nearest the player (rivers, conveyors).
  emitter(x, y, z, kind, opts = {}) {
    const e = { x, y, z, kind, opts, t: Math.random() * 2, cycle: Math.random() * (opts.burst || 1) };
    this.emitters.push(e);
    return e;
  }

  /** A looping sound at a point or along a line, with no particles. Returns the emitter. */
  soundEmitter(sound, at, opts = {}) {
    const line = Array.isArray(at) ? at.map((p) => ({ x: p.x ?? p[0], y: p.y ?? p[1], z: p.z ?? p[2] })) : null;
    const p = line ? line[0] : { x: at.x ?? at[0], y: at.y ?? at[1], z: at.z ?? at[2] };
    return this.emitter(p.x, p.y, p.z, 'sound', { ...opts, sound, line });
  }

  // Build merged meshes for all authored blocks + decor. Call once after authoring.
  finalize() {
    const t = this.theme;
    const buckets = {};
    const bucket = (key) => (buckets[key] ||= { pos: [], nrm: [], uv: [], col: [], idx: [] });
    const tile = { ground: 3, wall: 3, platform: 2 };

    for (const b of this.blocks) {
      const topKey = b.style === 'ground' ? 'ground' : b.style === 'platform' ? 'platform' : 'wall';
      const sideKey = b.style === 'platform' ? 'platform' : 'wall';
      const faces = [
        { n: [0, 1, 0], key: topKey },
        { n: [0, -1, 0], key: sideKey },
        { n: [1, 0, 0], key: sideKey }, { n: [-1, 0, 0], key: sideKey },
        { n: [0, 0, 1], key: sideKey }, { n: [0, 0, -1], key: sideKey },
      ];
      for (const f of faces) {
        if (f.n[1] < 0 && b.style === 'ground') continue; // bottoms of ground slabs are never seen
        const B = bucket(f.key);
        const ts = tile[f.key];
        const base = B.pos.length / 3;
        const verts = faceVerts(b, f.n);
        for (const v of verts) {
          B.pos.push(v[0], v[1], v[2]);
          B.nrm.push(f.n[0], f.n[1], f.n[2]);
          let u, w;
          if (f.n[1] !== 0) { u = v[0] / ts; w = v[2] / ts; }
          else if (f.n[0] !== 0) { u = v[2] / ts; w = v[1] / ts; }
          else { u = v[0] / ts; w = v[1] / ts; }
          B.uv.push(u, w);
          let shade = 1;
          if (f.n[1] === 0) shade = v[1] >= b.y1 - 0.001 ? 0.95 : Math.max(0.42, 0.95 - (b.y1 - v[1]) * 0.12);
          if (f.n[1] < 0) shade = 0.5;
          B.col.push(shade, shade, shade);
        }
        B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }

    const texFor = { ground: t.ground, wall: t.wall, platform: t.platform };
    if (this.track) {
      const mk = (id, key) => new THREE.MeshLambertMaterial({ map: Assets.tiled(id), color: t.tint?.[key] ?? 0xffffff, vertexColors: true, side: THREE.DoubleSide });
      const materials = { ground: mk(t.ground, 'ground'), wall: mk(t.wall, 'wall'), platform: mk(t.platform, 'platform') };
      for (const [style, id] of Object.entries(t.trackFloors ?? {})) materials[style] = mk(id, 'ground');
      this.track.buildMeshes(this, materials);
    }
    for (const [key, B] of Object.entries(buckets)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
      g.setIndex(B.idx);
      g.computeBoundingSphere();
      const mtl = new THREE.MeshLambertMaterial({ map: Assets.tiled(texFor[key]), color: t.tint?.[key] ?? 0xffffff, vertexColors: true });
      const m = new THREE.Mesh(g, mtl);
      m.receiveShadow = true;
      m.castShadow = true;
      this.scene.add(m);
    }

    if (this.decorParts.length) {
      const merged = mergeGeometries(this.decorParts, false);
      const dm = new THREE.Mesh(merged, windy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), this.wind));
      dm.customDepthMaterial = windy(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.wind);
      dm.castShadow = true;
      dm.receiveShadow = true;
      this.scene.add(dm);
      this.decorParts.length = 0;
    }
  }

  // Entities near the player get updated every frame; far ones sleep.
  update(dt, player) {
    this.time += dt;
    this.wind.value = this.time;
    this.world.beginFrame();
    advanceBeatClocks(this, dt);
    if (player) {
      // keep the shadow frustum centred on Nobu
      const p = player.pos;
      this.sun.target.position.set(p.x, p.y, p.z);
      this.sun.position.set(p.x - 8, p.y + 22, p.z + 10);
    }
    this._ambient(dt, player);
    this._emit(dt, player);
    const pz = player ? player.pos.z : 0;
    for (this._cursor = 0; this._cursor < this.entities.length; this._cursor++) {
      const e = this.entities[this._cursor];
      if (e.dead) {
        if (e.summoned) this.remove(e);
        continue;
      }
      const near = e.alwaysActive || Math.abs(e.pos.z - pz) < this.activeRange;
      if (e.obj) e.obj.visible = near && e.visible !== false;
      if (near) e.update(dt);
    }
    this._cursor = -1;
  }

  // Ambient particles per theme: pollen/butterflies, dust motes, factory embers.
  _ambient(dt, player) {
    const fx = this.game.fx;
    if (!fx || !player) return;
    this._amb = (this._amb || 0) + dt;
    if (this._amb < 0.06) return;
    this._amb = 0;
    const k = String(this.themeKey);
    const p = player.pos;
    const x = p.x + (Math.random() - 0.5) * 22, z = p.z + (Math.random() - 0.5) * 22, y = p.y + 0.5 + Math.random() * 4;
    if (k === 'river') {
      const forward = this.track?.tangent(player.body?.s ?? 0) ?? new THREE.Vector3(0, 0, -1);
      forward.y = 0; forward.normalize();
      fx.smokeCard(x, y, z, { vx: forward.x * .4, vz: forward.z * .4, vy: .04, size: .16 * 1.4, colors: [0x9a8aa8], life: 2.5, g: 0, drag: 1, grow: 0, alpha: .45, ambient: true });
    }
    else if (k === '1' || k === 'boss1') fx.sparkle(x, y, z, { count: 1, color: Math.random() < 0.5 ? 0xfff6a0 : 0xffb0e0, size: 0.18, speed: 0.4, up: 0.3, life: 2.5, ambient: true });
    else if (k === '2' || k === 'boss2') fx.sparkle(x, y, z, { count: 1, color: 0xffd8a0, size: 0.14, speed: 0.8, up: 0.1, life: 2, ambient: true });
    else fx.sparkle(x, p.y + Math.random() * 1.5, z, { count: 1, color: Math.random() < 0.5 ? 0xff9a4a : 0xb070ff, size: 0.16, speed: 0.3, up: 1.5, life: 1.6, ambient: true });
  }

  _emit(dt, player) {
    const fx = this.game.fx;
    if (!player || !this.emitters.length) return;
    const p = player.pos;
    for (const e of this.emitters) {
      const o = e.opts;
      if (e.kind === 'sound') { this._emitSound(e, p); continue; }
      if (!fx) continue;
      const dx = e.x - p.x, dz = e.z - p.z;
      if (dx * dx + dz * dz > 48 * 48) continue;
      // bursty emitters puff for a moment, then rest
      if (o.burst) { e.cycle = (e.cycle + dt) % (o.burst + 1.1); if (e.cycle > 1.1) continue; }
      // keep-alive while puffing: bursty steam is heard only while it vents
      const loop = o.sound === false ? null : o.sound || EMITTER_LOOPS[e.kind];
      if (loop) audio.loop?.(loop, { key: e, pos: e, volume: o.volume ?? 1 });
      e.t -= dt;
      if (e.t > 0) continue;
      e.t = (o.every ?? 0.25) * (0.6 + Math.random() * 0.8);
      if (e.kind === 'steam') {
        fx.steam(e.x, e.y, e.z, { windX: o.windX ?? 0.3, windZ: o.windZ ?? 0, color: o.color, alpha: o.alpha ?? 0.72, size: o.size ?? 0.42, up: o.up ?? 2.2 });
      } else if (e.kind === 'bubble') {
        const a = Math.random() * Math.PI * 2, r = Math.random() * (o.r ?? 0.8);
        fx.smokeCard(e.x + Math.cos(a) * r, e.y, e.z + Math.sin(a) * r, {
          vy: 0.5 + Math.random() * 0.6, size: 0.1 + Math.random() * 0.1, life: 0.55, colors: o.color ? [o.color] : [0xc8ff9a, 0x9aff7a], grow: 0.6, g: 0, drag: 0.98, alpha: 0.95, fadeAt: 0.7, spin: 0,
        });
      }
    }
  }

  // A 'sound' emitter: keep its loop alive at its point, or at the nearest point of its line.
  // The engine culls it by range, so this only skips emitters that are obviously far away.
  _emitSound(e, p) {
    const o = e.opts;
    let pos = e;
    if (o.line) pos = nearestOnLine(o.line, p.x, p.y, p.z, (e.near ||= { x: 0, y: 0, z: 0 }));
    const dx = pos.x - p.x, dz = pos.z - p.z;
    if (dx * dx + dz * dz > (o.range ?? 48) ** 2) return;
    audio.loop?.(o.sound, { key: e, pos, volume: o.volume ?? 1 });
  }

  followSky() {
    if (this.skyBlend) {
      const { start, end } = this.theme.skyTransition;
      this.skyBlend.value = THREE.MathUtils.smoothstep(this.game.player?.body?.s ?? 0, start, end);
    }
  }

  /** Registers a texture only this stage uses, so dispose() frees it with the stage. Returns it. */
  ownTexture(texture) {
    if (texture) this.ownedTextures.add(texture);
    return texture;
  }

  dispose() {
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedTextures.clear();
    this.sky.material.dispose();
    // Nobu and the mask are only visiting this scene: their skeletons go on to the next one.
    const visitors = new Set();
    for (const guest of [this.game?.player, this.game?.mask]) guest?.root?.traverse?.((o) => visitors.add(o));
    this.scene.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      // Skinned models are clones with their own skeleton and bone texture.
      if (o.isSkinnedMesh && !visitors.has(o)) o.skeleton?.dispose();
      // Each stage's sun owns a shadow map (2048 x 2048 at High): left alone it stays on the GPU for good.
      if (o.isLight) o.shadow?.dispose?.();
    });
    // Nobu, the mask and every asset model share their geometry with copies in other scenes (the
    // title screen's Nobu, the Kennel's dogs, the next stage). three.js uploads a geometry at most
    // once per frame number, and its shadow pass stamps a shadow caster with the number the *next*
    // render starts on (WebGLRenderer.render counts the frame after projecting the scene, before
    // the shadow pass). A geometry disposed right after such a render was therefore not uploaded
    // again for the next one: its mesh got a vertex array with no buffers, kept it, and was never
    // drawn again (no Nobu on the title screen after a finished gauntlet). A new frame number makes
    // the next render upload everything this disposed.
    const frames = this.game?.renderer?.info?.render;
    if (frames) frames.frame++;
  }
}

function faceVerts(b, n) {
  const { x0, x1, y0, y1, z0, z1 } = b;
  if (n[1] > 0) return [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]];
  if (n[1] < 0) return [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
  if (n[0] > 0) return [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]];
  if (n[0] < 0) return [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]];
  if (n[2] > 0) return [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  return [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]];
}

const _pc = new THREE.Color();

// Bend vertices with a `sway` weight in the breeze (decor mesh and its shadow-depth material).
function windy(mat, uTime) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sway;\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (sway > 0.0) {
          float ph = uWind * 1.6 + position.x * 0.31 + position.z * 0.23;
          float gust = 0.75 + 0.25 * sin(uWind * 0.37 + position.x * 0.05);
          transformed.x += sway * gust * (sin(ph) * 0.1 + sin(ph * 2.7 + 1.3) * 0.035);
          transformed.z += sway * gust * (cos(ph * 0.83) * 0.07 + sin(ph * 3.1) * 0.025);
          transformed.y += sway * sin(ph * 1.9) * 0.02;
        }`);
  };
  mat.customProgramCacheKey = () => 'decor-wind';
  return mat;
}
