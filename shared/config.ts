/**
 * Zentrale Spielwerte für "4 Gundis und 1 Schneeberg".
 * Alle Balancing-, Netzwerk- und Speicherwerte stehen hier, damit Server und
 * Client garantiert dieselben Zahlen verwenden.
 */
export const CONFIG = {
  net: {
    maxPlayers: 4,
    /** Wie oft der Server Zustandsänderungen verschickt (ms). */
    patchRateMs: 50,
    /** Wie oft der Server simuliert (ms). */
    tickMs: 100,
    /** Wie oft ein Client seine Position schickt (Hz). */
    clientSendHz: 15,
    /** Wie lange ein Platz nach Verbindungsabbruch reserviert bleibt (s). */
    reconnectSeconds: 60,
    /** Darstellungsverzögerung für die Interpolation fremder Spieler (ms). */
    interpDelayMs: 140,
    /** Leere Räume (ohne Spieler) werden nach dieser Zeit geschlossen (s). */
    emptyRoomSeconds: 45,
  },

  save: {
    /** Aktuelles Format der Speicherstände. Bei Änderungen erhöhen + Migration schreiben. */
    formatVersion: 3,
    autosaveSeconds: 30,
    /** Alle so viele Minuten wird zusätzlich ein Backup angelegt. */
    backupEveryMinutes: 5,
    backupsKept: 12,
    /** Maximale Zahl eigener Welten pro Spieler. */
    slotsPerOwner: 3,
  },

  world: {
    /** Kantenlänge des Geländes in Metern. */
    terrainSize: 320,
    /** Auflösung des Höhenfelds (Zellen pro Kante). */
    terrainRes: 256,
    /** Radius der Insel. */
    islandRadius: 118,
    /** Wo der Eisberg steht und wie gross sein flacher Sockel ist. */
    bergCenter: { x: 0, z: -10 },
    bergFlatRadius: 34,
    /** Basislager (Spawn). */
    spawn: { x: 0, z: 62 },
    spawnSpread: 3,
    /** Dauer eines Tages in echten Sekunden. */
    dayLengthSeconds: 1200,
    startTimeOfDay: 0.32,
  },

  player: {
    walkSpeed: 4.6,
    runSpeed: 7.6,
    jumpVelocity: 6.8,
    gravity: 21,
    height: 1.8,
    radius: 0.34,
    eyeHeight: 1.62,
    /** Toleranzfaktor für die serverseitige Geschwindigkeitsprüfung. */
    speedTolerance: 1.8,
    /** Absolute Grenze für Positionen (m vom Zentrum). */
    worldLimit: 150,
  },

  chat: {
    maxLength: 160,
    /** Mindestabstand zwischen zwei Nachrichten eines Spielers (ms). */
    minIntervalMs: 400,
    historyShown: 8,
    fadeSeconds: 12,
  },

  marker: {
    lifetimeSeconds: 8,
    cooldownMs: 800,
  },

  emote: {
    durationSeconds: 3,
  },

  profile: {
    nameMaxLength: 16,
  },

  /** Der schmelzbare Schneeberg (Voxelfeld, Oberfläche per Marching Cubes). */
  ice: {
    /** Kantenlänge eines Voxels (m). */
    voxel: 0.5,
    /** Gittergrösse (Punkte je Achse). 128 × 0.5 m = 64 m breit, 96 × 0.5 m = 48 m hoch. */
    nx: 128,
    ny: 96,
    nz: 128,
    /** Untere Kante des Gitters (Weltkoordinate y), knapp unter dem Sockel. */
    originY: -1,
    /** Chunk-Kantenlänge (Zellen) für Neuberechnung der Oberfläche. */
    chunk: 16,
    /** Grundradius und Höhe des Bergs (m). */
    radius: 27,
    height: 43,
    /** Wie hart das Eis innen ist: 1 = Rand, coreHardness = Kern (Uralteis schmilzt langsamer). */
    coreHardness: 0.45,
    /** Diffs werden so oft an alle verschickt (ms). */
    diffMs: 100,
  },

  melt: {
    /** Wie oft der Client beim Schmelzen meldet (Hz). */
    sendHz: 12,
    /** Max. Abweichung der gemeldeten Föhn-Position von der Spielerposition (m). */
    originTolerance: 2.5,
  },

  /**
   * Werkzeuge (Hotbar 1–8). Am Anfang besitzt niemand etwas – alles wird im Laden gekauft.
   * radius (m), rate (Dichteverlust/s im Zentrum), range (Reichweite m), dayOnly = nur bei Sonne.
   */
  tools: [
    { id: 'foehn', name: 'Billiger Föhn', price: 50, radius: 1.25, rate: 760, range: 7, desc: 'Der Klassiker aus dem Badezimmer.' },
    { id: 'profiFoehn', name: 'Profi-Föhn', price: 400, radius: 1.5, rate: 1350, range: 8, desc: 'Doppelte Leistung, Salon-Qualität.' },
    { id: 'heizstrahler', name: 'Heizstrahler', price: 1500, radius: 2.1, rate: 1700, range: 9, desc: 'Breite Wärme für grosse Flächen.' },
    { id: 'dampfreiniger', name: 'Dampfreiniger', price: 4500, radius: 1.8, rate: 3400, range: 8, desc: 'Heisser Dampf frisst sich ins Eis.' },
    { id: 'loetlampe', name: 'Lötlampe', price: 11000, radius: 1.1, rate: 9500, range: 6, desc: 'Schneidet schmale, tiefe Kanäle.' },
    { id: 'parabolspiegel', name: 'Parabolspiegel', price: 26000, radius: 2.9, rate: 5200, range: 28, dayOnly: true, desc: 'Gebündeltes Sonnenlicht – nur tagsüber.' },
    { id: 'flammenwerfer', name: 'Flammenwerfer', price: 60000, radius: 2.6, rate: 10000, range: 13, desc: 'Laut, heiss, sehr effektiv.' },
    { id: 'laser', name: 'Orbitaler Mikrowellenlaser', price: 180000, radius: 3.6, rate: 18000, range: 70, desc: 'Aus dem All. Fragt nicht.' },
  ],

  /** Wirtschaft: Schnee sammeln, verkaufen, Strom erzeugen. */
  economy: {
    /** Startgeld der Teamkasse (reicht für einen Föhn pro Spieler). */
    startMoney: 200,
    /** Schnee (kg) je geschmolzener Dichteeinheit. */
    snowPerDensity: 0.004,
    /** Ankaufspreis ($ je kg Schnee). */
    snowPrice: 1,
    /** Rucksack-Stufen: Kapazität (kg) und Preis. */
    backpacks: [
      { cap: 150, price: 0, name: 'Stoffbeutel' },
      { cap: 400, price: 600, name: 'Rucksack' },
      { cap: 1000, price: 3000, name: 'Expeditionsrucksack' },
      { cap: 2500, price: 12000, name: 'Schneeschlitten' },
      { cap: 6000, price: 45000, name: 'Motorschlitten' },
    ],
    /** Reichweite für „E“ an Laden, Ankauf und Kraftwerk (m). */
    interactRange: 5,
  },

  /** Orte im Basislager. */
  places: {
    shop: { x: 12, z: 52, name: 'Laden' },
    sell: { x: -12, z: 52, name: 'Schnee-Ankauf' },
    plant: { x: -24, z: 36, name: 'Schneekraftwerk' },
  },

  /** Industrie: Schnee → Strom → Schmelzmaschinen. */
  industry: {
    /** Kraftwerk bauen. */
    plantPrice: 2500,
    /** Strom (kWh) je kg eingespeistem Schnee. */
    kwhPerKg: 0.15,
    /** Akku-Stufen des Kraftwerks: Kapazität (kWh) und Preis. */
    batteries: [
      { cap: 500, price: 0 },
      { cap: 2000, price: 5000 },
      { cap: 8000, price: 20000 },
      { cap: 30000, price: 70000 },
    ],
    /** Maschinen, die am Berg aufgestellt werden und mit Strom automatisch schmelzen. */
    machines: [
      { id: 'heizkanone', name: 'Heizkanone', price: 3500, radius: 1.8, rate: 1600, range: 14, kw: 3, desc: 'Bläst heisse Luft auf den Berg.' },
      { id: 'infrarot', name: 'Infrarot-Turm', price: 14000, radius: 2.8, rate: 3200, range: 22, kw: 8, desc: 'Strahlt breit und weit.' },
      { id: 'plasma', name: 'Plasma-Bohrer', price: 55000, radius: 2.2, rate: 12000, range: 18, kw: 25, desc: 'Bohrt sich durch Uralteis.' },
    ],
    /** Max. Maschinen gleichzeitig. */
    maxMachines: 12,
    /** Maschinen dürfen höchstens so weit vom Bergzentrum stehen (m). */
    placeRadius: 48,
  },

  debug: {
    /** Zeitraffer-Faktoren, die im Debug-Modus (F9) gewählt werden können. */
    timeScales: [1, 4, 16, 60],
  },
} as const;

export type GameConfig = typeof CONFIG;
