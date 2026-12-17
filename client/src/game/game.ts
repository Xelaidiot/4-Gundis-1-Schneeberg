/** Die 3D-Spielwelt: Rendering, Modi (Menü/Lobby/Spiel) und Synchronisation mit dem Serverzustand. */
import * as THREE from 'three';
import { PostFX, QUALITY_PRESET, Quality, AUTO_LEVELS } from './post';
import { getStateCallbacks, Room } from 'colyseus.js';
import { CONFIG } from '../../../shared/config';
import { MSG, MarkerMsgOut } from '../../../shared/protocol';
import { World } from './world';
import { Physics, initPhysics } from './physics';
import { Input } from './input';
import { LocalPlayer } from './localPlayer';
import { Remotes } from './remotes';
import { Avatar, charDef } from './avatar';
import { Markers } from './markers';
import { ViewModel } from './viewmodel';
import { sfx } from './audio';
import { IceField } from './ice';
import { Particles, PK } from './particles';
import { MachineViews } from './machines';
import { buildMachine, buildTool } from './tools';
import { sampleIce } from '../../../shared/ice';
import type { PlaceMsg } from '../../../shared/protocol';
import type { MeltMsg, IceFullMsg, IceDiffMsg, TeleportMsg, LevelEventMsg } from '../../../shared/protocol';
import { NO_TOOL, owns, toolRate } from '../../../shared/economy';
import { CUSTOM_CHAR, encodeLook } from '../../../shared/customChar';
import { levelDef, LEVELS } from '../../../shared/levels';

export interface MachineView { id: string; kind: number; x: number; y: number; z: number; yaw: number; on: boolean; status: number; tx: number; ty: number; tz: number }
import type { Settings, Profile } from '../storage';

export type Mode = 'menu' | 'lobby' | 'play';

export interface PlayerView {
  id: string; name: string; char: number; look: string; hat: number; connected: boolean; isHost: boolean; isOwner: boolean; ping: number;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.08, 2000);
  readonly input: Input;
  readonly vm = new ViewModel();
  readonly remotes: Remotes;
  readonly markers: Markers;
  world: World | null = null;
  physics: Physics | null = null;
  local: LocalPlayer | null = null;
  readonly ice: IceField;
  readonly particles: Particles;
  /** Geschmolzener Anteil des Bergs (0–1, vom Server). */
  melted = 0;
  /** Werkzeug in der Hand (vom Server, NO_TOOL = nichts). */
  toolSlot: number = NO_TOOL;
  /** Eigenes Inventar und Teamwirtschaft (vom Server). */
  myTools = 0;
  mySnow = 0;
  myBackpack = 0;
  money = 0;
  power = 0;
  plantBuilt = false;
  battery = 0;
  readonly machines = new Map<string, MachineView>();
  onEconomy: (() => void) | null = null;
  private remoteTool = new Map<string, number>();
  readonly machineViews: MachineViews;
  /** Figuren-Editor offen: Kamera nah an der eigenen Figur */
  creatorView = false;
  private creatorSpin = 0;
  /** Bau-Modus: Maschine wird gerade platziert. */
  placing: { kind: number } | null = null;
  placeValid = false;
  placeReason = '';
  private ghost: THREE.Group | null = null;
  onPlace: ((m: PlaceMsg) => void) | null = null;
  private steamAcc = 0;
  /** Gesamt selbst geschmolzene Dichte (für Tutorial/Statistik). */
  meltedByMe = 0;
  /** Föhn läuft gerade. */
  melting = false;
  /** Wird aufgerufen, um Schmelzen an den Server zu melden. */
  onMelt: ((m: MeltMsg) => void) | null = null;
  private meltAcc = 0;
  private hitLevel = 0;
  private dripCooldown = 0;
  private remoteMelting = new Map<string, boolean>();
  private previewToken = 0;
  /** Eigene Figur – im Menü/Lobby sichtbar, im Spiel nur in der Schulterkamera. */
  readonly me = new Avatar(false);

  mode: Mode = 'menu';
  myId = '';
  timeOfDay: number = CONFIG.world.startTimeOfDay;
  thirdPerson = false;
  fps = 0;
  private seed = -1;
  private lastFrame = performance.now();
  private frameNo = 0;
  renderEvery = 1;
  private elapsed = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private orbit = 0;
  private unbind: (() => void)[] = [];
  private raycaster = new THREE.Raycaster();

  /** Wird nach jedem Frame aufgerufen (für HUD). */
  onFrame: ((dt: number) => void) | null = null;
  onPlayersChanged: (() => void) | null = null;
  onPhase: ((phase: string) => void) | null = null;
  onMarkerPlaced: ((x: number, y: number, z: number) => void) | null = null;
  onWater: (() => void) | null = null;
  readonly players = new Map<string, PlayerView>();
  phase = 'lobby';
  worldName = '';
  timeScale = 1;
  playTime = 0;
  private post: PostFX | null = null;
  private quality: Quality | null = null;  // aktive Stufe der Nachbearbeitung

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.tabIndex = 0;
    this.input = new Input(this.renderer.domElement);
    this.remotes = new Remotes(this.scene);
    this.markers = new Markers(this.scene);
    this.ice = new IceField(this.scene);
    this.particles = new Particles(this.scene);
    this.machineViews = new MachineViews(this.scene, this.particles);
    this.ice.onMelted = (x, y, z) => {
      if (this.level !== 1) return;
      if (Math.random() < 0.5) this.particles.spawn(PK.Drop, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, 0, -0.5, 0);
      if (this.dripCooldown <= 0 && this.camera.position.distanceToSquared(new THREE.Vector3(x, y, z)) < 400) {
        sfx.drip();
        this.dripCooldown = 0.05 + Math.random() * 0.1;
      }
    };
    this.scene.add(this.camera);
    this.scene.add(this.me.root);
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('scheeberg:creator', (e) => { this.creatorView = !!(e as CustomEvent).detail; });
    this.resize();
  }

  async init(seed: number) {
    await initPhysics();
    this.ensureWorld(seed);
    this.previewIce(seed);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Baut die Welt für einen Seed (nur wenn er sich ändert). */
  /** Aktuelles Level (Biom) */
  level = 1;
  levelComplete = false;
  onLevelEvent: ((m: LevelEventMsg) => void) | null = null;

  ensureWorld(seed: number, level = 1) {
    if (seed === this.seed && level === this.level && this.world) return;
    this.seed = seed;
    this.level = level;
    this.applyLevelLook();
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    this.physics?.dispose();
    this.world = new World(this.scene, seed, level);
    this.physics = new Physics(this.world);
    this.ice.setPhysics(this.physics);
    this.world.setPlantBuilt(this.plantBuilt);
    this.world.setPortal(this.levelComplete && level < LEVELS.length);
    // Vorarbeit beim Laden statt Ruckeln im Spiel: alle Shader einmal kompilieren
    this.prewarmShaders();
    this.local = new LocalPlayer(this.physics, this.input);
    this.local.onFellInWater = () => this.respawnFromWater();
    this.local.gravityScale = levelDef(level).gravity;
    const S = CONFIG.world.spawn;
    this.local.spawn(S.x, this.world.heightAt(S.x, S.z), S.z, 0);
    if (this.settings) this.applySettings(this.settings);
  }

  private settings: Settings | null = null;

  /** Automatische Qualität: Stufe und Auflösung passen sich der gemessenen Bildrate an. */
  private auto = { level: 1, scale: 1, acc: 0, frames: 0, good: 0 };
  /** Tatsächlich verwendete Qualitätsstufe (bei „Auto“ die gerade gewählte). */
  effectiveQuality: Quality = 'mittel';

  /** Farben der Abbau-Effekte passend zum Material des Levels. */
  private applyLevelLook() {
    const e = levelDef(this.level).effect;
    this.particles.tint = e === 'steam' ? null : e === 'dust' ? [0.62, 0.58, 0.52] : e === 'sand' ? [0.93, 0.8, 0.55] : [0.72, 0.72, 0.74];
  }

  /** Alle Materialien einmal kompilieren (Werkzeuge, Maschinen, Effekte), damit nichts beim ersten Auftauchen stockt. */
  private prewarmShaders() {
    const g = new THREE.Group();
    g.position.set(CONFIG.world.spawn.x, -30, CONFIG.world.spawn.z);
    for (let i = 0; i < CONFIG.tools.length; i++) g.add(buildTool(i));
    for (let i = 0; i < CONFIG.industry.machines.length; i++) g.add(buildMachine(i));
    const iceDummy = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.ice.material);
    g.add(iceDummy);
    this.scene.add(g);
    try {
      this.renderer.compile(this.scene, this.camera);
      this.renderer.compile(this.vm.scene, this.vm.camera);
    } catch (e) { console.warn('Shader-Vorbereitung', e); }
    this.scene.remove(g);
  }

  /** Unberührten Berg im Hintergrund erzeugen (Hauptmenü), solange kein Server-Eis da ist. */
  previewIce(seed: number) {
    if (this.ice.ready) return;
    const token = ++this.previewToken;
    const w = new Worker(new URL('./iceWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Uint8Array>) => {
      w.terminate();
      if (token === this.previewToken && !this.ice.ready) this.ice.setData(new Uint8Array(e.data));
    };
    w.postMessage({ seed });
  }

  applySettings(s: Settings) {
    this.settings = s;
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.renderer.shadowMap.enabled = s.shadows;
    if (this.world) this.world.sun.castShadow = s.shadows;
    const isAuto = s.quality === 'auto';
    const q: Quality = s.quality === 'auto' ? AUTO_LEVELS[this.auto.level] : s.quality;
    this.effectiveQuality = q;
    const P = QUALITY_PRESET[q] ?? QUALITY_PRESET.mittel;
    const scale = s.renderScale * (isAuto ? this.auto.scale : 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, P.maxDpr) * scale);
    if (this.world) {
      const sh = this.world.sun.shadow;
      if (sh.mapSize.x !== P.shadowMap) {
        sh.mapSize.set(P.shadowMap, P.shadowMap);
        sh.map?.dispose();
        sh.map = null as any;
      }
      sh.radius = P.shadowRadius;
    }
    if (q !== this.quality || !this.post) {
      this.quality = q;
      this.post ??= new PostFX(this.renderer, this.scene, this.camera);
      this.post.setQuality(q);
    }
    if (this.local) { this.local.sensitivity = s.sensitivity; this.local.invertY = s.invertY; }
    this.world?.setSnowfall(s.snowfall !== false);
    sfx.setVolume(s.volume);
    this.renderEvery = Math.max(1, Math.round(s.renderEvery ?? 1));
    this.resize();
  }

  /** Misst alle 2 s die Bildrate und regelt bei „Auto“ Auflösung und Stufe nach. */
  private autoTune(realDt: number) {
    if (this.settings?.quality !== 'auto' || this.renderEvery > 1 || document.hidden) return;
    const a = this.auto;
    if (realDt > 0.5) return; // Ruckler durch Laden/Tab-Wechsel nicht mitzählen
    a.acc += realDt; a.frames++;
    if (a.acc < 2) return;
    const fps = a.frames / a.acc;
    a.acc = 0; a.frames = 0;
    let changed = false;
    if (fps < 40) {
      a.good = 0;
      if (a.scale > 0.71) { a.scale = Math.max(0.7, a.scale - 0.1); changed = true; }
      else if (a.level > 0) { a.level--; a.scale = 0.9; changed = true; }
    } else if (fps > 57) {
      a.good++;
      if (a.scale < 1) { a.scale = Math.min(1, a.scale + 0.05); changed = true; }
      else if (a.good >= 8 && a.level < AUTO_LEVELS.length - 1) { a.level++; a.scale = 0.85; a.good = 0; changed = true; }
    } else a.good = 0;
    if (changed && this.settings) this.applySettings(this.settings);
  }

  setPreviewProfile(p: Profile) {
    const look = p.char === CUSTOM_CHAR && p.look ? encodeLook(p.look) : '';
    this.me.setLook(charDef(p.char, look).name, p.char, p.hat, true, false, look);
    this.vm.setCharacter(p.char, look);
  }

  setMode(mode: Mode) {
    this.mode = mode;
    if (mode !== 'play') this.input.exitLock();
    this.me.root.visible = mode !== 'play' || this.thirdPerson;
    this.vm.visible = mode === 'play' && !this.thirdPerson;
  }

  toggleThirdPerson() {
    this.thirdPerson = !this.thirdPerson;
    this.setMode(this.mode);
  }

  /* ------------------------------------------------------------------ */
  /* Serverzustand                                                       */
  /* ------------------------------------------------------------------ */

  bindRoom(room: Room<any>, myId: string, spawn: { x: number; y: number; z: number; yaw: number } | null) {
    this.unbindRoom();
    this.myId = myId;
    const $ = getStateCallbacks(room);
    const state = room.state;

    if (spawn && this.local) this.local.spawn(spawn.x, spawn.y, spawn.z, spawn.yaw);

    const syncPlayer = (p: any, id: string) => {
      this.players.set(id, {
        id, name: p.name, char: p.char, look: p.look ?? '', hat: p.hat, connected: p.connected, isHost: p.isHost, isOwner: p.isOwner, ping: p.ping,
      });
      if (id === this.myId) {
        const econ = this.myTools !== p.tools || this.toolSlot !== p.tool || this.myBackpack !== p.backpack || Math.floor(this.mySnow) !== Math.floor(p.snow);
        this.myTools = p.tools; this.toolSlot = p.tool; this.myBackpack = p.backpack; this.mySnow = p.snow;
        if (econ) this.onEconomy?.();
        this.vm.setTool(p.tool);
        this.me.setTool(p.tool);
        this.me.setLook(p.name, p.char, p.hat, true, p.isHost, p.look ?? '');
        this.me.setEmote(p.emote);
        this.vm.setCharacter(p.char, p.look ?? '');
      } else {
        this.remoteMelting.set(id, !!p.melting && p.connected);
        this.remoteTool.set(id, p.tool);
        this.remotes.push({
          id, name: p.name, char: p.char, hat: p.hat, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
            anim: p.anim, connected: p.connected, isHost: p.isHost, emote: p.emote, tool: p.tool, look: p.look ?? '',
        });
      }
    };

    this.unbind.push($(state).players.onAdd((p: any, id: string) => {
      syncPlayer(p, id);
      this.onPlayersChanged?.();
      this.unbind.push($(p).onChange(() => {
        const before = this.players.get(id);
        syncPlayer(p, id);
        const after = this.players.get(id)!;
        if (!before || before.name !== after.name || before.char !== after.char || before.look !== after.look || before.hat !== after.hat
          || before.connected !== after.connected || before.isHost !== after.isHost || before.ping !== after.ping) {
          this.onPlayersChanged?.();
        }
      }));
    }, true));
    this.unbind.push($(state).players.onRemove((_p: any, id: string) => {
      this.players.delete(id);
      this.remoteMelting.delete(id);
      this.remotes.remove(id);
      this.onPlayersChanged?.();
    }));
    this.unbind.push($(state).listen('phase', (v: string) => { this.phase = v; this.onPhase?.(v); }, true));
    this.unbind.push($(state).listen('timeOfDay', (v: number) => { this.timeOfDay = v; }, true));
    this.unbind.push($(state).listen('worldName', (v: string) => { this.worldName = v; }, true));
    this.unbind.push($(state).listen('timeScale', (v: number) => { this.timeScale = v; }, true));
    this.unbind.push($(state).listen('playTime', (v: number) => { this.playTime = v; }, true));

    this.unbind.push($(state).listen('melted', (v: number) => { this.melted = v; }, true));
    const econ = (fn: (v: any) => void) => (v: any) => { fn(v); this.onEconomy?.(); };
    this.unbind.push($(state).listen('money', econ((v: number) => { this.money = v; }), true));
    this.unbind.push($(state).listen('power', (v: number) => { this.power = v; }, true));
    this.unbind.push($(state).listen('plantBuilt', econ((v: boolean) => { this.plantBuilt = v; this.world?.setPlantBuilt(v); }), true));
    this.unbind.push($(state).listen('battery', econ((v: number) => { this.battery = v; }), true));
    const syncMachine = (m: any, id: string) => {
      this.machines.set(id, { id, kind: m.kind, x: m.x, y: m.y, z: m.z, yaw: m.yaw, on: m.on, status: m.status, tx: m.tx, ty: m.ty, tz: m.tz });
      this.machineViews.sync(this.machines.get(id)!);
    };
    this.unbind.push($(state).machines.onAdd((m: any, id: string) => {
      syncMachine(m, id);
      this.unbind.push($(m).onChange(() => syncMachine(m, id)));
    }, true));
    this.unbind.push($(state).machines.onRemove((_m: any, id: string) => { this.machines.delete(id); this.machineViews.remove(id); }));
    this.unbind.push(room.onMessage(MSG.ICE_FULL, (m: IceFullMsg) => {
      this.previewToken++; // Vorschau-Berg verwerfen
      const lv = m.level ?? 1;
      if (lv !== this.ice.level) this.ice.setLevel(lv);
      if (this.seed >= 0) this.ensureWorld(this.seed, lv);
      void this.ice.setCompressed(m.data);
    }));
    this.unbind.push(room.onMessage(MSG.TELEPORT, (t: TeleportMsg) => {
      this.local?.spawn(t.x, t.y, t.z, t.yaw);
    }));
    this.unbind.push(room.onMessage(MSG.LEVEL_EVENT, (m: LevelEventMsg) => {
      if (m.kind === 'complete') this.revealBurst();
      this.onLevelEvent?.(m);
    }));
    this.unbind.push($(state).listen('level', (v: number) => { this.level = v; this.world?.setPortal(this.levelComplete && v < LEVELS.length); }, true));
    this.unbind.push($(state).listen('levelComplete', (v: boolean) => { this.levelComplete = v; this.world?.setPortal(v && this.level < LEVELS.length); this.onEconomy?.(); }, true));
    this.unbind.push(room.onMessage(MSG.ICE_DIFF, (m: IceDiffMsg) => {
      const idx = new Uint32Array(m.i.slice().buffer);
      this.ice.applyDiff(idx, m.v);
    }));

    this.unbind.push(room.onMessage(MSG.MARKER, (m: MarkerMsgOut) => {
      this.markers.add(m.x, m.y, m.z, m.char, m.by);
      sfx.marker();
    }));
  }

  /** Eigene ID bekannt (nach der Begrüssung): eigene Figur nicht mehr als fremde zeigen. */
  setMyId(id: string) {
    this.myId = id;
    this.remotes.remove(id);
    const p = this.players.get(id);
    if (p) { this.me.setLook(p.name, p.char, p.hat, true, p.isHost, p.look); this.vm.setCharacter(p.char, p.look); }
    this.onPlayersChanged?.();
  }

  unbindRoom() {
    for (const u of this.unbind) { try { u(); } catch { /* bereits weg */ } }
    this.unbind = [];
    this.remotes.clear();
    this.markers.clear();
    this.players.clear();
    this.remoteMelting.clear();
    this.remoteTool.clear();
    this.machines.clear();
    this.machineViews.clear();
    this.cancelPlacing();
    this.plantBuilt = false;
    this.world?.setPlantBuilt(false);
    this.levelComplete = false;
    this.world?.setPortal(false);
    this.myTools = 0; this.mySnow = 0; this.myBackpack = 0; this.toolSlot = NO_TOOL; this.money = 0; this.power = 0; this.battery = 0;
    this.vm.setTool(NO_TOOL);
    this.me.setTool(NO_TOOL);
    this.particles.clear();
    this.stopMelting();
  }

  /* ------------------------------------------------------------------ */
  /* Aktionen                                                            */
  /* ------------------------------------------------------------------ */

  /** Raycast aus der Bildschirmmitte. */
  aimPoint(maxDist = 150): THREE.Vector3 | null {
    if (!this.world) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = maxDist;
    const hit = this.raycaster.intersectObjects(this.world.raycastTargets, false)[0];
    const ih = this.ice.raycast(this.camera.position, this.raycaster.ray.direction, Math.min(maxDist, 90));
    if (ih && (!hit || ih.dist < hit.distance)) return new THREE.Vector3(ih.x, ih.y, ih.z);
    return hit ? hit.point : null;
  }

  private respawnFromWater() {
    if (!this.local || !this.world) return;
    const S = CONFIG.world.spawn;
    this.local.spawn(S.x + (Math.random() - 0.5) * 4, this.world.heightAt(S.x, S.z), S.z + (Math.random() - 0.5) * 4, 0);
    sfx.splash();
    this.onWater?.();
  }

  /* ------------------------------------------------------------------ */
  /* Hauptschleife                                                       */
  /* ------------------------------------------------------------------ */

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.setViewport(h * this.renderer.getPixelRatio(), this.camera.fov);
    this.world?.setViewport(h * this.renderer.getPixelRatio());
  }

  /* ------------------------------------------------------------------ */
  /* Maschinen aufstellen                                                */
  /* ------------------------------------------------------------------ */

  startPlacing(kind: number) {
    this.cancelPlacing();
    this.placing = { kind };
    const g = buildMachine(kind);
    const mat = new THREE.MeshBasicMaterial({ color: 0x4cff6a, transparent: true, opacity: 0.45, depthWrite: false });
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = mat; o.castShadow = false; } });
    this.ghost = g;
    this.scene.add(g);
  }

  cancelPlacing() {
    if (this.ghost) this.scene.remove(this.ghost);
    this.ghost = null;
    this.placing = null;
  }

  private updatePlacing() {
    if (!this.placing || !this.ghost || !this.world || !this.local) return;
    const p = this.aimPoint(20);
    const ghost = this.ghost;
    if (!p) { ghost.visible = false; this.placeValid = false; this.placeReason = 'Zeig auf den Boden'; return; }
    ghost.visible = true;
    const y = this.world.heightAt(p.x, p.z);
    ghost.position.set(p.x, y, p.z);
    const bc = CONFIG.world.bergCenter;
    let reason = '';
    if (Math.hypot(p.x - bc.x, p.z - bc.z) > CONFIG.industry.placeRadius) reason = 'Zu weit weg vom Schneeberg';
    else if (Math.hypot(p.x - this.local.feet.x, p.z - this.local.feet.z) > 12) reason = 'Zu weit weg von dir';
    else if ([...this.machines.values()].some((m) => Math.hypot(m.x - p.x, m.z - p.z) < 2.2)) reason = 'Da steht schon eine Maschine';
    else if (this.ice.data && sampleIce(this.ice.data, p.x, y + 1, p.z) >= 100) reason = 'Da ist noch Eis im Weg';
    else if (this.money < CONFIG.industry.machines[this.placing.kind].price) reason = 'Zu wenig Geld';
    this.placeValid = !reason;
    this.placeReason = reason;
    ghost.traverse((o) => { if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(reason ? 0xff4d4d : 0x4cff6a); });
    if (this.input.clicked(0) && this.placeValid) {
      this.onPlace?.({ kind: this.placing.kind, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, yaw: 0 });
      this.cancelPlacing();
    } else if (this.input.clicked(2)) {
      this.cancelPlacing();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Schmelzen                                                           */
  /* ------------------------------------------------------------------ */

  private tmpEye = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpV = new THREE.Vector3();

  private stopMelting() {
    if (this.melting && this.meltAcc > 0 && this.local) this.sendMelt();
    this.melting = false;
    this.meltAcc = 0;
    this.vm.active = false;
    sfx.foehn(false, 0);
  }

  private sendMelt() {
    const e = this.tmpEye, d = this.tmpDir;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    this.onMelt?.({ o: [r(e.x), r(e.y), r(e.z)], d: [r(d.x), r(d.y), r(d.z)], dt: r(this.meltAcc) });
    this.meltAcc = 0;
  }

  /** Eigener Föhn: Vorhersage, Effekte, Meldung an den Server. */
  private updateMelting(dt: number) {
    const local = this.local!;
    const want = this.mode === 'play' && this.phase === 'playing' && this.input.locked && !this.input.blocked
      && this.input.buttons.has(0) && owns(this.myTools, this.toolSlot) && !this.placing;
    if (!want) {
      if (this.melting) this.stopMelting();
      this.hitLevel = Math.max(0, this.hitLevel - dt * 4);
      return;
    }
    this.melting = true;
    this.vm.active = true;
    const eye = this.tmpEye.set(local.feet.x, local.feet.y + CONFIG.player.eyeHeight, local.feet.z);
    const dir = this.camera.getWorldDirection(this.tmpDir);
    const tool = CONFIG.tools[this.toolSlot];
    const hit = this.ice.raycast(eye, dir, tool.range);
    // warme Luft aus der Düse
    const right = this.tmpV.set(-dir.z, 0, dir.x).normalize();
    const nozzle = new THREE.Vector3().copy(this.camera.position).addScaledVector(dir, 0.55).addScaledVector(right, 0.2).add(new THREE.Vector3(0, -0.16, 0));
    for (let i = 0; i < 3; i++) {
      this.particles.spawn(PK.Air, nozzle.x, nozzle.y, nozzle.z,
        dir.x * 9 + (Math.random() - 0.5) * 1.4, dir.y * 9 + (Math.random() - 0.5) * 1.4, dir.z * 9 + (Math.random() - 0.5) * 1.4);
    }
    if (hit) {
      const removed = this.ice.predictMelt(hit.x + dir.x * 0.2, hit.y + dir.y * 0.2, hit.z + dir.z * 0.2, tool.radius, toolRate(this.toolSlot, this.timeOfDay, this.level) * dt);
      this.meltedByMe += removed;
      const strength = Math.min(1, removed / (900 * dt + 1));
      this.hitLevel += (Math.max(0.35, strength) - this.hitLevel) * Math.min(1, dt * 8);
      this.effectsAt(hit.x, hit.y, hit.z, dir, dt, 1);
    } else {
      this.hitLevel = Math.max(0, this.hitLevel - dt * 4);
    }
    sfx.foehn(true, this.hitLevel);
    this.meltAcc += dt;
    if (this.meltAcc >= 1 / CONFIG.melt.sendHz) this.sendMelt();
  }

  /** Level geschafft: grosse Wolke, wo eben noch der Berg stand. */
  private revealBurst() {
    const bc = CONFIG.world.bergCenter;
    for (let i = 0; i < 700; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * levelDef(this.level).radius;
      this.particles.spawn(PK.Steam, bc.x + Math.cos(a) * r, 1 + Math.random() * 25, bc.z + Math.sin(a) * r,
        (Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 3);
    }
    sfx.levelUp();
  }

  /** Dampf, Tropfen und Krümel an einer Schmelzstelle. */
  private effectsAt(x: number, y: number, z: number, dir: THREE.Vector3, dt: number, intensity: number) {
    const n = dt * 60 * intensity;
    for (let i = 0; i < n * 0.3; i++) {
      this.particles.spawn(PK.Steam, x - dir.x * 0.2 + (Math.random() - 0.5) * 0.5, y + (Math.random() - 0.3) * 0.4, z - dir.z * 0.2 + (Math.random() - 0.5) * 0.5,
        -dir.x * 0.8 + (Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 0.8, -dir.z * 0.8 + (Math.random() - 0.5) * 0.6);
    }
    if (this.level === 1 && Math.random() < n * 0.5) this.particles.spawn(PK.Drop, x, y - 0.1, z, (Math.random() - 0.5) * 0.8 - dir.x, Math.random() * 0.5, (Math.random() - 0.5) * 0.8 - dir.z);
    if (Math.random() < n * (this.level === 1 ? 0.25 : 0.8)) this.particles.spawn(PK.Crumb, x, y, z, (Math.random() - 0.5) * 2.5 - dir.x * 1.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 2.5 - dir.z * 1.5);
    if (Math.random() < n * 0.2) this.particles.spawn(PK.Spark, x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.6, 0, 0.4, 0);
  }

  /** Föhn-Effekte der anderen Spieler. */
  private updateRemoteMelting(dt: number) {
    for (const [id, on] of this.remoteMelting) {
      if (!on) continue;
      const tool = CONFIG.tools[this.remoteTool.get(id) ?? 0] ?? CONFIG.tools[0];
      const r = this.remotes.get(id);
      if (!r) continue;
      const eye = this.tmpEye.set(r.pos.x, r.pos.y + CONFIG.player.eyeHeight, r.pos.z);
      const cp = Math.cos(r.pitch);
      const dir = this.tmpDir.set(-Math.sin(r.yaw) * cp, Math.sin(r.pitch), -Math.cos(r.yaw) * cp);
      const hand = new THREE.Vector3(eye.x + dir.x * 0.6 + Math.cos(r.yaw) * 0.3, eye.y - 0.35, eye.z + dir.z * 0.6 - Math.sin(r.yaw) * 0.3);
      if (Math.random() < dt * 40) this.particles.spawn(PK.Air, hand.x, hand.y, hand.z, dir.x * 8, dir.y * 8, dir.z * 8);
      const hit = this.ice.raycast(eye, dir, tool.range);
      if (hit) this.effectsAt(hit.x, hit.y, hit.z, dir, dt, 0.7);
    }
  }

  private frame() {
    const nowMs = performance.now();
    const realDt = (nowMs - this.lastFrame) / 1000;
    const dt = Math.min(0.1, realDt);
    this.lastFrame = nowMs;
    this.elapsed += dt;
    this.fpsAcc += realDt; this.fpsFrames++;
    this.autoTune(realDt);
    if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }
    const world = this.world, local = this.local;
    if (!world || !local) return;

    const focus = new THREE.Vector3();
    let mouse = { x: 0, y: 0 };
    if (this.mode === 'play') {
      mouse = { x: this.input.mouseDX, y: this.input.mouseDY };
      local.update(dt);
      local.applyCamera(this.camera);
      if (this.thirdPerson) {
        const back = new THREE.Vector3(0, 0, 1).applyEuler(this.camera.rotation).multiplyScalar(4.2);
        this.camera.position.add(back).add(new THREE.Vector3(0, 0.4, 0));
      }
      focus.copy(local.feet);
      this.me.root.position.copy(local.feet);
      this.me.root.rotation.y = local.yaw;
      this.me.animate(dt, local.speed, local.anim, local.pitch);
    } else {
      // Orbit-Kamera ums Basislager
      this.input.consumeMouse();
      this.orbit += dt * 0.06;
      const S = CONFIG.world.spawn;
      const target = new THREE.Vector3(S.x, world.heightAt(S.x, S.z) + 1.4, S.z);
      const r = this.mode === 'lobby' ? 9.5 : 12;
      const a = this.mode === 'lobby' ? Math.PI + Math.sin(this.orbit) * 0.5 : this.orbit + Math.PI;
      this.camera.position.set(target.x + Math.sin(a) * r, target.y + 2.4, target.z + Math.cos(a) * r);
      this.camera.lookAt(target.x, target.y, target.z - (this.mode === 'lobby' ? 0 : 2));
      focus.copy(target);
      // eigene Figur im Lager zeigen
      const p = this.mode === 'lobby' ? local.feet : new THREE.Vector3(S.x, world.heightAt(S.x, S.z), S.z);
      this.me.root.position.copy(p);
      this.me.root.rotation.y = Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z) + Math.PI;
      if (this.creatorView) {
        // Figuren-Editor: Nahaufnahme, Figur dreht sich langsam
        this.creatorSpin += dt * 0.5;
        const front = Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z);
        const cam = new THREE.Vector3(p.x + Math.sin(front) * 3.4, p.y + 1.35, p.z + Math.cos(front) * 3.4);
        this.camera.position.copy(cam);
        this.camera.lookAt(p.x - Math.cos(front) * 0.9, p.y + 1.0, p.z + Math.sin(front) * 0.9);
        this.me.root.rotation.y = front + Math.PI + Math.sin(this.creatorSpin) * 0.9;
      }
      this.me.animate(dt, 0, 0, 0);
    }

    this.remotes.update(dt);
    this.markers.update();
    this.dripCooldown -= dt;
    this.updateMelting(dt);
    this.updateRemoteMelting(dt);
    if (this.mode === 'play') this.updatePlacing();
    this.machineViews.update(dt);
    // Dampf aus dem Kraftwerk
    if (this.plantBuilt && this.world) {
      this.steamAcc += dt * 6;
      while (this.steamAcc > 1) {
        this.steamAcc--;
        const c = this.world.chimneyTop;
        this.particles.spawn(PK.Steam, c.x + (Math.random() - 0.5) * 0.3, c.y, c.z + (Math.random() - 0.5) * 0.3, 0.3 + Math.random() * 0.3, 1.2 + Math.random(), (Math.random() - 0.5) * 0.3);
      }
    }
    this.particles.update(dt);
    this.ice.focus.copy(this.mode === 'play' ? local.feet : this.camera.position);
    this.ice.rebuild();
    world.update(dt, this.elapsed, this.timeOfDay, focus);
    this.frameNo++;
    const draw = this.frameNo % this.renderEvery === 0;
    if (draw) world.updateEnvironment(this.renderer, this.timeOfDay, focus);

    if (draw) {
      this.renderer.clear();
      if (this.post?.enabled) {
        this.post.update(world.sunDir, world.dayness);
        this.post.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
    if (this.mode === 'play' && draw) {
      this.vm.update(dt, local.speed, local.grounded, mouse.x, mouse.y, this.camera.aspect);
      this.vm.render(this.renderer);
    }
    this.onFrame?.(dt);
    this.input.endFrame();
  }
}
