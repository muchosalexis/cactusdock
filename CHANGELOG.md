# Changelog

## 1.0.0 — 2027-01-01

First stable release of CactusDock for self-hosted Minecraft Java servers.

- Manage multiple Minecraft Java servers with Docker, including NeoForge support and per-version Java selection.
- Read console logs, send commands and follow public chat from the browser.
- Install mods and modpacks, export client packs and manage worlds.
- Keep five regular backups and seven days of midnight snapshots, with optional Google Drive storage.
- Explore public or private BlueMap worlds in 2D and 3D.
- Use a single admin account with revocable sessions, login throttling and origin checks.
- Install via Bash or Compose, with optional Traefik routing.

### Installation notes

Use a fresh installation. Existing custom deployments require a separate migration of their container names, volumes and configuration. Back up the entire installation before changing versions. AMD64 and ARM64 refer to the panel image. Game and renderer support depends on upstream images and installed mods.
