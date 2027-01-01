# Configuration

Edit .env in the project directory and run `docker compose up -d --force-recreate --wait panel`. Keep that file private.

| Setting | Meaning |
| --- | --- |
| PANEL_PASSWORD | Admin password. At least 15 characters and six distinct characters. Use a random value. |
| PANEL_SECRET | HMAC key for the in-memory session index. Generated at startup if omitted. |
| PANEL_PORT | Loopback port, default 8080. |
| PANEL_ORIGIN | Exact browser origin, including scheme and nonstandard port. Change it with PANEL_PORT. |
| PANEL_PROXY | Trusted direct proxy hostname or address. Blank for direct connections. |
| PUBLIC_HOST | Minecraft address displayed to players. Blank enables public IP lookup using external services. |
| MINECRAFT_EULA | Explicit acceptance required to start Minecraft. |
| TZ | IANA time zone for daily retention and midnight scheduling. |
| CONTACT_EMAIL | Optional public email on the home and legal pages. |
| HOST_SERVERS_DIR | Optional absolute host path corresponding to the /servers mount. Normally detected. |
| MAX_UPLOAD_MB | Maximum archive upload size in MiB, default 4096. Check proxy limits too. |
| CURSEFORGE_API_KEY | Optional CurseForge Core API key for searches and imports. Single-quote keys containing dollar signs. |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Optional OAuth web client. |
| GOOGLE_TOKEN_ENCRYPTION_KEY | Base64-encoded 32-byte key for Drive tokens. |
| GOOGLE_REDIRECT_URI | Optional explicit callback, derived from PANEL_ORIGIN by default. |
| PANEL_IMAGE | Override the local image name to pull a version from GHCR. |

## Traefik

Use an existing Docker network shared with Traefik and a DNS record pointing to the host. Set the following in .env, adapting the values to your deployment.

```dotenv
COMPOSE_FILE=docker-compose.yml:docker-compose.traefik.yml
PANEL_DOMAIN=panel.example.org
PANEL_ORIGIN=https://panel.example.org
PANEL_PROXY=traefik
TRAEFIK_NETWORK=traefik-net
TRAEFIK_RESOLVER=letsencrypt
```

The overlay expects entrypoints named web and websecure. Run `docker compose config -q` and recreate the panel. Verify HTTP redirects to HTTPS, login works, and the Console connects over WSS.

## Other proxies

For a proxy on the same host, forward HTTPS to the loopback port. Preserve Host, set X-Forwarded-Proto to https, replace untrusted forwarding headers and support WebSocket upgrades on /ws/. Configure PANEL_PROXY with the peer address the panel sees, often the bridge gateway for a host proxy. Match PANEL_ORIGIN to the external HTTPS URL. Check authorization and upload size limits after changes.
