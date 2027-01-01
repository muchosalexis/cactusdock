import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes, type Meta, type Server } from '../api';
import { Play, Plus, Stop, Users } from '../components/Icons';
import { Modal, Spinner, StatusBadge, useToast } from '../components/ui';
import { ServerForm, defaultValues, toPayload, type ServerFormValues } from '../components/ServerForm';

interface Props {
  onOpen: (id: string) => void;
}

export function Dashboard({ onOpen }: Props) {
  const [servers, setServers] = useState<Server[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setServers(await api.servers());
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  }, [toast]);

  useEffect(() => {
    load();
    api.meta().then(setMeta).catch(() => {});
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (s: Server, action: 'start' | 'stop') => {
    setBusy((b) => ({ ...b, [s.id]: true }));
    try {
      await api[action](s.id);
      toast(action === 'start' ? `${s.name} is starting` : `${s.name} is stopping`, 'ok');
      await load();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy((b) => ({ ...b, [s.id]: false }));
    }
  };

  const online = servers?.filter((s) => s.status.state === 'online').length ?? 0;
  const players = servers?.reduce((n, s) => n + (s.players?.online ?? 0), 0) ?? 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Servers</h1>
          <p>
            {servers ? `${servers.length} server${servers.length !== 1 ? 's' : ''} · ${online} online · ${players} player${players !== 1 ? 's' : ''}` : 'Loading…'}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus /> New server</button>
      </div>

      {!servers && (
        <div className="grid">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 190 }} />)}
        </div>
      )}

      {servers && servers.length === 0 && (
        <div className="empty">
          <h3>No servers yet</h3>
          <div>Create your first server to get started.</div>
        </div>
      )}

      {servers && servers.length > 0 && (
        <div className="grid">
          {servers.map((s) => (
            <ServerCard key={s.id} server={s} publicHost={meta?.publicHost || ''} busy={!!busy[s.id]} onOpen={() => onOpen(s.id)} onAct={(a) => act(s, a)} />
          ))}
        </div>
      )}

      {creating && (
        <CreateModal
          meta={meta}
          onClose={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); load(); onOpen(id); }}
        />
      )}
    </div>
  );
}

function ServerCard({ server: s, publicHost, busy, onOpen, onAct }: { server: Server; publicHost: string; busy: boolean; onOpen: () => void; onAct: (a: 'start' | 'stop') => void }) {
  const running = s.status.state !== 'offline';
  const addr = `${publicHost || window.location.hostname}:${s.port}`;
  return (
    <div className="card server-card" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="head">
        <div>
          <h3>{s.name}</h3>
          {s.savingAlert && <div className="alert err">Check auto-saving immediately</div>}
          <div className="sub">
            <span className="chip">{s.type}</span>
            <span className="chip mono">{s.version}</span>
            {s.status.configDirty && <span className="chip" title="Configuration changed — restart required" style={{ color: 'var(--warn)' }}>restart required</span>}
          </div>
        </div>
        <StatusBadge state={s.status.state} />
      </div>
      <div className="metrics">
        <div className="metric">
          <div className="k">Players</div>
          <div className="v">{s.players ? `${s.players.online} / ${s.players.max || s.maxPlayers}` : `— / ${s.maxPlayers}`}</div>
        </div>
        <div className="metric">
          <div className="k">CPU</div>
          <div className="v">{s.stats ? `${s.stats.cpuPercent.toFixed(0)} %` : '—'}</div>
        </div>
        <div className="metric">
          <div className="k">RAM</div>
          <div className="v">{s.stats ? formatBytes(s.stats.memUsage) : `— / ${s.memory}`}</div>
        </div>
      </div>
      <div className="foot" onClick={(e) => e.stopPropagation()}>
        <span className="addr">{addr}</span>
        <div className="row">
          {s.players && s.players.online > 0 && (
            <span className="chip" title={s.players.players.join(', ')}><Users width={11} height={11} /> {s.players.online}</span>
          )}
          {running ? (
            <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => onAct('stop')}>{busy ? <Spinner /> : <Stop />} Stop</button>
          ) : (
            <button className="btn btn-sm btn-ok" disabled={busy} onClick={() => onAct('start')}>{busy ? <Spinner /> : <Play />} Start</button>
          )}
        </div>
      </div>
    </div>
  );
}

function CreateModal({ meta, onClose, onCreated }: { meta: Meta | null; onClose: () => void; onCreated: (id: string) => void }) {
  const [values, setValues] = useState<ServerFormValues>(() => defaultValues(meta));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (meta?.suggestedPort) setValues((v) => ({ ...v, port: meta.suggestedPort! }));
  }, [meta]);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const created = await api.createServer(toPayload(values));
      onCreated(created.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New server"
      onClose={onClose}
      footer={<>
        {error && <div className="alert err" style={{ marginRight: 'auto' }}>{error}</div>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || values.name.trim().length < 2} onClick={submit}>
          {busy ? <Spinner /> : <Plus />} Create server
        </button>
      </>}
    >
      <ServerForm values={values} onChange={setValues} mode="create" />
    </Modal>
  );
}
