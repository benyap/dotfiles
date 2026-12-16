#!/usr/bin/env bash
# Opt-in token-free Pi TUI proof. Native code is extracted into a disposable home.
set -euo pipefail
ROOT=$(dirname "$(dirname "$(realpath "${BASH_SOURCE[0]}")")")
if [[ -z "${FIRSTMATE_STARTUP_TEST_REPO:-}" || -z "${PI_STARTUP_LIVE_TEST:-}" ]]; then
  printf 'SKIP: set FIRSTMATE_STARTUP_TEST_REPO and PI_STARTUP_LIVE_TEST=1\n'
  exit 0
fi
for tool in pi tmux git stow node; do
  command -v "$tool" >/dev/null || { printf 'SKIP: %s is unavailable\n' "$tool"; exit 0; }
done
LAB=$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-startup-live.XXXXXX")
# Pi reports a physical cwd. Keep FM_HOME identical on macOS /var symlinks.
LAB=$(realpath "$LAB")
SOCKET="dotfiles-startup-$$"
EVIDENCE=${PI_STARTUP_EVIDENCE_DIR:-$LAB/evidence}
mkdir -p "$EVIDENCE" "$LAB/state" "$LAB/data" "$LAB/config" "$LAB/home/.pi/agent/extensions"
cleanup() {
  tmux -L "$SOCKET" kill-server >/dev/null 2>&1 || true
  rm -rf "$LAB"
}
trap cleanup EXIT INT TERM
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
git -C "$FIRSTMATE_STARTUP_TEST_REPO" archive fm/startup-ui-bridge bin .pi/extensions | tar -xf - -C "$LAB"
git init -q -b main "$LAB"
git -C "$LAB" -c user.name=Test -c user.email=test@example.invalid commit -q --allow-empty -m fixture
: > "$LAB/AGENTS.md"
# Unfold runtime directories before Stow, so session/settings files never land
# inside tracked packages. Only this disposable home receives actual links.
stow -t "$LAB/home" -d "$ROOT/packages" ai
ln -s "$(command -v node)" "$LAB/bin/node"
cp "$LAB/bin/fm-sessionstart-run.sh" "$LAB/bin/fm-sessionstart-run.production.sh"
cat > "$LAB/bin/fm-sessionstart-run.sh" <<'SH'
#!/bin/bash
while [ ! -f "$FM_HOME/state/release" ]; do sleep 0.01; done
printf 'start\n' >> "$FM_HOME/state/starts"
budget=60
[ ! -f "$FM_HOME/state/budget" ] || budget=$(cat "$FM_HOME/state/budget")
PATH="$FM_HOME/bin:/usr/bin:/bin:/usr/sbin:/sbin" FM_SESSION_START_TIMEOUT="$budget" \
  "$FM_HOME/bin/fm-sessionstart-run.production.sh" "$@" | tee "$FM_HOME/state/digest"
SH
chmod +x "$LAB/bin/fm-sessionstart-run.sh"
cat > "$LAB/observe.ts" <<'TS'
import { appendFileSync } from "node:fs";
export default function (pi) {
  pi.on("agent_start", () => appendFileSync(`${process.env.FM_HOME}/state/model-turns`, "started\n"));
  pi.on("input", () => { throw new Error("startup test must not submit a prompt"); });
}
TS
capture() { tmux -L "$SOCKET" capture-pane -p -t startup -S -200 2>/dev/null || true; }
wait_text() {
  local text=$1 i
  for ((i=0; i<600; i++)); do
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
    /Ready for your next heading[.]|Startup needs attention[.]|Firstmate is loading[.]/ { found=1; gap=0; next }
    found && /^[[:space:]]*$/ { gap=1; next }
    found && /[─━]/ { if (gap) ok=1; exit }
    END { exit !ok }
  ' || fail "no blank row above input: $(capture)"
}
command_input() {
  tmux -L "$SOCKET" send-keys -t startup -l "$1"
  tmux -L "$SOCKET" send-keys -t startup Enter
}
# Explicit stowed paths isolate this run from every active/global extension.
tmux -L "$SOCKET" new-session -d -s startup -x 100 -y 38 -c "$LAB" \
  "env -u FM_TASK_ID HOME='$LAB/home' FM_HOME='$LAB' FM_ROOT_OVERRIDE='$LAB' FM_STATE_OVERRIDE='$LAB/state' PI_CODING_AGENT_DIR='$LAB/home/.pi/agent' pi --approve --tui-mode regular --no-session --no-context-files --no-extensions --no-skills --no-tools -e '$LAB/observe.ts' -e '$LAB/home/.pi/agent/extensions/firstmate-startup' -e '$LAB/home/.pi/agent/extensions/friendly-ui' -e '$LAB/.pi/extensions/fm-primary-turnend-guard.ts'"
wait_text 'Firstmate is loading...'
snapshot loading-one
assert_gap
sleep 0.25
snapshot loading-two
cmp -s "$EVIDENCE/loading-one.txt" "$EVIDENCE/loading-two.txt" && fail 'loading artwork did not animate'
: > "$LAB/state/release"
wait_text 'Welcome aboard, captain. Firstmate is ready.'
wait_text 'Ready for your next heading.'
snapshot ready
assert_gap
grep -Fq 'or a STARTUP TRUNCATED banner named the stage' "$LAB/state/digest" || fail 'production guidance was omitted'
[ "$(capture | grep -Fc 'Welcome aboard, captain.')" = 1 ] || fail 'duplicate welcome'
command_input '/reload'
wait_text 'Reloaded keybindings'
wait_text 'Ready for your next heading.'
snapshot reload-ready
[ "$(wc -l < "$LAB/state/starts")" -eq 1 ] || fail 'reload executed startup again'
[ "$(capture | grep -Fc 'Welcome aboard, captain.')" -le 1 ] || fail 'reload repeated welcome'
tmux -L "$SOCKET" resize-window -t startup -x 40 -y 38
wait_text 'F I R S T M A T E'
snapshot narrow
assert_gap
printf '#!/bin/bash\nsleep 10\n' > "$LAB/bin/fm-bootstrap.sh"
printf '3\n' > "$LAB/state/budget"
command_input '/new'
wait_text 'Startup needs attention.'
snapshot deadline
assert_gap
grep -q '^●  STARTUP TRUNCATED - SESSION START HIT ITS 3s RUNTIME BOUND' "$LAB/state/digest" || fail 'genuine deadline missing'
cmp -s "$LAB/state/.lock" "$LAB/state/.session-start-complete" || fail 'deadline did not retain older completion evidence'
command_input '/reload'
# The label may still be in scrollback. Wait for reload to settle before capture.
sleep 1
wait_text 'Startup needs attention.'
snapshot reload-warning
[ "$(wc -l < "$LAB/state/starts")" -eq 2 ] || fail 'warning reload ran startup'
[ ! -e "$LAB/state/model-turns" ] || fail 'test started a model turn'
printf 'PASS: stowed portable startup handles a real digest/deadline, preserves verdicts across actual reload, animates while loading, and separates input at normal/narrow widths\n'
