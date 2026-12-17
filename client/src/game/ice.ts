/**
 * Der Schneeberg auf dem Client: Dichtefeld → Oberfläche (Marching Cubes) je Chunk,
 * Kollision für die Spielfigur und Vorhersage des eigenen Schmelzens.
 */
import * as THREE from 'three';
import type { MeshJob, MeshResult } from './iceMesher';
import type RAPIER from '@dimforge/rapier3d-compat';
import { ICE, ICE_ORIGIN, ICE_SIZE, ISO, iceIndex, meltSphere, raycastIce, IceHit } from '../../../shared/ice';
import type { Physics } from './physics';
import { levelDef } from '../../../shared/levels';

const C = ICE.chunk;
const CX = Math.ceil((ICE.nx - 1) / C), CY = Math.ceil((ICE.ny - 1) / C), CZ = Math.ceil((ICE.nz - 1) / C);
const SX = 1, SZ = ICE.nx, SY = ICE.nx * ICE.nz;


interface Chunk {
  mesh: THREE.Mesh | null;
  collider: RAPIER.Collider | null;
}


export class IceField {
  /** Angezeigtes Eis (Server + eigene Vorhersage). */
  data: Uint8Array | null = null;
  /** Letzter bestätigter Serverstand. */
  private auth: Uint8Array | null = null;
  readonly group = new THREE.Group();
  readonly material: THREE.MeshPhysicalMaterial;
  private chunks: Chunk[] = [];
  private dirty = new Set<number>();
  private physics: Physics | null = null;
  /** Vom eigenen Föhn vorhergesagte Punkte (Index → Zeit), damit Serverwerte sie nicht kurz zurücksetzen. */
  private predicted = new Map<number, number>();
  /** Diffs, die vor dem vollständigen Eis ankamen. */
  private early: { i: Uint32Array; v: Uint8Array }[] = [];
  private loadSeq = 0;
  /** Level des Felds (bestimmt die Farben). */
  level = 1;
  private pal: number[] = [];
  private snowUp = 0.45;

  setLevel(level: number) {
    this.level = level;
    const c = levelDef(level).colors;
    const lin = (hex: number) => { const k = new THREE.Color(hex); return [k.r, k.g, k.b]; };
    this.pal = [...lin(c.top), ...lin(c.outer), ...lin(c.core)];
    // Deckschicht: Schnee auf Eis und Fels (Gipfel), Sand/Mond überall gleichmässiger
    this.snowUp = level === 2 ? 0.7 : level === 3 ? 0.2 : level === 4 ? 0.3 : 0.45;
    // Material: Eis glänzt, Fels/Sand/Mond matt
    const m = this.material;
    const ice = level === 1;
    m.roughness = ice ? 0.32 : level === 3 ? 0.95 : 0.85;
    m.clearcoat = ice ? 0.6 : 0;
    m.emissiveIntensity = ice ? 0.32 : 0.04;
    m.envMapIntensity = ice ? 1.25 : level === 4 ? 0.35 : 0.55;
    m.needsUpdate = true;
  }

  /** Wird für jeden Gitterpunkt aufgerufen, der gerade weggeschmolzen ist (für Tropfen/Dampf). */
  onMelted: ((x: number, y: number, z: number) => void) | null = null;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.32,
      metalness: 0,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
      emissive: 0x0b2c4a,
      emissiveIntensity: 0.32,
      envMapIntensity: 1.25,
    });
    for (let i = 0; i < CX * CY * CZ; i++) this.chunks.push({ mesh: null, collider: null });
    this.group.name = 'scheeberg';
    scene.add(this.group);
  }

  get ready() { return !!this.data; }
  /** Noch nicht fertig berechnete Chunks (für Ladeanzeige/Tests). */
  get pendingJobs() { return this.inFlight.size + this.dirty.size; }

  /** Neue Physikwelt (nach Weltwechsel): alle Kollisionen neu anlegen. */
  setPhysics(p: Physics) {
    this.physics = p;
    for (const c of this.chunks) c.collider = null;
    for (let i = 0; i < this.chunks.length; i++) if (this.chunks[i].mesh) this.pendingColliders.add(i);
  }

  /** Komplettes Feld setzen (vom Server oder lokal erzeugt). */
  setData(data: Uint8Array) {
    if (data.length !== ICE_SIZE) throw new Error('Eisdaten haben die falsche Grösse');
    this.data = data;
    this.auth = new Uint8Array(data);
    this.predicted.clear();
    for (let i = 0; i < this.chunks.length; i++) this.dirty.add(i);
    const early = this.early;
    this.early = [];
    for (const d of early) this.applyDiff(d.i, d.v);
    this.inFlight.clear();
    this.rebuild(Infinity);
  }

  /** Komprimiertes Feld vom Server entpacken. */
  async setCompressed(bytes: Uint8Array) {
    const seq = ++this.loadSeq;
    this.data = null;
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    if (seq !== this.loadSeq) return;
    this.setData(buf);
  }

  /** Server meldet geänderte Punkte. */
  applyDiff(idx: Uint32Array, val: Uint8Array) {
    const d = this.data, a = this.auth;
    if (!d || !a) { this.early.push({ i: idx, v: val }); return; }
    const now = performance.now();
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      let v = val[k];
      a[i] = v;
      const t = this.predicted.get(i);
      if (t !== undefined) {
        if (now - t < 1000) v = Math.min(v, d[i]);
        else this.predicted.delete(i);
      }
      if (d[i] === v) continue;
      const was = d[i];
      d[i] = v;
      this.touch(i);
      if (was >= ISO && v < ISO && this.onMelted) this.emitMelted(i);
    }
  }

  /** Eigenen Föhn sofort anwenden (Server bestätigt kurz darauf). */
  predictMelt(cx: number, cy: number, cz: number, radius: number, amount: number) {
    const d = this.data;
    if (!d) return 0;
    const now = performance.now();
    return meltSphere(d, cx, cy, cz, radius, amount, (i, v) => {
      this.predicted.set(i, now);
      this.touch(i);
      if (v < ISO && this.onMelted && Math.random() < 0.25) this.emitMelted(i);
    });
  }

  raycast(o: THREE.Vector3, dir: THREE.Vector3, max: number): IceHit | null {
    if (!this.data) return null;
    return raycastIce(this.data, o.x, o.y, o.z, dir.x, dir.y, dir.z, max);
  }

  private emitMelted(i: number) {
    const y = Math.floor(i / SY), r = i - y * SY, z = Math.floor(r / SZ), x = r - z * SZ;
    this.onMelted!(ICE_ORIGIN.x + x * ICE.voxel, ICE_ORIGIN.y + y * ICE.voxel, ICE_ORIGIN.z + z * ICE.voxel);
  }

  /** Ein Punkt hat sich geändert → alle Chunks, deren Zellen ihn benutzen, neu bauen. */
  private touch(i: number) {
    const y = Math.floor(i / SY), r = i - y * SY, z = Math.floor(r / SZ), x = r - z * SZ;
    const x0 = Math.floor(Math.max(0, x - 1) / C), x1 = Math.min(CX - 1, Math.floor(x / C));
    const y0 = Math.floor(Math.max(0, y - 1) / C), y1 = Math.min(CY - 1, Math.floor(y / C));
    const z0 = Math.floor(Math.max(0, z - 1) / C), z1 = Math.min(CZ - 1, Math.floor(z / C));
    for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      this.dirty.add(cx + CX * (cz + CZ * cy));
    }
  }

  private lastReconcile = 0;
  /** Alte Vorhersagen auf den Serverstand bringen (falls der Server anders geschmolzen hat). */
  private reconcile() {
    const d = this.data, a = this.auth;
    if (!d || !a || this.predicted.size === 0) return;
    const now = performance.now();
    if (now - this.lastReconcile < 250) return;
    this.lastReconcile = now;
    for (const [i, t] of this.predicted) {
      if (now - t < 1000) continue;
      this.predicted.delete(i);
      if (d[i] !== a[i]) { d[i] = a[i]; this.touch(i); }
    }
  }

  /* ---------------- Oberfläche im Hintergrund berechnen ---------------- */

  private workers: Worker[] = [];
  private jobSeq = 0;
  private inFlight = new Map<number, number>(); // Chunk → Job-ID
  /** Spielerposition: Kollision nur für nahe Chunks sofort bauen. */
  readonly focus = new THREE.Vector3();
  private pendingColliders = new Set<number>();
  private lastColliderCheck = 0;

  private ensureWorkers() {
    if (this.workers.length) return;
    const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./iceMeshWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<MeshResult>) => this.onMeshed(e.data);
      this.workers.push(w);
    }
  }

  private rr = 0;

  /** Geänderte Chunks an die Worker verteilen – nahe zuerst, mehrere Aufträge pro Worker in der Warteschlange. */
  rebuild(budgetMs = 4) {
    this.reconcile();
    this.buildNearColliders();
    if (!this.data || this.dirty.size === 0) return;
    this.ensureWorkers();
    const start = performance.now();
    const maxQueue = 48 * this.workers.length;
    if (this.inFlight.size >= maxQueue) return;
    // nach Entfernung sortieren (nur wenn viele warten)
    const list = [...this.dirty].filter((ci) => !this.inFlight.has(ci));
    if (list.length > 8) list.sort((a, b) => this.chunkDist(a) - this.chunkDist(b));
    for (const ci of list) {
      if (this.inFlight.size >= maxQueue) break;
      this.dirty.delete(ci);
      this.dispatch(ci, this.rr++ % this.workers.length);
      if (performance.now() - start > budgetMs) break;
    }
  }

  private chunkDist(ci: number) {
    const cy = Math.floor(ci / (CX * CZ)), rem = ci - cy * CX * CZ, cz = Math.floor(rem / CX), cx = rem - cz * CX;
    const s = C * ICE.voxel;
    return Math.hypot(ICE_ORIGIN.x + (cx + 0.5) * s - this.focus.x, ICE_ORIGIN.y + (cy + 0.5) * s - this.focus.y, ICE_ORIGIN.z + (cz + 0.5) * s - this.focus.z);
  }

  private dispatch(ci: number, k: number) {
    const d = this.data!;
    const cy = Math.floor(ci / (CX * CZ)), rem = ci - cy * CX * CZ, cz = Math.floor(rem / CX), cx = rem - cz * CX;
    const x0 = cx * C, y0 = cy * C, z0 = cz * C;
    const x1 = Math.min(ICE.nx - 1, x0 + C), y1 = Math.min(ICE.ny - 1, y0 + C), z1 = Math.min(ICE.nz - 1, z0 + C);
    // schneller Test: alles Luft oder alles Eis → keine Oberfläche
    let hasIn = false, hasOut = false;
    for (let y = y0; y <= y1 && !(hasIn && hasOut); y++) {
      for (let z = z0; z <= z1; z++) {
        let i = iceIndex(x0, y, z);
        for (let x = x0; x <= x1; x++, i++) { if (d[i] >= ISO) hasIn = true; else hasOut = true; }
      }
    }
    if (!(hasIn && hasOut)) { this.clearChunk(this.chunks[ci]); return; }
    // Ausschnitt mit 1 Punkt Rand kopieren
    const gx = x0 - 1, gy = y0 - 1, gz = z0 - 1;
    const sx = x1 - x0 + 3, sy = y1 - y0 + 3, sz = z1 - z0 + 3;
    const sub = new Uint8Array(sx * sy * sz);
    for (let y = 0; y < sy; y++) {
      const wy = gy + y;
      if (wy < 0 || wy >= ICE.ny) continue;
      for (let z = 0; z < sz; z++) {
        const wz = gz + z;
        if (wz < 0 || wz >= ICE.nz) continue;
        const xs = Math.max(0, gx), xe = Math.min(ICE.nx, gx + sx);
        const src = iceIndex(xs, wy, wz);
        sub.set(d.subarray(src, src + (xe - xs)), (xs - gx) + sx * (z + sz * y));
      }
    }
    const id = ++this.jobSeq;
    this.inFlight.set(ci, id);
    if (!this.pal.length) this.setLevel(this.level);
    const job: MeshJob = { id, ci, sub, gx, gy, gz, sx, sy, sz, x0, y0, z0, x1, y1, z1, pal: this.pal, snowUp: this.snowUp };
    this.workers[k].postMessage(job, [sub.buffer]);
  }

  private onMeshed(r: MeshResult) {
    if (this.inFlight.get(r.ci) !== r.id) return; // veraltet (z. B. neue Welt)
    this.inFlight.delete(r.ci);
    if (!this.data) return;
    const ch = this.chunks[r.ci];
    if (r.pos.length === 0) { this.clearChunk(ch); return; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(r.col, 3));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    if (ch.mesh) {
      ch.mesh.geometry.dispose();
      ch.mesh.geometry = geo;
    } else {
      const m = new THREE.Mesh(geo, this.material);
      m.castShadow = true;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      ch.mesh = m;
    }
    // Kollision: nahe Chunks sofort, ferne erst, wenn jemand hinkommt
    if (this.isNear(r.ci, 26)) this.buildCollider(r.ci);
    else { if (ch.collider && this.physics) this.physics.removeStatic(ch.collider); ch.collider = null; this.pendingColliders.add(r.ci); }
  }

  private isNear(ci: number, range: number) {
    const cy = Math.floor(ci / (CX * CZ)), rem = ci - cy * CX * CZ, cz = Math.floor(rem / CX), cx = rem - cz * CX;
    const h = C * ICE.voxel / 2;
    const x = ICE_ORIGIN.x + cx * C * ICE.voxel + h, y = ICE_ORIGIN.y + cy * C * ICE.voxel + h, z = ICE_ORIGIN.z + cz * C * ICE.voxel + h;
    return Math.hypot(x - this.focus.x, y - this.focus.y, z - this.focus.z) < range + h * 1.8;
  }

  private buildCollider(ci: number) {
    const ch = this.chunks[ci];
    this.pendingColliders.delete(ci);
    if (!this.physics || !ch.mesh) return;
    if (ch.collider) this.physics.removeStatic(ch.collider);
    const P = (ch.mesh.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const idx = new Uint32Array(P.length / 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    ch.collider = this.physics.addTrimesh(P, idx);
  }

  private buildNearColliders() {
    if (this.pendingColliders.size === 0) return;
    const now = performance.now();
    if (now - this.lastColliderCheck < 200) return;
    this.lastColliderCheck = now;
    let built = 0;
    for (const ci of this.pendingColliders) {
      if (this.isNear(ci, 26)) { this.buildCollider(ci); if (++built >= 3) break; }
    }
  }

  private clearChunk(ch: Chunk) {
    if (ch.mesh) {
      this.group.remove(ch.mesh);
      ch.mesh.geometry.dispose();
      ch.mesh = null;
    }
    if (ch.collider && this.physics) this.physics.removeStatic(ch.collider);
    ch.collider = null;
  }

  /** Alles entfernen (Welt verlassen). */
  clear() {
    this.loadSeq++;
    this.inFlight.clear();
    this.pendingColliders.clear();
    for (const ch of this.chunks) this.clearChunk(ch);
    this.data = null;
    this.auth = null;
    this.dirty.clear();
    this.predicted.clear();
    this.early = [];
  }
}
