import { MapSettings } from '../components/MapSettings';
import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes, uptime, type Meta, type Server } from '../api';
import {
  Back,
  Copy,
  Download,
  Globe,
  Package,
  Play,
  Power,
  Restart,
  Settings as SettingsIcon,
  Stop,
  Terminal,
  Trash,
} from '../components/Icons';
import { World } from '../components/World';
import { Check, Spinner, StatusBadge, useConfirm, useToast } from '../components/ui';
import { Console } from '../components/Console';
import { Mods } from '../components/Mods';
import { ServerForm, fromServer, toPayload, type ServerFormValues } from '../components/ServerForm';

type Tab = 'map' | 'chat' | 'console' | 'mods' | 'world' | 'settings';

interface Props {
  id: string;
  onBack: () => void;
}

export function ServerPage({ id, onBack }: Props) {
  const [server, setServer] = useState<Server | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState<Tab>(location.hash.endsWith('/world') ? 'world' : 'console');
  const [busy, setBusy] = useState<string | null>(null);
  const [modCount, setModCount] = useState(0);
  const toast = useToast();
  const { confirm, confirmElement } = useConfirm();

  const load = useCallback(async () => {
    try {
      setServer(await api.server(id));
    } catch (err) {
      toast((err as Error).message, 'err');
      onBack();
    }
  }, [id, toast, onBack]);

  useEffect(() => {
    load();
    api
      .meta()
      .then(setMeta)
      .catch(() => {});
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!server || !['FABRIC', 'FORGE', 'NEOFORGE'].includes(server.type)) return;
    api
      .mods(id)
      .then((r) => setModCount(r.mods.filter((m) => m.enabled).length))
      .catch(() => {});
  }, [id, tab, server?.type]);

  const act = async (action: 'start' | 'stop' | 'restart' | 'kill') => {
    if (
      action === 'kill' &&
      !(await confirm('Force stop', 'The process will be killed without a clean world save. Continue?', true))
    )
      return;
    setBusy(action);
    try {
      await api[action](id);
      await load();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!server) return;
    const ok = await confirm(
      'Delete server',
      <>
        The container for <b>{server.name}</b> will be removed. Its files (world, mods) will be archived under{' '}
        <code className="mono">.deleted-{server.id}-*</code> and can be restored manually.
      </>,
      true,
    );
    if (!ok) return;
    try {
      await api.deleteServer(id, false);
      toast(`${server.name} deleted`, 'ok');
      onBack();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  if (!server) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 40, width: 320, marginBottom: 20 }} />
        <div className="skeleton" style={{ height: 480 }} />
      </div>
    );
  }

  const running = server.status.state !== 'offline';
  const modded = ['FABRIC', 'FORGE', 'NEOFORGE'].includes(server.type);
  const addr = `${meta?.publicHost || window.location.hostname}:${server.port}`;
  const memPct = server.stats?.memLimit ? Math.min(100, (server.stats.memUsage / server.stats.memLimit) * 100) : 0;

  return (
    <div className="page">
      <button className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginBottom: 14, marginLeft: -8 }}>
        <Back /> Servers
      </button>

      <div className="server-head">
        <div className="title">
          <div>
            <div className="row">
              <h1>{server.name}</h1>
              <StatusBadge state={server.status.state} />
            </div>
            <div className="meta">
              <span className="chip">{server.type === 'NEOFORGE' ? 'NeoForge' : server.type}</span>
              <span className="chip mono">{server.version}</span>
              {server.type === 'NEOFORGE' ? (
                <span className="chip mono" title="NeoForge version">
                  {server.loaderVersion || server.runtime?.installed || 'Auto'}
                </span>
              ) : (
                server.loaderVersion && <span className="chip mono">{server.loaderVersion}</span>
              )}
              {server.runtime && <span className="chip mono">Java {server.runtime.java}</span>}
              <span className="chip mono">{server.memory}</span>
              <button
                className="chip mono"
                style={{ cursor: 'pointer' }}
                title="Copy address"
                onClick={() => {
                  navigator.clipboard.writeText(addr);
                  toast('Address copied', 'ok');
                }}
              >
                {addr} <Copy width={11} height={11} />
              </button>
              {server.status.configDirty && (
                <span className="chip" style={{ color: 'var(--warn)' }}>
                  configuration changed — restart required
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="actions">
          {modded && modCount > 0 && (
            <a
              className="btn btn-ghost"
              href={api.modsDownloadUrl(id)}
              title={`Download the ${modCount} enabled mods as a zip, ready for clients / launchers`}
            >
              <Download /> Client mods
            </a>
          )}
          {running ? (
            <>
              <button className="btn" disabled={!!busy} onClick={() => act('restart')}>
                {busy === 'restart' ? <Spinner /> : <Restart />} Restart
              </button>
              <button className="btn btn-danger" disabled={!!busy} onClick={() => act('stop')}>
                {busy === 'stop' ? <Spinner /> : <Stop />} Stop
              </button>
              <button
                className="btn btn-ghost btn-icon"
                title="Force stop"
                disabled={!!busy}
                onClick={() => act('kill')}
              >
                <Power />
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-primary" disabled={!!busy} onClick={() => act('start')}>
                {busy === 'start' ? <Spinner /> : <Play />} Start
              </button>
              <button className="btn btn-ghost btn-icon btn-danger" title="Delete server" onClick={remove}>
                <Trash />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="stat-row">
        <div className="card stat">
          <div className="k">Players</div>
          <div className="v">
            {server.players ? server.players.online : '—'}
            <small>/ {server.players?.max || server.maxPlayers}</small>
          </div>
          <div className="bar">
            <i
              style={{
                width: `${server.players ? (server.players.online / (server.players.max || server.maxPlayers)) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
        <div className="card stat">
          <div className="k">CPU</div>
          <div className="v">
            {server.stats ? server.stats.cpuPercent.toFixed(1) : '—'}
            <small>%</small>
          </div>
          <div className="bar">
            <i style={{ width: `${Math.min(100, server.stats?.cpuPercent ?? 0)}%` }} />
          </div>
        </div>
        <div className="card stat">
          <div className="k">Memory</div>
          <div className="v">
            {server.stats ? formatBytes(server.stats.memUsage) : '—'}
            <small>Xmx {server.memory}</small>
          </div>
          <div className="bar">
            <i style={{ width: `${memPct}%` }} />
          </div>
        </div>
        <div className="card stat">
          <div className="k">Uptime</div>
          <div className="v">{uptime(server.status.startedAt)}</div>
          <div className="bar">
            <i style={{ width: running ? '100%' : '0%' }} />
          </div>
        </div>
      </div>

      {server.savingAlert && (
        <div role="alert" className="alert err">
          Critical · Auto-saving may be disabled. Check save-on in the console. Recovery retries every minute.
        </div>
      )}
      <div className="tabs">
        <button className={`tab ${tab === 'console' ? 'active' : ''}`} onClick={() => setTab('console')}>
          <Terminal /> Console
        </button>
        <button className={`tab ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 4h18v13H9l-6 4z" />
          </svg>{' '}
          Chat
        </button>
        <button className={`tab ${tab === 'mods' ? 'active' : ''}`} onClick={() => setTab('mods')}>
          <Package /> Mods
        </button>
        <button className={`tab ${tab === 'world' ? 'active' : ''}`} onClick={() => setTab('world')}>
          <Globe /> World
        </button>
        <button className={`tab ${tab === 'map' ? 'active' : ''}`} onClick={() => setTab('map')}>
          <Globe /> Dynamic Maps
        </button>
        <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
          <SettingsIcon /> Settings
        </button>
      </div>

      {tab === 'console' && <Console serverId={id} running={running} />}
      {tab === 'chat' && <Console key={id + 'chat'} chat serverId={id} running={server.status.state === 'online'} />}
      {tab === 'mods' && <Mods server={server} meta={meta} onChanged={load} />}
      {tab === 'world' && <World server={server} onChanged={load} />}
      {tab === 'map' && <MapSettings key={id} id={id} />}
      {tab === 'settings' && <SettingsTab server={server} onSaved={load} onDelete={remove} />}

      {confirmElement}
    </div>
  );
}

function SettingsTab({ server, onSaved, onDelete }: { server: Server; onSaved: () => void; onDelete: () => void }) {
  const [values, setValues] = useState<ServerFormValues>(() => fromServer(server));
  const [busy, setBusy] = useState(false);
  const [purge, setPurge] = useState(false);
  const toast = useToast();
  const { confirm, confirmElement } = useConfirm();

  useEffect(() => {
    setValues(fromServer(server));
  }, [server.updatedAt, server.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (
      server.version !== values.version ||
      server.type !== values.type ||
      server.loaderVersion !== values.loaderVersion
    ) {
      if (server.status.state !== 'offline') return toast('Stop the server before changing versions', 'err');
      if (
        !(await confirm(
          'Change server version',
          <>
            Use {values.type} {values.loaderVersion} on Minecraft {values.version}? The panel will back up the existing
            world first. Check installed mods before restarting.
          </>,
        ))
      )
        return;
    }
    setBusy(true);
    try {
      await api.updateServer(server.id, toPayload(values));
      toast(server.status.state === 'offline' ? 'Settings saved' : 'Saved — restart the server to apply', 'ok');
      onSaved();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const purgeDelete = async () => {
    const ok = await confirm(
      'Permanent deletion',
      <>
        Delete <b>{server.name}</b> and <b>all of its files</b> (world, mods, configuration)? This cannot be undone.
      </>,
      true,
    );
    if (!ok) return;
    try {
      await api.deleteServer(server.id, true);
      toast('Server and data deleted', 'ok');
      onDelete();
      window.location.hash = '';
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  return (
    <>
      <div className="card card-pad">
        <ServerForm values={values} onChange={setValues} mode="edit" />
        <div className="row between mt" style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <span className="muted" style={{ fontSize: 12 }}>
            ID <code className="mono">{server.id}</code> · container <code className="mono">{server.status.containerName}</code> ·
            folder <code className="mono">servers/{server.id}/</code>
          </span>
          <button className="btn btn-primary" disabled={busy} onClick={save}>
            {busy ? <Spinner /> : null} Save
          </button>
        </div>
      </div>

      <div className="card card-pad mt" style={{ borderColor: 'rgba(248,113,113,0.25)' }}>
        <h4 style={{ margin: '0 0 6px', color: 'var(--err)', fontSize: 13 }}>Danger zone</h4>
        <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
          Deleting the server removes its container. Tick the box to also delete the world and mods.
        </p>
        <div className="row wrap" style={{ gap: 12 }}>
          <Check label="Also delete data (world, mods)" checked={purge} onChange={setPurge} />
          <button
            className="btn btn-danger"
            disabled={server.status.state !== 'offline'}
            onClick={purge ? purgeDelete : onDelete}
          >
            <Trash /> {purge ? 'Delete permanently' : 'Delete server'}
          </button>
          {server.status.state !== 'offline' && (
            <span className="muted" style={{ fontSize: 12 }}>
              Stop the server before deleting it.
            </span>
          )}
        </div>
      </div>
      {confirmElement}
    </>
  );
}
