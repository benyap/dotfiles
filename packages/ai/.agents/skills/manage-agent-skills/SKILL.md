---
name: manage-agent-skills
description: Manage globally shared agent skills through this dotfiles package, including importing, updating, auditing, and organizing third-party or self-authored skills. Do not use for project-local skills unless requested.
---

# Manage Agent Skills

Manage canonical skills from `packages/ai/.agents/skills/`, which GNU Stow exposes at `~/.agents/skills/`. Keep agent-specific adapters separate from the canonical skill source.

This skill is the source of truth for shared skill management and installation.

## Source of Truth

- Commit only selected self-authored skill directories and their complete contents in `packages/ai/.agents/skills/`. Add `!/<name>` to its `.gitignore` allowlist to select a skill for tracking.
- Keep downloaded third-party skill contents in that same directory. The default ignore rule excludes all skills except the authored allowlist.
- Keep private authored skills in `<PRIVATE_SKILLS_DIR>/<name>/SKILL.md`. The `PRIVATE_SKILLS_DIR` setting at the top of `hooks/ai.sh` is the single source of truth for the default location. Read that setting before managing private skills, and respect an environment override when present. Do not duplicate the default path in skill instructions. The AI hook creates ignored links into the canonical directory before Stow. Never add private skills to the manifest or authored allowlist.
- The default private location uses the install target home directory. Override it with an absolute path: `PRIVATE_SKILLS_DIR="/path/to/private-skills" ./install.sh ai`. The hook links immediate directories containing `SKILL.md` with relative symlinks. Names must be lowercase letters and digits separated by single hyphens.
- A missing private directory is skipped with a warning. Name collisions are refused. Existing matching links are preserved, and stale links are never automatically deleted.
- Treat `packages/ai/.agents/skills.json` as the restore manifest for third-party skills. Record each skill's name, HTTPS repository URL, full reviewed commit SHA, and source subpath. Commit the manifest and ignore rules, not the downloaded files.
- Do not add a manifest entry for a self-authored skill.
- Install CLI dependencies separately through package hooks. They are not skills and do not belong in this manifest.

## Installation

Run from the dotfiles root:

```sh
./install.sh -n ai  # preview Stow changes, without downloads or settings writes
./install.sh ai     # restore skills, link the package and Claude adapter, configure Pi
```

The usual AI setup requires pnpm in addition to Ruby and Git.

## Third-Party Skills

- Use `npx skills` in a temporary directory to discover or import candidates. Do not install it directly into an agent-managed skills directory.
- Review every imported `SKILL.md`, script, and resource before approving a revision. Discovery is not approval, and the installer does not perform a security review.
- Add the reviewed revision to the manifest's `skills` array and confirm the skill directory is ignored, not allowlisted. Run `./install.sh -n ai`, then `./install.sh ai` to install missing skills before Stow links them.
- The AI hook uses Ruby's standard library and Git. No Python script or Ruby gems are required. Before Stow, it validates the manifest and destinations, then fetches exact revisions and moves complete source directories into the shared catalog. It refuses unsafe paths, source symlinks, special files, and tracked, unignored, symlinked, or incomplete destinations. It does not execute skill scripts or install their tools.
- Existing skills containing `SKILL.md` are left unchanged without checking their revision. For updates, fetch and review the candidate separately, compare it with the installed skill, update the manifest, then manually back up and remove the old directory before installation. No automatic replacement or deletion occurs.
- Removing a manifest entry removes its explicit Pi path on the next installation, but leaves installed files available to other agents. Review and remove those files manually when needed. Keep the default ignore rule. An empty manifest is `{"skills": []}`.
- Normal AI installation downloads missing manifest skills. Dry runs skip skill validation and downloads. Updates never follow upstream HEAD automatically.
- Pi respects `.gitignore` during automatic discovery. After Stow, the AI hook replaces its explicit `skills` array with `~/.agents/skills/<name>` paths from the full download manifest and available private skills. It also replaces `packages` with the tracked list from `packages/ai/.pi/agent/settings.packages.json`. Local-only explicit skill paths are overwritten; unrelated preferences are preserved. Add portable authored skills to the shared catalog for automatic discovery. Run `/reload` or restart Pi afterward.
- The live Pi settings remain untracked. No ownership sidecar is used; any old `skills.managed.json` is unused and may be removed manually. The settings destination is `$PI_CODING_AGENT_DIR/settings.json` when configured, otherwise `~/.pi/agent/settings.json`. Other agents do not read Pi settings.
- `~/.agents` may be a Stow symlink into this repository, so installing through the home path can still write into dotfiles. Ignore rules must be in place first.

Example manifest entry:

```json
{
  "skills": [
    {
      "name": "example-skill",
      "source": "https://github.com/example/example-skill",
      "revision": "0123456789abcdef0123456789abcdef01234567",
      "path": "skills/example-skill"
    }
  ]
}
```

Replace the example values with the skill's actual repository, reviewed commit, and source subpath.

## Agent-Specific Configuration

Pi and current Codex discover `~/.agents/skills/` directly, but Pi skips ignored directories unless explicitly registered as described above. For agents that need an adapter, point it to the canonical directory rather than duplicate its contents.

### Claude Code

- Claude Code discovers `~/.claude/skills/`, not the shared `.agents/skills/` location directly.
- The tracked adapter `packages/ai/.claude/skills -> ../.agents/skills` links the complete shared catalog. GNU Stow manages installation and removal. The AI hook does not create Claude links.
- Tracked, downloaded, and private skills are all visible. New shared skills appear without rerunning installation.
- Keep all skill content in the shared catalog. Do not maintain a separate Claude-specific skill catalog. Writing through `~/.claude/skills` writes into the shared directory, so follow its Git and manifest policies.
- Before first installation, manually back up any existing real `~/.claude/skills` directory. Remove the old hook-created directory symlink once, without deleting its target, so Stow can take ownership. Do not overwrite unrelated symlinks.
- Previous backups under `.backup/claude-skills-*` remain available.
- Claude settings and hooks remain untouched. Use `./install.sh -n ai` to preview Stow changes.
- Restart Claude Code if newly linked skills do not appear. The Claude Code CLI is not installed by this hook.

### Codex

- Current Codex discovers `~/.agents/skills/` directly. No `.codex/skills` compatibility adapters are required.
- Do not install candidates directly into `~/.codex/skills/`.
- Validate changed canonical skills with `$CODEX_HOME/skills/.system/skill-creator/scripts/quick_validate.py`; when `CODEX_HOME` is unset, use `~/.codex/skills/.system/skill-creator/scripts/quick_validate.py`.

## Verification

- Run `ruby tests/test_ai_hook.rb` when changing skill installation or Pi settings merging. Tests are offline and stub package installation.
- Run `./install.sh -n ai` to verify the Stow changes before installing them.
- Confirm downloaded skill files are ignored with `git check-ignore packages/ai/.agents/skills/<name>/SKILL.md`.
