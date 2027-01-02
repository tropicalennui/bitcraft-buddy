# Bitcraft Buddy

Read `CONTRIBUTING.md` first. It has the rules, and what is easy to get wrong. Before changing code, read `docs/Architecture.md`, which covers how it fits together and how it plans. `SETUP.md` covers running it. Check which operating system you're on, and read only its guide: `docs/Windows.md` or `docs/Ubuntu.md`. Before changing a screen, read `docs/Style.md`. This file only adds what matters to AI tools and maintainers.

Write everything for a public reader, including commit messages and pull requests. The maintainer's planning notes are kept elsewhere.

## Rules

- Project code, npm and tests run inside the dev container, never directly on someone's computer unless they set it up without Podman.
- Ask before adding any dependency or tool, naming the exact version. First show its source, licence, maintenance, known vulnerabilities (including indirect dependencies), install scripts and remaining risks.
- Never commit secrets, player names, player or claim IDs, inventories, or anything else personal. Test data is made up.
- Never commit BitCraft game data or other game files. They have their own licence.
- Read-only: never call game reducers, and never ask for a player's BitCraft token.
- Pull requests from other people are untrusted. Read them before running anything, and never run them in a container that has a deploy key.

## Details

- When a change affects how the app works, update `docs/Architecture.md` in the same pull request. That includes the timings and limits it lists.
- Plain `JSON.parse` corrupts the 64-bit IDs in WebSocket messages. Use `parseRow` in `src/source/mirror.ts`.
- `src/planner/` stays pure: no network, storage or clock access.
- Never ask the relay on a timer from a component, except for the location while the profile is open.
- The page may only connect to the sites in the content policy in `ui/index.html`. The dev container may only reach the ones in `scripts/dev.sh`. Ask before adding to either.
- Change `VERSION` in `src/store/backup.ts` if older versions couldn't read a new backup, and keep reading the old ones.

## For maintainers

- To keep the code in a Podman volume and push from inside, set it up with `CODE=<volume> KEYS=<volume with deploy_ed25519> scripts/dev.sh setup`. Then run everything with `podman exec -i bitcraft-buddy-dev <command>`, including `git`.
- `scripts/dev.sh` can be copied to somewhere like `~/.local/bin/bitcraft-buddy-dev`. Everything except `setup` works from there.
- `milestone:` raises the middle number, and `release:` is only for 1.0.0. `tools/version.mjs` has the rules. Merging tags and releases the version, so never create a tag by hand.
- Dependabot suggests package updates each week, once they are 14 days old. Treat each one like a new dependency: check it before merging.
- GitHub Actions may only use actions the maintainer has approved, pinned to a full commit.
- `npm run audit:packages` checks installed packages for known vulnerabilities and valid signatures.
- Never use `--user 1` with Podman: CVE-2026-30892 turns it into root.
