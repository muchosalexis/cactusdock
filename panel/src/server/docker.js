import os from 'node:os';
import fs from 'node:fs/promises';
import Docker from 'dockerode';
import { config } from './config.js';

export const docker = new Docker({ socketPath: '/var/run/docker.sock' });

let resolvedHostDir = null;

/**
 * Resolves the host path of the servers folder. Required because the Minecraft
 * containers' bind mounts are interpreted by the Docker daemon on the host.
 * Priority: HOST_SERVERS_DIR > auto-detection from the panel's own mount > local path.
 */
export async function resolveHostServersDir() {
  if (resolvedHostDir) return resolvedHostDir;
  if (config.hostServersDir) {
    resolvedHostDir = config.hostServersDir;
    return resolvedHostDir;
  }
  try {
    const selfId = await detectSelfContainerId();
    if (selfId) {
      const info = await docker.getContainer(selfId).inspect();
      const mount = (info.Mounts || []).find((m) => m.Destination === config.serversDir);
      if (mount?.Source) {
        resolvedHostDir = mount.Source;
        console.log(`[docker] Dossier serveurs hôte détecté : ${resolvedHostDir}`);
        return resolvedHostDir;
      }
    }
  } catch (err) {
    console.warn('[docker] Auto-détection du chemin hôte impossible :', err.message);
  }
  resolvedHostDir = config.serversDir;
  console.warn(`[docker] Utilisation du chemin local comme chemin hôte : ${resolvedHostDir}`);
  return resolvedHostDir;
}

async function detectSelfContainerId() {
  const hostname = os.hostname();
  if (/^[0-9a-f]{12,64}$/i.test(hostname)) return hostname;
  try {
    const cgroup = await fs.readFile('/proc/self/cgroup', 'utf8');
    const m = cgroup.match(/[0-9a-f]{64}/);
    if (m) return m[0];
  } catch {
    /* ignore */
  }
  try {
    const mountinfo = await fs.readFile('/proc/self/mountinfo', 'utf8');
    const m = mountinfo.match(/containers\/([0-9a-f]{64})/);
    if (m) return m[1];
  } catch {
    /* ignore */
  }
  return null;
}

export async function ensureNetwork(name) {
  const nets = await docker.listNetworks({ filters: { name: [name] } });
  if (nets.some((n) => n.Name === name)) return;
  await docker.createNetwork({ Name: name, Driver: 'bridge' });
  console.log(`[docker] Réseau ${name} créé`);
}

export async function ensureImage(image, onProgress) {
  const images = await docker.listImages({ filters: { reference: [image] } });
  if (images.length > 0) return;
  console.log(`[docker] Téléchargement de l'image ${image}…`);
  await new Promise((resolve, reject) => {
    docker.pull(image, (err, stream) => {
      if (err) return reject(err);
      docker.modem.followProgress(
        stream,
        (e) => (e ? reject(e) : resolve()),
        (evt) => onProgress?.(evt),
      );
    });
  });
}

export async function findContainer(name) {
  const list = await docker.listContainers({ all: true, filters: { name: [`^/${name}$`] } });
  if (list.length === 0) return null;
  return docker.getContainer(list[0].Id);
}

/** TCP ports published on the host by every container (running or not). */
export async function usedHostPorts() {
  const list = await docker.listContainers({ all: true });
  const ports = new Set();
  for (const c of list) {
    for (const p of c.Ports || []) {
      if (p.PublicPort) ports.add(p.PublicPort);
    }
  }
  return ports;
}

export function demux(stream, onStdout, onStderr) {
  let buffer = Buffer.alloc(0);
  stream.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 8) {
      const type = buffer[0];
      const size = buffer.readUInt32BE(4);
      if (buffer.length < 8 + size) break;
      const payload = buffer.subarray(8, 8 + size).toString('utf8');
      buffer = buffer.subarray(8 + size);
      if (type === 2) onStderr?.(payload);
      else onStdout(payload);
    }
  });
}
