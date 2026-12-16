# Hook-only package: binaries and runtime state stay outside the checkout.
LAVISH_VERSION="0.1.100"
LAVISH_MINIMUM="0.1.77"

lavish_compatible() {
  local output actual wanted i
  output=$(lavish-axi --version 2>/dev/null) || return 1
  [[ "$output" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || return 1
  IFS=. read -r -a actual <<< "$output"
  IFS=. read -r -a wanted <<< "$LAVISH_MINIMUM"
  for i in 0 1 2; do
    (( 10#${actual[$i]} > 10#${wanted[$i]} )) && return 0
    (( 10#${actual[$i]} < 10#${wanted[$i]} )) && return 1
  done
  return 0
}

post_stow() {
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "Skipping Lavish installation during dry run"
    return 0
  fi
  if lavish_compatible; then
    log "lavish-axi meets minimum $LAVISH_MINIMUM (left unchanged)"
    return 0
  fi
  command -v pnpm >/dev/null 2>&1 || {
    err "pnpm is required to install lavish-axi"; return 1;
  }
  log "Installing lavish-axi@$LAVISH_VERSION with pnpm (without lifecycle scripts)"
  pnpm add --global --ignore-scripts "lavish-axi@$LAVISH_VERSION" || return 1
  lavish_compatible || {
    err "Resolved lavish-axi is missing or below $LAVISH_MINIMUM; check your PATH for a shadowing command"; return 1;
  }
  # Pi/Firstmate use the CLI directly. Other clients' SessionStart hooks are
  # opt-in and must not rewrite agent configuration during this installation.
}
