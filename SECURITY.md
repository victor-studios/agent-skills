# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub:
**Security > Report a vulnerability** on this repository
(https://github.com/victor-studios/agent-skills/security/advisories/new).

Don't open a public issue for a vulnerability. Include the skill name, what an attacker could do, and steps to reproduce.
We aim to reply within 7 days.

## What the skills do

- Skills in this repo run on your machine with your permissions, through your coding agent. Read a skill's `SKILL.md` and scripts before you use it.
- `site-film` opens the URLs in your shot list in a headless Chromium with a fresh, empty profile. It doesn't read your browser cookies or saved passwords, and it sends nothing anywhere except the normal requests to the sites you record.
- No skill here downloads or runs code from anywhere except the package registries you install from (npm, Playwright's browser download).

## Supported versions

Only the latest commit on `main` is supported.
