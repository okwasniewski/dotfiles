---
name: homelab
description: Inventory and SSH access for Oskar's tailnet devices (bigmac, devmac, devbook, hetzner-t3os runners, zima selfhost box, nas). Use when asked to jump on a box, update, check, or manage anything on the homelab / tailnet / bigmac / devmac / devbook / hetzner-t3os / nas / zima.
---

# Homelab

All devices live in the tailnet with MagicDNS. SSH works directly by hostname,
auth via 1Password SSH agent (`IdentityAgent` set in `~/.ssh/config`). No
passwords needed, just `ssh <host> '<cmd>'`.

## Devices

- `bigmac` - BigMac, main dev box (Mac mini, user `bigmac`, nix host `devbox-bigmac`).
- `devmac` - DevMac, second dev box (Mac mini, user `okwasniewski`, nix host `devbox-devmac`). T3 Code Nightly on T3 Connect.
- `devbook` - DevBook, third dev box (repurposed MacBook, user `okwasniewski`, nix host `devbox-devbook`, auto clamshell mode). T3 Code on T3 Connect.
- `hetzner-t3os` - Hetzner dedicated Linux runner (Ubuntu 26.04 + t3os, user `t3os`, `/data` on second NVMe). T3 Code Nightly on T3 Connect.
- `zima` - selfhosting box (ZimaBoard, Ubuntu). Everything runs in Docker.
- `nas` - backups, photos, self-hosted cloud (Ubuntu, RAID1 storage on
  `/mnt/storage`). Services run in Docker.

Other tailnet devices (`macbook`, phones, TV) have no SSH - list with
`tailscale status`.

## Conventions

- Service details and compose configs live in the private `homelab` repo,
  cloned to `~/homelab` on zima and nas (`~/homelab/<host>/<service>/compose.yml`).
  Edit there, commit, push. Discover what runs where via `docker ps` on the box.
- Docker works without sudo on both Linux boxes. Update a service:
  `ssh zima 'cd ~/homelab/zima/<service> && docker compose pull && docker compose up -d'`
- For SSH port forwards (`ssh -L ...`), pass `-S none` so the tunnel dies when
  the client exits instead of staying bound on the multiplexed master.
- `sudo` may require a password: in T3 Code use `request_secret` (`delivery: "file"`)
  if `sudo -n` fails; in a terminal ask Oskar to run interactively
  (`ssh -t zima 'sudo apt upgrade'`).
- Reboots only when Oskar confirms.
