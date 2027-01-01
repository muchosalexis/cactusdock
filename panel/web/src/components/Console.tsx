import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Line {
  technical?: boolean;
  time?: string;
  player?: string;
  server?: boolean;
  id: number;
  kind: 'log' | 'warn' | 'err' | 'info' | 'cmd';
  text: string;
}

const MAX_LINES = 2000;

function classify(text: string): Line['kind'] {
  if (/\b(ERROR|FATAL|SEVERE|Exception|Caused by)\b/.test(text)) return 'err';
  if (/\bWARN(ING)?\b/.test(text)) return 'warn';
  return 'log';
}

export function Console({ serverId, running, chat = false }: { chat?: boolean; serverId: string; running: boolean }) {
  const [technical, setTechnical] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [connected, setConnected] = useState(false);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [autoScroll, setAutoScroll] = useState(true);
  const outRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const seq = useRef(0);

  const append = (kind: Line['kind'], text: string, extra: Partial<Line> = {}) => {
    const chunks = text.split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === ''));
    if (chunks.length === 0) return;
    setLines((prev) => {
      const next = prev.concat(
        chunks.map((t) => ({ ...extra, id: seq.current++, kind: kind === 'log' ? classify(t) : kind, text: t })),
      );
      return next.length > (chat ? 200 : MAX_LINES) ? next.slice(chat ? -200 : -MAX_LINES) : next;
    });
  };

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${window.location.host}/ws/${chat ? 'chat' : 'console'}/${serverId}`);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'reset') setLines([]);
          else if (msg.type === 'chat')
            append('log', msg.text, { time: msg.time, player: msg.player, server: msg.server });
          else if (msg.type === 'log') append('log', msg.text, { technical: msg.technical });
          else if (!chat && msg.type === 'info') append('info', msg.text);
          else if (msg.type === 'error') append('err', msg.text);
          else if (msg.type === 'cmd') append('cmd', msg.text);
        } catch {
          /* ignore */
        }
      };
      ws.onclose = (event) => {
        setConnected(false);
        if (!closed && event.code === 4001) {
          window.dispatchEvent(new CustomEvent('muchosblock:unauthorized'));
          return;
        }
        if (!closed) retry = setTimeout(connect, 2000);
      };
      ws.onerror = () => ws.close();
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      wsRef.current?.close();
    };
  }, [serverId, chat]);

  useEffect(() => {
    if (autoScroll && outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [lines, autoScroll]);

  const onScroll = () => {
    const el = outRef.current;
    if (!el) return;
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };

  const send = () => {
    const cmd = input.trim();
    if (!running || !cmd || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify(chat ? { type: 'chat', text: cmd } : { type: 'command', command: cmd }));
    setHistory((h) => [cmd, ...h.filter((x) => x !== cmd)].slice(0, 50));
    setHistIdx(-1);
    setInput('');
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') send();
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const i = Math.min(history.length - 1, histIdx + 1);
      setHistIdx(i);
      setInput(history[i] ?? '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const i = Math.max(-1, histIdx - 1);
      setHistIdx(i);
      setInput(i === -1 ? '' : history[i]);
    }
  };

  return (
    <div className="card console">
      <div className="console-toolbar">
        <span className="row">
          <span className={`status ${connected ? 'online' : 'offline'}`}>
            <span className="dot" />
            {connected ? 'Stream connected' : 'Reconnecting…'}
          </span>
        </span>
        <span className="row">
          {!chat && (
            <label className="row">
              <input type="checkbox" checked={technical} onChange={(e) => setTechnical(e.target.checked)} /> Show
              technical logs
            </label>
          )}
          {!autoScroll && (
            <button className="btn btn-sm btn-ghost" onClick={() => setAutoScroll(true)}>
              ↓ Follow
            </button>
          )}
          <button className="btn btn-sm btn-ghost" onClick={() => setLines([])}>
            Clear
          </button>
        </span>
      </div>
      <div className="console-out" ref={outRef} onScroll={onScroll}>
        {lines.length === 0 && (
          <div className="line info">{chat ? 'Waiting for public messages…' : 'Waiting for output…'}</div>
        )}
        {lines
          .filter((l) => technical || !l.technical)
          .map((l) => (
            <div key={l.id} className={`line ${chat ? 'chat-line' : l.kind}`}>
              {l.player && (
                <>
                  <time>{l.time}</time> <b style={{ color: l.server ? 'var(--info)' : 'var(--ok)' }}>{l.player}</b>{' '}
                </>
              )}
              {l.text}
            </div>
          ))}
      </div>
      <div className="console-in">
        {!chat && <span className="prompt">&gt;</span>}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          maxLength={chat ? 256 : undefined}
          placeholder={
            chat
              ? running
                ? 'Write a public message…'
                : 'Server offline'
              : running
                ? 'Server command (e.g. say Hello, list, op <player>)'
                : 'Start the server to send commands'
          }
          disabled={!running || !connected}
          spellCheck={false}
        />
        {chat ? (
          <button className="btn btn-sm" onClick={send} disabled={!connected || !running || !input.trim()}>
            Send
          </button>
        ) : (
          <kbd>Enter</kbd>
        )}
      </div>
    </div>
  );
}
