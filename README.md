![CactusDock — Your worlds. Your control.](docs/assets/banner.jpg)

# CactusDock

A self-hosted **Minecraft Java server panel for Docker**. Manage worlds, install modpacks, automate Google Drive backups and share interactive 3D maps with friends.

[![CI](https://github.com/muchosalexis/cactusdock/actions/workflows/ci.yml/badge.svg)](https://github.com/muchosalexis/cactusdock/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-AGPL--3.0-82c95c)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/muchosalexis/cactusdock)](https://github.com/muchosalexis/cactusdock/releases/latest)
[![Panel builds](https://img.shields.io/badge/Docker-AMD64%20%7C%20ARM64-2496ed)](docs/installation.md)

[Website](https://muchosalexis.github.io/cactusdock/) · [**Get started**](#quick-start) · [Guides](#guides) · [Gallery](#gallery) · [Watch the demo](docs/assets/tour.mp4) · [Français](README.fr.md)

![Dune running alongside an offline Vanilla world](docs/assets/dashboard.jpg)

## What you can do

- **Run multiple worlds** on one Docker host. Watch CPU, memory and player counts. Send commands or switch to player chat.
- **Manage mods** with Modrinth search, optional CurseForge integration and client mod exports.
- **Recover a world** from local backups or a connected Google Drive. Keep five ordinary backups including manual copies, plus up to one midnight snapshot per day for seven days while online.
- **Share a map** with BlueMap. Let visitors explore selected worlds in 2D and 3D. Live player positions have a separate switch.

## Quick start

Use a dedicated Linux host with Git, Bash, OpenSSL, Docker Engine, its local socket and Compose v2 with `--wait`. **One trusted administrator controls the Docker daemon.** Keep the panel on loopback or use a trusted HTTPS proxy. [Security guide](SECURITY.md)

```bash
git clone https://github.com/muchosalexis/cactusdock.git
cd cactusdock
./install.sh
```

Read the Minecraft EULA and choose a unique admin password. Open http://localhost:8080 on the host. Choose **Connexion → New server**, select your version and memory limit, then click **Start**. After the first download, join using the game port on the server card. Keep the administration port private.

## Compatibility

| Server type | Use it for |
| --- | --- |
| Vanilla | Original Minecraft Java gameplay |
| Paper | Plugin servers |
| Purpur | Paper-based servers with additional settings |
| Fabric | Fabric mods |
| Forge | Forge modpacks |
| NeoForge | Matching published builds, including limited legacy support for 1.20.1 |

The panel builds for AMD64 and ARM64. Game images, loaders and mods have their own requirements. ARM64 gameplay remains unverified.

## Gallery

| Live console | Player chat |
| --- | --- |
| ![Server console](docs/assets/console.jpg) | ![Player chat](docs/assets/chat.jpg) |
| Mod manager | Public map |
| ![Installed mods](docs/assets/mods.jpg) | ![BlueMap terrain](docs/assets/map.jpg) |

<details>
<summary>Sign-in and mobile map controls</summary>

![Sign-in screen](docs/assets/home.jpg)
<img src="docs/assets/mobile.jpg" width="300" alt="BlueMap controls on a phone">

</details>

## Guides

[Install and update](docs/installation.md) · [HTTPS and settings](docs/configuration.md) · [Troubleshooting](docs/troubleshooting.md)

[NeoForge](docs/neoforge.md) · [Modpacks](docs/modpacks.md) · [Google Drive backups](docs/google-drive.md) · [BlueMap](docs/bluemap.md)

[Compare Pterodactyl](docs/pterodactyl.md) · [Compare Crafty Controller](docs/crafty.md)

## FAQ

**Can my friends log in?** One administrator manages every server. Friends can explore published maps without a panel account. The public pages are in French, with English admin controls.

**Do I need Google?** Local backups work without credentials. Connect Drive separately for each server if you want remote copies.

**What does a restore replace?** Stop the server and download a safety copy first. A world ZIP replaces the selected world and disables its map. Keep a separate copy of the complete installation for [disaster recovery](docs/installation.md#recovery).

## Contribute

Use Node.js 22, npm, zip and unzip. From the repository root run `cd panel && npm ci && npm test && npm run typecheck && npm run build`. The [contributing guide](CONTRIBUTING.md) also covers the documentation site.

[Roadmap](ROADMAP.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Credits and third-party notices](THIRD_PARTY_NOTICES.md) · [SVG logo](panel/web/public/favicon.svg) · [PNG logo](panel/web/public/cactusdock-1024.png)

Licensed under [AGPL-3.0-only](LICENSE). If you run a modified version over a network, offer its corresponding source to users as required by section 13. Minecraft is a trademark of Mojang Studios. This independent project is unaffiliated with Mojang or Microsoft.
