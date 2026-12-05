post_stow() {
    [[ $(uname -s) == Darwin ]] || return 0

    if [[ "${DRY_RUN:-0}" == 1 ]]; then
        log "Skipping Hidden Bar preferences during dry run"
        return 0
    fi

    if pgrep -x 'Hidden Bar' >/dev/null; then
        warn "Hidden Bar is running. Quit it before installing for best results, and reopen it to load the applied settings."
    fi

    local config_dir="$PKG_PATH/.config/hiddenbar"
    local key type path value i
    local -a keys=() types=() values=()
    source "$config_dir/schema.sh"

    # Validate every file before writing to the live preference domain.
    while read -r key type; do
        path="$config_dir/preferences/$key"
        [[ -f $path ]] || continue
        value=$(< "$path")
        if ! hiddenbar_valid_value "$type" "$value"; then
            err "Invalid Hidden Bar $type value for $key"
            return 1
        fi
        keys+=("$key") types+=("$type") values+=("$value")
    done <<< "$HIDDENBAR_SETTINGS"

    for ((i = 0; i < ${#keys[@]}; i++)); do
        defaults write "$HIDDENBAR_DOMAIN" "${keys[i]}" "-${types[i]}" "${values[i]}" || return 1
    done
    log "Applied ${#keys[@]} Hidden Bar preferences"
}
