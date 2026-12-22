// E-02: a download that never answers must not hold the game on its loading screen (src/art/stallWatch.js).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AssetStore } from '../src/art/assets.js';

const LIMIT = 20000;
const manifest = { assets: {
  bg_title: { file: 'backgrounds/bg_title.jpg' }, logo: { file: 'ui/logo.webp' },
  model_a: { file: 'models/a.glb' }, model_b: { file: 'models/b.glb' }, bg_x: { file: 'backgrounds/x.webp' },
} };
const gltf = () => { const scene = new THREE.Group(); scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())); return { scene, animations: [] }; };

let store, pictures, models;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => structuredClone(manifest) })));
  store = new AssetStore();
  pictures = new Map(); models = new Map(); // url tail -> { ok, progress, fail }
  const tail = (url) => url.split('/').at(-1);
  vi.spyOn(store.loader, 'load').mockImplementation((url, ok, progress, fail) => { pictures.set(tail(url), { ok, progress, fail }); });
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation((url, progress) => new Promise((ok, fail) => { models.set(tail(url), { ok, progress, fail }); }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settled = async (p) => { let done = false; p.then(() => { done = true; }); await vi.advanceTimersByTimeAsync(0); return () => done; };
const answer = async () => {
  await vi.advanceTimersByTimeAsync(0);
  for (const p of pictures.values()) p.ok(new THREE.Texture());
  for (const m of models.values()) m.ok(gltf());
  await vi.advanceTimersByTimeAsync(0);
  pictures.clear(); models.clear();
};

it('E-02: a manifest that never answers ends in the fallback art after the stall limit', async () => {
  fetch.mockImplementation(() => new Promise(() => {}));
  const done = await settled(store.initBoot());
  await vi.advanceTimersByTimeAsync(LIMIT - 100);
  expect(models.size).toBe(0);
  await vi.advanceTimersByTimeAsync(200);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(models.has('nobu.glb')).toBe(true); // boot went on
  models.get('nobu.glb').ok(gltf());
  await vi.advanceTimersByTimeAsync(0);
  expect(done()).toBe(true);
  expect(store.manifest.assets).toEqual({});
});

it('E-02: a title picture that never answers is marked failed, and its late answer changes nothing', async () => {
  const done = await settled(store.initBoot());
  pictures.get('logo.webp').ok(new THREE.Texture());
  models.get('nobu.glb').ok(gltf());
  await vi.advanceTimersByTimeAsync(LIMIT - 100);
  expect(done()).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(done()).toBe(true);
  expect(store._failed.has('bg_title')).toBe(true);
  pictures.get('bg_title.jpg').ok(new THREE.Texture());
  await vi.advanceTimersByTimeAsync(0);
  expect(store.textures.has('bg_title')).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('E-02: a model that never answers uses the existing fallback; a late one is not registered', async () => {
  const boot = store.initBoot(); await answer(); await boot;
  const done = await settled(store.loadRest());
  pictures.get('x.webp').ok(new THREE.Texture());
  models.get('b.glb').ok(gltf());
  await vi.advanceTimersByTimeAsync(LIMIT + 100);
  expect(done()).toBe(true);
  expect(store.isReady()).toBe(true);
  expect(store.model('model_a')).toBeNull();
  expect(store.model('model_b')).not.toBeNull();
  models.get('a.glb').ok(gltf());
  await vi.advanceTimersByTimeAsync(0);
  expect(store.models.has('model_a')).toBe(false);
});

it('E-02: a slow download that still makes progress is never cut off, nor are the ones queued behind it', async () => {
  const boot = store.initBoot(); await answer(); await boot;
  const done = await settled(store.loadRest());
  for (let i = 0; i < 20; i++) { // 5 minutes at one chunk every 15 s
    await vi.advanceTimersByTimeAsync(15000);
    models.get('a.glb').progress({ loaded: i });
  }
  expect(done()).toBe(false);
  await answer();
  expect(done()).toBe(true);
  for (const id of ['model_a', 'model_b']) expect(store.models.has(id)).toBe(true);
  expect(store.textures.has('bg_x')).toBe(true);
  expect(store._failed.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('E-02: a computer that slept through the limit gets a fresh one', async () => {
  const done = await settled(store.initBoot());
  vi.setSystemTime(Date.now() + 3600e3);
  await vi.advanceTimersByTimeAsync(LIMIT + 100);
  expect(done()).toBe(false);
  await answer();
  expect(done()).toBe(true);
  expect(store._failed.size).toBe(0);
});
