# Installer un serveur Minecraft avec Docker

## Préparer la machine

Utilisez une machine Linux dédiée avec Git, Bash, OpenSSL, Docker Engine et Compose v2 avec prise en charge de `--wait`. Vérifiez que le socket local `/var/run/docker.sock` est accessible. L’administrateur du panel contrôle le moteur Docker.

```bash
git clone https://github.com/muchosalexis/cactusdock.git
cd cactusdock
./install.sh
```

Lisez le [CLUF Minecraft](https://aka.ms/MinecraftEULA) et acceptez-le uniquement si vous êtes d’accord. Choisissez un mot de passe unique de 15 caractères ou plus avec au moins six caractères distincts. Gardez le fichier `.env` privé.

## Créer le premier monde

Ouvrez http://localhost:8080 sur la machine hôte, puis **Connexion** et **New server**. Pour un premier essai, choisissez Vanilla, une version disponible et un port libre. Réservez de la mémoire au système. Cliquez sur **Start** et suivez le téléchargement dans **Console**.

Sur une machine distante, utilisez un tunnel SSH ou un [proxy HTTPS](configuration.md). Le port du jeu est distinct du port d’administration. Transmettez uniquement l’adresse et le port du jeu aux joueurs et activez une liste blanche pour un serveur privé.

## Vérifier et sauvegarder

Exécutez `docker compose ps`, rejoignez le monde avec la même version Java Edition et créez une première sauvegarde dans **World**. Conservez aussi une copie de la configuration, des serveurs et du volume Docker hors de la machine. Consultez le [guide des sauvegardes](google-drive.md) en anglais.

<img src="assets/dashboard.jpg" width="820" alt="Tableau de bord avec deux serveurs Minecraft">
