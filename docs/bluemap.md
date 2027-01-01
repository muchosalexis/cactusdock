# Dynamic Maps

## Render one dimension first

[Start a server](installation.md), join it and explore a few chunks. Start with the Overworld to estimate disk use and render time. No two worlds take the same time. Check progress in the panel before adding the Nether or End.

In a server's **Dynamic Maps** tab, enable BlueMap, confirm the Minecraft resource terms, choose generated dimensions and save. Open the private preview before enabling **Public access**. The gallery is at `/maps`. **Live players** independently exposes player names, heads and exact positions. Tell players before publishing. All rendered structures in selected dimensions can be visible.

BlueMap v5.31 runs in a separate container with read-only world and mod mounts. Each render is limited to two CPU cores and 3 GiB of RAM. Allow disk space under `servers/<id>/.bluemap`. Updates run roughly five minutes after the previous run. A complete re-render is available in the admin tab. Changing dimensions rebuilds tiles. Restoring or regenerating the world disables the map.

Use the 2D and 3D controls, share a view, or jump to markers from **Explorer**. WebGL 2 is required. Modded blocks depend on resource support. Inspect `docker logs cactusdock-render-<id>` while a render is active or after a failure.

<img src="assets/mobile.jpg" width="310" alt="Touch controls in the public map viewer">

## Check what visitors can see

Open the shared link in a signed-out browser and switch between 2D and 3D. Verify that only intended worlds and markers appear. Turn off public access and reload in a fresh window to confirm the map is private again. See [troubleshooting](troubleshooting.md) for missing tiles.

<img src="assets/map.jpg" width="820" alt="A rendered desert world in the BlueMap 3D viewer">
