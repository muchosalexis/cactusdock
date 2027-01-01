# Optional Google Drive backups

## Start with a local copy

After [installation](installation.md), open **World** and create a manual backup. Download a copy. Enable automatic backups and choose an interval. While the server is online, the scheduler keeps five recent ordinary backups including manual ones, plus up to one snapshot at midnight per day over the last seven calendar days. Check the [TZ setting](configuration.md). An offline server can leave gaps.

## Connect a Google account

1. Enable the Google Drive API in your Google Cloud project. Configure the OAuth audience. In testing mode, add the intended Google account as a test user.
2. Create an OAuth client of type **Web application**. Register the exact redirect URI, such as `http://localhost:8080/api/google/callback` or `https://panel.example.org/api/google/callback`.
3. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Set PANEL_ORIGIN to the public origin. GOOGLE_REDIRECT_URI overrides the derived callback. Keep the installation's GOOGLE_TOKEN_ENCRYPTION_KEY or generate one with `openssl rand -base64 32`.
4. Recreate the panel and open **World → Google Drive** for the selected server. Authorize the requested access with Google. Make a manual backup and check its remote status.

The panel requests account identity and drive.file access. Each server has its own connection. Backup rotation applies to local and remote copies. A connection is shared by everyone with panel access. Protect the state volume and encryption key. If consent expires, reconnect the account. Disconnect before retiring an instance and review remote copies separately.

## Rehearse a restore

Compare the latest Drive file name and size with your manual backup. Download the remote archive, then upload a copy to an isolated test server with the same version and mods. Stop the test server before replacing its world. Start it, join and verify a known building and player inventory. Restoring disables its map. Keep an independent copy of the complete server directory, state volume and encryption key for [disaster recovery](installation.md#recovery).

<img src="assets/dashboard.jpg" width="820" alt="Choose a test server on the dashboard before restoring">
