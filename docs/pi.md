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

Stow links `extensions/friendly-ui/` for automatic discovery in every project.
No extra npm install or Pi source patches are needed. It requires Pi 1.10.0 or newer.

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
node --test tests/test_pi_footer.mjs
./install.sh -n ai
```

UI tests use Node's built-in TypeScript support (Node 22.19+). For an additional
host-backed extension check, set `PI_UI_TEST_HOST` to the installed
`@earendil-works/pi-coding-agent` package directory when running the Node tests.
