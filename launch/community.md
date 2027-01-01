# Drafts for owner review

Confirm that the repository and guide are accessible signed out. Review self-promotion and disclosure rules, choose one appropriate thread and avoid duplicate submissions.

## Reddit · self-hosting

**I built CactusDock to run Minecraft Java worlds on one Docker host**

I wanted friends to be able to explore our builds without giving them access to the console. I built a panel that lets me share a BlueMap link, keep chat separate from logs and rotate world backups locally or on Google Drive.

It assumes one trusted admin with access to the Docker socket. I would love feedback on the installation guide, especially if you run behind a reverse proxy. What would you want to check before trusting a world restore?

https://github.com/muchosalexis/cactusdock

## Hacker News

**Show HN: CactusDock – A self-hosted Minecraft Java server panel for Docker**

https://github.com/muchosalexis/cactusdock

First comment draft

I built this for a single Linux host. The panel manages sibling game containers and renders BlueMap separately so the last map can stay available while Minecraft is stopped. I would appreciate feedback on the operational tradeoff of one trusted admin and on the backup recovery steps.

## Minecraft communities

I made CactusDock for people running Java servers with friends. You can install a modpack, read player chat in a separate tab and share a 3D map. I’m particularly interested in which NeoForge versions and modpacks you use. Please include the loader and game version if you report a compatibility issue.

https://muchosalexis.github.io/cactusdock/docs/neoforge/

## Awesome Selfhosted

Wait until the first release is more than four months old. Check active maintenance, duplicates, the exact game category and the [current contribution rules](https://github.com/awesome-selfhosted/awesome-selfhosted-data/blob/master/CONTRIBUTING.md) before generating a submission.

```yaml
name: CactusDock
website_url: https://muchosalexis.github.io/cactusdock/
source_code_url: https://github.com/muchosalexis/cactusdock
description: Manage Minecraft Java servers, modpacks, world backups and interactive BlueMap maps on a single Docker host.
licenses:
  - AGPL-3.0
platforms:
  - Docker
tags:
  - Games - Administrative Utilities
```

## Awesome Minecraft

Review [the directory](https://github.com/ArkFlame/awesome-minecraft) for a matching infrastructure section, eligibility and duplicates. Disclose authorship in the proposed contribution.

- [CactusDock](https://github.com/muchosalexis/cactusdock) — Minecraft Java server panel for a single Docker host with modpack imports, scheduled world backups and BlueMap sharing.
