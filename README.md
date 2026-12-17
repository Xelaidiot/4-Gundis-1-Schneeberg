# ⬇️ DOWNLOAD (Windows) – Version 0.3.0

1. Bei GitHub eingeloggt sein.
2. Hier klicken: **[Scheeberg-0.3.0-Setup.exe herunterladen](https://github.com/Xelaidiot/4-Gundis-1-Schneeberg/raw/main/DOWNLOAD/Scheeberg-0.3.0-Setup.exe)**
3. Oder oben den Ordner **DOWNLOAD** öffnen → Datei anklicken → rechts oben auf den **Pfeil nach unten** (Download).
4. Datei doppelklicken → „Weitere Informationen“ → „Trotzdem ausführen“. Deine Welten bleiben beim Update erhalten.

**Neu in 0.3.0:** 4 Level – Scheeberg ❄, Felsberg 🪨, Wüste ⏳ und der Mond 🌙 als Boss-Level.

---

# 4 Gundis 1 Scheeberg

Koop-Spiel für 1–4 Spieler: Gemeinsam einen riesigen Eisberg wegschmelzen – und herausfinden, was darin steckt.

Das Spiel gibt es als **Desktop-App** (Windows, macOS, Linux). Wer die App startet, hat automatisch einen eigenen Spielserver auf seinem PC und kann Freunde einladen.

---

## Für Spieler

1. Installer starten: Windows `Scheeberg-…-Setup.exe` (bei der SmartScreen-Warnung „Weitere Informationen“ → „Trotzdem ausführen“), Mac `…-mac-universal.dmg`, Linux `…-linux-x86_64.AppImage`.
2. **Figur wählen** (Leon, Tamino, Soner, Alex oder Teo) – jede Figur gibt es pro Welt nur einmal.
3. **Spiel erstellen** → in der Lobby den **Code** oder **Einladungslink** an die Kollegen schicken.
4. Kollegen: **Spiel beitreten** → Code oder Link einfügen → *Beitreten*.
5. Der Gastgeber drückt **Spiel starten**. Beim ersten Mal führt ein **Tutorial** durch alles (wiederholbar im Pausenmenü).

### Spielablauf

| | |
|---|---|
| 🛒 **Laden** (rechts im Lager, `E`) | Das Inventar ist am Anfang leer. Aus der Teamkasse (Start: 200 $) kauft jeder seinen ersten Föhn. Später: 7 weitere Werkzeuge bis zum Orbitalen Mikrowellenlaser, grössere Rucksäcke. |
| 💨 **Schmelzen** (linke Maustaste) | Was schmilzt, kommt als Schnee in den Rucksack. Der Fortschritt oben zeigt, wie viel vom Scheeberg schon weg ist. |
| ❄ **Schnee-Ankauf** (links im Lager, `E`) | Schnee → Geld für die Teamkasse. |
| ⚡ **Schneekraftwerk** | Im Laden bauen. Eingespeister Schnee wird Strom (Akku ausbaubar). |
| 🔥 **Maschinen** | Heizkanone, Infrarot-Turm, Plasma-Bohrer: im Laden kaufen, am Berg aufstellen, sie schmelzen mit Strom automatisch. `E` = ein/aus, `X` = abbauen (50 % zurück). |

### Die Level

| Level | Biom | Abbauen | Besonderheit |
|---|---|---|---|
| 1 | Eismeer ❄ | Eis (Scheeberg) | darin: ein Mammut mit Wikingerhelm auf dem Motorrad |
| 2 | Alpen 🪨 | Fels | ca. 2× so hart, Geröll bringt 3 $/kg |
| 3 | Wüste ⏳ | Sand (Dünenfeld) | noch härter, 6 $/kg, darin eine Rakete … |
| 4 | **Boss: Mond** 🌙 | Mondgestein | sehr hart, **wächst nach**, geringe Schwerkraft, 15 $/kg |

Ist das Ziel eines Levels erreicht (90 %, beim Mond 85 %), öffnet sich im Lager ein **Portal** – der Host startet dort mit `E` das nächste Level. Geld, Werkzeuge, Rucksack und Kraftwerk bleiben, Maschinen werden eingepackt und erstattet.

### Zusammen spielen

| Situation | So geht’s |
|---|---|
| Alle im selben WLAN | Gastgeber erstellt die Welt. Die anderen fügen den Einladungslink ein – die App stellt den Server automatisch um. Alternativ unter **🌐 Server** die Adresse des Gastgebers eingeben (steht dort, z. B. `192.168.1.23:2567`). |
| Über das Internet | Gastgeber gibt im Router Port **2567** (TCP) frei, oder ihr nutzt einen gemieteten Server (Anleitung folgt in Phase 9). |
| Ohne App | Der Einladungslink funktioniert auch im Browser (Chrome/Edge/Firefox) im selben Netz. |

Beim ersten Start fragt Windows bzw. macOS evtl., ob die App im Netzwerk erreichbar sein darf → **Zulassen** (sonst können Freunde nicht beitreten).

### Grafik

Einstellungen → **Grafikqualität** (und **Schneefall** ein/aus):

- **Auto** (Standard): passt Auflösung und Effekte laufend an deinen PC an.
- **Niedrig**: für schwache Laptops.
- **Mittel**: Bloom und Lichtstrahlen.
- **Hoch**: zusätzlich Ambient Occlusion.
- **Ultra**: alles maximal, 4K-Schatten.

`F11` schaltet den Vollbildmodus um.

### Spielstände

Welten liegen im Benutzerordner der App:

- Windows: `%APPDATA%\4 Gundis 1 Scheeberg\welten.sqlite`
- macOS: `~/Library/Application Support/4 Gundis 1 Scheeberg/`
- Linux: `~/.config/4 Gundis 1 Scheeberg/`

Das Spiel speichert automatisch alle 30 s und macht alle 5 Minuten eine Sicherung (die letzten 12 bleiben).

---

## Für Entwickler

Voraussetzung: Node.js ≥ 22.13.

```bash
npm install
npm run dev          # Server + Vite (Hot Reload) auf http://localhost:2567
npm run typecheck
npm run test:coop    # 4 Browser-Clients spielen automatisch zusammen
```

### Desktop-App bauen

```bash
cd desktop
npm install
npm start            # App direkt starten
npm run dist:win     # Windows-Installer (.exe) auf Windows  → desktop/release/
npm run dist:win-installer  # Windows-Installer unter Linux (ohne Wine)
npm run dist:mac     # macOS (.dmg) – nur auf einem Mac
npm run dist:linux   # Linux (.AppImage, .deb)
```

`desktop/build.mjs` baut den Client (Vite) nach `desktop/app/` und bündelt den Server mit esbuild nach `desktop/server.cjs`. Die App startet den Server in einem eigenen Prozess (Electron `utilityProcess`). Beim Beenden werden alle Welten gespeichert.

### Aufbau

| Ordner | Inhalt |
|---|---|
| `shared/` | `config.ts` (alle Balancing-Werte), Protokoll, Terrain |
| `server/` | Colyseus-Raum, REST-API, SQLite-Speicher, versioniertes Speicherformat |
| `client/` | Three.js-Spiel, UI |
| `desktop/` | Electron-Hülle, Installer-Konfiguration |
| `tests/` | 4-Client-Koop-Test (Playwright) |
