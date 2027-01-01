# Security

Use [private vulnerability reporting](https://github.com/muchosalexis/muchosblock/security/advisories/new) when enabled. Otherwise contact the maintainer privately through the repository's contact channel before sharing technical details. Include the affected version, environment, impact and a minimal reproduction with dummy data. Keep credentials, player data, server archives and private URLs out of public issues.

## Trust boundaries

- Anyone with admin access can control the host Docker daemon. Use a dedicated machine or VM and restrict admin access with a VPN or access proxy. Install mods and modpacks only from trusted sources. Treat imported worlds and archives as untrusted until reviewed.
- Use HTTPS outside loopback. Preserve Host and configure only the direct proxy as trusted. Admin cookies are HttpOnly and SameSite=Lax, with Secure over HTTPS. Sessions expire after 12 hours and are revoked on logout or panel restart. Change the password in .env and recreate the panel to invalidate every session. Login throttling and sessions live in one process.
- Public maps expose terrain, structures and markers, with optional exact player positions. Get consent before enabling live players. Keep sensitive worlds private.
- Protect .env, server configuration, logs, backups and the state volume. Rotate any credentials disclosed in a report or commit.
