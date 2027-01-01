![CactusDock — Votre panel Minecraft avec Docker](docs/assets/banner.jpg)

# CactusDock

Un **panel Minecraft Java auto-hébergé avec Docker** pour gérer vos mondes, installer des modpacks, automatiser les sauvegardes Google Drive et partager des cartes 3D entre amis.

[![CI](https://github.com/muchosalexis/cactusdock/actions/workflows/ci.yml/badge.svg)](https://github.com/muchosalexis/cactusdock/actions/workflows/ci.yml)
[![Licence](https://img.shields.io/badge/licence-AGPL--3.0-82c95c)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/muchosalexis/cactusdock)](https://github.com/muchosalexis/cactusdock/releases/latest)
[![Architectures](https://img.shields.io/badge/Docker-AMD64%20%7C%20ARM64-2496ed)](docs/installation.fr.md)

[Site officiel](https://muchosalexis.github.io/cactusdock/fr/) · [**Installation**](docs/installation.fr.md) · [Galerie](#galerie) · [Démonstration vidéo](docs/assets/tour.mp4) · [English](README.md)

![Deux serveurs Minecraft sur le tableau de bord](docs/assets/dashboard.jpg)

## Fonctionnalités

- Suivez les joueurs, la mémoire et le processeur de plusieurs serveurs sur un seul hôte. Passez de la console au chat pour parler aux joueurs.
- Installez des mods avec Modrinth ou CurseForge, puis exportez les mods pour les joueurs.
- Conservez cinq sauvegardes ordinaires, copies manuelles comprises, et une copie de minuit par jour sur les sept derniers jours lorsque le serveur tourne. Google Drive est facultatif.
- Partagez des cartes BlueMap en 2D et 3D. L’affichage de la position des joueurs se règle séparément.

## Démarrage rapide

Utilisez une machine Linux dédiée avec Git, Bash, OpenSSL, Docker Engine, son socket local et Compose v2 avec `--wait`. **L’administrateur contrôle le moteur Docker.** Gardez le panel en local ou derrière un proxy HTTPS de confiance.

```bash
git clone https://github.com/muchosalexis/cactusdock.git
cd cactusdock
./install.sh
```

Lisez le CLUF Minecraft et choisissez un mot de passe unique. Sur l’hôte, ouvrez http://localhost:8080, puis **Connexion → New server**. Choisissez la version, la mémoire et un port libre. Cliquez sur **Start**. Partagez le port du jeu avec vos amis et gardez le port d’administration privé.

## Compatibilité

| Serveur | Usage |
| --- | --- |
| Vanilla | Jeu Java d’origine |
| Paper | Plugins |
| Purpur | Base Paper avec réglages supplémentaires |
| Fabric | Mods Fabric |
| Forge | Modpacks Forge |
| NeoForge | Versions publiées compatibles, prise en charge limitée de la 1.20.1 |

Le panel se compile pour AMD64 et ARM64. Vérifiez la compatibilité des images de jeu, des mods et du chargeur. Le jeu sur ARM64 reste à tester.

## Galerie

| Console | Chat |
| --- | --- |
| ![Console](docs/assets/console.jpg) | ![Chat](docs/assets/chat.jpg) |
| Gestion des mods | Carte publique |
| ![Mods](docs/assets/mods.jpg) | ![Carte 3D](docs/assets/map.jpg) |

<details>
<summary>Accueil et carte sur téléphone</summary>

![Accueil](docs/assets/home.jpg)
<img src="docs/assets/mobile.jpg" width="300" alt="Carte sur téléphone">

</details>

## Guides

[Installation en français](docs/installation.fr.md) · [Réglages et HTTPS](docs/configuration.md) · [Dépannage](docs/troubleshooting.md) · [NeoForge](docs/neoforge.md) · [Modpacks](docs/modpacks.md) · [Google Drive](docs/google-drive.md) · [BlueMap](docs/bluemap.md)

Comparatifs en anglais avec [Pterodactyl](docs/pterodactyl.md) et [Crafty Controller](docs/crafty.md).

## Questions fréquentes

**Qui peut se connecter ?** Un seul administrateur gère tous les serveurs. Vos amis peuvent explorer les cartes publiées sans compte. L’accueil est en français et l’administration en anglais.

**Google est-il obligatoire ?** Les sauvegardes locales fonctionnent sans compte. Connectez Drive séparément pour chaque serveur si nécessaire.

**Que remplace une restauration ?** Arrêtez le serveur et téléchargez une copie de sécurité. Restaurer un ZIP remplace le monde et désactive la carte associée. Sauvegardez séparément toute l’installation pour une [reprise complète](docs/installation.md#recovery).

## Contribuer

Avec Node.js 22, npm, zip et unzip, lancez `cd panel && npm ci && npm test && npm run typecheck && npm run build` depuis la racine du dépôt.

[Contribuer](CONTRIBUTING.md) · [Feuille de route](ROADMAP.md) · [Sécurité](SECURITY.md) · [Versions](CHANGELOG.md) · [Crédits](THIRD_PARTY_NOTICES.md) · [Logo SVG](panel/web/public/favicon.svg) · [Logo PNG](panel/web/public/cactusdock-1024.png)

Licence [AGPL-3.0-only](LICENSE). Si vous exploitez une version modifiée sur un réseau, proposez le code source correspondant aux utilisateurs conformément à la section 13. Projet indépendant, sans affiliation avec Mojang ou Microsoft.
