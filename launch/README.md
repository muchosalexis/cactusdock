# Private launch checklist

This is a preparation document. No step below is scheduled. Public visibility, deployments, tags, package publication and external posts require explicit owner approval.

## Private review

- [ ] Review the full Git history, all branches, Actions logs and artifacts, example settings, screenshots and video for secrets or personal data. Verify asset rights and links. Review the [security policy](../SECURITY.md).
- [ ] Review both README files with GitHub light and dark themes. Check the [social preview](../docs/assets/social.jpg) at thumbnail size.
- [ ] Confirm that the panel CI and Documentation site jobs pass. Test installation, login, world restore, map privacy and Drive on an isolated host. Record architectures actually exercised.
- [ ] Review [release notes](v1.0.0.md), known limitations and the [roadmap](../ROADMAP.md). Merge the reviewed branch into main only when ready.
- [ ] Verify the repository owner, default branch, allowed actions, package ownership, Pages source and GitHub Pages environment restrictions. Never link to the personal admin panel.

## Approved launch only

1. After approval, change visibility to public. Recheck access signed out. Enable private security reports. Set the repository social preview to docs/assets/social.jpg.
2. Select GitHub Actions as the Pages source. Run **Documentation site** manually on main with **publish** checked. Check the root, subpages, 404, sitemap and assets signed out. Confirm the final Pages URL before applying the metadata below.
3. Review any existing topics before replacing the list. Run these commands from the repository root only after approval.

```bash
gh repo edit muchosalexis/cactusdock --description 'Open-source Minecraft server panel for Docker. Manage Java servers, mods, modpacks, automatic Google Drive backups and interactive 3D maps with BlueMap.' --homepage https://muchosalexis.github.io/cactusdock/
gh api --method PUT repos/muchosalexis/cactusdock/topics --input launch/topics.json
```

4. Link both READMEs to the live site. Date the changelog and verify the panel package version is 1.0.0. A stable version tag immediately triggers container publication after verification. Approve the tag separately, check the GHCR namespace and use the exact reviewed commit. Verify the manifest for both architectures, scan the image and test anonymous pull before advertising it.
5. Publish the GitHub release from the reviewed notes. Replace the pre-release badges with a GitHub release badge only after the release exists. Confirm clone, installer and source links in a clean browser.
6. Verify the Pages URL prefix in Search Console. Submit the generated sitemap.xml. GitHub Pages project paths cannot control the origin-wide /robots.txt. Check the root policy separately. Verify actual Google indexing using URL inspection.
7. Review [community drafts](community.md) against each venue's current rules. Submit individually only after approval. Recheck eligibility before applying to directories.

## Weekly review

Copy [the weekly row](metrics.csv) into a private tracker. Use the same seven complete days for Search Console clicks, impressions and queries. Record unique visitors and clones from [GitHub Traffic](https://github.com/muchosalexis/cactusdock/graphs/traffic), using the displayed 14-day window and never adding overlapping totals. Record referrals, stars and forks as snapshots. Record changes in release asset download counts separately from clones. Exclude private information. No client telemetry is required.

Review each week which queries lead to relevant guides and where installation questions recur. Improve the relevant guide and record the next measurement date.
