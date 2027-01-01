import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { api, formatBytes, formatNumber, type Meta, type ModFile, type ModrinthHit, type Server } from '../api';
import { ModDetail } from './ModDetail';
import { ModpackImport } from './ModpackImport';
import { Cube, Download, Eye, EyeOff, Package, Search, Trash, Upload } from './Icons';
import { Spinner, useConfirm, useToast } from './ui';

export function Mods({ server, meta, onChanged }: { server: Server; meta: Meta | null; onChanged: () => void }) {
  const [mods, setMods] = useState<ModFile[] | null>(null);
  const [modded, setModded] = useState(true);
  const [loader, setLoader] = useState('');
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const { confirm, confirmElement } = useConfirm();

  const load = useCallback(async () => {
    try {
      const r = await api.mods(server.id);
      setMods(r.mods);
      setModded(r.modded);
      setLoader(r.loader);
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  }, [server.id, toast]);

  useEffect(() => { load(); }, [load]);

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.name.toLowerCase().endsWith('.jar'));
    if (list.length === 0) return toast('Only .jar files are accepted', 'err');
    setUploading(true);
    try {
      const r = await api.uploadMods(server.id, list);
      toast(`${r.saved.length} mod${r.saved.length !== 1 ? 's' : ''} added`, 'ok');
      await load();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
  };

  const withBusy = async (key: string, fn: () => Promise<unknown>) => {
    setBusy((b) => ({ ...b, [key]: true }));
    try {
      await fn();
      await load();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  };

  const remove = async (m: ModFile) => {
    if (!(await confirm('Delete mod', <>Remove <b className="mono">{m.file}</b> from the server?</>, true))) return;
    withBusy(m.file, () => api.deleteMod(server.id, m.file));
  };

  const installed = new Set((mods ?? []).map((m) => m.file.replace(/\.disabled$/, '').toLowerCase()));
  const enabledCount = (mods ?? []).filter((m) => m.enabled).length;
  const reloadAll = () => { load(); onChanged(); };

  return (
    <>
      {!modded && (
        <div className="alert warn" style={{ marginBottom: 16 }}>
          This server is of type <b>{server.type}</b> and does not load mods. Create a Fabric, Forge or NeoForge server to install some.
        </div>
      )}
      {server.status.state !== 'offline' && modded && (
        <div className="alert warn" style={{ marginBottom: 16 }}>
          Mod changes take effect on the next server restart.
        </div>
      )}
      <div className="mods-layout">
        <div className="card">
          <div className="section-head">
            <h3>Installed mods<span className="count">{mods ? mods.length : ''}</span></h3>
            <div className="row" style={{ gap: 8 }}>
              <span className="chip mono">{loader} · {server.version}</span>
              {modded && (
                <a
                  className={`btn btn-sm ${enabledCount ? '' : 'disabled'}`}
                  href={enabledCount ? api.modsDownloadUrl(server.id) : undefined}
                  aria-disabled={!enabledCount}
                  title="Download every enabled mod as a zip, ready for clients / launchers"
                >
                  <Download /> Client pack (.zip)
                </a>
              )}
            </div>
          </div>
          {modded && enabledCount > 0 && (
            <div className="hint" style={{ padding: '0 14px 12px', color: 'var(--text-3)', fontSize: 12.5 }}>
              The client pack contains exactly the {enabledCount} enabled mod{enabledCount !== 1 ? 's' : ''} above plus a <span className="mono">MODLIST.txt</span> — extract it into the launcher instance's <span className="mono">mods/</span> folder ({loader} {server.version}).
            </div>
          )}
          {modded && (
            <div
              className={`dropzone ${over ? 'over' : ''}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <input ref={fileRef} type="file" accept=".jar" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
              {uploading ? <span className="row" style={{ justifyContent: 'center' }}><Spinner /> Uploading…</span> : (
                <><Upload style={{ display: 'block', margin: '0 auto 6px' }} /><strong>Drop your .jar files here</strong> or click to browse · 200 MB max per file</>
              )}
            </div>
          )}
          {!mods && <div className="list"><div className="skeleton" style={{ height: 48 }} /></div>}
          {mods && mods.length === 0 && <div className="empty" style={{ margin: 14, padding: 36 }}>No mods installed</div>}
          {mods && mods.length > 0 && (
            <ul className="list">
              {mods.map((m) => (
                <li key={m.file} className="list-item">
                  <div className="icon"><Package /></div>
                  <div className="body">
                    <div className={`name mono ${m.enabled ? '' : 'disabled'}`}><span className="t">{m.file.replace(/\.disabled$/, '')}</span></div>
                    <div className="desc">{formatBytes(m.size)} · {new Date(m.modifiedAt).toLocaleDateString('en-GB')}{!m.enabled && ' · disabled'}</div>
                  </div>
                  <div className="acts">
                    <button className="btn btn-sm btn-icon btn-ghost" title={m.enabled ? 'Disable' : 'Enable'} disabled={busy[m.file]} onClick={() => withBusy(m.file, () => api.toggleMod(server.id, m.file, !m.enabled))}>
                      {m.enabled ? <Eye /> : <EyeOff />}
                    </button>
                    <button className="btn btn-sm btn-icon btn-ghost btn-danger" title="Delete" disabled={busy[m.file]} onClick={() => remove(m)}>
                      {busy[m.file] ? <Spinner /> : <Trash />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {modded && (
          <ModrinthPanel server={server} loader={loader} installed={installed} onInstalled={load} />
        )}
      </div>
      <div className="mt">
        <ModpackImport server={server} meta={meta} onDone={reloadAll} />
      </div>
      {confirmElement}
    </>
  );
}

function ModrinthPanel({ server, loader, installed, onInstalled }: { server: Server; loader: string; installed: Set<string>; onInstalled: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ModrinthHit[] | null>(null);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [installing, setInstalling] = useState<Record<string, boolean>>({});
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<ModrinthHit | null>(null);
  const toast = useToast();

  const search = useCallback(async (query: string) => {
    if (!loader) return;
    setSearching(true);
    try {
      const r = await api.searchModrinth(query, loader, server.version);
      setHits(r.hits);
      setTotal(r.total);
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setSearching(false);
    }
  }, [loader, server.version, toast]);

  useEffect(() => {
    const t = setTimeout(() => search(q), q ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, search]);

  const install = async (h: ModrinthHit) => {
    setInstalling((s) => ({ ...s, [h.projectId]: true }));
    try {
      const r = await api.installModrinth(server.id, h.projectId);
      setInstalledIds((s) => new Set(s).add(h.projectId));
      toast(`${h.title} ${r.installed.version} installed`, 'ok');
      if (r.requiredDependencies.length) {
        toast(`${h.title} requires ${r.requiredDependencies.length} dependenc${r.requiredDependencies.length === 1 ? 'y' : 'ies'}: installing automatically…`);
        for (const dep of r.requiredDependencies) {
          try {
            const d = await api.installModrinth(server.id, dep);
            toast(`Dependency ${d.installed.file} installed`, 'ok');
          } catch (err) {
            toast(`Dependency ${dep}: ${(err as Error).message}`, 'err');
          }
        }
      }
      onInstalled();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setInstalling((s) => ({ ...s, [h.projectId]: false }));
    }
  };

  return (
    <div className="card">
      <div className="section-head">
        <h3>Modrinth<span className="count">{hits ? `${formatNumber(total)} results` : ''}</span></h3>
        <span className="chip mono">{loader} · {server.version}</span>
      </div>
      <div className="search-bar">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search style={{ position: 'absolute', left: 11, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search mods (Sodium, JEI, Create…)" />
        </div>
        {searching && <span className="row"><Spinner /></span>}
      </div>
      {!hits && <div className="list"><div className="skeleton" style={{ height: 48 }} /></div>}
      {hits && hits.length === 0 && <div className="empty" style={{ margin: 14, padding: 36 }}>No results for {loader} {server.version}</div>}
      {hits && hits.length > 0 && (
        <ul className="list" style={{ maxHeight: 560, overflowY: 'auto' }}>
          {hits.map((h) => {
            const done = installedIds.has(h.projectId) || installed.has(`${h.slug}.jar`);
            const clientOnly = h.serverSide === 'unsupported';
            return (
              <li key={h.projectId} className="list-item">
                <div className="icon" onClick={() => setDetail(h)} style={{ cursor: 'pointer' }}>{h.icon ? <img src={h.icon} alt="" loading="lazy" /> : <Cube />}</div>
                <div className="body">
                  <div className="name">
                    <button className="linkbtn t" onClick={() => setDetail(h)} title="Details">{h.title}</button>
                    <span className="muted author" style={{ fontWeight: 400 }}>· {h.author}</span>
                    {clientOnly && <span className="chip" style={{ color: 'var(--warn)' }}>client only</span>}
                  </div>
                  <div className="desc">{h.description}</div>
                </div>
                <span className="chip" title="Downloads"><Download width={11} height={11} /> {formatNumber(h.downloads)}</span>
                <button className={`btn btn-sm ${done ? '' : 'btn-primary'}`} disabled={installing[h.projectId] || done} onClick={() => install(h)} style={{ opacity: 1 }}>
                  {installing[h.projectId] ? <Spinner /> : done ? 'Installed' : 'Install'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {detail && (
        <ModDetail
          projectId={detail.projectId}
          serverId={server.id}
          loader={loader}
          version={server.version}
          installedFiles={installed}
          onClose={() => setDetail(null)}
          onInstalled={() => { setInstalledIds((s) => new Set(s).add(detail.projectId)); onInstalled(); }}
        />
      )}
    </div>
  );
}
