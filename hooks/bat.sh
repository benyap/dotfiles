post_stow() {
    if [[ "${DRY_RUN:-0}" == "1" ]]; then
        log "⏭️  Skipping bat cache rebuild during dry run"
        return 0
    fi

    bat cache --build
}
