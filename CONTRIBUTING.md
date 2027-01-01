# Contributing

Use a feature branch, keep changes focused and run the checks in the README. Include a regression test for bug fixes and screenshots for UI changes. Use fictitious server data. Report sensitive issues through [the security process](SECURITY.md).

For local development, use a dedicated Docker environment with an empty servers directory. Install Node 22, zip and unzip, then run `npm ci` in panel/. Export PANEL_PASSWORD, SERVERS_DIR, HOST_SERVERS_DIR, PANEL_STATE_DIR and DRIVE_STATE_DIR in your shell. Use absolute paths and set both server paths to the same local directory. Set MINECRAFT_EULA=true only if you accept the terms. Run `npm run dev` and open http://localhost:5173. Vite proxies API requests, map resources and WebSockets to port 8080.

Contributions are distributed under AGPL-3.0-only. Identify any third-party code or media and include its license and source. Update the dependency inventory when changing the lockfile.

## Maintainers

The CI workflow runs tests, type checking, audits, secret scanning and Docker builds. Stable version tags matching the package version trigger container publishing after verification. Review distribution rights, changelog, workflow permissions and package visibility before tagging. For a modified network deployment, point the About link at the exact corresponding source.
