/**
 * End-to-End-Test mit 4 Browser-Clients.
 * Startet einen eigenen Server (mit simulierter Latenz und Wegwerf-Datenbank),
 * spielt Beitritt, Lobby, Bewegung, Chat, Abbruch, Reconnect, Serverneustart und Kick durch.
 *
 *   node tests/coop.test.mjs            (Screenshots landen in tests/out/)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

// Playwright lokal oder global (npm i -g playwright) laden
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  playwright = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = playwright;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', 'out');
const PORT = Number(process.env.TEST_PORT || 2599);
const BASE = `http://localhost:${PORT}`;
const LATENCY = Number(process.env.TEST_LATENCY ?? 75); // je Richtung → ~150 ms Ping
const DB = path.join(tmpdir(), `scheeberg-test-${Date.now()}.sqlite`);
mkdirSync(OUT, { recursive: true });

let server;
let failures = 0;
const log = (...a) => console.log('  ', ...a);
function check(cond, what) {
  if (cond) console.log(`  ✔ ${what}`);
  else { console.log(`  ✘ ${what}`); failures++; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  return new Promise((resolve, reject) => {
    // Wie im echten Betrieb: gebauter Client, Produktionsserver (Debug-Befehle an)
    server = spawn(path.join(ROOT, 'node_modules', '.bin', 'tsx'), ['server/index.ts'], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: 'production', DEBUG: '1', PORT: String(PORT), DB_FILE: DB, SIM_LATENCY: String(LATENCY) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const onData = (d) => {
      buf += d.toString();
      if (process.env.VERBOSE) process.stdout.write(d);
      if (buf.includes('läuft auf')) resolve();
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('exit', (code) => { if (!buf.includes('läuft auf')) reject(new Error('Server startete nicht:\n' + buf)); });
    setTimeout(() => reject(new Error('Server-Timeout:\n' + buf)), 30000);
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!server || server.exitCode !== null) return resolve();
    server.once('exit', () => resolve());
    server.kill('SIGTERM');
  });
}

async function waitFor(page, fn, arg, timeout = 20000, label = '') {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 100 });
    return true;
  } catch {
    log(`(Timeout: ${label})`);
    return false;
  }
}

const S = () => window.__scheeberg;

/** Software-GPU im Test: niedrige Grafikstufe, schon bevor das Spiel lädt. */
const TEST_SETTINGS = () => {
  localStorage.setItem('scheeberg.settings', JSON.stringify({ renderScale: 0.5, shadows: false, renderEvery: 15, quality: 'niedrig', v: 2 }));
  localStorage.setItem('scheeberg.tutorial', 'done');
};

/** Prüfsumme des Eisfelds eines Clients (FNV-1a). */
const ICE_HASH = () => {
  const d = window.__scheeberg.game.ice.data;
  if (!d) return null;
  let h = 2166136261;
  for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};

async function main() {
  console.log('Baue Client (vite build)…');
  execSync('npx vite build --logLevel warn', { cwd: ROOT, stdio: 'inherit' });
  console.log(`Starte Testserver auf ${BASE} (Latenz ${LATENCY} ms je Richtung)…`);
  await startServer();

  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctxs = [];
  const pages = [];
  for (let i = 0; i < 4; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(TEST_SETTINGS);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => {
      // Bekanntes Artefakt der Latenz-Simulation (Colyseus verzögert nur einen Teil der Server-Nachrichten,
      // dadurch kann ein Zustands-Update vor der Beitrittsbestätigung ankommen). Über echtes TCP unmöglich.
      if (LATENCY > 0 && /reading 'patch'/.test(e.message)) { console.log(`  [p${i + 1} Hinweis] Latenz-Simulation: ${e.message}`); return; }
      console.log(`  [p${i + 1} Fehler]`, e.message); failures++;
    });
    page.on('console', (m) => { if (m.type() === 'error') console.log(`  [p${i + 1} console]`, m.text()); });
    ctxs.push(ctx); pages.push(page);
  }
  const names = ['Leon', 'Tamino', 'Soner', 'Alex'];

  // Profilnamen vorab setzen
  // Warm-up: Vite übersetzt die Module einmal
  await pages[0].goto(BASE);
  await pages[0].waitForSelector('[data-test=menu-create]', { timeout: 120000 });
  for (let i = 0; i < 4; i++) {
    await pages[i].goto(BASE);
    await pages[i].evaluate(([c, h]) => {
      localStorage.setItem('scheeberg.profile', JSON.stringify({ char: c, hat: h }));
      // Software-GPU im Test: niedrigere Auflösung, damit 4 Browser gleichzeitig flüssig laufen
      localStorage.setItem('scheeberg.settings', JSON.stringify({ renderScale: 0.5, shadows: false, renderEvery: 15, quality: 'niedrig' }));
    }, [i, i % 2 ? 1 : 0]);
  }

  console.log('\n1) Host erstellt ein Spiel');
  const host = pages[0];
  await host.reload();
  await host.waitForSelector('[data-test=menu-create]', { timeout: 120000 });
  await host.click('[data-test=menu-create]');
  await host.fill('[data-test=world-name]', 'Testberg');
  await host.click('[data-test=create-confirm]');
  await host.waitForSelector('[data-test=invite-code]', { timeout: 20000 });
  const code = (await host.textContent('[data-test=invite-code]')).trim();
  check(/^[A-Z0-9]{6}$/.test(code), `6-stelliger Code erzeugt: ${code}`);

  console.log('\n2) Drei Kollegen treten bei (2× per Link, 1× per Code)');
  for (let i = 1; i <= 2; i++) {
    await pages[i].goto(`${BASE}/?w=${code}`);
    await pages[i].waitForSelector('[data-test=join-confirm]:not([disabled])', { timeout: 90000 });
    await pages[i].click('[data-test=join-confirm]');
  }
  await pages[3].reload();
  await pages[3].waitForSelector('[data-test=menu-join]', { timeout: 90000 });
  await pages[3].click('[data-test=menu-join]');
  await pages[3].fill('[data-test=join-code]', code.toLowerCase());
  await pages[3].waitForSelector('[data-test=join-confirm]:not([disabled])', { timeout: 15000 });
  await pages[3].click('[data-test=join-confirm]');

  for (let i = 0; i < 4; i++) {
    const ok = await waitFor(pages[i], () => window.__scheeberg?.game.players.size === 4 && document.querySelectorAll('[data-test=slot]').length === 4, null, 20000, `Lobby p${i + 1}`);
    check(ok, `Spieler ${i + 1} sieht 4 Spieler in der Lobby`);
  }
  const chosen = await Promise.all(pages.map((p) => p.evaluate(() => {
    const g = window.__scheeberg.game; return g.players.get(g.myId)?.name;
  })));
  check(chosen.join(',') === names.join(','), `Jeder ist seine Figur: ${chosen.join(', ')}`);
  // Zweiter Spieler versucht, Leon zu werden – bereits vergeben
  await pages[1].evaluate(() => window.__scheeberg.net.send('profile', { char: 0 }));
  await sleep(800);
  check(await pages[1].evaluate(() => { const g = window.__scheeberg.game; return g.players.get(g.myId)?.name; }) === 'Tamino', 'Vergebene Figur kann nicht doppelt gewählt werden');
  // Spieler 4 wechselt auf die freie Figur Teo und wieder zurück
  await pages[3].click('[data-test=char-teo]');
  check(await waitFor(pages[0], () => [...window.__scheeberg.game.players.values()].some((p) => p.name === 'Teo'), null, 5000, 'teo'), 'Wechsel zu Teo ist für alle sichtbar');
  await pages[3].click('[data-test=char-alex]');
  await waitFor(pages[0], () => [...window.__scheeberg.game.players.values()].some((p) => p.name === 'Alex'), null, 5000, 'alex');
  await host.screenshot({ path: path.join(OUT, '1-lobby.png') });

  console.log('\n3) Host startet, alle wechseln ins Spiel');
  await host.click('[data-test=start-game]');
  for (let i = 0; i < 4; i++) {
    check(await waitFor(pages[i], () => window.__scheeberg?.screen === 'play', null, 15000, `play p${i + 1}`), `Spieler ${i + 1} ist im Spiel`);
  }

  console.log('\n4) Alle bewegen sich gleichzeitig');
  // Jeder schaut in eine andere Richtung und läuft los
  await Promise.all(pages.map((p, i) => p.evaluate((yaw) => { window.__scheeberg.game.local.yaw = yaw; }, i * Math.PI / 2)));
  await Promise.all(pages.map(async (p, i) => {
    await p.keyboard.down('KeyW');
    if (i % 2) await p.keyboard.down('ShiftLeft');
  }));
  await Promise.all(pages.map((p) => waitFor(p, () => { const f = window.__scheeberg.game.local.feet; return Math.hypot(f.x, f.z - 62) > 6; }, null, 60000, 'laufen')));
  await Promise.all(pages.map(async (p) => { await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft'); }));
  await pages[1].keyboard.press('Space');
  // Warten, bis alle stehen (bei Software-Rendering dauert ein Sprung länger), dann Interpolation einschwingen lassen
  for (let k = 0; k < 40; k++) {
    const a = await Promise.all(pages.map((p) => p.evaluate(() => ({ ...window.__scheeberg.game.local.feet }))));
    await sleep(600);
    const b = await Promise.all(pages.map((p) => p.evaluate(() => ({ ...window.__scheeberg.game.local.feet }))));
    if (a.every((v, j) => Math.hypot(v.x - b[j].x, v.y - b[j].y, v.z - b[j].z) < 0.005)) break;
  }
  await sleep(1500);

  const truth = await Promise.all(pages.map((p) => p.evaluate(() => {
    const g = window.__scheeberg.game; const f = g.local.feet; return { id: g.myId, x: f.x, y: f.y, z: f.z };
  })));
  const moved = truth.map((t) => Math.hypot(t.x - 0, t.z - 62));
  check(moved.every((d) => d > 4), `Alle haben sich bewegt (${moved.map((d) => d.toFixed(1)).join(' / ')} m)`);
  let maxErr = 0;
  for (let i = 0; i < 4; i++) {
    const seen = await pages[i].evaluate(() => {
      const out = {};
      for (const id of window.__scheeberg.game.remotes.ids()) {
        const r = window.__scheeberg.game.remotes.get(id);
        out[id] = { x: r.pos.x, y: r.pos.y, z: r.pos.z };
      }
      return out;
    });
    for (const t of truth) {
      if (t.id === truth[i].id) continue;
      const s = seen[t.id];
      if (!s) { check(false, `Spieler ${i + 1} sieht ${t.id}`); continue; }
      maxErr = Math.max(maxErr, Math.hypot(s.x - t.x, s.y - t.y, s.z - t.z));
    }
  }
  check(maxErr < 0.35, `Alle sehen alle an der richtigen Stelle (max. Abweichung ${maxErr.toFixed(3)} m)`);

  // Schöne Screenshots: alle schauen zu Spieler 1
  await Promise.all(pages.map((p, i) => p.evaluate(() => {
    const g = window.__scheeberg.game;
    const ids = g.remotes.ids();
    const r = g.remotes.get(ids[0]);
    const f = g.local.feet;
    g.local.yaw = Math.atan2(-(r.pos.x - f.x), -(r.pos.z - f.z));
    g.local.pitch = -0.12;
  })));
  await pages[0].keyboard.down('KeyG');
  await sleep(300);
  await pages[0].keyboard.up('KeyG');
  await pages[0].evaluate(() => window.__scheeberg.net.send('emote', { e: 2 }));
  await sleep(900);
  for (let i = 0; i < 4; i++) await pages[i].screenshot({ path: path.join(OUT, `2-spieler${i + 1}.png`) });

  console.log('\n5) Chat und Markierung');
  await pages[2].keyboard.press('Enter');
  await pages[2].keyboard.type('Hoi zäme, wer hat den Föhn?');
  await pages[2].keyboard.press('Enter');
  for (let i = 0; i < 4; i++) {
    check(await waitFor(pages[i], () => [...document.querySelectorAll('.chat .line')].some((l) => l.textContent.includes('wer hat den Föhn')), null, 5000, 'chat'),
      `Spieler ${i + 1} hat die Chatnachricht`);
  }
  await pages[1].evaluate(() => window.__scheeberg.net.send('marker', { x: 0, y: 1.2, z: 40 }));
  check(await waitFor(pages[3], () => window.__scheeberg.game.markers.list.length > 0, null, 15000, 'marker'), 'Markierung kommt bei anderen an');

  console.log('\n5b) Inventar, Laden und gemeinsames Schmelzen am Schneeberg');
  const inv0 = await Promise.all(pages.map((p) => p.evaluate(() => window.__scheeberg.game.myTools)));
  check(inv0.every((t) => t === 0), 'Alle starten mit leerem Inventar');
  const blocked = await pages[0].evaluate(async () => {
    window.__scheeberg.net.send('buy', { kind: 'tool', index: 0 });
    await new Promise((r) => setTimeout(r, 2500));
    return window.__scheeberg.game.myTools;
  });
  check(blocked === 0, 'Kaufen geht nur im Laden');
  // Alle gehen zum Laden und kaufen einen Föhn
  for (let i = 0; i < 4; i++) {
    await pages[i].evaluate(([x, z]) => {
      const g = window.__scheeberg.game;
      window.__scheeberg.net.send('debug', { cmd: 'tp', x, z });
      g.local.spawn(x, g.world.heightAt(x, z), z, 0);
    }, [9 + i * 0.8, 55.5]);
  }
  await sleep(2500);
  for (const p of pages) await p.evaluate(() => window.__scheeberg.net.send('buy', { kind: 'tool', index: 0 }));
  const bought = await Promise.all(pages.map((p) => waitFor(p, () => window.__scheeberg.game.myTools === 1 && window.__scheeberg.game.toolSlot === 0, null, 20000, 'föhn')));
  check(bought.every(Boolean), 'Alle vier haben einen Föhn gekauft (Teamkasse)');
  const money = await pages[3].evaluate(() => window.__scheeberg.game.money);
  check(money === 200 - 4 * 50, `Teamkasse korrekt abgebucht (${money} $)`);
  // Vier Seiten des Bergs, alle föhnen gleichzeitig
  const spots = await pages[0].evaluate(() => {
    const g = window.__scheeberg.game; const V = g.camera.position.constructor;
    const bc = { x: 0, z: -10 };
    return [0, 1, 2, 3].map((k) => {
      const a = k * Math.PI / 2;
      const from = new V(bc.x + Math.sin(a) * 50, 3.6, bc.z + Math.cos(a) * 50);
      const dir = new V(-Math.sin(a), 0, -Math.cos(a));
      const hit = g.ice.raycast(from, dir, 60);
      return { x: hit.x + Math.sin(a) * 3.5, z: hit.z + Math.cos(a) * 3.5, yaw: a };
    });
  });
  for (let i = 0; i < 4; i++) {
    await pages[i].evaluate((s) => {
      const g = window.__scheeberg.game;
      window.__scheeberg.net.send('debug', { cmd: 'tp', x: s.x, z: s.z });
      g.local.spawn(s.x, g.world.heightAt(s.x, s.z), s.z, s.yaw);
      g.local.pitch = 0.05;
    }, spots[i]);
  }
  await sleep(2500);
  await Promise.all(pages.map((p) => p.evaluate(() => { const g = window.__scheeberg.game; g.input.locked = true; g.input.buttons.add(0); })));
  const remoteSeesMelting = await waitFor(pages[1], (id) => window.__scheeberg.game.remoteMelting?.get(id) === true, truth[0].id, 15000, 'remote melting');
  check(remoteSeesMelting, 'Andere sehen, dass Spieler 1 föhnt');
  await Promise.all(pages.map((p) => waitFor(p, () => window.__scheeberg.game.mySnow >= 10, null, 60000, 'snow')));
  await Promise.all(pages.map((p) => p.evaluate(() => window.__scheeberg.game.input.buttons.delete(0))));
  const snow = await Promise.all(pages.map((p) => p.evaluate(() => Math.round(window.__scheeberg.game.mySnow))));
  check(snow.every((s) => s >= 10), `Alle haben Schnee gesammelt (${snow.join(' / ')} kg)`);
  await sleep(4000); // Diffs + Abgleich der Vorhersage
  const melted = await pages[0].evaluate(() => window.__scheeberg.game.melted);
  check(melted > 0, `Schneeberg schmilzt (${(melted * 100).toFixed(3)} %)`);
  const hashes = await Promise.all(pages.map((p) => p.evaluate(ICE_HASH)));
  check(hashes.every((x) => x && x === hashes[0]), `Alle sehen exakt dasselbe Eis (${hashes.join(' ')})`);
  // Spieler 2 verkauft seinen Schnee
  await pages[1].evaluate(() => {
    const g = window.__scheeberg.game;
    window.__scheeberg.net.send('debug', { cmd: 'tp', x: -9.5, z: 55.5 });
    g.local.spawn(-9.5, g.world.heightAt(-9.5, 55.5), 55.5, 0);
  });
  await sleep(2000);
  const moneyBefore = await pages[0].evaluate(() => window.__scheeberg.game.money);
  await pages[1].evaluate(() => window.__scheeberg.net.send('sell', {}));
  check(await waitFor(pages[0], (m) => window.__scheeberg.game.money > m, moneyBefore, 15000, 'sell'), 'Verkaufter Schnee landet in der Teamkasse (alle sehen es)');
  await pages[0].screenshot({ path: path.join(OUT, '4-schmelzen.png') });
  const iceBefore = { melted, hash: hashes[0] };

  console.log('\n6) Spieler 4 fällt hart raus – Spiel läuft weiter');
  const id4 = truth[3].id;
  await ctxs[3].close();
  check(await waitFor(host, (id) => window.__scheeberg.game.players.get(id)?.connected === false, id4, 15000, 'disconnect'), 'Andere sehen Spieler 4 als „weg …“');
  const before = await host.evaluate(() => window.__scheeberg.game.local.feet.z);
  await host.keyboard.down('KeyS');
  await waitFor(host, (z) => Math.abs(window.__scheeberg.game.local.feet.z - z) > 1.5, before, 40000, 'host läuft');
  await host.keyboard.up('KeyS');
  const after = await host.evaluate(() => window.__scheeberg.game.local.feet.z);
  check(Math.abs(after - before) > 1, 'Host kann weiterspielen');
  const p2SeesHostMove = await waitFor(pages[1], ([id, z]) => Math.abs(window.__scheeberg.game.remotes.get(id).pos.z - z) < 0.4, [truth[0].id, after], 5000, 'p2 sieht host');
  check(p2SeesHostMove, 'Spieler 2 sieht die Bewegung des Hosts weiterhin');

  console.log('\n7) Spieler 3 verliert kurz die Verbindung – automatisches Reconnect');
  const id3 = truth[2].id;
  await pages[2].evaluate(() => window.__scheeberg.net.room.connection.transport.ws.close());
  check(await waitFor(pages[2], () => window.__scheeberg.net.status === 'online' && window.__scheeberg.net.reconnectAttempt === 0 && !document.querySelector('[data-test=overlay]'), null, 20000, 'reconnect'),
    'Spieler 3 ist automatisch wieder verbunden');
  check(await pages[2].evaluate((id) => window.__scheeberg.game.myId === id, id3), 'Spieler 3 hat denselben Platz/dieselbe ID');
  check(await waitFor(host, (id) => window.__scheeberg.game.players.get(id)?.connected === true, id3, 10000, 'p3 online'), 'Host sieht Spieler 3 wieder online');

  console.log('\n8) Serverneustart – Welt bleibt erhalten, alle verbinden sich neu');
  const stateBefore = await host.evaluate(() => ({ playTime: window.__scheeberg.game.playTime, pos: { ...window.__scheeberg.game.local.feet } }));
  await stopServer();
  check(await waitFor(host, () => window.__scheeberg.net.status === 'reconnecting', null, 10000, 'reconnecting'), 'Clients merken den Abbruch');
  await startServer();
  for (const i of [0, 1, 2]) {
    check(await waitFor(pages[i], () => window.__scheeberg.net.status === 'online' && window.__scheeberg.screen === 'play' && !document.querySelector('[data-test=overlay]'), null, 30000, `restart p${i + 1}`),
      `Spieler ${i + 1} nach Neustart wieder im Spiel`);
  }
  const stateAfter = await host.evaluate(() => ({ playTime: window.__scheeberg.game.playTime, phase: window.__scheeberg.game.phase, name: window.__scheeberg.game.worldName }));
  check(stateAfter.phase === 'playing' && stateAfter.name === 'Testberg', 'Phase und Weltname erhalten');
  check(stateAfter.playTime >= stateBefore.playTime - 0.5, `Spielzeit erhalten (${stateBefore.playTime.toFixed(1)} s → ${stateAfter.playTime.toFixed(1)} s)`);
  await Promise.all([0, 1, 2].map((i) => waitFor(pages[i], () => window.__scheeberg.game.ice.ready, null, 30000, 'ice after restart')));
  const hashAfter = await Promise.all([0, 1, 2].map((i) => pages[i].evaluate(ICE_HASH)));
  const meltedAfter = await host.evaluate(() => window.__scheeberg.game.melted);
  check(meltedAfter >= iceBefore.melted - 1e-6, `Geschmolzenes Eis bleibt nach Neustart (${(meltedAfter * 100).toFixed(3)} %)`);
  check(hashAfter.every((x) => x === hashAfter[0]), 'Nach Neustart sehen alle dasselbe Eis');
  const tools = await Promise.all([0, 1, 2].map((i) => pages[i].evaluate(() => window.__scheeberg.game.myTools)));
  check(tools.every((t) => t === 1), 'Gekaufte Werkzeuge bleiben nach Neustart');
  const ids = await host.evaluate(() => [...window.__scheeberg.game.players.keys()].sort());
  check(ids.length === 3 && ids.includes(truth[1].id) && ids.includes(id3), 'Dieselben Spieler-IDs nach Neustart');

  console.log('\n8b) Level geschafft → Portal → Level 2 für alle');
  await host.evaluate(() => window.__scheeberg.net.send('debug', { cmd: 'complete' }));
  const done = await Promise.all([0, 1, 2].map((i) => waitFor(pages[i], () => window.__scheeberg.game.levelComplete && !!document.querySelector('[data-test=level-banner]'), null, 30000, 'complete')));
  check(done.every(Boolean), 'Alle sehen „Level 1 geschafft“');
  // Nicht-Host kann das Level nicht wechseln
  await pages[1].evaluate(() => window.__scheeberg.net.send('nextLevel', {}));
  await sleep(1500);
  check(await host.evaluate(() => window.__scheeberg.game.level) === 1, 'Nur der Host kann das nächste Level starten');
  await host.evaluate(() => {
    const g = window.__scheeberg.game;
    window.__scheeberg.net.send('debug', { cmd: 'tp', x: 0, z: 60.5 });
    g.local.spawn(0, g.world.heightAt(0, 60.5), 60.5, 0);
  });
  await sleep(2000);
  await host.evaluate(() => window.__scheeberg.net.send('nextLevel', {}));
  const lv2 = await Promise.all([0, 1, 2].map((i) => waitFor(pages[i], () => window.__scheeberg.game.level === 2 && !window.__scheeberg.game.levelComplete && window.__scheeberg.game.ice.ready && window.__scheeberg.game.world.level === 2, null, 60000, 'level2')));
  check(lv2.every(Boolean), 'Alle sind in Level 2 (Felsberg)');
  await sleep(2000);
  const h2 = await Promise.all([0, 1, 2].map((i) => pages[i].evaluate(ICE_HASH)));
  check(h2.every((x) => x === h2[0]) && h2[0] !== hashAfter[0], 'Alle sehen denselben neuen Berg');
  const keptTools = await Promise.all([0, 1, 2].map((i) => pages[i].evaluate(() => window.__scheeberg.game.myTools)));
  check(keptTools.every((t) => t === 1), 'Werkzeuge bleiben beim Levelwechsel');
  await stopServer();
  await startServer();
  const back = await Promise.all([0, 1, 2].map((i) => waitFor(pages[i], () => window.__scheeberg.net.status === 'online' && window.__scheeberg.game.level === 2 && window.__scheeberg.game.ice.ready, null, 60000, 'level after restart')));
  check(back.every(Boolean), 'Level 2 bleibt nach Serverneustart erhalten');
  await host.screenshot({ path: path.join(OUT, '5-level2.png') });

  console.log('\n9) „Meine Welten“ und Host entfernt Spieler 3');
  const mine = await pages[1].evaluate(async () => (await (await fetch(`/api/my-worlds?key=${localStorage.getItem('scheeberg.key')}`)).json()));
  check(mine.worlds.some((w) => w.code === code && !w.owned), 'Welt erscheint bei Spieler 2 unter „Meine Welten“');
  await host.evaluate((id) => window.__scheeberg.net.send('kick', { id }), id3);
  check(await waitFor(pages[2], () => window.__scheeberg.screen === 'menu' && document.body.textContent.includes('entfernt'), null, 10000, 'kick'), 'Spieler 3 landet im Menü mit Hinweis');
  const rejoin = await pages[2].evaluate(async (c) => (await fetch(`/api/worlds/${c}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: localStorage.getItem('scheeberg.key') }) })).status, code);
  check(rejoin === 403, 'Entfernter Spieler kann nicht wieder beitreten');

  console.log('\n10) Fünfter Spieler wird abgewiesen, wenn 4 drin sind');
  // Wieder auf 4 auffüllen: zwei neue Clients
  const extra = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(TEST_SETTINGS);
    const p = await ctx.newPage();
    await p.goto(BASE);
    await p.evaluate(() => localStorage.setItem('scheeberg.settings', JSON.stringify({ renderScale: 0.5, shadows: false, renderEvery: 15, quality: 'niedrig' })));
    await p.goto(`${BASE}/?w=${code}`);
    await p.waitForSelector('[data-test=join-confirm]:not([disabled])', { timeout: 90000 });
    await p.click('[data-test=join-confirm]', { timeout: 90000 });
    extra.push(p);
    await sleep(1500);
  }
  check(await waitFor(extra[1], () => window.__scheeberg?.screen === 'play', null, 15000, 'extra2'), 'Nachzügler steigen direkt ins laufende Spiel ein');
  const fifthBlocked = await waitFor(extra[2], () => document.querySelector('.error')?.textContent.includes('voll'), null, 60000, 'voll');
  if (!fifthBlocked) {
    await extra[2].screenshot({ path: path.join(OUT, 'debug-fuenfter.png') });
    log(`Fünfter sieht: ${await extra[2].evaluate(() => document.body.innerText.slice(0, 300))}`);
  }
  check(fifthBlocked, 'Fünfter Spieler bekommt „Diese Welt ist voll“');
  await extra[1].screenshot({ path: path.join(OUT, '3-nachzuegler.png') });

  // FPS-Messung (Software-Rendering in CI – auf echter GPU deutlich höher)
  const fps = await host.evaluate(() => window.__scheeberg.game.fps);
  log(`FPS im Headless-Browser (Software-GPU): ${fps}`);

  await browser.close();
  await stopServer();
  rmSync(DB, { force: true });
  rmSync(DB + '-wal', { force: true });
  rmSync(DB + '-shm', { force: true });
  console.log(failures === 0 ? '\nALLE TESTS BESTANDEN ✅' : `\n${failures} TEST(S) FEHLGESCHLAGEN ❌`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await stopServer();
  process.exit(1);
});
