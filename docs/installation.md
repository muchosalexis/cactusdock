# Installation and maintenance

## Quick start on Linux

Install Git, Bash, OpenSSL, Docker Engine and Compose v2 with support for `--wait`. Check the local Docker socket and keep this host dedicated to trusted workloads.

```bash
git clone https://github.com/muchosalexis/cactusdock.git
cd cactusdock
./install.sh
docker compose ps
```

Read the Minecraft EULA before accepting. Choose a unique password with at least 15 characters and six distinct characters. Open http://localhost:8080 on the host. Select **Connexion**, then **New server**. Choose Vanilla, an available version, a free port and a memory limit that leaves room for the host. Click **Start**. After the first download, wait for the startup message in **Console** and join with a matching Java client using the host and game port. Enable the whitelist for private games.

<img src="assets/dashboard.jpg" width="820" alt="Two worlds in the CactusDock dashboard">

Next steps include [modpacks](modpacks.md), [NeoForge](neoforge.md), [maps](bluemap.md) and [backups](google-drive.md). For explicit environment settings, use the manual alternative below instead of the installer.

Use a local Linux Docker Engine with access to `/var/run/docker.sock`. Choose a dedicated host or VM. The panel manages sibling containers and resolves their host paths through Docker. Use one installation per daemon because game and renderer names are derived from server IDs.

## Manual setup

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 24
openssl rand -hex 32
openssl rand -base64 32
```

Put the three generated values into `PANEL_PASSWORD`, `PANEL_SECRET` and `GOOGLE_TOKEN_ENCRYPTION_KEY`, respectively. Keep the last value for recovery. Use single quotes around values containing dollar signs. Read the [Minecraft EULA](https://aka.ms/MinecraftEULA) and set `MINECRAFT_EULA=true` if you accept. Start the stack.

```bash
docker compose config -q
docker compose up -d --build --wait
docker compose ps
```

Visit http://localhost:8080. For a remote machine, forward the port with `ssh -L 8080:127.0.0.1:8080 user@host` or configure [HTTPS](configuration.md). Game containers publish their own TCP ports on the host. Restrict those ports with host firewall policies and use a Minecraft whitelist for private games.

The installer reuses an existing regular .env file. Its interactive fields support single-line values without apostrophes or backslashes. For manual values, use Compose dotenv quoting.

## Updates

Back up first. Review the change log, then run `git pull --ff-only` and `docker compose up -d --build --wait`. Rebuilding the panel expires admin sessions. Stop game servers in the UI when you need them offline. They run independently of the panel.

After a versioned container is published, set `PANEL_IMAGE=ghcr.io/muchosalexis/cactusdock:1.0.0` in .env and run `docker compose pull panel` followed by `docker compose up -d --no-build --wait`. Private packages require an authenticated Docker client. The installer uses a local build.

## Recovery

Stop game servers, then stop the panel. Keep an encrypted, off-host copy of .env, the complete servers directory and the Docker volume mounted at /var/lib/cactusdock. Find its actual name using `docker volume ls` and the Compose project name. Preserve file ownership.

Restore those files and volume contents on a clean host before starting the panel with the same project name and settings. Check server versions, ports, backups and Drive connectivity. Start a game server from its card and verify the world. In **World**, a ZIP restore only replaces world data. Mods, server configuration and OAuth credentials are separate.

## Upgrading from muchosblock

Keep the original installation directory, including its servers folder and .env. Before starting CactusDock, add `LEGACY_DOCKER_NAMES=true` to .env and set `COMPOSE_PROJECT_NAME` to the previous Compose project name (normally `muchosblock`). This keeps the same game and renderer containers, network and state volume. Update the Git remote with `git remote set-url origin https://github.com/muchosalexis/cactusdock.git`. Follow the update steps above and sign in again.

The existing state volume is now mounted at `/var/lib/cactusdock`. Update any custom container paths accordingly. Drive still recognizes earlier backup and folder markers, so existing folders can keep their original names.
