# Pi package settings

Pi's package list is tracked in `packages/ai/.pi/agent/settings.packages.json`.
Run `./install.sh ai` from the repository root to apply it. The AI hook replaces
the `packages` key and derives the `skills` key from the shared
`packages/ai/.agents/skills.json` manifest and available private iCloud skills, preserving local model defaults,
preferences, and changelog state. Local-only explicit skill paths are overwritten.
The live `settings.json` remains ignored by Git. The hook respects
`PI_CODING_AGENT_DIR` when configured. See [Shared agent skills](../packages/ai/.agents/skills/manage-agent-skills/SKILL.md)
for missing-skill installation behavior.

Pi does not read `settings.packages.json` directly. After using `pi install`,
`pi remove`, or changing package versions locally, update the tracked list to
keep those changes. The next dotfiles install reapplies the tracked list.
Restart Pi or run `/reload` after applying changes to load the packages.
