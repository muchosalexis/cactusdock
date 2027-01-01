# Optional Google Drive backups

1. Enable the Google Drive API in your Google Cloud project. Configure the OAuth audience. In testing mode, add the intended Google account as a test user.
2. Create an OAuth client of type **Web application**. Register the exact redirect URI, such as `http://localhost:8080/api/google/callback` or `https://panel.example.org/api/google/callback`.
3. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Set PANEL_ORIGIN to the public origin. GOOGLE_REDIRECT_URI overrides the derived callback. Keep the installation's GOOGLE_TOKEN_ENCRYPTION_KEY or generate one with `openssl rand -base64 32`.
4. Recreate the panel and open **World → Google Drive** for the selected server. Authorize the requested access with Google. Make a manual backup and check its remote status.

The panel requests account identity and drive.file access. Each server has its own connection. Backup rotation applies to local and remote copies. A connection is shared by everyone with panel access. Protect the state volume and encryption key. If consent expires, reconnect the account. Disconnect before retiring an instance and review remote copies separately.
