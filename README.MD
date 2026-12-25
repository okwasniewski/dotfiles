# Dotfiles

macOS setup using `nix-darwin` (packages, apps, system defaults) + `stow` (live
config symlinks).

## Setup

**Laptop:**
```sh
curl -fsSL https://raw.githubusercontent.com/okwasniewski/dotfiles/main/scripts/bootstrap.sh | bash -s laptop
```

**Devbox runner** (add an entry to `devboxes` in `.nix/flake.nix` first;
MacBook clamshell mode is auto-detected):
```sh
~/dotfiles/scripts/bootstrap.sh devbox <name>   # bigmac, devmac, devbook
```

**Update an existing Mac:**
```sh
stow -d ~/dotfiles -t ~ .
find ~ -maxdepth 1 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete
find ~/.agents ~/.config ~/.claude ~/.codex ~/.pi/agent ~/.ssh -maxdepth 3 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete 2>/dev/null || true
~/dotfiles/scripts/sync-skills.sh
nix-rebuild
exec zsh
```

Runners pull `~/dotfiles` and `~/skills`, restow, and prune dangling links automatically every 15 minutes.

## Everyday commands

| Command | Does |
| --- | --- |
| `nix-rebuild` | Apply `.nix/` changes for `$DARWIN_HOST` (defaults to `laptop`) |
| `node scripts/sync-agent-config.ts` | Sync Codex and Pi MCP config, shared instruction and skill links, and the `brain` prompt hooks (Node.js 24) |
| `scripts/sync-skills.sh` | Clone or pull `~/skills` (`okwasniewski/skills`) and symlink portable skills into `~/.agents/skills` |
| `scripts/setup-brain.sh` | Clone `~/brain`, install/index `qmd`, start brain LaunchAgents, and register Claude MCP |
| `scripts/test-hooks.sh` | Run git + Claude hook tests |
| `lg` / `y` | `lazygit` / `yazi` (cd on exit) |
| `ssh bigmac` / `ssh devmac` / `ssh devbook` | Connect to runners (multiplexed; use `ssh -S none -L ...` for port forwards) |

## Where things live / how to add stuff

| To add or change... | Edit | Then run |
| --- | --- | --- |
| Shared CLI tool | `.nix/modules/packages.nix` | `nix-rebuild` |
| Mobile / backend toolchain | `.nix/modules/dev.nix` | `nix-rebuild` |
| Laptop app, font, Dock, hotkey | `.nix/modules/desktop.nix` | `nix-rebuild` |
| New devbox runner | `.nix/flake.nix` (`devboxes`) + `.config/rex/init.lua` | `bootstrap.sh devbox <name>` |
| Runner power / services | `.nix/modules/headless.nix` | `nix-rebuild` |
| macOS defaults / Nix GC / Spotlight | `.nix/modules/defaults.nix` or `base.nix` | `nix-rebuild` |
| Global agent rules | `.agents/AGENTS.md` | (live via symlink) |
| Personal / machine skill | `.agents/skills/<name>/SKILL.md` (add `disable-model-invocation: true` + `agents/openai.yaml` for manual-only) | (live) |
| Portable engineering skill | [`okwasniewski/skills`](https://github.com/okwasniewski/skills) (`skills/<name>/SKILL.md`) | `scripts/sync-skills.sh` |
| MCP server | `.agents/mcp.json` | `node scripts/sync-agent-config.ts` (and `claude mcp add --scope user --transport http <name> <url>` on existing Macs) |
| Hooks | `.config/git/hooks/` or `.claude/hooks/package-manager.mjs` | `scripts/test-hooks.sh` |
| Machine-local secrets / overrides | `~/.zsh_secrets`, `~/.zshrc.local`, `~/.ssh/local_config`, `~/.config/git/local` | `exec zsh` |

Keep `PATH`, env vars, and secrets in `.zprofile` (launchd and `zsh -lc` never
read `.zshrc`). Keep interactive aliases in `.zshrc` (auto-skipped in agent
shells).

## Verify before pushing

```sh
node scripts/sync-agent-config.ts --check
scripts/test-hooks.sh
nix eval --json '.nix#darwinConfigurations' --apply 'builtins.mapAttrs (_: host: host.system.drvPath)'
```
