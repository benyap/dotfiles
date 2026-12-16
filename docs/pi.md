# Pi configuration

Run `./install.sh ai` from the repository root to apply the shared configuration.
Preview changes with `./install.sh -n ai`. Restart Pi or run `/reload` afterward.

## Shared and machine-local settings

Two files under `packages/ai/.pi/agent/` are merged into the live `settings.json`:

- `settings.packages.json`: replaces the package list.
- `settings.ui.json`: applies shared display configuration.

The hook also derives the `skills` list from `packages/ai/.agents/skills.json`
and available private iCloud skills. Local-only explicit skill paths are overwritten.
See [Shared agent skills](../packages/ai/.agents/skills/manage-agent-skills/SKILL.md)
for missing-skill installation behavior.

Model defaults, providers, enabled models, authentication, terminal capabilities,
compaction preferences, unrelated extension paths, and changelog state remain
machine-local. The live `settings.json` stays ignored by Git and is updated
atomically. Reinstalling an unchanged configuration does not rewrite it.

Pi does not read either shared settings file directly. After `pi install`,
`pi remove`, or changing package versions locally, update the tracked package list.
The next dotfiles install reapplies shared settings. Display changes made through
`/settings` last until the next dotfiles install, unless a project overrides them.

## Extensions

Stow links `extensions/friendly-ui/` and `extensions/firstmate-startup/` for
automatic discovery. No extra npm dependencies are needed. They require
Pi 1.10.0 or newer.

### Independent Firstmate presentation

The presentation module uses supported Pi lifecycle and widget APIs. It is
active only in TUI mode when the launcher's absolute `FM_HOME` matches the
working directory and `FM_TASK_ID` is absent. Ordinary Pi sessions, workers,
and noninteractive modes are unchanged. No Firstmate patch or bridge is needed.

The module does not execute startup, inspect state files, persist outcomes,
classify warnings, or report readiness. It adds a separate decoration widget.
Firstmate's native widget and notifications remain in place, so both widgets
can be visible. Native warning defects cannot be fixed through this module.
Pi exposes no useful native completion boundary for this independent module,
so it starts no loading animation.

Reload recreates decoration without executing startup. Work start and runtime
shutdown remove it. Component disposal invalidates rendered content. After
changing either extension, restart Pi or run `/reload`. Test scope, replacement,
reload, disposal, and native notification preservation when maintaining it.

Use `/exit` to quit Pi cleanly. Shutdown hooks run before exit. If the agent is
busy, Pi waits until it is idle, including queued messages.

## Alternate agent directories

The hook respects `PI_CODING_AGENT_DIR`. Stow still links resources under
`$TARGET_DIR/.pi/agent`. When an alternate agent directory is used, the hook adds
that machine's stowed UI extension path to its local `extensions` list without
removing other entries. This generated absolute path is not tracked or copied to
another machine. Run the installer with the same environment used to launch Pi.

## Tests

```bash
ruby tests/test_ai_hook.rb
node --test tests/test_pi_footer.mjs tests/test_pi_startup.mjs
./install.sh -n ai
```

UI tests use Node's built-in TypeScript support (Node 22.19+). For an additional
host-backed extension check, set `PI_UI_TEST_HOST` to the installed
`@earendil-works/pi-coding-agent` package directory when running the Node tests.
Native coexistence tests also accept `FIRSTMATE_STARTUP_NATIVE_FIXTURE`, an
isolated fixture directory containing an unchanged native guard at
`.pi/extensions/fm-primary-turnend-guard.ts`, its `lib/` dependencies, and `bin/`.
Tests copy the fixture into temporary homes and substitute only the fixture
runner. They compare native notifications and hidden prerequisites with and
without dotfiles. No operating Firstmate checkout or live home is used.
The fixture digest is synthetic, not a full native startup end-to-end test.

For opt-in real TUI coverage, with `pi`, `tmux`, and GNU Stow already installed:

```bash
FIRSTMATE_STARTUP_NATIVE_FIXTURE=/path/to/isolated-fixture PI_STARTUP_LIVE_TEST=1 \
  bash tests/test_pi_startup_live.sh
```

This test links dotfiles only into a disposable home and uses a private tmux
socket. Set `PI_STARTUP_EVIDENCE_DIR` to retain terminal captures outside it.
