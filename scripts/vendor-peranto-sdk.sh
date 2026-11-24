#!/bin/sh
# Copia @peranto/sdk al contexto de Railway (file: en package-lock apunta fuera del repo).
set -eu
ROOT="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"
SRC="${PERANTO_SDK_SRC:-$ROOT/../dids-vc-ecotesting/packages/sdk}"
DEST="$ROOT/vendor/peranto-sdk"
if [ ! -f "$SRC/package.json" ]; then
  echo "No encuentro el SDK en $SRC (define PERANTO_SDK_SRC si está en otro sitio)." >&2
  exit 1
fi
rm -rf "$DEST"
mkdir -p "$DEST"
rsync -a --delete --exclude node_modules "$SRC/" "$DEST/"
echo "SDK listo en vendor/peranto-sdk"
