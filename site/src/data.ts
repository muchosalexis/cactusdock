export const repo = 'https://github.com/muchosalexis/cactusdock';
export const base = import.meta.env.BASE_URL.replace(/\/$/, '') + '/';
export const link = (slug = '') => base + (slug ? slug + '/' : '');
export const media = (file: string) => base + 'media/' + file;
export const install = 'git clone ' + repo + '.git\ncd cactusdock\n./install.sh';
export const shots = [
  ['console', 'Console', 'Monitor a running NeoForge server and send commands.'],
  ['dashboard', 'Servers', 'Check memory, CPU and players across two worlds.'],
  ['map', '3D map', 'Explore terrain from a browser with BlueMap.'],
  ['mods', 'Mods', 'Inspect the installed mods and upload JAR files.'],
  ['chat', 'Chat', 'Read player messages without scrolling through server logs.'],
  ['mobile', 'Mobile', 'Switch perspectives with the touch controls.'],
  ['home', 'Sign-in', 'Open a public map or sign in as the administrator.'],
];
export const faq = [
  [
    'Does CactusDock host my server?',
    'You provide a Linux machine with Docker Engine and Compose v2. CactusDock runs the panel and manages game containers on that machine. You pay for your own hardware or hosting.',
  ],
  [
    'Can friends explore a world without signing in?',
    'Yes. Enable public access for that map and share its link. The rendered map remains available when the game stops, as long as the panel is online. Player positions are a separate option.',
  ],
  [
    'Can I give another admin limited access?',
    'One administrator controls every server and the local Docker daemon. Keep the password private. For delegated access, consider a panel with roles.',
  ],
  [
    'Which Minecraft editions work?',
    'Java Edition only. Choose Vanilla, Paper, Purpur, Fabric, Forge or NeoForge. Check loader and mod compatibility for your specific Minecraft release.',
  ],
  [
    'Do I need Google or CurseForge credentials?',
    'Local backups and Modrinth work without them. Drive needs an OAuth web client. CurseForge searches and imports need a Core API key.',
  ],
  [
    'Will it run on ARM64?',
    'The panel builds for AMD64 and ARM64. The game image, loader and mods must also support the target architecture. ARM64 gameplay has not been verified.',
  ],
  [
    'What language is the interface?',
    'The administration tools are in English. The landing page, sign-in and public map directory are in French.',
  ],
];
export const guides: Record<string, [string, string, string]> = {
  installation: [
    'How to host a Minecraft server with Docker',
    'Install CactusDock on Linux, create a Java server, check its game port and keep the panel private.',
    'installation',
  ],
  modpacks: [
    'How to install Minecraft modpacks with Docker',
    'Import a Modrinth or CurseForge pack, resolve missing files and check that players can join.',
    'modpacks',
  ],
  backups: [
    'Automatic Minecraft backups to Google Drive',
    'Set up rotating world backups, connect Google Drive and rehearse a restore on a test server.',
    'google-drive',
  ],
  bluemap: [
    'How to create a public 3D Minecraft map with BlueMap',
    'Render a dimension, preview the map privately and share a 2D or 3D view without exposing player positions.',
    'bluemap',
  ],
  neoforge: [
    'How to run a NeoForge server in Docker',
    'Choose a compatible Minecraft and NeoForge pair, check the Java runtime and diagnose mod issues.',
    'neoforge',
  ],
  configuration: [
    'Panel settings and HTTPS',
    'Configure Docker, public addresses, secrets and a reverse proxy for the Minecraft panel.',
    'configuration',
  ],
  troubleshooting: [
    'Troubleshoot a Minecraft server panel',
    'Fix login, port, map, backup and startup problems using local Docker diagnostics.',
    'troubleshooting',
  ],
  pterodactyl: [
    'CactusDock vs Pterodactyl',
    'Compare a single Docker host for Minecraft Java with a multi-node game management setup.',
    'pterodactyl',
  ],
  crafty: [
    'CactusDock vs Crafty Controller',
    'Choose a Minecraft panel based on Java or Bedrock, user roles and world imports.',
    'crafty',
  ],
};
export const pages: Record<string, string[]> = {
  '': [
    'CactusDock | Self-hosted Minecraft server panel for Docker',
    'Run Minecraft Java servers on your own Linux host. Manage mods, schedule Google Drive backups and share interactive BlueMap worlds.',
  ],
  features: [
    'Minecraft server management features',
    'Explore six server types, modpack imports, chat, backups and private or public maps in CactusDock.',
  ],
  screenshots: [
    'Minecraft panel screenshots and video',
    'Tour the dashboard, console, mods and player chat with a short recording and desktop and mobile screenshots.',
  ],
  docs: [
    'Minecraft server guides',
    'Start with Docker, install NeoForge mods and learn to back up, map and maintain your Minecraft worlds.',
  ],
  faq: [
    'Frequently asked questions',
    'Check hosting requirements, supported editions, administrator access, languages and optional integrations.',
  ],
  fr: [
    'CactusDock | Panel Minecraft auto-hébergé avec Docker',
    'Gérez vos serveurs Minecraft Java, installez vos mods, automatisez les sauvegardes et partagez vos cartes en 3D.',
  ],
  'fr/installation': [
    'Installer un serveur Minecraft avec Docker',
    'Installez CactusDock sur Linux, créez un serveur Java et vérifiez les ports et les sauvegardes.',
  ],
  ...Object.fromEntries(Object.entries(guides).map(([id, [title, desc]]) => ['docs/' + id, [title, desc]])),
};
