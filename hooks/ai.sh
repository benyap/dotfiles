# Private skill source. Edit this default or override PRIVATE_SKILLS_DIR when installing.
PRIVATE_SKILLS_DIR="${PRIVATE_SKILLS_DIR:-${TARGET_DIR:-$HOME}/Library/Mobile Documents/com~apple~CloudDocs/Documents/Skills}"

pre_stow() {
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "⏭️  Skipping shared skill installation during dry run"
    return 0
  fi

  if ! command -v ruby >/dev/null 2>&1; then
    err "⚠️  Ruby is required to install shared skills"
    return 1
  fi

  # Install before Stow so new directories are linked even when .agents is unfolded.
  ruby -rjson -rfileutils -rtmpdir -ropen3 -rfind -rpathname - "$PKG_PATH/.agents/skills.json" "$DOTFILES_DIR" "$PRIVATE_SKILLS_DIR" <<'RUBY'
begin
  manifest_path, root, private_dir = ARGV
  manifest = JSON.parse(File.read(manifest_path))
  unless manifest.is_a?(Hash) && manifest.keys == ["skills"] && manifest["skills"].is_a?(Array)
    raise "Skill manifest must contain only a skills array"
  end
  skills_dir = File.join(File.dirname(manifest_path), "skills")
  git = lambda do |cwd, *args|
    output, error, status = Open3.capture3("git", "-c", "core.hooksPath=/dev/null", *args, chdir: cwd)
    raise "git #{args.first} failed: #{error.strip}" unless status.success?
    output.strip
  end
  names = []
  manifest["skills"].each do |entry|
    unless entry.is_a?(Hash) && entry.keys.sort == %w[name path revision source] && entry.values.all? { |value| value.is_a?(String) }
      raise "Each skill needs string name, source, revision and path fields"
    end
    name, source, revision, path = entry.values_at("name", "source", "revision", "path")
    raise "Invalid or duplicate skill name: #{name}" unless name.match?(/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/) && !names.include?(name)
    names << name
    raise "#{name}: source must be an HTTPS repository URL" unless source.match?(%r{\Ahttps://[^\s/?#]+/[^\s?#]+\z})
    raise "#{name}: revision must be a full commit SHA" unless revision.match?(/\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z/)
    raise "#{name}: unsafe source path" if path.empty? || path.include?("\\") || path.split("/", -1).any? { |part| ["", ".", ".."].include?(part) }
    destination = File.join(skills_dir, name)
    relative = destination.delete_prefix(root + "/")
    raise "#{name}: destination is a symlink" if File.symlink?(destination)
    raise "#{name}: destination contains tracked files" unless git.call(root, "ls-files", "--", relative).empty?
    git.call(root, "check-ignore", "-q", "--no-index", "--", relative + "/SKILL.md")
    if File.exist?(destination) && !(File.directory?(destination) && File.file?(File.join(destination, "SKILL.md")))
      raise "#{name}: existing destination is incomplete; review it manually"
    end
  end

  # Validate all private destinations before downloading or linking anything.
  private_links = []
  if File.directory?(private_dir)
    Dir.children(private_dir).sort.each do |name|
      source = File.join(private_dir, name)
      next unless File.directory?(source) && File.file?(File.join(source, "SKILL.md"))
      raise "Invalid private skill name: #{name}" unless name.match?(/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/)
      raise "#{name}: private skill conflicts with the download manifest" if names.include?(name)
      destination = File.join(skills_dir, name)
      relative = destination.delete_prefix(root + "/")
      git.call(root, "check-ignore", "-q", "--no-index", "--", relative + (File.symlink?(destination) ? "" : "/"))
      if File.symlink?(destination)
        target = File.expand_path(File.readlink(destination), skills_dir)
        raise "#{name}: private destination points elsewhere" unless target == File.expand_path(source)
      elsif File.exist?(destination)
        raise "#{name}: private destination already exists; refusing to overwrite it"
      end
      private_links << [source, destination]
    end
  else
    warn "[info] ⚠️  Private skills directory unavailable; skipping: #{private_dir}"
  end

  manifest["skills"].each do |entry|
    name, source, revision, path = entry.values_at("name", "source", "revision", "path")
    destination = File.join(skills_dir, name)
    if File.directory?(destination)
      puts "[info] 🆗 #{name}: already installed (left unchanged)"
      next
    end
    FileUtils.mkdir_p(skills_dir)
    Dir.mktmpdir(".skill-install-", skills_dir) do |temporary|
      checkout = File.join(temporary, "checkout")
      Dir.mkdir(checkout)
      git.call(checkout, "init", "-q")
      git.call(checkout, "fetch", "--depth=1", "--", source, revision)
      git.call(checkout, "checkout", "--detach", "FETCH_HEAD")
      raise "#{name}: revision mismatch" unless git.call(checkout, "rev-parse", "HEAD") == revision
      candidate = checkout
      path.split("/").each do |part|
        candidate = File.join(candidate, part)
        raise "#{name}: source path contains a symlink" if File.symlink?(candidate)
      end
      raise "#{name}: source must contain SKILL.md" unless File.directory?(candidate) && File.file?(File.join(candidate, "SKILL.md"))
      Find.find(candidate) do |item|
        raise "#{name}: source contains a symlink or special file" if File.symlink?(item) || !(File.file?(item) || File.directory?(item))
      end
      raise "#{name}: destination appeared during installation" if File.exist?(destination) || File.symlink?(destination)
      File.rename(candidate, destination)
      puts "[info] ✅ #{name}: installed #{revision[0, 12]}"
    end
  end

  private_links.each do |source, destination|
    next if File.symlink?(destination)
    FileUtils.mkdir_p(skills_dir)
    target = Pathname.new(File.expand_path(source)).relative_path_from(Pathname.new(File.expand_path(skills_dir)))
    File.symlink(target.to_s, destination)
    puts "[info] 🔗 #{File.basename(destination)}: linked private skill"
  end
rescue StandardError => error
  warn "[warn] ❌ Shared skill installation failed: #{error.message}"
  exit 1
end
RUBY
}

post_stow() {
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "⏭️  Skipping Pi dependencies and settings merge during dry run"
    return 0
  fi

  if ! command -v pnpm >/dev/null 2>&1; then
    err "⚠️  pnpm is required to install or update Pi"
    return 1
  fi
  if ! command -v ruby >/dev/null 2>&1; then
    err "⚠️  Ruby is required to merge Pi settings"
    return 1
  fi

  # Package/skill lists and the selected display preferences are shared-owned.
  # Models, authentication and unrelated settings remain machine-local.
  local settings="${PI_CODING_AGENT_DIR:-$TARGET_DIR/.pi/agent}/settings.json"
  local merge_result
  if ! merge_result=$(
    ruby -rjson -rfileutils -rtempfile - "$PKG_PATH/.pi/agent/settings.packages.json" "$PKG_PATH/.agents/skills.json" "$settings" "$PRIVATE_SKILLS_DIR" "$PKG_PATH/.pi/agent/settings.ui.json" "$TARGET_DIR" <<'RUBY'
begin
  packages_path, skills_path, settings_path, private_dir, ui_path, target_dir = ARGV
  ui = JSON.parse(File.read(ui_path))
  boolean = ->(value) { value == true || value == false }
  validators = {
    "theme" => ->(value) { value.is_a?(String) && !value.empty? },
    "editorPaddingX" => ->(value) { value.is_a?(Integer) && (0..3).include?(value) },
    "outputPad" => ->(value) { [0, 1].include?(value) },
    "hideThinkingBlock" => boolean,
    "quietStartup" => ->(value) { [true, false, "header"].include?(value) },
    "collapseChangelog" => boolean
  }
  unless ui.is_a?(Hash) && ui.keys.sort == validators.keys.sort && validators.all? { |key, check| check.call(ui[key]) }
    raise "Shared Pi UI settings contain unsupported keys or values"
  end
  shared = JSON.parse(File.read(packages_path))
  raise "Shared Pi settings must contain a packages array" unless shared.is_a?(Hash) && shared["packages"].is_a?(Array)
  skills = JSON.parse(File.read(skills_path)).fetch("skills").map { |entry| "~/.agents/skills/#{entry.fetch('name')}" }
  if File.directory?(private_dir)
    Dir.children(private_dir).sort.each do |name|
      source = File.join(private_dir, name)
      next unless File.directory?(source) && File.file?(File.join(source, "SKILL.md"))
      raise "Invalid private skill name: #{name}" unless name.match?(/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/)
      skills << "~/.agents/skills/#{name}"
    end
  end
  skills = skills.uniq
  raise "Refusing to replace a Pi settings symlink" if File.symlink?(settings_path)
  existing = File.exist?(settings_path) ? JSON.parse(File.read(settings_path)) : {}
  raise "Local Pi settings must be a JSON object" unless existing.is_a?(Hash)
  updated = existing.merge(ui).merge("packages" => shared["packages"], "skills" => skills)
  # Stow links extensions under the default agent directory. Register that path
  # explicitly when Pi uses a different directory, preserving local extensions.
  default_agent_dir = File.join(target_dir, ".pi/agent")
  if File.expand_path(File.dirname(settings_path)) != File.expand_path(default_agent_dir)
    extensions = existing.fetch("extensions", [])
    raise "Local Pi extensions must be an array" unless extensions.is_a?(Array)
    portable = %w[friendly-ui firstmate-startup].map { |name| File.join(default_agent_dir, "extensions", name) }
    updated["extensions"] = (extensions + portable).uniq
  end
  if existing == updated
    puts "unchanged"
  else
    directory = File.dirname(settings_path)
    FileUtils.mkdir_p(directory)
    Tempfile.create([".settings-", ".json"], directory) do |file|
      file.chmod(File.exist?(settings_path) ? File.stat(settings_path).mode & 0777 : 0600)
      file.write(JSON.pretty_generate(updated) + "\n")
      file.flush
      file.fsync
      File.rename(file.path, settings_path)
    end
    puts "merged"
  end
rescue StandardError => error
  puts error.message
  exit 1
end
RUBY
  ); then
    err "⚠️  Failed to merge Pi settings: $merge_result"
    return 1
  fi

  if [[ "$merge_result" == "merged" ]]; then
    log "✅ Merged Pi packages, skills and UI preferences into $settings"
  else
    log "🆗 Pi package, skill and UI settings are already up to date"
  fi

  if command -v pi >/dev/null 2>&1; then
    log "🆗 Pi is already installed"
  else
    log "⏳ Installing Pi..."
    pnpm add --global @earendil-works/pi-coding-agent@latest
  fi
  # pi-memory search requires the qmd executable on PATH, not QMD's agent skill.
  if command -v qmd >/dev/null 2>&1; then
    log "🆗 QMD is already installed"
  else
    log "⏳ Installing QMD for pi-memory search..."
    pnpm add --global @tobilu/qmd
  fi
}
