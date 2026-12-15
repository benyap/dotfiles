# Global guidance for agents

## Project conventions

- Follow repository-local `AGENTS.md` files and existing project conventions.

## Skills

- Whenever the user mentions anything related to their wishlist or purchases, read and follow the [inventory-manager skill](skills/inventory-manager/SKILL.md) before responding or taking action. The installed skill is at `~/.agents/skills/inventory-manager/SKILL.md`.

## Documentation

- Documentation should explain setup, operation, constraints, and maintenance.
- Do not document personal preferences, cosmetic choices, or current configuration values unless explicitly requested. Keep those details in configuration and tests.

## Writing style

- Do not use em dashes (`—`) in prose. Use commas, parentheses, colons, or separate sentences instead.
- Never use first-person language such as “I,” “me,” “my,” “I’ll,” or “I’ve.” Avoid anthropomorphic phrasing. Communicate through direct statements about the task, actions, findings, and results.
- Keep sentences short and concise. Prefer plain, familiar words over complex language. Make responses easy to understand.
