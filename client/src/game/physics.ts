/** Rapier-Physik: statische Welt + Character-Controller für den eigenen Spieler. */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import type { World } from './world';

let ready: Promise<void> | null = null;
export function initPhysics() {
  if (!ready) ready = RAPIER.init();
  return ready;
}

export class Physics {
  readonly world: RAPIER.World;
  readonly controller: RAPIER.KinematicCharacterController;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private staticColliders: RAPIER.Collider[] = [];

  constructor(env: World) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    for (const t of env.trimeshes) {
      const c = this.world.createCollider(RAPIER.ColliderDesc.trimesh(t.vertices, t.indices));
      this.staticColliders.push(c);
    }
    for (const b of env.boxes) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rotY);
      const desc = RAPIER.ColliderDesc.cuboid(b.half.x, b.half.y, b.half.z)
        .setTranslation(b.pos.x, b.pos.y, b.pos.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      this.staticColliders.push(this.world.createCollider(desc));
    }

    const P = CONFIG.player;
    const half = P.height / 2 - P.radius;
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 10, 0));
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(half, P.radius), this.body);

    this.controller = this.world.createCharacterController(0.03);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((62 * Math.PI) / 180);
    this.controller.enableAutostep(0.45, 0.25, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.world.step();
  }

  /** Statische Dreiecksnetz-Kollision hinzufügen (z. B. Eis-Chunks). */
  addTrimesh(vertices: Float32Array, indices: Uint32Array): RAPIER.Collider {
    return this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices));
  }

  removeStatic(c: RAPIER.Collider) {
    try { this.world.removeCollider(c, false); } catch { /* schon weg */ }
  }

  /** Mittelpunkt der Kapsel aus Fussposition. */
  static centerY(feetY: number) { return feetY + CONFIG.player.height / 2; }

  teleport(feet: THREE.Vector3) {
    const c = { x: feet.x, y: Physics.centerY(feet.y), z: feet.z };
    this.body.setTranslation(c, true);
    this.body.setNextKinematicTranslation(c);
    this.world.step();
  }

  /** Bewegt die Spielerkapsel und gibt die neue Fussposition + Bodenkontakt zurück. */
  move(desired: THREE.Vector3, out: THREE.Vector3): { grounded: boolean; hitCeiling: boolean } {
    this.controller.computeColliderMovement(this.collider, desired);
    const m = this.controller.computedMovement();
    const t = this.body.translation();
    const next = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z };
    this.body.setNextKinematicTranslation(next);
    this.world.step();
    out.set(next.x, next.y - CONFIG.player.height / 2, next.z);
    const hitCeiling = desired.y > 0 && m.y < desired.y * 0.5;
    return { grounded: this.controller.computedGrounded(), hitCeiling };
  }

  dispose() {
    this.controller.free();
    this.world.free();
  }
}
