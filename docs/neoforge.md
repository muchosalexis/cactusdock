# How to run a NeoForge server in Docker

## Choose a compatible pair

[Install the panel](installation.md) and open **New server**. Select **NeoForge (mods)**. Choose the Minecraft release your mods target, then select an available NeoForge build. For a first test, use Minecraft 1.21.1 and a compatible 21.1 build. The panel selects the Java runtime. Check the version and Java badges on the server page.

The catalog only lists game versions with published builds. Minecraft 1.20.1 uses a legacy installer with limited support. A beta build can break mod compatibility.

## Test in two steps

1. Give the server an unused port and leave memory for Linux and the panel. Start without mods. Wait for startup to finish in **Console**, then join with a matching client.
2. Stop the server, open **Mods** and upload one trusted server-compatible JAR plus its dependencies. Start again and check the first error if loading fails. A Fabric build of a mod cannot substitute for its NeoForge build.

For a collection of mods, follow the [modpack guide](modpacks.md). Before switching versions, stop the server and save the complete directory, including configuration and mods.

## Diagnose an empty catalog

Check outbound network access and refresh the catalog. For a startup failure, inspect the server console and [Docker logs](troubleshooting.md). Confirm that the image and any native mod libraries support your CPU.

<img src="assets/console.jpg" width="820" alt="Dune server with NeoForge and Java version badges above its console">
