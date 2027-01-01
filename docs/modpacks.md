# How to install Minecraft modpacks with Docker

Use a fresh test world for your first import. A pack can replace installed mods and change the loader or Minecraft version. A world ZIP alone cannot restore the old mod list and configuration.

## Before importing

Follow the [Docker installation guide](installation.md). Create a separate server with a free game port. If you are updating an existing pack, stop it and copy its entire server directory to a safe location first. Check that the pack supports dedicated servers.

## Import a pack

1. Stop the target server and open **Mods**. In the modpack section, select Modrinth and search by pack name.
2. Select a release that matches your players' clients. Review the loader, Minecraft version and replacement prompt before installing. Prefer a specific release if you intend to reproduce the setup later.
3. For CurseForge, add a Core API key as described in [Configuration](configuration.md) and recreate the panel first. Even a CurseForge ZIP needs the key to resolve its mod list.
4. Review the import report. If a download is restricted, use the author's link and add the permitted server files manually. Never install untrusted JARs.

## Verify the result

Check the installed files and start the server. Watch **Console** for the startup completion message. Join with the same pack release and try reconnecting. If a mod requires another loader, check [NeoForge compatibility](neoforge.md). If an update fails, restore the complete offline copy before retrying.

[Set up automatic backups](google-drive.md)

<img src="assets/mods.jpg" width="820" alt="NeoForge mod manager with installed files and an upload area">
