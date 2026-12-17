#!/usr/bin/env bash
# Baut den Windows-Installer auch unter Linux (ohne Wine):
# 1) Windows-App packen, 2) Icon/Version in die .exe schreiben (resedit), 3) NSIS-Installer kompilieren.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
npx electron-builder --win dir --publish never -c.win.signAndEditExecutable=false
npx resedit --in release/win-unpacked/scheeberg.exe --out release/win-unpacked/scheeberg.exe \
  --icon 1,build/icon.ico --product-name "4 Gundis und 1 Schneeberg" --file-description "4 Gundis und 1 Schneeberg" \
  --company-name Gundis --original-filename scheeberg.exe --file-version "$VERSION.0" --product-version "$VERSION.0"
NSIS=$(ls -d ~/.cache/electron-builder/nsis-*/nsis-* | head -1)
chmod +x "$NSIS/linux/makensis"
(cd installer && NSISDIR="$NSIS" "$NSIS/linux/makensis" -V2 -DVERSION="$VERSION" scheeberg.nsi)
echo "Fertig: release/Schneeberg-$VERSION-Setup.exe"

# Update-Info für die automatische Aktualisierung (wird neben den Installer gelegt)
FILE="Schneeberg-$VERSION-Setup.exe"
SHA=$(sha512sum "release/$FILE" | cut -d' ' -f1)
SIZE=$(stat -c %s "release/$FILE")
NOTES="${UPDATE_NOTES:-Neue Inhalte und Verbesserungen.}"
node -e "require('fs').writeFileSync('release/latest.json', JSON.stringify({ version: process.argv[1], file: process.argv[2], sha512: process.argv[3], size: +process.argv[4], notes: process.argv[5] }, null, 2))" "$VERSION" "$FILE" "$SHA" "$SIZE" "$NOTES"
echo "Fertig: release/latest.json"
