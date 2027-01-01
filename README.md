<div align="center">
  <img src="panel/web/public/favicon.svg" width="56" alt="">
  <h1>muchosblock</h1>
  <p>Self-hosted Minecraft Java server management with a live console, world backups and public 3D maps.</p>

  [![CI](https://github.com/muchosalexis/muchosblock/actions/workflows/ci.yml/badge.svg)](https://github.com/muchosalexis/muchosblock/actions/workflows/ci.yml)
  [![License](https://img.shields.io/badge/license-AGPL--3.0-82c95c)](LICENSE)
  [![Version](https://img.shields.io/badge/version-1.0.0-blue)](CHANGELOG.md)
  [![Docker](https://img.shields.io/badge/Docker-AMD64%20%7C%20ARM64-2496ed)](docs/installation.md)
</div>

![muchosblock sign-in page in a moonlit desert](docs/assets/home.jpg)

## Start here

Use a Linux host with Docker Engine, the local Docker socket, Compose v2 with `--wait`, Bash and OpenSSL. Allow enough memory and disk for your worlds and modpacks. The admin controls the Docker daemon. Keep the panel on loopback or behind a trusted HTTPS proxy. [Security guide](SECURITY.md)

```bash
git clone https://github.com/muchosalexis/muchosblock.git
cd muchosblock
./install.sh
```

Read the Minecraft EULA, choose an admin password and accept or change the defaults. Open **http://localhost:8080**, choose **Connexion**, then **New server**. Select a version and memory limit, create the server and click **Start**. The first launch downloads game files. Players connect to the host and game port shown on the server card. The game port is published separately from the panel.

[Manual setup and updates](docs/installation.md) · [Environment and reverse proxies](docs/configuration.md) · [Troubleshooting](docs/troubleshooting.md)

## Run your worlds

![Two servers on the dashboard](docs/assets/dashboard.jpg)

- Manage Vanilla, Paper, Purpur, Fabric, Forge and NeoForge. The NeoForge selector lists Minecraft releases with matching builds, including the legacy 1.20.1 installer. Runtime availability depends on the selected game, loader and CPU architecture.
- Monitor players, memory and CPU. Follow logs, send console commands and chat with players from the browser.
- Upload mods, search Modrinth, import modpacks and export a client pack. CurseForge integrations use an optional API key.
- Upload or regenerate worlds, schedule rolling backups and restore locally or from [Google Drive](docs/google-drive.md).
- Publish selected dimensions through [BlueMap](docs/bluemap.md). Players can explore from mobile or desktop while the game server is offline.

| Console | Chat |
| --- | --- |
| ![Console](docs/assets/console.jpg) | ![Server chat](docs/assets/chat.jpg) |

| Mods | Dynamic Maps |
| --- | --- |
| ![Mod manager](docs/assets/mods.jpg) | ![BlueMap in perspective](docs/assets/map.jpg) |

The public pages are in French, with English admin controls. One administrator account manages every server on the installation.

## Back up and restore

Enable automatic backups under **World**. While the server is online, the scheduler keeps five ordinary backups and up to one midnight backup per day over the last seven calendar days in the configured time zone. Manual backups count toward the five ordinary slots. The panel flushes live saves and attempts recovery if automatic saving is interrupted.

Stop the server before restoring. Download a safety copy first. A restore replaces the selected world and disables its map. For full disaster recovery, also back up `servers/`, the Compose state volume and the private `.env` separately. [Recovery instructions](docs/installation.md#recovery)

## Development

Use Node.js 22, npm, zip and unzip. Run these checks from the repository root.

```bash
cd panel
npm ci
npm test
npm run typecheck
npm run build
```

[Contributing](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [Change log](CHANGELOG.md) · [Credits and third-party notices](THIRD_PARTY_NOTICES.md)

The panel code is licensed under [AGPL-3.0-only](LICENSE). If you run a modified version over a network, offer its corresponding source to users as required by section 13. Minecraft is a trademark of Mojang Studios. This independent project is unaffiliated with Mojang or Microsoft.
