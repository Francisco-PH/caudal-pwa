#!/usr/bin/env bash
# Copia el estado confirmado (HEAD) a la carpeta compartida que sobrevive entre sesiones:
#   - caudal.bundle: el repositorio git completo (git clone caudal.bundle caudal)
#   - el árbol de archivos de HEAD, para leerlo sin git
set -euo pipefail
DEST="${PERSIST_DIR:-/mnt/project-files/finance-app}"
cd "$(dirname "$0")/.."
mkdir -p "$DEST"
git bundle create "$DEST/caudal.bundle.tmp" --all >/dev/null 2>&1
mv "$DEST/caudal.bundle.tmp" "$DEST/caudal.bundle"
git archive --format=tar HEAD | tar -x -C "$DEST"
git log --oneline -1 > "$DEST/LAST_COMMIT.txt"
echo "persistido en $DEST: $(cat "$DEST/LAST_COMMIT.txt")"
