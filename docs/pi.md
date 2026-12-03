# Pi package settings

Pi's package list is tracked in `packages/ai/.pi/agent/settings.packages.json`.
Run `./install.sh ai` from the repository root to apply it. The AI hook replaces
only the `packages` key in `~/.pi/agent/settings.json`, preserving local model
defaults, preferences, and changelog state. The live `settings.json` remains
ignored by Git.

Pi does not read `settings.packages.json` directly. After using `pi install`,
`pi remove`, or changing package versions locally, update the tracked list to
keep those changes. The next dotfiles install reapplies the tracked list.
Restart Pi or run `/reload` after applying changes to load the packages.
