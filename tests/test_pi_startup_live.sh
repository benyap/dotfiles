#!/usr/bin/env bash
# Opt-in token-free Pi proof, with an unchanged native guard in a private home.
set -euo pipefail
ROOT=$(dirname "$(dirname "$(realpath "${BASH_SOURCE[0]}")")")
if [[ -z "${FIRSTMATE_STARTUP_NATIVE_FIXTURE:-}" || -z "${PI_STARTUP_LIVE_TEST:-}" ]]; then
  printf 'SKIP: set FIRSTMATE_STARTUP_NATIVE_FIXTURE and PI_STARTUP_LIVE_TEST=1\n'
  exit 0
fi
for tool in pi tmux stow node; do
  command -v "$tool" >/dev/null || { printf 'SKIP: %s is unavailable\n' "$tool"; exit 0; }
done
LAB=$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-startup-live.XXXXXX")")
SOCKET="dotfiles-startup-$$"
EVIDENCE=${PI_STARTUP_EVIDENCE_DIR:-$LAB/evidence}
mkdir -p "$EVIDENCE" "$LAB/state" "$LAB/data" "$LAB/config" "$LAB/home/.pi/agent/extensions"
cleanup() { tmux -L "$SOCKET" kill-server >/dev/null 2>&1 || true; rm -rf "$LAB"; }
trap cleanup EXIT INT TERM
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
cp -R "$FIRSTMATE_STARTUP_NATIVE_FIXTURE/." "$LAB/"
: > "$LAB/AGENTS.md"
stow -t "$LAB/home" -d "$ROOT/packages" ai
# Fixture runner only. Native guard and its dependency files are never edited.
node - "$LAB" <<'JS'
const fs = require('node:fs');
const path = process.argv[2];
fs.writeFileSync(`${path}/bin/fm-sessionstart-run.sh`, `#!/bin/bash
while [ ! -f "$FM_HOME/state/release" ]; do sleep 0.01; done
printf 'start\\n' >> "$FM_HOME/state/starts"
if [ -f "$FM_HOME/state/fail" ]; then
  printf '●  STARTUP TRUNCATED - isolated fixture deadline\\n'
else
  printf 'Complete digest. If a STARTUP TRUNCATED banner names a stage, reconcile it.\\n'
fi
`, {mode: 0o755});
fs.writeFileSync(`${path}/observe.ts`, `import { writeFileSync, appendFileSync } from "node:fs";
export default function (pi) {
  // Arrange native fixture ownership. The presentation never reads these files.
  pi.on("session_start", () => {
    writeFileSync(process.env.FM_HOME + "/state/.lock", String(process.pid));
    writeFileSync(process.env.FM_HOME + "/state/.session-start-complete", String(process.pid));
  });
  pi.on("agent_start", () => appendFileSync(process.env.FM_HOME + "/state/model-turns", "started\\n"));
  pi.on("input", () => { throw new Error("test must not submit a prompt"); });
  pi.events.on("firstmate:startup-presentation:v1", () => {
    writeFileSync(process.env.FM_HOME + "/state/bridge-used", "unexpected");
  });
}
`);
JS
capture() { tmux -L "$SOCKET" capture-pane -p -t startup -S -200 2>/dev/null || true; }
wait_text() {
  local text=$1 i
  for ((i=0; i<300; i++)); do
    if capture | grep -Fq "$text"; then return 0; fi
    sleep 0.1
  done
  fail "Pi did not render '$text': $(capture)"
}
snapshot() {
  capture > "$EVIDENCE/$1.txt"
  tmux -L "$SOCKET" capture-pane -e -p -t startup > "$EVIDENCE/$1.ansi"
}
assert_gap() {
  capture | awk '
    /F I R S T M A T E|Ready for your next heading[.]|Startup needs attention[.]|Firstmate is loading[.]/ { found=1; gap=0; next }
    found && /^[[:space:]]*$/ { gap=1; next }
    found && /[┃│─━]/ { if (gap) ok=1; exit }
    END { exit !ok }
  ' || fail "no blank row above input: $(capture)"
}
command_input() { tmux -L "$SOCKET" send-keys -t startup -l "$1"; tmux -L "$SOCKET" send-keys -t startup Enter; }
# Explicit stowed paths, no active-home extensions, credentials, or model turns.
tmux -L "$SOCKET" new-session -d -s startup -x 100 -y 50 -c "$LAB" \
  "env -i PATH='$PATH' TERM=xterm-256color HOME='$LAB/home' FM_HOME='$LAB' FM_ROOT_OVERRIDE='$LAB' FM_STATE_OVERRIDE='$LAB/state' PI_CODING_AGENT_DIR='$LAB/home/.pi/agent' pi --approve --tui-mode regular --no-session --no-context-files --no-extensions --no-skills --no-tools -e '$LAB/observe.ts' -e '$LAB/home/.pi/agent/extensions/firstmate-startup' -e '$LAB/home/.pi/agent/extensions/friendly-ui' -e '$LAB/.pi/extensions/fm-primary-turnend-guard.ts'"
wait_text 'F I R S T M A T E'
snapshot native-loading
assert_gap
: > "$LAB/state/release"
wait_text 'Welcome aboard, captain. Firstmate is ready.'
snapshot native-ready
assert_gap
[ "$(capture | grep -Fc 'Welcome aboard, captain.')" = 1 ] || fail 'duplicate welcome'
command_input '/reload'
wait_text 'Reloaded keybindings'
wait_text 'F I R S T M A T E'
snapshot reload
[ "$(wc -l < "$LAB/state/starts")" -eq 1 ] || fail 'reload executed startup again'
tmux -L "$SOCKET" resize-window -t startup -x 40 -y 50
wait_text 'F I R S T M A T E'
snapshot narrow
assert_gap
: > "$LAB/state/fail"
command_input '/new'
wait_text 'Startup needs attention.'
snapshot native-warning
assert_gap
[ ! -e "$LAB/state/model-turns" ] || fail 'test started a model turn'
[ ! -e "$LAB/state/bridge-used" ] || fail 'bridge registered'
cmp -s "$FIRSTMATE_STARTUP_NATIVE_FIXTURE/.pi/extensions/fm-primary-turnend-guard.ts" "$LAB/.pi/extensions/fm-primary-turnend-guard.ts" || fail 'native guard changed'
printf 'PASS: stowed static decoration, unmodified native warnings, zero bridge registration, reload, normal/narrow spacing, and no model turns\n'
