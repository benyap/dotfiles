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

  if ! command -v ruby >/dev/null 2>&1; then
    err "⚠️  Ruby is required to merge Pi package settings"
    return 1
  fi

  # Pi only reads settings.json. Keep packages tracked separately and replace
  # only that key in the machine-local settings, preserving preferences/state.
  local settings="$TARGET_DIR/.pi/agent/settings.json"
  local merge_result

  # Ruby returns a status or error detail. Bash owns all user-facing logging.
  if ! merge_result=$(
    ruby -rjson -rfileutils - "$PKG_PATH/.pi/agent/settings.packages.json" "$settings" <<'RUBY'
begin
  shared_path, settings_path = ARGV
  shared = JSON.parse(File.read(shared_path))
  unless shared.is_a?(Hash) && shared["packages"].is_a?(Array)
    raise "Shared Pi settings must contain a packages array"
  end

  existing = File.exist?(settings_path) ? JSON.parse(File.read(settings_path)) : {}
  raise "Local Pi settings must be a JSON object" unless existing.is_a?(Hash)

  if existing["packages"] == shared["packages"]
    puts "unchanged"
  else
    existing["packages"] = shared["packages"]
    output = JSON.pretty_generate(existing) + "\n"
    FileUtils.mkdir_p(File.dirname(settings_path))
    File.open(settings_path, File::WRONLY | File::CREAT | File::TRUNC, 0600) do |file|
      file.write(output)
    end
    puts "merged"
  end
rescue StandardError => error
  puts error.message
  exit 1
end
RUBY
  ); then
    err "⚠️  Failed to merge Pi package settings: $merge_result"
    return 1
  fi

  if [[ "$merge_result" == "merged" ]]; then
    log "✅ Merged Pi packages into $settings"
  else
    log "🆗 Pi package settings are already up to date"
  fi

  log "⏳ Installing or updating Pi to the latest version..."
  pnpm add --global @earendil-works/pi-coding-agent@latest

  log "⏳ Installing or updating Pi dependencies..."
  pnpm add --global @tobilu/qmd
}
