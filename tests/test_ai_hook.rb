# Offline integration tests for the AI hook. No global packages are installed.
require "minitest/autorun"
require "json"
require "tmpdir"
require "fileutils"
require "open3"

class AiHookTest < Minitest::Test
  HOOK = File.expand_path("../hooks/ai.sh", __dir__)
  UI_SETTINGS = File.expand_path("../packages/ai/.pi/agent/settings.ui.json", __dir__)

  def setup
    @temporary = Dir.mktmpdir("ai-hook-test-")
    @root = File.join(@temporary, "dotfiles")
    @package = File.join(@root, "packages/ai")
    @skills = File.join(@package, ".agents/skills")
    @upstream = File.join(@temporary, "upstream")
    @home = File.join(@temporary, "home")
    @private = File.join(@home, "Library/Mobile Documents/com~apple~CloudDocs/Documents/91 - Skills")
    FileUtils.mkdir_p([@skills, File.join(@package, ".pi/agent"), File.join(@upstream, "skills/example/scripts")])
    FileUtils.mkdir_p(File.join(@package, ".claude"))
    adapter = File.expand_path("../packages/ai/.claude/skills", __dir__)
    File.symlink(File.readlink(adapter), File.join(@package, ".claude/skills"))
    git(@root, "init", "-q")
    git(@upstream, "init", "-q")
    File.write(File.join(@skills, ".gitignore"), "/example/\n")
    File.write(File.join(@upstream, "skills/example/SKILL.md"), "---\nname: example\ndescription: Test skill\n---\n")
    helper = File.join(@upstream, "skills/example/scripts/helper.sh")
    File.write(helper, "#!/bin/sh\necho test\n")
    File.chmod(0755, helper)
    commit
    @entry = {"name" => "example", "source" => "https://example.com/owner/skills",
              "revision" => git(@upstream, "rev-parse", "HEAD"), "path" => "skills/example"}
    manifest
    File.write(File.join(@package, ".pi/agent/settings.packages.json"), JSON.generate({"packages" => ["npm:test"]}))
    FileUtils.cp(UI_SETTINGS, File.join(@package, ".pi/agent/settings.ui.json"))
    FileUtils.cp_r(File.expand_path("../packages/ai/.pi/agent/extensions", __dir__), File.join(@package, ".pi/agent"))
    @destination = File.join(@skills, "example")
    @settings = File.join(@home, ".pi/agent/settings.json")
    # Redirect only the test HTTPS repository to the local repository via Git config.
    @git_config = File.join(@temporary, "gitconfig")
    File.write(@git_config, "[url \"#{@upstream}\"]\n\tinsteadOf = #{@entry['source']}\n")
  end

  def teardown
    FileUtils.remove_entry(@temporary)
  end

  def git(directory, *args)
    output, error, status = Open3.capture3("git", *args, chdir: directory)
    raise error unless status.success?
    output.strip
  end

  def commit
    git(@upstream, "add", ".")
    git(@upstream, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "test")
  end

  def manifest(entries = [@entry])
    File.write(File.join(@package, ".agents/skills.json"), JSON.generate({"skills" => entries}))
  end

  def hook(phase = "pre_stow", dry_run: false, pi_installed: false, qmd_installed: false, agent_dir: nil)
    script = <<~BASH
      set -euo pipefail
      # install.sh defines this as a shell variable, not an exported environment value.
      export -n TARGET_DIR
      log() { printf '%s\n' "$1"; }
      err() { printf '%s\n' "$1" >&2; }
      pnpm() { printf '%s\n' "$*" >> "$PNPM_CALLS"; }
      command() {
        if [[ "$*" == "-v pi" ]]; then
          [[ "$PI_INSTALLED" == "1" ]]
        elif [[ "$*" == "-v qmd" ]]; then
          [[ "$QMD_INSTALLED" == "1" ]]
        else
          builtin command "$@"
        fi
      }
      source "$HOOK"
      #{phase}
    BASH
    Open3.capture3({"HOOK" => HOOK, "PKG_PATH" => @package, "DOTFILES_DIR" => @root,
                   "TARGET_DIR" => @home, "PI_CODING_AGENT_DIR" => agent_dir, "PRIVATE_SKILLS_DIR" => @private,
                   "PNPM_CALLS" => File.join(@temporary, "pnpm-calls"),
                   "PI_INSTALLED" => pi_installed ? "1" : "0", "QMD_INSTALLED" => qmd_installed ? "1" : "0",
                   "DRY_RUN" => dry_run ? "1" : "0", "GIT_CONFIG_GLOBAL" => @git_config,
                   "GIT_CONFIG_NOSYSTEM" => "1"}, "bash", "-c", script)
  end

  def assert_hook(phase = "pre_stow", **options)
    output, error, status = hook(phase, **options)
    assert status.success?, output + error
  end

  def test_installs_complete_pinned_skill_and_preserves_executable
    File.write(File.join(@upstream, "skills/example/SKILL.md"), "Unreviewed update")
    commit
    assert_hook
    refute_equal "Unreviewed update", File.read(File.join(@destination, "SKILL.md"))
    assert File.executable?(File.join(@destination, "scripts/helper.sh"))
    assert_empty Dir.glob(File.join(@skills, ".skill-install-*"))
    assert_empty git(@root, "ls-files", "--", "packages/ai/.agents/skills/example")
  end

  def test_existing_skill_is_left_unchanged_even_when_revision_changes
    assert_hook
    File.write(File.join(@destination, "local.md"), "Keep this")
    @entry["revision"] = "a" * 40 # Unavailable commit must not be fetched.
    manifest
    assert_hook
    assert_equal "Keep this", File.read(File.join(@destination, "local.md"))
  end

  def test_dry_run_has_no_downloads_or_settings_writes
    File.write(File.join(@package, ".agents/skills.json"), "not json")
    assert_hook("pre_stow", dry_run: true)
    assert_hook("post_stow", dry_run: true)
    refute File.exist?(@destination)
    refute File.exist?(@settings)
  end

  def test_invalid_manifest_is_refused
    [[], {}, {"skills" => {}}, {"skills" => [nil]}, {"skills" => [@entry, @entry]}].each do |value|
      File.write(File.join(@package, ".agents/skills.json"), JSON.generate(value))
      refute hook.last.success?, value.inspect
      refute File.exist?(@destination)
    end
  end

  def test_unsafe_fields_are_refused
    {"name" => "../outside", "path" => "../outside", "source" => "http://example.com/repo", "revision" => "main"}.each do |key, value|
      manifest([@entry.merge(key => value)])
      refute hook.last.success?, key
      refute File.exist?(@destination)
    end
  end

  def test_unignored_or_tracked_destination_is_refused
    File.write(File.join(@skills, ".gitignore"), "")
    refute hook.last.success?
    File.write(File.join(@skills, ".gitignore"), "/example/\n")
    FileUtils.mkdir_p(@destination)
    File.write(File.join(@destination, "SKILL.md"), "Personal skill")
    git(@root, "add", "-f", ".")
    refute hook.last.success?
    assert_equal "Personal skill", File.read(File.join(@destination, "SKILL.md"))
  end

  def test_incomplete_and_symlinked_destinations_are_refused
    FileUtils.mkdir_p(@destination)
    refute hook.last.success?
    Dir.rmdir(@destination)
    File.symlink(File.join(@upstream, "skills/example"), @destination)
    refute hook.last.success?
    assert File.symlink?(@destination)
  end

  def test_source_symlinks_are_refused
    File.symlink("SKILL.md", File.join(@upstream, "skills/example/link"))
    commit
    @entry["revision"] = git(@upstream, "rev-parse", "HEAD")
    manifest
    refute hook.last.success?
    refute File.exist?(@destination)
    assert_empty Dir.glob(File.join(@skills, ".skill-install-*"))
  end

  def test_missing_skill_file_is_refused
    File.unlink(File.join(@upstream, "skills/example/SKILL.md"))
    commit
    @entry["revision"] = git(@upstream, "rev-parse", "HEAD")
    manifest
    refute hook.last.success?
    refute File.exist?(@destination)
  end

  def test_settings_lists_are_replaced_and_other_preferences_preserved
    FileUtils.mkdir_p(File.dirname(@settings))
    File.write(@settings, JSON.generate({"defaultModel" => "test", "skills" => ["~/manual"], "packages" => []}))
    assert_hook("post_stow")
    expected = JSON.parse(File.read(UI_SETTINGS)).merge("defaultModel" => "test", "skills" => ["~/.agents/skills/example"], "packages" => ["npm:test"])
    assert_equal expected, JSON.parse(File.read(@settings))
    before = File.stat(@settings).mtime
    assert_hook("post_stow")
    assert_equal before, File.stat(@settings).mtime
    manifest([])
    assert_hook("post_stow")
    assert_empty JSON.parse(File.read(@settings))["skills"]
  end

  def test_shared_ui_overrides_display_only_and_preserves_local_resources
    FileUtils.mkdir_p(File.dirname(@settings))
    local = {"theme" => "dark", "editorPaddingX" => 0, "hideThinkingBlock" => true,
             "defaultProvider" => "local", "defaultModel" => "custom", "enabledModels" => ["local/custom"],
             "extensions" => ["~/custom.ts"], "terminal" => {"showImages" => false},
             "compaction" => {"enabled" => false}, "lastChangelogVersion" => "1.0"}
    File.write(@settings, JSON.generate(local))
    assert_hook("post_stow")
    result = JSON.parse(File.read(@settings))
    JSON.parse(File.read(UI_SETTINGS)).each { |key, value| assert_equal value, result[key] }
    (local.keys - JSON.parse(File.read(UI_SETTINGS)).keys).each { |key| assert_equal local[key], result[key] }
  end

  def test_invalid_ui_settings_do_not_replace_local_settings
    FileUtils.mkdir_p(File.dirname(@settings))
    File.write(@settings, "{}")
    [{"defaultModel" => "not-portable"}, [], {"theme" => "system", "editorPaddingX" => "two"}].each do |ui|
      File.write(File.join(@package, ".pi/agent/settings.ui.json"), JSON.generate(ui))
      refute hook("post_stow").last.success?
      assert_equal "{}", File.read(@settings)
    end
  end

  def test_custom_agent_directory_keeps_extensions_and_registers_stowed_ui
    directory = File.join(@home, "custom-agent")
    FileUtils.mkdir_p(directory)
    path = File.join(directory, "settings.json")
    File.write(path, JSON.generate({"extensions" => ["~/custom.ts"]}))
    assert_hook("post_stow", agent_dir: directory)
    assert_hook("post_stow", agent_dir: directory)
    assert_equal ["~/custom.ts", File.join(@home, ".pi/agent/extensions/friendly-ui"),
                  File.join(@home, ".pi/agent/extensions/firstmate-startup")], JSON.parse(File.read(path))["extensions"]
    refute File.exist?(@settings)
  end

  def test_stow_links_portable_ui_for_folded_and_unfolded_agent_directories
    skip "GNU Stow is unavailable" unless system("stow --version > /dev/null 2>&1")
    ["folded-ui", "unfolded-ui"].each do |name|
      target = File.join(@temporary, name)
      FileUtils.mkdir_p(name == "unfolded-ui" ? File.join(target, ".pi/agent/extensions") : target)
      output, error, status = Open3.capture3("stow", "-t", target, "-d", File.join(@root, "packages"), "ai")
      assert status.success?, output + error
      entry = File.join(target, ".pi/agent/extensions/friendly-ui/index.ts")
      assert_equal File.realpath(File.join(@package, ".pi/agent/extensions/friendly-ui/index.ts")), File.realpath(entry)
      assert File.file?(File.join(target, ".pi/agent/extensions/friendly-ui/footer.ts"))
      startup = ".pi/agent/extensions/firstmate-startup"
      assert_equal File.realpath(File.join(@package, startup, "index.ts")), File.realpath(File.join(target, startup, "index.ts"))
      assert File.file?(File.join(target, startup, "widget.ts"))
      refute File.exist?(File.join(target, startup, "outcome.ts"))
    end
  end

  def test_only_missing_cli_dependencies_are_installed
    [false, true].product([false, true]).each do |pi_installed, qmd_installed|
      calls_path = File.join(@temporary, "pnpm-calls")
      FileUtils.rm_f(calls_path)
      assert_hook("post_stow", pi_installed: pi_installed, qmd_installed: qmd_installed)
      expected = []
      expected << "add --global @earendil-works/pi-coding-agent@latest" unless pi_installed
      expected << "add --global @tobilu/qmd" unless qmd_installed
      actual = File.exist?(calls_path) ? File.readlines(calls_path, chomp: true) : []
      assert_equal expected, actual
    end
  end

  def test_qmd_is_installed_as_a_cli_dependency_without_a_shared_skill
    assert_hook("post_stow")
    assert_includes File.readlines(File.join(@temporary, "pnpm-calls"), chomp: true), "add --global @tobilu/qmd"
    refute File.exist?(File.join(@skills, "qmd"))
    refute File.symlink?(File.join(@skills, "qmd"))
    refute_includes JSON.parse(File.read(@settings))["skills"], "~/.agents/skills/qmd"
  end

  def private_skill(name = "personal")
    source = File.join(@private, name)
    FileUtils.mkdir_p(source)
    File.write(File.join(source, "SKILL.md"), "Private instructions")
    source
  end

  def test_private_skills_are_linked_ignored_and_registered_with_pi
    File.write(File.join(@skills, ".gitignore"), "/*\n!/.gitignore\n!/authored/\n")
    source = private_skill
    FileUtils.mkdir_p(File.join(@private, "not-a-skill"))
    assert_hook
    link = File.join(@skills, "personal")
    assert File.symlink?(link)
    assert_equal source, File.expand_path(File.readlink(link), @skills)
    assert_equal "Private instructions", File.read(File.join(link, "SKILL.md"))
    assert_equal "packages/ai/.agents/skills/personal", git(@root, "check-ignore", "--", "packages/ai/.agents/skills/personal")
    before = File.lstat(link).mtime
    assert_hook
    assert_equal before, File.lstat(link).mtime
    assert_hook("post_stow")
    assert_equal ["~/.agents/skills/example", "~/.agents/skills/personal"], JSON.parse(File.read(@settings))["skills"]
    refute File.exist?(File.join(@skills, "not-a-skill"))
  end

  def test_private_skill_collisions_are_refused_before_downloads
    File.write(File.join(@skills, ".gitignore"), "/*\n!/.gitignore\n!/authored/\n")
    private_skill("example")
    refute hook.last.success?
    refute File.exist?(@destination)
    FileUtils.remove_entry(File.join(@private, "example"))
    private_skill("authored")
    refute hook.last.success? # A selected tracked name cannot be made private.
    refute File.exist?(@destination)
    FileUtils.remove_entry(File.join(@private, "authored"))
    private_skill
    link = File.join(@skills, "personal")
    FileUtils.mkdir_p(link)
    File.write(File.join(link, "SKILL.md"), "Keep this")
    refute hook.last.success?
    assert_equal "Keep this", File.read(File.join(link, "SKILL.md"))
    FileUtils.remove_entry(link)
    File.symlink("/missing/elsewhere", link)
    refute hook.last.success?
    assert_equal "/missing/elsewhere", File.readlink(link)
    refute File.exist?(@destination)
  end

  def test_stow_exposes_private_skills_with_folded_and_unfolded_directories
    skip "GNU Stow is unavailable" unless system("stow --version > /dev/null 2>&1")
    File.write(File.join(@skills, ".gitignore"), "/*\n!/.gitignore\n")
    source = private_skill
    assert_hook
    ["folded-home", "unfolded-home"].each do |name|
      target = File.join(@temporary, name)
      FileUtils.mkdir_p(name == "unfolded-home" ? File.join(target, ".agents/skills") : target)
      output, error, status = Open3.capture3("stow", "-t", target, "-d", File.join(@root, "packages"), "ai")
      assert status.success?, output + error
      visible = File.join(target, ".agents/skills/personal/SKILL.md")
      assert_equal File.realpath(File.join(source, "SKILL.md")), File.realpath(visible)
      assert_equal "Private instructions", File.read(visible)
    end
  end

  def stow_ai(*flags)
    skip "GNU Stow is unavailable" unless system("stow --version > /dev/null 2>&1")
    FileUtils.mkdir_p(@home)
    Open3.capture3("stow", *flags, "-t", @home, "-d", File.join(@root, "packages"), "ai")
  end

  def assert_stow_ai(*flags)
    output, error, status = stow_ai(*flags)
    assert status.success?, output + error
  end

  def test_stow_links_all_shared_skill_types_for_claude
    File.write(File.join(@skills, ".gitignore"), "/*\n!/.gitignore\n!/authored\n")
    private_skill
    FileUtils.mkdir_p(File.join(@skills, "authored"))
    File.write(File.join(@skills, "authored/SKILL.md"), "Authored instructions")
    assert_hook
    FileUtils.mkdir_p(File.join(@home, ".claude"))
    File.write(File.join(@home, ".claude/settings.json"), "Keep settings")
    assert_stow_ai
    catalog = File.join(@home, ".claude/skills")
    assert File.symlink?(catalog)
    assert_equal File.realpath(@skills), File.realpath(catalog)
    %w[authored example personal].each do |name|
      assert_equal File.realpath(File.join(@skills, name)), File.realpath(File.join(catalog, name))
    end
    before = File.lstat(catalog).mtime
    assert_stow_ai
    assert_equal before, File.lstat(catalog).mtime
    FileUtils.mkdir_p(File.join(@skills, "new-skill"))
    File.write(File.join(@skills, "new-skill/SKILL.md"), "Automatically visible")
    assert_equal "Automatically visible", File.read(File.join(catalog, "new-skill/SKILL.md"))
    assert_stow_ai("-D")
    refute File.symlink?(catalog)
    assert_equal "Keep settings", File.read(File.join(@home, ".claude/settings.json"))
    assert File.file?(File.join(@skills, "new-skill/SKILL.md"))
  end

  def test_claude_stow_dry_run_does_not_write
    assert_stow_ai("-n")
    assert_hook("post_stow", dry_run: true)
    refute File.exist?(File.join(@home, ".claude"))
  end

  def test_claude_stow_mirrors_complete_directory_when_folded
    FileUtils.mkdir_p(File.join(@skills, "incomplete"))
    assert_stow_ai
    assert File.directory?(File.join(@home, ".claude/skills/incomplete"))
    assert_equal File.realpath(@skills), File.realpath(File.join(@home, ".claude/skills"))
  end

  def test_legacy_claude_link_requires_one_time_removal
    FileUtils.mkdir_p(File.join(@home, ".claude"))
    File.symlink("../.agents/skills", File.join(@home, ".claude/skills"))
    # A direct home-to-home link is not owned by Stow, even with the same target.
    refute stow_ai("-n").last.success?
    File.unlink(File.join(@home, ".claude/skills"))
    assert_stow_ai
    assert_equal File.realpath(@skills), File.realpath(File.join(@home, ".claude/skills"))
  end

  def test_missing_icloud_directory_is_not_created
    assert_hook
    refute File.exist?(@private)
  end

  def test_dry_run_does_not_link_private_skills
    private_skill
    assert_hook("pre_stow", dry_run: true)
    refute File.symlink?(File.join(@skills, "personal"))
  end

  def test_private_directory_override
    source = private_skill
    alternative = File.join(@temporary, "private-override")
    FileUtils.mv(@private, alternative)
    File.write(File.join(@skills, ".gitignore"), "/*\n!/.gitignore\n")
    script = 'set -euo pipefail; log() { :; }; err() { :; }; source "$HOOK"; pre_stow'
    output, error, status = Open3.capture3({"HOOK" => HOOK, "PKG_PATH" => @package,
      "DOTFILES_DIR" => @root, "TARGET_DIR" => @home, "PRIVATE_SKILLS_DIR" => alternative,
      "GIT_CONFIG_GLOBAL" => @git_config, "GIT_CONFIG_NOSYSTEM" => "1"}, "bash", "-c", script)
    assert status.success?, output + error
    assert_equal File.join(alternative, File.basename(source)), File.expand_path(File.readlink(File.join(@skills, "personal")), @skills)
  end

  def test_invalid_settings_and_settings_symlinks_are_refused
    FileUtils.mkdir_p(File.dirname(@settings))
    File.write(@settings, "not json")
    refute hook("post_stow").last.success?
    assert_equal "not json", File.read(@settings)
    File.unlink(@settings)
    target = File.join(@temporary, "settings.json")
    File.write(target, "{}")
    File.symlink(target, @settings)
    refute hook("post_stow").last.success?
    assert_equal "{}", File.read(target)
  end
end
