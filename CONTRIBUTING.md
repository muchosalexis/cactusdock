# Contributing

Use a feature branch, keep changes focused and run the checks in the README. Include a regression test for bug fixes and screenshots for UI changes. Use fictitious server data. Report sensitive issues through [the security process](SECURITY.md).

For local development, use a dedicated Docker environment with an empty servers directory. Install Node 22, zip and unzip, then run `npm ci` in panel/. Export PANEL_PASSWORD, SERVERS_DIR, HOST_SERVERS_DIR, PANEL_STATE_DIR and DRIVE_STATE_DIR in your shell. Use absolute paths and set both server paths to the same local directory. Set MINECRAFT_EULA=true only if you accept the terms. Run `npm run dev` and open http://localhost:5173. Vite proxies API requests, map resources and WebSockets to port 8080.

Contributions are distributed under AGPL-3.0-only. Identify any third-party code or media and include its license and source. Update the dependency inventory when changing the lockfile.

## Maintainers

The CI workflow runs tests, type checking, audits, secret scanning and Docker builds. Stable version tags matching the package version trigger container publishing after verification. Review distribution rights, changelog, workflow permissions and package visibility before tagging. For a modified network deployment, point the About link at the exact corresponding source.

## Documentation and translations

Use Node 22.23.4 or newer in the Node 22 line. Edit the shared Markdown guides in docs/ and register new guide slugs in site/src/data.ts. Keep both READMEs and both installation guides consistent. Use descriptive alt text and anonymized examples. Test a new command in a disposable environment. Describe what you tested and flag any unverified platforms.

```bash
cd site
npm ci
npm run check
npm run build
npm run preview -- --host 127.0.0.1 --port 4397
```

Open http://127.0.0.1:4397/cactusdock/ and check navigation, copy, the video, translations and gallery on a phone and desktop. The build checks local URLs, fragments, canonical links, social metadata, structured data and sitemap coverage. The site uses the existing artwork and generates a smaller mobile image. The build tools pin patched versions of css-what and domutils pending upstream dependency updates. Review these overrides on Astro upgrades.

For GitHub changes, review both README files in light and dark themes. Include a short explanation of the change and any impact on admins, players, backups or existing installations. A maintainer can validate the site with the Documentation site workflow without deploying it.
