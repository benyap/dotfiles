post_stow() {
    local tpm_dir="$HOME/.config/tmux/plugins/tpm"

    if [[ "${DRY_RUN:-0}" == "1" ]]; then
      log "⏭️  Skipping tmux plugin setup during dry run"
      return 0
    fi

    if [[ ! -d "$tpm_dir" ]]; then
      log "⏳ Cloning: tmux-plugins/tpm..."
      git clone "https://github.com/tmux-plugins/tpm" "$tpm_dir"
      log "✅ Cloned: tmux-plugins/tpm"
    else
      log "🆗 Directory $HOME/.config/tmux/plugins/tpm already exists"
    fi

    if ! command -v tmux >/dev/null 2>&1; then
      warn "⚠️  tmux is not installed; skipping plugin installation"
      return 0
    fi

    log "⏳ Installing tmux plugins..."
    tmux source-file "$HOME/.config/tmux/tmux.conf"
    "$tpm_dir/bin/install_plugins"
    log "✅ Installed tmux plugins"
}
