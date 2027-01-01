import { config } from './config.js';
import { WebSocketServer } from 'ws';
import { bindSessionSocket, isAuthenticatedRequest, sameOrigin } from './auth.js';
import { demux, findContainer, docker } from './docker.js';
import { containerName, getServer, sendCommand } from './servers.js';

import { technical, parseChat, lines, chatCommand } from './logs.js';
const lastSent = new Map();
const history = new Map();
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

/**
 * WebSocket /ws/console/:id
 *  server -> client: { type: 'log', text } | { type: 'info', text } | { type: 'error', text } | { type: 'cmd', text }
 *  client -> server: { type: 'command', command }
 */
export function attachConsoleWs(httpServer, trustedProxy = () => false) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const m = url.pathname.match(/^\/ws\/(console|chat)\/([a-z0-9-]+)$/);
    if (!m) {
      socket.destroy();
      return;
    }
    const forwardedHttps = trustedProxy(req.socket.remoteAddress) && ['https', 'wss'].includes(req.headers['x-forwarded-proto']);
    const protocol = req.socket.encrypted || forwardedHttps ? 'https' : 'http';
    const origin = protocol + '://' + req.headers.host;
    if ((config.origin && origin !== config.origin) || !sameOrigin(req, origin)) {
      socket.destroy();
      return;
    }
    if (!isAuthenticatedRequest(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (bindSessionSocket(req, ws)) handleConsole(ws, m[2], m[1] === 'chat');
    });
  });

  return wss;
}

async function handleConsole(ws, id, chat) {
  let logStream = null;
  let eventStream = null;
  let closed = false;

  const cleanup = () => {
    closed = true;
    logStream?.destroy();
    eventStream?.destroy();
  };
  ws.on('close', cleanup);
  ws.on('error', cleanup);

  let server;
  try {
    server = await getServer(id);
  } catch (err) {
    send(ws, { type: 'error', text: err.message });
    ws.close();
    return;
  }

  const name = containerName(id);
  const historyKey = id + '@' + server.createdAt;

  const followLogs = async () => {
    logStream?.destroy();
    const container = await findContainer(name);
    if (!container) {
      send(ws, { type: 'info', text: 'Container not created yet — start the server to initialise the console.' });
      return;
    }
    if (closed) return;
    logStream = await container.logs({
      follow: true,
      stdout: true,
      stderr: true,
      tail: chat ? 3000 : 400,
      timestamps: chat,
    });
    if (closed) {
      logStream.destroy();
      return;
    }
    const recent = history.get(historyKey) || new Map();
    if (chat) {
      history.set(historyKey, recent);
      send(ws, { type: 'reset' });
      for (const message of recent.values()) send(ws, message);
    }
    const latest = [...recent.keys()].at(-1)?.split(' ')[0];
    const seen = new Set(recent.keys());
    const emit = (text) => {
      if (!chat) return send(ws, { type: 'log', text, technical: technical(text) });
      const split = text.indexOf(' ');
      const entry = parseChat(text.slice(split + 1));
      if (!entry || (latest && text.slice(0, split) < latest) || seen.has(text)) return;
      seen.add(text);
      if (seen.size > 400) seen.delete(seen.values().next().value);
      const message = { type: 'chat', ...entry };
      recent.set(text, message);
      if (recent.size > 200) recent.delete(recent.keys().next().value);
      send(ws, message);
    };
    demux(logStream, lines(emit), lines(emit));
    logStream.on('end', () => {
      if (!closed) send(ws, { type: 'info', text: '— log stream ended —' });
    });
    logStream.on('error', () => {});
  };

  // Re-subscribe automatically when the container is (re)created or (re)started.
  try {
    eventStream = await docker.getEvents({
      filters: { type: ['container'], container: [name], event: ['start', 'create', 'die', 'destroy'] },
    });
    if (closed) {
      eventStream.destroy();
      return;
    }
    eventStream.on('data', (buf) => {
      if (closed) return;
      try {
        const evt = JSON.parse(buf.toString('utf8'));
        if (evt.status === 'start') {
          send(ws, { type: 'info', text: '▶ Container started' });
          followLogs().catch(() => {});
        } else if (evt.status === 'die') {
          send(ws, { type: 'info', text: `■ Process exited (code ${evt.Actor?.Attributes?.exitCode ?? '?'})` });
        } else if (evt.status === 'destroy') {
          send(ws, { type: 'info', text: '✕ Container removed' });
        }
      } catch {
        /* ignore */
      }
    });
  } catch (err) {
    send(ws, { type: 'error', text: `Docker events unavailable: ${err.message}` });
  }

  await followLogs().catch((err) => send(ws, { type: 'error', text: err.message }));

  ws.on('message', async (raw) => {
    if (ws.readyState !== ws.OPEN) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg) return;
    if (chat) {
      try {
        if (msg.type !== 'chat') return;
        const command = chatCommand(msg.text);
        if (Date.now() - (lastSent.get(id) || 0) < 1000) throw new Error('Wait one second between messages');
        lastSent.set(id, Date.now());
        await sendCommand(id, command);
      } catch (err) {
        send(ws, { type: 'error', text: err.message });
      }
      return;
    }
    if (msg.type !== 'command' || typeof msg.command !== 'string') return;
    const command = msg.command.trim().replace(/^\//, '');
    if (!command) return;
    send(ws, { type: 'cmd', text: `> ${command}` });
    try {
      const out = await sendCommand(id, command);
      if (out) send(ws, { type: 'log', text: out.replace(ANSI_RE, '') + '\n' });
    } catch (err) {
      send(ws, { type: 'error', text: err.message });
    }
  });
}
