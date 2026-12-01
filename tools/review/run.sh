#!/usr/bin/env bash
# Revisión de las fichas en una sola orden: lanza «Vista previa de fichas» y espera a que termine.
# Imprime solo el resumen de la auditoría automática (AUDITORÍA / HALLAZGO), para gastar pocos tokens.
# Uso: bash tools/review/run.sh
set -euo pipefail
R=Guti11nter11/COOKGROUP_FINAL
API=https://api.github.com/repos/$R/actions
last() { curl -s "$API/workflows/sheet-preview.yml/runs?per_page=1" | python3 -c "import sys,json;r=json.load(sys.stdin)['workflow_runs'][0];print(r['id'],r['status'])"; }
prev=$(last | cut -d' ' -f1)
gh api -X POST repos/$R/actions/workflows/sheet-preview.yml/dispatches -f ref=claude/vigilant-euler-pkmop0
for _ in $(seq 1 90); do
  read -r id st < <(last)
  [ "$id" != "$prev" ] && [ "$st" = completed ] && break
  sleep 10
done
job=$(curl -s "$API/runs/$id/jobs" | python3 -c "import sys,json;print(json.load(sys.stdin)['jobs'][0]['id'])")
curl -sL "$API/jobs/$job/logs" | grep -oE "(Publicación|AUDITORÍA|HALLAZGO):.*" || echo "Sin resumen: revisar el run $id"
