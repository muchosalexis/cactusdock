import { Drive } from './Drive';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { api, formatBytes, formatDate, type Backup, type Job, type Server, type WorldInfo } from '../api';
import { Download, Plus, Restart, Trash, Upload } from './Icons';
import { JobProgress } from './JobProgress';
import { Check, Field, Modal, Spinner, useConfirm, useToast } from './ui';

export function World({ server, onChanged }: { server: Server; onChanged: () => void }) {
  const [info, setInfo] = useState<WorldInfo | null>(null);
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [job, setJob] = useState<{ job: Job; title: string } | null>(null);
  const toast = useToast();
  const { confirm, confirmElement } = useConfirm();
  const offline = server.status.state === 'offline';

  const load = useCallback(async () => {
    try {
      const [w, b] = await Promise.all([api.world(server.id), api.backups(server.id)]);
      setInfo(w);
      setBackups(b);
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  }, [server.id, toast]);

  useEffect(() => {
    load();
  }, [load, server.status.state]);

  const runJob = (title: string) => async (fn: () => Promise<Job>) => {
    try {
      setJob({ job: await fn(), title });
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  return (
    <>
      <div className="mods-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <WorldCard server={server} info={info} offline={offline} onJob={runJob} confirm={confirm} onReload={load} />
          <Drive key={server.id} id={server.id} backups={backups} offline={offline} onJob={runJob} />
          <GenerationCard
            server={server}
            info={info}
            offline={offline}
            onJob={runJob}
            confirm={confirm}
            onChanged={onChanged}
          />
        </div>
        <BackupsCard
          server={server}
          info={info}
          backups={backups}
          offline={offline}
          onJob={runJob}
          confirm={confirm}
          onReload={() => {
            load();
            onChanged();
          }}
        />
      </div>
      {job && (
        <JobProgress
          job={job.job}
          title={job.title}
          onClose={() => {
            setJob(null);
            load();
            onChanged();
          }}
        />
      )}
      {confirmElement}
    </>
  );
}

type RunJob = (title: string) => (fn: () => Promise<Job>) => Promise<void>;
type Confirm = (title: string, text: React.ReactNode, danger?: boolean) => Promise<boolean>;

function WorldCard({
  server,
  info,
  offline,
  onJob,
  confirm,
  onReload,
}: {
  server: Server;
  info: WorldInfo | null;
  offline: boolean;
  onJob: RunJob;
  confirm: Confirm;
  onReload: () => void;
}) {
  const [over, setOver] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const upload = async (file: File) => {
    if (!/\.zip$/i.test(file.name)) return toast('Drop a .zip archive containing level.dat', 'err');
    if (
      !(await confirm(
        'Replace world',
        <>
          The current world <b>{info?.levelName}</b> will be deleted and replaced by <b className="mono">{file.name}</b>
          . Make a backup first if needed.
        </>,
        true,
      ))
    )
      return;
    setPct(0);
    try {
      const j = await api.uploadWorld(server.id, file, setPct);
      await onJob('World upload')(async () => j);
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setPct(null);
      onReload();
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]);
  };

  return (
    <div className="card">
      <div className="section-head">
        <h3>World</h3>
        {info && <span className="chip mono">{info.levelName}</span>}
      </div>
      <div className="card-pad" style={{ paddingTop: 14 }}>
        {!info && <div className="skeleton" style={{ height: 60 }} />}
        {info && (
          <div className="kv">
            <div>
              <span className="k">Status</span>
              <span className="v">{info.exists ? 'Generated' : 'Not generated yet'}</span>
            </div>
            <div>
              <span className="k">Size</span>
              <span className="v">{info.exists ? formatBytes(info.size) : '—'}</span>
            </div>
            <div>
              <span className="k">Seed</span>
              <span className="v mono">
                {info.liveSeed ?? (info.configuredSeed || (info.exists ? 'start the server to read it' : 'random'))}
              </span>
            </div>
            <div>
              <span className="k">World type</span>
              <span className="v">{info.levelTypes.find((t) => t.id === info.levelType)?.label ?? info.levelType}</span>
            </div>
            <div>
              <span className="k">Last saved</span>
              <span className="v">{info.modifiedAt ? formatDate(info.modifiedAt) : '—'}</span>
            </div>
            <div>
              <span className="k">Folders</span>
              <span className="v mono">{info.dirs.join(', ') || '—'}</span>
            </div>
          </div>
        )}
        <div className="row wrap mt" style={{ gap: 8 }}>
          <a
            className={`btn ${info?.exists ? '' : 'disabled'}`}
            href={info?.exists ? api.worldDownloadUrl(server.id) : undefined}
            aria-disabled={!info?.exists}
          >
            <Download /> Download world (.zip)
          </a>
        </div>
        <div
          className={`dropzone ${over ? 'over' : ''}`}
          style={{ margin: '14px 0 0', opacity: offline ? 1 : 0.5, pointerEvents: offline ? 'auto' : 'none' }}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".zip"
            hidden
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          {pct !== null ? (
            <>
              <span className="row" style={{ justifyContent: 'center' }}>
                <Spinner /> Uploading… {pct.toFixed(0)}%
              </span>
              <div className="bar">
                <i style={{ width: `${pct}%` }} />
              </div>
            </>
          ) : (
            <>
              <Upload style={{ display: 'block', margin: '0 auto 6px' }} />
              <strong>Drop a world .zip</strong> to replace the current one{offline ? '' : ' (stop the server first)'}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GenerationCard({
  server,
  info,
  offline,
  onJob,
  confirm,
  onChanged,
}: {
  server: Server;
  info: WorldInfo | null;
  offline: boolean;
  onJob: RunJob;
  confirm: Confirm;
  onChanged: () => void;
}) {
  const [seed, setSeed] = useState(server.seed);
  const [levelType, setLevelType] = useState(server.levelType);
  const [backupFirst, setBackupFirst] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setSeed(server.seed);
    setLevelType(server.levelType);
  }, [server.seed, server.levelType]);

  const dirty = seed !== server.seed || levelType !== server.levelType;

  const save = async () => {
    setSaving(true);
    try {
      await api.updateServer(server.id, { seed, levelType });
      toast('Saved — applies to the next world generation', 'ok');
      onChanged();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const regenerate = async () => {
    const ok = await confirm(
      'Regenerate world',
      <>
        The world <b>{info?.levelName}</b> will be deleted{backupFirst ? ' after a backup is taken' : ''}. A new one
        will be generated on next start
        {seed ? (
          <>
            {' '}
            with seed <b className="mono">{seed}</b>
          </>
        ) : (
          ' with a random seed'
        )}{' '}
        ({info?.levelTypes.find((t) => t.id === levelType)?.label}).
      </>,
      true,
    );
    if (!ok) return;
    await onJob('World regeneration')(() =>
      api.regenerateWorld(server.id, { seed, levelType, backupFirst: backupFirst && Boolean(info?.exists) }),
    );
  };

  return (
    <div className="card">
      <div className="section-head">
        <h3>Generation</h3>
      </div>
      <div className="card-pad" style={{ paddingTop: 14 }}>
        <div className="form-grid">
          <Field label="Seed" hint="Empty = random. Only used when a new world is generated.">
            <input className="input mono" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random" />
          </Field>
          <Field label="World type">
            <select className="select" value={levelType} onChange={(e) => setLevelType(e.target.value)}>
              {(info?.levelTypes ?? [{ id: 'minecraft:normal', label: 'Default' }]).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="row between wrap mt" style={{ gap: 8 }}>
          <Check label="Back up the current world first" checked={backupFirst} onChange={setBackupFirst} />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={!dirty || saving} onClick={save}>
              {saving ? <Spinner /> : null} Save
            </button>
            <button
              className="btn btn-danger"
              disabled={!offline}
              onClick={regenerate}
              title={offline ? '' : 'Stop the server first'}
            >
              <Restart /> Regenerate world
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function BackupsCard({
  server,
  info,
  backups,
  offline,
  onJob,
  confirm,
  onReload,
}: {
  server: Server;
  info: WorldInfo | null;
  backups: Backup[] | null;
  offline: boolean;
  onJob: RunJob;
  confirm: Confirm;
  onReload: () => void;
}) {
  const [settings, setSettings] = useState(server.backups);
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [renaming, setRenaming] = useState<Backup | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    setSettings(server.backups);
  }, [server.id, server.backups.enabled, server.backups.intervalMinutes]);
  const dirty = JSON.stringify(settings) !== JSON.stringify(server.backups);

  const save = async () => {
    setSaving(true);
    try {
      await api.updateServer(server.id, { backups: settings });
      toast('Backup schedule saved', 'ok');
      onReload();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const restore = async (b: Backup) => {
    if (
      !(await confirm(
        'Restore backup',
        <>
          The current world will be replaced by backup <b className="mono">{b.name}</b> ({formatBytes(b.size)},{' '}
          {formatDate(b.createdAt)}).
        </>,
        true,
      ))
    )
      return;
    await onJob('Restore backup')(() => api.restoreBackup(server.id, b.name));
  };

  const remove = async (b: Backup) => {
    if (
      !(await confirm(
        'Delete backup',
        <>
          Delete <b className="mono">{b.name}</b>? This cannot be undone.
        </>,
        true,
      ))
    )
      return;
    setBusy(b.name);
    try {
      await api.deleteBackup(server.id, b.name);
      onReload();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const total = (backups ?? []).reduce((n, b) => n + b.size, 0);

  return (
    <div className="card">
      <div className="section-head">
        <h3>
          Backups<span className="count">{backups ? `${backups.length} · ${formatBytes(total)}` : ''}</span>
        </h3>
        <button className="btn btn-sm btn-primary" disabled={!info?.exists} onClick={() => setNaming(true)}>
          <Plus /> Back up now
        </button>
      </div>

      <div className="card-pad" style={{ paddingTop: 14, borderBottom: '1px solid var(--border)' }}>
        <div className="form-grid" style={{ gridTemplateColumns: 'auto 1fr', alignItems: 'end' }}>
          <Check
            label="Automatic"
            hint="While the server is online"
            checked={settings.enabled}
            onChange={(v) => setSettings({ ...settings, enabled: v })}
          />
          <Field label="Every (minutes)">
            <input
              className="input"
              type="number"
              min={5}
              max={10080}
              value={settings.intervalMinutes}
              onChange={(e) => setSettings({ ...settings, intervalMinutes: Number(e.target.value) })}
            />
          </Field>
        </div>
        <div className="row between mt" style={{ gap: 8 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            Each location keeps the five most recent regular backups, including manual copies. Automatic backups also
            keep one midnight snapshot per day for seven days (server time).
          </span>
          <button className="btn" disabled={!dirty || saving} onClick={save}>
            {saving ? <Spinner /> : null} Save
          </button>
        </div>
      </div>

      {!backups && (
        <div className="list">
          <div className="skeleton" style={{ height: 48 }} />
        </div>
      )}
      {backups && backups.length === 0 && (
        <div className="empty" style={{ margin: 14, padding: 30 }}>
          No backups yet
        </div>
      )}
      {backups && backups.length > 0 && (
        <ul className="list" style={{ maxHeight: 520, overflowY: 'auto' }}>
          {backups.map((b) => (
            <li key={b.name} className="list-item">
              <div className="body">
                <div className="name">
                  <button className="linkbtn t mono" onClick={() => setRenaming(b)} title="Rename">
                    {b.name}
                  </button>
                  {b.daily && <span className="chip">daily</span>}
                  {b.auto && <span className="chip">auto</span>}
                </div>
                <div className="desc">
                  {formatBytes(b.size)} · {formatDate(b.createdAt)}
                </div>
              </div>
              <div className="acts always">
                <a
                  className="btn btn-sm btn-icon btn-ghost"
                  title="Download"
                  href={api.backupDownloadUrl(server.id, b.name)}
                >
                  <Download />
                </a>
                <button
                  className="btn btn-sm btn-ghost"
                  title={offline ? 'Restore' : 'Stop the server to restore'}
                  disabled={!offline || busy !== null}
                  onClick={() => restore(b)}
                >
                  <Restart /> Restore
                </button>
                <button
                  className="btn btn-sm btn-icon btn-ghost btn-danger"
                  title="Delete"
                  disabled={busy !== null}
                  onClick={() => remove(b)}
                >
                  {busy === b.name ? <Spinner /> : <Trash />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {naming && (
        <NameModal
          title="Create backup"
          initial={`manual-${new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')}`}
          onClose={() => setNaming(false)}
          onSubmit={async (name) => {
            setNaming(false);
            await onJob('Backup')(() => api.createBackup(server.id, name));
          }}
        />
      )}
      {renaming && (
        <NameModal
          title="Rename backup"
          initial={renaming.name}
          onClose={() => setRenaming(null)}
          onSubmit={async (name) => {
            try {
              await api.renameBackup(server.id, renaming.name, name);
              setRenaming(null);
              onReload();
            } catch (err) {
              toast((err as Error).message, 'err');
            }
          }}
        />
      )}
    </div>
  );
}

function NameModal({
  title,
  initial,
  onClose,
  onSubmit,
}: {
  title: string;
  initial: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const valid = /^[\w.\- ]{1,80}$/.test(name) && !name.startsWith('.');
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!valid} onClick={() => onSubmit(name.trim())}>
            OK
          </button>
        </>
      }
    >
      <Field label="Name" hint="Letters, digits, spaces, . _ -">
        <input
          className="input mono"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && valid && onSubmit(name.trim())}
          autoFocus
        />
      </Field>
    </Modal>
  );
}
