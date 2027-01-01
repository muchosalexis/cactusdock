# CactusDock vs Pterodactyl

## Who operates the servers?

If you manage Java worlds for friends on one Linux machine, CactusDock gives one administrator control of that Docker daemon. Start with [Docker Compose](installation.md). You can publish a [BlueMap view](bluemap.md) without sharing administrative access.

If you need to distribute servers across machines or run different games, look at [Pterodactyl's architecture](https://docs.pterodactyl.io/v2/project/how-it-works). Its Panel manages users, nodes and servers. Wings runs on each node. A single machine can host both components. Eggs define how different games run.

## What to check before moving

CactusDock has no per-user permissions or remote node agent. Do not give players the admin password. If those features matter, stay with a system that supports them. If evaluating a move, try an isolated copy of one world and verify the loader, startup settings and backups before switching players over. There is no automatic conversion from a Pterodactyl egg.
