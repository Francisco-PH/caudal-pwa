# CLAUDE.md

Sigue `AGENTS.md` (reglas generales). Aquí solo lo específico de Claude.

- Al iniciar: lee `HANDOFF.md` y `MEMORY.md`; ejecuta `npm ci && npm run check`.
- Entorno Claude en la nube: trabaja en una copia local (p. ej. `/home/user/caudal`); la carpeta
  `/mnt/project-files/finance-app/` es la copia persistente. Restaura con
  `git clone /mnt/project-files/finance-app/caudal.bundle caudal` y guarda con `scripts/persist.sh`
  después de cada commit (la carpeta compartida no admite un repositorio git directo).
- No hay navegador local en ese entorno (`PLAYWRIGHT_DOWNLOAD_HOST` bloqueado): las pruebas de
  interfaz corren en happy-dom (`tests/ui.test.tsx`). La inspección visual se hace con la vista
  previa publicada como artefacto privado o en el iPhone.
- Usa subagentes solo para trabajo paralelo real (p. ej. auditorías independientes).
- Antes de terminar una sesión: actualiza `TASKS.md`, `MEMORY.md`, `HANDOFF.md`, commit, persist.
