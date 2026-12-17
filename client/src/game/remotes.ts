/** Andere Spieler: Figuren + Interpolation der Netzwerkpositionen. */
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import { Avatar } from './avatar';

interface Snap { t: number; x: number; y: number; z: number; yaw: number; pitch: number }

export interface RemoteSource {
  id: string; name: string; char: number; hat: number;
  x: number; y: number; z: number; yaw: number; pitch: number;
  anim: number; connected: boolean; isHost: boolean; emote: number; tool: number; look: string;
}

class Remote {
  readonly avatar = new Avatar(true);
  snaps: Snap[] = [];
  anim = 0;
  pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  speed = 0;
  constructor(readonly id: string) {}
}

export class Remotes {
  private map = new Map<string, Remote>();
  constructor(private readonly scene: THREE.Scene) {}

  ids() { return [...this.map.keys()]; }
  get(id: string) { return this.map.get(id); }

  /** Neuer Zustand vom Server (bei jeder Änderung eines Spielers). */
  push(src: RemoteSource, now = performance.now()) {
    let r = this.map.get(src.id);
    if (!r) {
      r = new Remote(src.id);
      this.map.set(src.id, r);
      this.scene.add(r.avatar.root);
      r.pos.set(src.x, src.y, src.z);
      r.yaw = src.yaw;
    }
    const last = r.snaps[r.snaps.length - 1];
    if (!last || last.x !== src.x || last.y !== src.y || last.z !== src.z || last.yaw !== src.yaw || last.pitch !== src.pitch) {
      r.snaps.push({ t: now, x: src.x, y: src.y, z: src.z, yaw: src.yaw, pitch: src.pitch });
      if (r.snaps.length > 30) r.snaps.shift();
    }
    r.anim = src.anim;
    r.avatar.setLook(src.name, src.char, src.hat, src.connected, src.isHost, src.look);
    r.avatar.setEmote(src.emote);
    r.avatar.setTool(src.tool);
  }

  remove(id: string) {
    const r = this.map.get(id);
    if (!r) return;
    r.avatar.dispose();
    this.map.delete(id);
  }

  clear() { for (const id of [...this.map.keys()]) this.remove(id); }

  update(dt: number, now = performance.now()) {
    const renderT = now - CONFIG.net.interpDelayMs;
    for (const r of this.map.values()) {
      const s = r.snaps;
      if (s.length === 0) continue;
      const prev = r.pos.clone();
      // Zwei Schnappschüsse um renderT finden
      let a = s[0], b = s[s.length - 1];
      for (let i = s.length - 1; i >= 0; i--) {
        if (s[i].t <= renderT) { a = s[i]; b = s[Math.min(i + 1, s.length - 1)]; break; }
      }
      let tx: number, ty: number, tz: number, tyaw: number, tpitch: number;
      if (a === b || renderT <= a.t) {
        // Ausserhalb des Puffers: am nächstgelegenen Schnappschuss stehen bleiben
        const snap = renderT < s[0].t ? s[0] : s[s.length - 1];
        tx = snap.x; ty = snap.y; tz = snap.z; tyaw = snap.yaw; tpitch = snap.pitch;
      } else {
        const f = (renderT - a.t) / Math.max(1, b.t - a.t);
        tx = a.x + (b.x - a.x) * f; ty = a.y + (b.y - a.y) * f; tz = a.z + (b.z - a.z) * f;
        tyaw = lerpAngle(a.yaw, b.yaw, f); tpitch = a.pitch + (b.pitch - a.pitch) * f;
      }
      // Grosse Sprünge (Teleport/Respawn) direkt übernehmen, sonst weich folgen
      const target = new THREE.Vector3(tx, ty, tz);
      if (r.pos.distanceTo(target) > 8) r.pos.copy(target);
      else r.pos.lerp(target, 1 - Math.pow(0.0005, dt));
      r.yaw = lerpAngle(r.yaw, tyaw, 1 - Math.pow(0.0005, dt));
      r.pitch += (tpitch - r.pitch) * (1 - Math.pow(0.001, dt));
      const moved = Math.hypot(r.pos.x - prev.x, r.pos.z - prev.z);
      r.speed += ((dt > 0 ? moved / dt : 0) - r.speed) * Math.min(1, dt * 8);
      r.avatar.root.position.copy(r.pos);
      r.avatar.root.rotation.y = r.yaw;
      r.avatar.animate(dt, r.speed, r.anim, r.pitch);
    }
  }
}

function lerpAngle(a: number, b: number, t: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
