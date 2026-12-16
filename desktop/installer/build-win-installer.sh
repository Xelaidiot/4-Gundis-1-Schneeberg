#!/usr/bin/env bash
# Baut den Windows-Installer auch unter Linux (ohne Wine):
# 1) Windows-App packen, 2) Icon/Version in die .exe schreiben (resedit), 3) NSIS-Installer kompilieren.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
npx electron-builder --win dir --publish never -c.win.signAndEditExecutable=false
npx resedit --in release/win-unpacked/scheeberg.exe --out release/win-unpacked/scheeberg.exe \
  --icon 1,build/icon.ico --product-name "4 Gundis 1 Scheeberg" --file-description "4 Gundis 1 Scheeberg" \
  --company-name Gundis --original-filename scheeberg.exe --file-version "$VERSION.0" --product-version "$VERSION.0"
NSIS=$(ls -d ~/.cache/electron-builder/nsis-*/nsis-* | head -1)
chmod +x "$NSIS/linux/makensis"
(cd installer && NSISDIR="$NSIS" "$NSIS/linux/makensis" -V2 -DVERSION="$VERSION" scheeberg.nsi)
echo "Fertig: release/Scheeberg-$VERSION-Setup.exe"
