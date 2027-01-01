#!/usr/bin/env bash
# Kopierar värmestyrningen och poolstyrningen till AppDaemon.
#
#   ha/tools/deploy_appdaemon.sh /addon_configs/a0d7b954_appdaemon/apps
#
# (Sökvägen gäller AppDaemon-tillägget i HA OS; via Samba-tillägget heter den
#  \\homeassistant\addon_configs\a0d7b954_appdaemon\apps.)
set -euo pipefail
dest="${1:?Ange AppDaemons apps-mapp}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$dest/claude_home/heatplan"
rsync -a --delete --exclude '__pycache__' "$root/heatplan/" "$dest/claude_home/heatplan/"
cp "$root/ha/appdaemon/apps/claude_home/varmestyrning.py" "$dest/claude_home/"
# Poolen (docs/09-pool.md): planeraren och appen. Körs i skuggläge tills verified: true.
mkdir -p "$dest/claude_home/poolplan"
rsync -a --delete --exclude '__pycache__' "$root/poolplan/" "$dest/claude_home/poolplan/"
cp "$root/ha/appdaemon/apps/claude_home/poolstyrning.py" "$dest/claude_home/"
if [ ! -f "$dest/apps.yaml" ] || ! grep -q '^varmestyrning:' "$dest/apps.yaml"; then
  echo "Lägg till innehållet i ha/appdaemon/apps/apps.yaml i $dest/apps.yaml"
fi
echo "Klart. AppDaemon laddar om appen automatiskt."
