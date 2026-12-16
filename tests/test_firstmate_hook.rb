# Offline Firstmate integration tests. No global tools or services are installed.
require "minitest/autorun"
require "tmpdir"
require "fileutils"
require "open3"
require "digest"

class FirstmateHookTest < Minitest::Test
  ROOT = File.expand_path("..", __dir__)
  HOOK = File.join(ROOT, "hooks/firstmate.sh")
  PACKAGE = File.join(ROOT, "packages/firstmate")
  SOURCE = "https://github.com/kunchenguid/firstmate.git"
  TOOLS = %w[gh treehouse pi gh-axi chrome-devtools-axi tasks-axi quota-axi no-mistakes].freeze

  def setup
    @temporary = Dir.mktmpdir("firstmate-test-")
    @home = File.join(@temporary, "home")
    @bin = File.join(@temporary, "bin")
    @upstream = File.join(@temporary, "upstream")
    @directory = File.join(@home, "firstmate")
    @calls = File.join(@temporary, "calls")
    FileUtils.mkdir_p([@home, @bin, File.join(@upstream, "bin")])
    File.write(File.join(@upstream, "AGENTS.md"), "Fixture instructions\n")
    File.write(File.join(@upstream, "bin/fm-bootstrap.sh"), "#!/bin/sh\nexit 0\n")
    File.write(File.join(@upstream, ".gitignore"), "/config/\n/data/\n/state/\n")
    git(@upstream, "init", "-q")
    git(@upstream, "add", ".")
    git(@upstream, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture")
    @revision = git(@upstream, "rev-parse", "HEAD")
    @git_config = File.join(@temporary, "gitconfig")
    File.write(@git_config, "[url \"#{@upstream}\"]\n\tinsteadOf = #{SOURCE}\n")
    TOOLS.each { |tool| executable(tool, "printf '%s\\n' '#{tool} 9.9.9'") }
    @installer = File.join(@temporary, "installer.sh")
    File.write(@installer, <<~'SH')
      #!/bin/sh
      set -e
      BIN_PATH="$NO_MISTAKES_INSTALL_DIR/no-mistakes"
      mkdir -p "$NO_MISTAKES_INSTALL_DIR" "$NO_MISTAKES_LINK_DIR"
      cat > "$BIN_PATH" <<'TOOL'
      #!/bin/sh
      if [ "$1" = --version ]; then
        printf '9.9.9\n'
      else
        printf '%s\n' "$*" >> "$CALLS"
      fi
      TOOL
      chmod +x "$BIN_PATH"
      ln -s "$BIN_PATH" "$NO_MISTAKES_LINK_DIR/no-mistakes"
      "$BIN_PATH" daemon restart >/dev/null
    SH
    @installer_checksum = Digest::SHA256.file(@installer).hexdigest
  end

  def teardown
    FileUtils.remove_entry(@temporary)
  end

  def git(directory, *args)
    output, error, status = Open3.capture3("git", *args, chdir: directory)
    raise error unless status.success?
    output.strip
  end

  def executable(tool, body)
    path = File.join(@bin, tool)
    File.write(path, "#!/bin/sh\n#{body}\n")
    File.chmod(0755, path)
  end

  def environment(extra = {})
    {"HOME" => @home, "TARGET_DIR" => @home, "PKG_PATH" => PACKAGE, "DOTFILES_DIR" => ROOT,
     "PATH" => "#{@bin}:#{@home}/.local/bin:/usr/bin:/bin", "DRY_RUN" => "0",
     "REVISION" => @revision, "HOOK" => HOOK, "CALLS" => @calls, "TEST_BIN" => @bin,
     "INSTALLER_FIXTURE" => @installer, "INSTALLER_CHECKSUM" => @installer_checksum,
     "CORRUPT_INSTALLER" => "0", "FIRSTMATE_DIR" => nil, "XDG_DATA_HOME" => nil, "GIT_CONFIG_GLOBAL" => @git_config,
     "GIT_CONFIG_NOSYSTEM" => "1"}.merge(extra)
  end

  def hook(extra = {}, phases = "pre_stow; post_stow")
    script = <<~'BASH'
      set -euo pipefail
      log() { printf '%s\n' "$1"; }
      warn() { printf '%s\n' "$1" >&2; }
      err() { printf '%s\n' "$1" >&2; }
      pnpm() {
        printf 'pnpm %s\n' "$*" >> "$CALLS"
        printf '#!/bin/sh\nprintf "%%s\\n" "9.9.9"\n' > "$TEST_BIN/${@: -1}"
        chmod +x "$TEST_BIN/${@: -1}"
      }
      curl() {
        printf 'curl %s\n' "$*" >> "$CALLS"
        local output="${@: -1}"
        cp "$INSTALLER_FIXTURE" "$output"
        if [[ "$CORRUPT_INSTALLER" == "1" ]]; then
          printf '\n# unexpected modification\n' >> "$output"
        fi
      }
      source "$HOOK"
      FIRSTMATE_REVISION="$REVISION"
      NO_MISTAKES_INSTALLER_SHA256="$INSTALLER_CHECKSUM"
    BASH
    Open3.capture3(environment(extra), "bash", "-c", script + "\n" + phases)
  end

  def assert_hook(extra = {}, phases = "pre_stow; post_stow")
    output, error, status = hook(extra, phases)
    assert status.success?, output + error
    output
  end

  def test_dry_run_has_no_side_effects
    assert_hook({"DRY_RUN" => "1"})
    refute File.exist?(File.join(@home, ".local"))
    refute File.exist?(@calls)
  end

  def test_installs_pinned_checkout_and_safe_defaults
    assert_hook
    assert_equal @revision, git(@directory, "rev-parse", "HEAD")
    assert_equal "main", git(@directory, "branch", "--show-current")
    assert_equal "rex\n", File.read(File.join(@directory, "config/backend"))
    assert_equal "pi\n", File.read(File.join(@directory, "config/crew-harness"))
    assert_includes File.read(File.join(@directory, "data/captain.md")), "without explicit approval"
    assert_empty git(@directory, "status", "--porcelain")
    assert_empty Dir.glob(File.join(@home, ".firstmate-install.*"))
    refute File.exist?(File.join(@home, ".local/share/firstmate"))
    refute File.exist?(@calls)
  end

  def test_rerun_preserves_checkout_and_private_settings
    assert_hook
    File.write(File.join(@directory, "AGENTS.md"), "Local change\n")
    File.write(File.join(@directory, "config/crew-harness"), "other\n")
    File.write(File.join(@directory, "data/captain.md"), "Private preferences\n")
    assert_hook
    assert_equal "Local change\n", File.read(File.join(@directory, "AGENTS.md"))
    assert_equal "other\n", File.read(File.join(@directory, "config/crew-harness"))
    assert_equal "Private preferences\n", File.read(File.join(@directory, "data/captain.md"))
  end

  def test_installs_missing_axi_tools_but_not_exceptions
    %w[gh-axi chrome-devtools-axi tasks-axi quota-axi gh treehouse].each { |tool| File.delete(File.join(@bin, tool)) }
    assert_hook
    calls = File.read(@calls)
    %w[gh-axi chrome-devtools-axi tasks-axi quota-axi].each do |tool|
      assert_includes calls, "pnpm add --global --ignore-scripts #{tool}\n"
    end
    refute_match(/pnpm .* (?:gh|treehouse)\n/, calls)
  end

  def test_installs_no_mistakes_without_starting_daemon_and_allows_on_demand_start
    File.delete(File.join(@bin, "no-mistakes"))
    assert_hook
    binary = File.join(@home, ".no-mistakes/bin/no-mistakes")
    assert File.executable?(binary)
    assert File.symlink?(File.join(@home, ".local/bin/no-mistakes"))
    assert_includes File.read(@calls), "/355181372f24b5d9ecefeafe4349693fc485bb2f/docs/install.sh"
    refute_includes File.read(@calls), "daemon restart"
    _, error, status = Open3.capture3(environment, binary, "daemon", "start")
    assert status.success?, error
    assert_includes File.read(@calls), "daemon start"
  end

  def test_reinstall_does_not_manage_an_existing_daemon
    executable("no-mistakes", 'if [ "$1" = --version ]; then printf "9.9.9\\n"; else printf "%s\\n" "$*" >> "$CALLS"; exit 1; fi')
    assert_hook
    assert_hook
    refute File.exist?(@calls)
  end

  def test_refuses_changed_installer_before_execution
    File.delete(File.join(@bin, "no-mistakes"))
    output, error, status = hook({"CORRUPT_INSTALLER" => "1"})
    refute status.success?
    assert_includes output + error, "installer checksum mismatch"
    refute File.exist?(File.join(@home, ".no-mistakes"))
  end

  def test_refuses_installer_without_expected_startup_line
    File.delete(File.join(@bin, "no-mistakes"))
    File.write(@installer, File.read(@installer).sub('"$BIN_PATH" daemon restart >/dev/null', ':'))
    @installer_checksum = Digest::SHA256.file(@installer).hexdigest
    output, error, status = hook
    refute status.success?
    assert_includes output + error, "Cannot safely omit no-mistakes daemon startup"
    refute File.exist?(File.join(@home, ".no-mistakes"))
  end

  def test_refuses_old_dependency_without_upgrading_it
    executable("tasks-axi", "printf '0.2.5\\n'")
    output, error, status = hook
    refute status.success?
    assert_includes output + error, "below Firstmate's minimum 0.2.6"
    refute File.exist?(@directory)
    refute File.exist?(@calls)
  end

  def test_refuses_unrelated_or_symlinked_checkout
    FileUtils.mkdir_p(@directory)
    refute hook.last.success?
    FileUtils.remove_entry(@directory)
    File.symlink(@upstream, @directory)
    refute hook.last.success?
  end

  def test_refuses_runtime_inside_dotfiles
    refute hook({"FIRSTMATE_DIR" => File.join(ROOT, "firstmate-runtime-test")}).last.success?
    refute File.exist?(File.join(ROOT, "firstmate-runtime-test"))
    refute File.exist?(@calls)
  end

  def test_refuses_symlinked_private_data
    assert_hook
    FileUtils.remove_entry(File.join(@directory, "data"))
    File.symlink(@temporary, File.join(@directory, "data"))
    refute hook.last.success?
    refute File.exist?(File.join(@temporary, "captain.md"))
  end

  def test_launcher_passes_arguments_and_scopes_environment
    assert_hook
    executable("pi", 'printf "%s\n" "$PWD" "$FM_HOME" "$FM_ROOT_OVERRIDE" "$FM_BACKEND" "$FM_PI_HARNESS"; printf "<%s>\n" "$@"')
    launcher = File.join(PACKAGE, ".local/bin/firstmate")
    output, error, status = Open3.capture3(environment, "bash", launcher, "--model", "model with spaces", "hello")
    assert status.success?, error
    assert_equal [@directory, @directory, @directory, "rex", "pi", "<--model>", "<model with spaces>", "<hello>"], output.lines.map(&:strip)
    _, error, status = Open3.capture3(environment({"FM_DATA_OVERRIDE" => @temporary}), "bash", launcher)
    refute status.success?
    assert_includes error, "Unset FM_DATA_OVERRIDE"
  end

  def test_default_home_ignores_xdg_data_home
    extra = {"XDG_DATA_HOME" => File.join(@temporary, "xdg-data")}
    assert_hook(extra)
    executable("pi", 'printf "%s\\n" "$PWD"')
    output, error, status = Open3.capture3(environment(extra), "bash", File.join(PACKAGE, ".local/bin/firstmate"))
    assert status.success?, error
    assert_equal @directory, output.strip
    refute File.exist?(extra.fetch("XDG_DATA_HOME"))
  end

  def test_custom_home_is_used_by_hook_and_launcher
    @directory = File.join(@temporary, "custom-firstmate")
    extra = {"FIRSTMATE_DIR" => @directory}
    assert_hook(extra)
    executable("pi", 'printf "%s\\n" "$PWD"')
    output, error, status = Open3.capture3(environment(extra), "bash", File.join(PACKAGE, ".local/bin/firstmate"))
    assert status.success?, error
    assert_equal @directory, output.strip
    refute File.exist?(File.join(@home, "firstmate"))
  end

  def test_launcher_help_does_not_require_installation
    output, error, status = Open3.capture3(environment, "bash", File.join(PACKAGE, ".local/bin/firstmate"), "--help")
    assert status.success?, error
    assert_includes output, "Usage: firstmate"
    assert_includes output, "override ~/firstmate"
    refute File.exist?(@directory)
  end
end
