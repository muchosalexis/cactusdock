# Troubleshooting

Start with `docker compose ps`, `docker compose logs --tail 100 panel` and `docker compose config -q`. Remove credentials and player data from logs before sharing.

- **403 or WebSocket failure** — Check PANEL_ORIGIN, proxy DNS, forwarded protocol, Host and WebSocket upgrade support. Use localhost if that is the configured name.
- **429 on login** — Five failed attempts in fifteen minutes trigger a temporary limit per IPv4 address or IPv6 /56 prefix. Wait for the window to expire.
- **No free Docker subnets** — Check existing Docker networks and host routes. Set `COMPOSE_FILE=docker-compose.yml:docker-compose.subnet.yml` and `MC_SUBNET=10.247.169.0/24` in .env, choosing an unused range. Append the Traefik overlay if needed.
- **Port occupied** — Change PANEL_PORT and PANEL_ORIGIN together. For a game server choose another free game port.
- **Server launch fails** — Check EULA acceptance, free memory, storage, the loader version, and `docker logs muchosblock-mc-<id>`. Verify host path detection when world files seem missing.
- **Google access denied** — Check test users, the callback URI and Drive API enablement. See [Drive setup](google-drive.md).
- **Map unavailable** — Check that a dimension has generated chunks, then inspect the [render status](bluemap.md).
- **Saving disabled warning** — Review the console and verify Minecraft saving is enabled. The panel attempts recovery when a backup is interrupted.
