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

### Optional Firstmate startup integration

The startup extension is inactive unless Firstmate offers the supported
`firstmate:startup-presentation:v1` event. It does not launch startup, inspect
fleet records, or alter provider prerequisites. Firstmate retains native display
when the bridge or a working portable presenter is absent.

Firstmate must include the optional v1 startup presentation bridge. Installing
dotfiles does not patch or upgrade Firstmate. On installations without that
bridge, Firstmate's own startup behavior remains in effect.

Only actual digest or delivery banner lines indicate truncation. Explanatory
guidance does not. Native failures and missing completion or ownership evidence
remain warnings. Matching completion records alone never establish a successful
new attempt.

Reload does not run startup. The extension retains a small session-scoped
presentation verdict through Pi custom entries, outside model context. An
extension first loaded after startup has no observed outcome and reports that
limit rather than claiming success. Session replacement does not reuse a verdict
from another session. No raw digest or credentials are stored by the extension.

After changing either extension, restart Pi or run `/reload`. When maintaining
the optional integration, test both extension load orders, native fallback,
startup outcomes, reload, and cleanup. Keep the bridge version and payload in
sync with Firstmate's contract.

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
Startup integration tests also accept `FIRSTMATE_STARTUP_TEST_REPO`, a read-only
Firstmate repository containing local branch `fm/startup-ui-bridge`. They extract
that branch into a temporary fixture and never execute startup in the supplied
repository or active home. No tools are installed and no model calls are made.

For opt-in real TUI coverage, with `pi`, `tmux`, and GNU Stow already installed:

```bash
FIRSTMATE_STARTUP_TEST_REPO=/path/to/firstmate PI_STARTUP_LIVE_TEST=1 \
  bash tests/test_pi_startup_live.sh
```

This test links dotfiles only into a disposable home and uses a private tmux
socket. Set `PI_STARTUP_EVIDENCE_DIR` to retain terminal captures outside it.
