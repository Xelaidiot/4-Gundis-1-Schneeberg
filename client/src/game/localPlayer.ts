/** Eigener Spieler: Bewegung, Kamera, Senden der Position. */
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import { Anim, MoveMsg } from '../../../shared/protocol';
import type { Input } from './input';
import type { Physics } from './physics';
import { sfx } from './audio';

export class LocalPlayer {
  readonly feet = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  /** Mond: geringere Schwerkraft */
  gravityScale = 1;
  pitch = 0;
  grounded = false;
  anim: Anim = Anim.Idle;
  speed = 0;
  sensitivity = 1;
  invertY = false;
  enabled = true;
  private stepDist = 0;
  private sendAccum = 0;
  private lastSent = '';
  private airTime = 0;
  private tmp = new THREE.Vector3();
  private out = new THREE.Vector3();
  onFellInWater: (() => void) | null = null;

  constructor(private readonly physics: Physics, private readonly input: Input) {}

  spawn(x: number, y: number, z: number, yaw: number) {
    this.feet.set(x, y + 0.05, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = -0.05;
    this.physics.teleport(this.feet);
  }

  update(dt: number) {
    const P = CONFIG.player;
    const inp = this.input;

    // Umsehen
    const m = inp.consumeMouse();
    if (this.enabled) {
      const s = 0.0022 * this.sensitivity;
      this.yaw -= m.x * s;
      this.pitch -= m.y * s * (this.invertY ? -1 : 1);
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    }

    // Bewegungswunsch
    let fx = 0, fz = 0;
    if (this.enabled) {
      if (inp.down('KeyW')) fz -= 1;
      if (inp.down('KeyS')) fz += 1;
      if (inp.down('KeyA')) fx -= 1;
      if (inp.down('KeyD')) fx += 1;
    }
    const len = Math.hypot(fx, fz);
    const running = this.enabled && (inp.down('ShiftLeft') || inp.down('ShiftRight'));
    const maxSpeed = running ? P.runSpeed : P.walkSpeed;
    const wish = this.tmp.set(0, 0, 0);
    if (len > 0) {
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const lx = fx / len, lz = fz / len;
      wish.set(lx * cos + lz * sin, 0, -lx * sin + lz * cos).multiplyScalar(maxSpeed);
    }
    const accel = this.grounded ? 14 : 3.5;
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, accel * dt);

    // Springen & Schwerkraft
    if (this.grounded) {
      this.vel.y = Math.max(this.vel.y, -2);
      if (this.enabled && inp.pressed('Space')) {
        this.vel.y = P.jumpVelocity;
        this.grounded = false;
        sfx.jump();
      }
    }
    this.vel.y -= P.gravity * this.gravityScale * dt;
    this.vel.y = Math.max(this.vel.y, -40);

    const wasGrounded = this.grounded;
    const desired = new THREE.Vector3(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);
    const before = this.feet.clone();
    const res = this.physics.move(desired, this.out);
    this.feet.copy(this.out);
    this.grounded = res.grounded;
    if (res.hitCeiling && this.vel.y > 0) this.vel.y = 0;
    if (this.grounded && this.vel.y < 0) {
      if (!wasGrounded && this.airTime > 0.35) sfx.land();
      this.vel.y = 0;
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;

    // tatsächliche Horizontalgeschwindigkeit (z. B. an Wänden gebremst)
    const moved = Math.hypot(this.feet.x - before.x, this.feet.z - before.z);
    this.speed = dt > 0 ? moved / dt : 0;
    if (this.grounded) {
      this.stepDist += moved;
      if (this.stepDist > (running ? 1.9 : 1.5)) { this.stepDist = 0; sfx.step(running); }
    }
    this.anim = !this.grounded && this.airTime > 0.15 ? Anim.Air : this.speed > 5.5 ? Anim.Run : this.speed > 0.4 ? Anim.Walk : Anim.Idle;

    // Ins eisige Wasser gefallen?
    if (this.feet.y < -1.2) this.onFellInWater?.();
  }

  applyCamera(cam: THREE.PerspectiveCamera) {
    cam.position.set(this.feet.x, this.feet.y + CONFIG.player.eyeHeight, this.feet.z);
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  /** Liefert eine Nachricht, wenn gesendet werden soll (15 Hz, nur bei Änderung). */
  netUpdate(dt: number): MoveMsg | null {
    this.sendAccum += dt;
    if (this.sendAccum < 1 / CONFIG.net.clientSendHz) return null;
    this.sendAccum = 0;
    const msg: MoveMsg = {
      x: round(this.feet.x, 100), y: round(this.feet.y, 100), z: round(this.feet.z, 100),
      yaw: round(this.yaw, 1000), pitch: round(this.pitch, 1000), anim: this.anim,
    };
    const sig = `${msg.x},${msg.y},${msg.z},${msg.yaw},${msg.pitch},${msg.anim}`;
    if (sig === this.lastSent) return null;
    this.lastSent = sig;
    return msg;
  }
}

function round(v: number, f: number) { return Math.round(v * f) / f; }
