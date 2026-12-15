# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Adding or changing a skill

Skills follow the [Agent Skills](https://agentskills.io/specification) format:

```
skills/<name>/
├── SKILL.md        # required: YAML frontmatter (name, description) + instructions
├── scripts/        # optional: code the agent runs
├── references/     # optional: longer docs the agent reads when needed
└── assets/         # optional: templates, examples
```

Rules, checked in CI by `node scripts/validate-skills.mjs .`:

- `name` is lowercase letters, digits and single hyphens, at most 64 characters, and matches the folder name.
- `description` says what the skill does **and when to use it**, at most 1024 characters.
- `SKILL.md` stays under 24,000 bytes (Antigravity's limit). Move long material to `references/`.

Also:

- Scripts must work for anyone: no absolute paths to a personal machine, no bundled credentials, and a clear error when a dependency is missing.
- Don't bundle media, fonts or other assets you don't have the right to share under MIT.
- Include a smoke test or example that a reviewer can run, and say in the PR what you ran and what you saw.
- Keep the README skills table up to date.

## Before you open a pull request

```bash
node scripts/validate-skills.mjs .
sh skills/site-film/scripts/smoke-test.sh   # if you touched site-film
```

By contributing you agree that your contribution is licensed under the MIT License.
