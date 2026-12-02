post_stow() {
  # Install pi coding agent
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "⏭️  Skipping Pi installation, update, and settings merge during dry run"
    return 0
  fi

  if ! command -v pnpm >/dev/null 2>&1; then
    err "⚠️  pnpm is required to install or update Pi"
    return 1
  fi

  log "⏳ Installing or updating Pi to the latest version..."
  pnpm add --global @earendil-works/pi-coding-agent@latest
}
