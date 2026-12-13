#!/bin/sh
# Daily refresh on macOS (launchd). If the Mac is asleep at that time, it runs when it wakes.
#   sh scripts/schedule.sh install [HH:MM]   default 07:30, local time
#   sh scripts/schedule.sh uninstall
#   sh scripts/schedule.sh status
#   sh scripts/schedule.sh run-now           start one refresh in the background now
#   sh scripts/schedule.sh hourly-install    every hour: fast sources (HN, remote boards, job APIs, funding news,
#                                            a slice of the board directory), then the autopilot
#   sh scripts/schedule.sh hourly-uninstall
#   sh scripts/schedule.sh hourly-status
set -e
LABEL="app.founderline.daily-refresh"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "node not found on PATH"; exit 1; }
NODE_BIN="$(dirname "$NODE")"
LOG="$DIR/data/logs/daily-refresh.log"
UID_NUM="$(id -u)"

case "${1:-status}" in
  install)
    TIME="${2:-07:30}"
    HOUR=$(echo "$TIME" | cut -d: -f1 | sed 's/^0//'); MIN=$(echo "$TIME" | cut -d: -f2 | sed 's/^0//')
    HOUR=${HOUR:-0}; MIN=${MIN:-0}
    mkdir -p "$DIR/data/logs" "$HOME/Library/LaunchAgents"
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string><string>-c</string>
    <string>cd "$DIR" &amp;&amp; ./node_modules/.bin/tsx scripts/ingest.ts --notify</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$NODE_BIN:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>$HOUR</integer><key>Minute</key><integer>$MIN</integer></dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
  <key>RunAtLoad</key><false/>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
PLIST
    launchctl bootout "gui/$UID_NUM" "$PLIST" 2>/dev/null || true
    launchctl bootstrap "gui/$UID_NUM" "$PLIST"
    echo "Daily refresh scheduled at $TIME (local time). Log: $LOG"
    ;;
  uninstall)
    launchctl bootout "gui/$UID_NUM" "$PLIST" 2>/dev/null || true
    rm -f "$PLIST"
    echo "Daily refresh removed."
    ;;
  status)
    if [ -f "$PLIST" ] && launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1; then
      H=$(/usr/libexec/PlistBuddy -c "Print :StartCalendarInterval:Hour" "$PLIST"); M=$(/usr/libexec/PlistBuddy -c "Print :StartCalendarInterval:Minute" "$PLIST")
      printf "on %02d:%02d\n" "$H" "$M"
    else
      echo "off"
    fi
    ;;
  run-now)
    mkdir -p "$DIR/data/logs"
    launchctl kickstart "gui/$UID_NUM/$LABEL" 2>/dev/null || (cd "$DIR" && nohup ./node_modules/.bin/tsx scripts/ingest.ts --notify >> "$LOG" 2>&1 &)
    echo "Refresh started. Log: $LOG"
    ;;
  hourly-install)
    HLABEL="app.founderline.hourly-refresh"; HPLIST="$HOME/Library/LaunchAgents/$HLABEL.plist"; HLOG="$DIR/data/logs/hourly-refresh.log"
    mkdir -p "$DIR/data/logs" "$HOME/Library/LaunchAgents"
    cat > "$HPLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$HLABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string><string>-c</string>
    <string>cd "$DIR" &amp;&amp; ./node_modules/.bin/tsx scripts/ingest.ts hn boards apis funding --autopilot</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$NODE_BIN:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardOutPath</key><string>$HLOG</string>
  <key>StandardErrorPath</key><string>$HLOG</string>
  <key>RunAtLoad</key><false/>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
PLIST
    launchctl bootout "gui/$UID_NUM" "$HPLIST" 2>/dev/null || true
    launchctl bootstrap "gui/$UID_NUM" "$HPLIST"
    echo "Hourly refresh on. Log: $HLOG"
    ;;
  hourly-uninstall)
    HPLIST="$HOME/Library/LaunchAgents/app.founderline.hourly-refresh.plist"
    launchctl bootout "gui/$UID_NUM" "$HPLIST" 2>/dev/null || true
    rm -f "$HPLIST"
    echo "Hourly refresh removed."
    ;;
  hourly-status)
    if [ -f "$HOME/Library/LaunchAgents/app.founderline.hourly-refresh.plist" ] && launchctl print "gui/$UID_NUM/app.founderline.hourly-refresh" >/dev/null 2>&1; then echo "on"; else echo "off"; fi
    ;;
  *)
    echo "usage: sh scripts/schedule.sh install [HH:MM] | uninstall | status | run-now | hourly-install | hourly-uninstall | hourly-status"; exit 1;;
esac
