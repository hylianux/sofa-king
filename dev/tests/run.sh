#!/bin/sh
# Runs one test out of sight: on a hidden screen (xvfb-run), never on your desktop, and silent
# (quiet.js). Usage: dev/tests/run.sh <test name, e.g. lyrics> [its options]
# (Takes away your desktop's Wayland address, and the Claude app's Electron settings, which make
# Electron crash before a test can start.)
cd "$(dirname "$0")/../.." || exit 1
name="${1%.js}"; shift
exec env -u WAYLAND_DISPLAY -u DISPLAY -u CHROME_DESKTOP -u ELECTRON_PA_APP_NAME \
  XDG_SESSION_TYPE=x11 SOFA_TEST_HIDDEN=1 \
  xvfb-run -a -s "-screen 0 1920x1080x24" node_modules/.bin/electron "dev/tests/$name.js" "$@"
