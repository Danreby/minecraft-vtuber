// Puts the chosen items on the avatar: head accessories on the head group, and the
// hand item at the end of each forearm (hidden until that hand closes).
import * as THREE from 'three';
import { catalogItem } from './catalog.js';
import { voxelsFromLayers, buildVoxelGeometry } from './voxels.js';
import { gridFromPng } from './png.js';
import { itemsSignature } from '../settings.js';

// Where each slot sits on the head group (skin pixels; the head spans x -4..4, y 0..8, z -4..4).
const HEAD_SLOTS = {
  topo:  { origin: [0, 8, 0],  anchor: 'bottom', turn: 0 },
  rosto: { origin: [0, 4, 4],  anchor: 'center', turn: 0 },
  nuca:  { origin: [0, 4, -4], anchor: 'center', turn: Math.PI },   // faces backwards
};
const DEG = Math.PI / 180;
const DEFAULT_ADJUST = { pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 };

export class ItemRig {
  constructor(avatar) {
    this.avatar = avatar;
    this.items = null;
    this.signature = null;
    this.geoCache = new Map();          // key -> BufferGeometry (catalog id, or id + png)
    this.closed = { left: false, right: false };
    this.nodes = { head: [], hand: { left: null, right: null } };
  }

  /** Item definition (catalog or user PNG) for an id. */
  def(id, items = this.items) {
    const c = catalogItem(id);
    if (c) return { ...c, kind: 'voxel' };
    const u = items?.custom.find((x) => x.id === id);
    return u && { ...u, kind: 'png', adjust: { ...DEFAULT_ADJUST, ...(u.slot === 'mao' ? { rot: [70, 0, 0], scale: 0.8 } : {}) } };
  }

  async geometry(d) {
    const anchor = d.slot === 'rosto' || d.slot === 'nuca' ? 'center' : 'bottom';
    const key = d.kind === 'voxel' ? `v:${d.id}` : `p:${d.id}:${d.png.length}:${d.png.slice(-32)}`;
    let geo = this.geoCache.get(key);
    if (!geo) {
      const grid = d.kind === 'voxel' ? voxelsFromLayers(d.layers, d.palette) : await gridFromPng(d.png);
      geo = buildVoxelGeometry(grid, { anchor });
      this.geoCache.set(key, geo);
    }
    return geo;
  }

  /** Rebuild the item nodes if the items changed since last time. */
  async apply(items) {
    const sig = itemsSignature(items);
    this.items = items;
    if (sig === this.signature) return;
    this.signature = sig;
    const meshes = { head: [], hand: null };
    for (const id of items.head) {
      const d = this.def(id, items);
      if (!d || d.slot === 'mao') continue;
      try { meshes.head.push(await this.mesh(d, items)); } catch (e) { console.warn(`Item ${id} skipped`, e); }
    }
    const hd = items.hand && this.def(items.hand, items);
    if (hd) {
      try { meshes.hand = await this.mesh(hd, items); } catch (e) { console.warn(`Hand item ${items.hand} skipped`, e); }
    }
    if (this.signature !== sig) return;   // a newer apply() started while PNGs were decoding
    this.built = meshes;
    this.reattach();
    // Free the geometry of items no longer worn (user PNGs would otherwise pile up in memory).
    const used = new Set([...meshes.head, meshes.hand].filter(Boolean).map((m) => m.geometry));
    for (const [key, geo] of this.geoCache) if (!used.has(geo)) { geo.dispose(); this.geoCache.delete(key); }
  }

  async mesh(d, items) {
    const geo = await this.geometry(d);
    const m = new THREE.Mesh(geo, this.avatar.currentMaterial());
    m.castShadow = m.receiveShadow = true;
    const a = { ...DEFAULT_ADJUST, ...d.adjust, ...(items.adjust[d.id] || {}) };
    const slot = HEAD_SLOTS[d.slot];
    const o = slot ? slot.origin : [0, 0, 0];
    m.position.set(o[0] + a.pos[0], o[1] + a.pos[1], o[2] + a.pos[2]);
    m.rotation.set(a.rot[0] * DEG, a.rot[1] * DEG + (slot?.turn || 0), a.rot[2] * DEG);
    m.scale.setScalar(a.scale);
    m.name = `item:${d.id}`;
    return m;
  }

  /** Put the built meshes back on the avatar (call after Avatar.build, which replaces the arm bones). */
  reattach() {
    const av = this.avatar;
    for (const n of this.nodes.head) n.removeFromParent();
    for (const side of ['left', 'right']) this.nodes.hand[side]?.removeFromParent();
    av.itemMeshes.clear();
    const built = this.built || { head: [], hand: null };
    this.nodes.head = built.head;
    for (const m of built.head) { av.groups.head.add(m); av.itemMeshes.add(m); }
    for (const side of ['left', 'right']) {
      if (!built.hand) { this.nodes.hand[side] = null; continue; }
      // One holder per hand at the end of the forearm; the item mesh keeps its own adjust inside.
      const holder = new THREE.Group();
      holder.name = `hand-item:${side}`;
      holder.position.set(0, av.handOffsetY(side), 0);
      const m = side === 'left' ? built.hand : built.hand.clone();   // clone shares geometry and material
      holder.add(m);
      av.itemMeshes.add(m);
      av.handAnchor(side).add(holder);
      this.nodes.hand[side] = holder;
    }
    this.setHand('left', this.closed.left);
    this.setHand('right', this.closed.right);
  }

  /** Show the hand item while that hand is closed, on the side(s) chosen in the settings. */
  setHand(side, closed) {
    this.closed[side] = !!closed;
    const node = this.nodes.hand[side];
    if (!node) return;
    const allowed = this.items?.handSide === 'both' || this.items?.handSide === side;
    node.visible = !!closed && allowed;
  }
}
