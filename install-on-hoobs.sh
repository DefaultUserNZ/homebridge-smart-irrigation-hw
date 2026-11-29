#!/usr/bin/env bash
# For LOCAL BUILDS only (npm pack). Normal installs: HOOBS -> Add plugin ->
# homebridge-smart-irrigation-connecteddevicehardware
#
# Installs a local build over homebridge-smart-irrigation 1.7.2 in the HOOBS
# "smartirrigationbridge" bridge. Run on the Pi as the hoobs user:
#   bash ~/install-on-hoobs.sh
# Undo:  bash ~/install-on-hoobs.sh --rollback
set -euo pipefail

BR=/var/lib/hoobs/smartirrigationbridge
P=$BR/node_modules/homebridge-smart-irrigation
PKG=$(ls -t ~/homebridge-smart-irrigation-connecteddevicehardware-*.tgz 2>/dev/null | head -1)
BUILD=~/si-build
OLD=~/smart-irrigation-1.7.2-plugin   # kept OUTSIDE node_modules so HOOBS can't load it twice

if [[ "${1:-}" == "--rollback" ]]; then
  [[ -d $OLD ]] || { echo "No saved 1.7.2 at $OLD"; exit 1; }
  OWNER=$(stat -c %U:%G "$P")
  sudo rm -rf "$P"
  sudo cp -a "$OLD" "$P"
  sudo chown -R "$OWNER" "$P"
  echo "Rolled back to $(grep '"version"' "$P/package.json"). Restart the Smart Irrigation bridge in HOOBS."
  exit 0
fi

[[ -n "$PKG" && -f "$PKG" ]] || { echo "No ~/homebridge-smart-irrigation-connecteddevicehardware-*.tgz found - copy it over with scp first"; exit 1; }
[[ -d $P ]]   || { echo "Plugin not found at $P"; exit 1; }
echo "Current: $(grep '"version"' "$P/package.json")  owner: $(stat -c %U:%G "$P")"
OWNER=$(stat -c %U:%G "$P")

# 1. Backup: plugin, bridge config, plugin state (master/recheck switches)
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP=~/smart-irrigation-backup-$STAMP.tgz
ITEMS=(node_modules/homebridge-smart-irrigation config.json)
[[ -e $BR/homebridge-smart-irrigation ]] && ITEMS+=(homebridge-smart-irrigation)
sudo tar czf "$BACKUP" -C "$BR" "${ITEMS[@]}"
sudo chown "$(id -u):$(id -g)" "$BACKUP"
chmod 600 "$BACKUP"   # contains your OWM key
# keep the ORIGINAL 1.7.2 for --rollback, even when re-running to update 2.0.0
if grep -q '"version": "1.7.2"' "$P/package.json"; then rm -rf "$OLD"; sudo cp -a "$P" "$OLD"; fi
echo "Backup: $BACKUP  (original 1.7.2 kept at $OLD)"

# 2. Build 2.0.0 with its dependencies in ~/si-build (nothing live touched yet)
rm -rf "$BUILD"; mkdir -p "$BUILD"
tar xzf "$PKG" -C "$BUILD"
( cd "$BUILD/package" && npm install --omit=dev --omit=optional --no-audit --no-fund --loglevel=error \
  && npm install --no-save --no-audit --no-fund --loglevel=error tuyapi@^7.7.0 )
node --input-type=module -e "import('$BUILD/package/index.js').then(m => { if (typeof m.default !== 'function') process.exit(1); console.log('2.0.0 loads OK on node', process.version) })"

# 3. Swap it in
sudo rm -rf "$P"
sudo mv "$BUILD/package" "$P"
sudo chown -R "$OWNER" "$P"
rm -rf "$BUILD"
echo "Installed: $(grep '"version"' "$P/package.json")"

# 4. Show how HOOBS tracks the plugin, in case it tries to reinstall 1.7.2
echo "Bridge package.json entry:"; grep -n "smart-irrigation" "$BR/package.json" 2>/dev/null || echo "  (none)"
echo
echo "Done. Now restart the Smart Irrigation bridge from the HOOBS web UI."
