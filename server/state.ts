import { Schema, MapSchema, type } from '@colyseus/schema';

export class PlayerState extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('uint8') char = 0;
  /** Aussehen einer eigenen Figur (JSON), sonst leer */
  @type('string') look = '';
  @type('uint8') hat = 0;
  @type('float32') x = 0;
  @type('float32') y = 0;
  @type('float32') z = 0;
  @type('float32') yaw = 0;
  @type('float32') pitch = 0;
  @type('uint8') anim = 0;
  @type('uint8') tool = 255; // 255 = nichts in der Hand
  @type('boolean') connected = true;
  @type('boolean') isHost = false;
  @type('boolean') isOwner = false;
  @type('int8') emote = -1;
  /** Zähler, damit dasselbe Emote zweimal hintereinander erkannt wird. */
  @type('uint16') emoteSeq = 0;
  @type('uint16') ping = 0;
  /** Föhn läuft gerade (für Effekte bei den anderen). */
  @type('boolean') melting = false;
  /** Gekaufte Werkzeuge (Bit i = Werkzeug i). Am Anfang leer. */
  @type('uint8') tools = 0;
  /** Getragener Schnee (kg). */
  @type('float32') snow = 0;
  /** Rucksack-Stufe. */
  @type('uint8') backpack = 0;
}

export class MachineState extends Schema {
  @type('string') id = '';
  @type('uint8') kind = 0;
  @type('float32') x = 0;
  @type('float32') y = 0;
  @type('float32') z = 0;
  @type('float32') yaw = 0;
  @type('boolean') on = true;
  /** 0 = aus, 1 = schmilzt, 2 = kein Strom, 3 = kein Eis in Reichweite */
  @type('uint8') status = 0;
  @type('float32') tx = 0;
  @type('float32') ty = 0;
  @type('float32') tz = 0;
}

export class WorldState extends Schema {
  @type('string') code = '';
  @type('string') worldName = '';
  @type('string') phase = 'lobby';
  @type('float32') timeOfDay = 0.3;
  @type('float64') playTime = 0;
  @type('float32') timeScale = 1;
  /** Geschmolzener Anteil des Schneebergs (0–1). */
  @type('float32') melted = 0;
  /** Aktuelles Level (1–4) */
  @type('uint8') level = 1;
  @type('boolean') levelComplete = false;
  /** Teamkasse ($). */
  @type('float64') money = 0;
  @type('boolean') plantBuilt = false;
  @type('uint8') battery = 0;
  /** Gespeicherter Strom (kWh). */
  @type('float32') power = 0;
  @type({ map: MachineState }) machines = new MapSchema<MachineState>();
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}
