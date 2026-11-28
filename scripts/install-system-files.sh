#!/bin/sh
# Puts the unit of deploy/ in place on redraw1 and starts or restarts the
# program. Run as root from the repository's folder, at the set-up and again
# after every pull:
#
#   sh scripts/install-system-files.sh
#
# Every step is safe to repeat.
set -eu

[ "$(id -u)" = 0 ] || { echo "STOP: this script must run as root."; exit 1; }
[ -f deploy/redraw.service ] || { echo "STOP: run it from the repository's folder."; exit 1; }

install -m 644 -o root -g root deploy/redraw.service /etc/systemd/system/redraw.service
systemctl daemon-reload
systemctl enable redraw > /dev/null 2>&1
systemctl restart redraw
sleep 3
systemctl is-active redraw
journalctl -u redraw -n 5 --no-pager -o cat
