import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  api,
  formatBytes,
  formatDate,
  formatNumber,
  type Job,
  type Meta,
  type ModpackFile,
  type ModpackHit,
  type ModpackResult,
  type Provider,
  type Server,
} from '../api';
import { Cube, Download, Package, Search, Upload } from './Icons';
import { JobProgress } from './JobProgress';
import { Check, Modal, Spinner, useToast } from './ui';

interface Props {
  server: Server;
  meta: Meta | null;
  onDone: () => void;
}

export function ModpackImport({ server, meta, onDone }: Props) {
  const [provider, setProvider] = useState<Provider>('modrinth');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ModpackHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [selected, setSelected] = useState<ModpackHit | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [replace, setReplace] = useState(true);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const offline = server.status.state === 'offline';
  const [filterNeo, setFilterNeo] = useState(true);
  const match = server.type === 'NEOFORGE' && filterNeo;
  const cfEnabled = Boolean(meta?.curseforge);

  const search = useCallback(
    async (query: string, prov: Provider) => {
      if (prov === 'curseforge' && !cfEnabled) return setHits([]);
      setSearching(true);
      try {
        const r = await api.searchModpacks(prov, query, match ? server.version : '', match ? 'neoforge' : '');
        setHits(r.hits);
      } catch (err) {
        toast((err as Error).message, 'err');
      } finally {
        setSearching(false);
      }
    },
    [cfEnabled, toast, match, server.version],
  );

  useEffect(() => {
    const isRef = provider === 'curseforge' && (/^\d+$/.test(q.trim()) || /curseforge\.com\//.test(q));
    if (isRef) return;
    const t = setTimeout(() => search(q, provider), q ? 400 : 0);
    return () => clearTimeout(t);
  }, [q, provider, search]);

  const resolveRef = async () => {
    setResolving(true);
    try {
      setSelected(await api.resolveCurseForge(q.trim()));
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setResolving(false);
    }
  };

  const upload = async (file: File) => {
    if (!/\.(zip|mrpack)$/i.test(file.name))
      return toast('Drop a .zip (CurseForge export) or .mrpack (Modrinth) file', 'err');
    setUploadPct(0);
    try {
      const j = await api.uploadModpack(server.id, file, replace, setUploadPct);
      setJob(j);
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setUploadPct(null);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]);
  };

  const isCfRef = provider === 'curseforge' && (/^\d+$/.test(q.trim()) || /curseforge\.com\//.test(q));

  return (
    <div className="card">
      <div className="section-head">
        <h3>Import a modpack</h3>
        <div className="seg">
          <button
            className={provider === 'modrinth' ? 'active' : ''}
            onClick={() => {
              setProvider('modrinth');
              setHits(null);
            }}
          >
            Modrinth
          </button>
          <button
            className={provider === 'curseforge' ? 'active' : ''}
            onClick={() => {
              setProvider('curseforge');
              setHits(null);
            }}
            title={cfEnabled ? '' : 'Requires CURSEFORGE_API_KEY'}
          >
            CurseForge{!cfEnabled && ' ·'}
          </button>
        </div>
      </div>

      {!offline && (
        <div className="alert warn" style={{ margin: '14px 16px 0' }}>
          Stop the server to import a modpack (it replaces the mod list and may change the loader/version).
        </div>
      )}

      {provider === 'curseforge' && !cfEnabled && (
        <div className="alert warn" style={{ margin: '14px 16px 0' }}>
          CurseForge search and downloads need a <b>Core API key</b> (from console.curseforge.com) set as{' '}
          <code className="mono">CURSEFORGE_API_KEY</code>. You can still upload a CurseForge modpack zip below, but
          resolving its mod list also requires the key.
        </div>
      )}

      <div className="search-bar">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search style={{ position: 'absolute', left: 11, top: 11, color: 'var(--text-3)' }} />
          <input
            className="input"
            style={{ paddingLeft: 34 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && isCfRef && resolveRef()}
            placeholder={
              provider === 'curseforge'
                ? 'Search, or paste a CurseForge URL / project ID'
                : 'Search Modrinth modpacks (Cobblemon, Prominence…)'
            }
            disabled={provider === 'curseforge' && !cfEnabled}
          />
        </div>
        {isCfRef && (
          <button className="btn btn-primary" onClick={resolveRef} disabled={resolving}>
            {resolving ? <Spinner /> : null} Open
          </button>
        )}
        {searching && (
          <span className="row">
            <Spinner />
          </span>
        )}
      </div>

      <div style={{ padding: '10px 16px 0' }}>
        {server.type === 'NEOFORGE' && (
          <Check
            label={'NeoForge · ' + server.version}
            hint="Show compatible releases only"
            checked={filterNeo}
            onChange={setFilterNeo}
          />
        )}
        <Check
          label="Replace existing mods"
          hint="Unchecked: keep current mods and add the modpack's on top"
          checked={replace}
          onChange={setReplace}
        />
      </div>

      {hits && hits.length > 0 && (
        <ul className="list" style={{ maxHeight: 420, overflowY: 'auto' }}>
          {hits.map((h) => (
            <li key={`${h.provider}-${h.id}`} className="list-item">
              <div className="icon">{h.icon ? <img src={h.icon} alt="" loading="lazy" /> : <Cube />}</div>
              <div className="body">
                <div className="name">
                  <button className="linkbtn t" onClick={() => setSelected(h)}>
                    {h.title}
                  </button>
                  <span className="muted" style={{ fontWeight: 400 }}>
                    · {h.author}
                  </span>
                </div>
                <div className="desc">{h.description}</div>
                {h.versions.length > 0 && (
                  <div className="desc mono" style={{ marginTop: 2 }}>
                    {h.versions.join(' · ')}
                  </div>
                )}
              </div>
              <span className="chip" title="Downloads">
                <Download width={11} height={11} /> {formatNumber(h.downloads)}
              </span>
              <button className="btn btn-sm btn-primary" onClick={() => setSelected(h)} disabled={!offline}>
                Choose
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length === 0 && !(provider === 'curseforge' && !cfEnabled) && (
        <div className="empty" style={{ margin: 14, padding: 30 }}>
          No modpacks found
        </div>
      )}

      <div
        className={`dropzone ${over ? 'over' : ''}`}
        style={{ marginBottom: 14, opacity: offline ? 1 : 0.5, pointerEvents: offline ? 'auto' : 'none' }}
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
          accept=".zip,.mrpack"
          hidden
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        {uploadPct !== null ? (
          <>
            <span className="row" style={{ justifyContent: 'center' }}>
              <Spinner /> Uploading… {uploadPct.toFixed(0)}%
            </span>
            <div className="bar">
              <i style={{ width: `${uploadPct}%` }} />
            </div>
          </>
        ) : (
          <>
            <Upload style={{ display: 'block', margin: '0 auto 6px' }} />
            <strong>Drop a modpack archive</strong> — CurseForge export (.zip) or Modrinth (.mrpack)
          </>
        )}
      </div>

      {selected && (
        <PackFilesModal
          pack={selected}
          match={match}
          server={server}
          replace={replace}
          onClose={() => setSelected(null)}
          onStarted={(j) => {
            setSelected(null);
            setJob(j);
          }}
        />
      )}

      {job && (
        <JobProgress
          job={job}
          title="Modpack import"
          onClose={() => {
            setJob(null);
            onDone();
          }}
          renderResult={(j) => <ImportSummary result={j.result as ModpackResult} />}
        />
      )}
    </div>
  );
}

function PackFilesModal({
  match,
  pack,
  server,
  replace,
  onClose,
  onStarted,
}: {
  match: boolean;
  pack: ModpackHit;
  server: Server;
  replace: boolean;
  onClose: () => void;
  onStarted: (j: Job) => void;
}) {
  const [files, setFiles] = useState<ModpackFile[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .modpackFiles(pack.provider, pack.id, match ? server.version : '', match ? 'neoforge' : '')
      .then(setFiles)
      .catch((e) => setError((e as Error).message));
  }, [pack, match, server.version]);

  const start = async (f: ModpackFile | null) => {
    setBusy(f?.id ?? 'latest');
    try {
      onStarted(await api.importModpack(server.id, pack.provider, pack.id, f?.id ?? null, replace));
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal title={pack.title} onClose={onClose} wide>
      <div className="mod-head">
        <div className="mod-icon">{pack.icon ? <img src={pack.icon} alt="" /> : <Package />}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="mod-title">
            {pack.title}{' '}
            <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
              by {pack.author}
            </span>
          </div>
          <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
            {pack.description}
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
            <span className="chip">{pack.provider}</span>
            <span className="chip">
              <Download width={11} height={11} /> {formatNumber(pack.downloads)}
            </span>
            <a className="link" style={{ fontSize: 12 }} href={pack.url} target="_blank" rel="noreferrer">
              Open page ↗
            </a>
          </div>
        </div>
        <button
          className="btn btn-primary"
          disabled={busy !== null || !files?.length}
          onClick={() => start(files?.[0] ?? null)}
        >
          {busy === 'latest' ? <Spinner /> : null} Install latest
        </button>
      </div>
      <div className="alert warn mt" style={{ fontSize: 12 }}>
        The server will be switched to the modpack's Minecraft version and mod loader.{' '}
        {replace ? 'Existing mods will be removed.' : 'Existing mods are kept.'}
      </div>
      {error && <div className="alert err mt">{error}</div>}
      {!files && !error && (
        <div className="row" style={{ justifyContent: 'center', padding: 30 }}>
          <Spinner />
        </div>
      )}
      {files && (
        <ul className="list" style={{ padding: 0, marginTop: 10, maxHeight: 380, overflowY: 'auto' }}>
          {files.length === 0 && (
            <li className="empty" style={{ padding: 30 }}>
              No compatible files available
            </li>
          )}
          {files.map((f) => (
            <li key={f.id} className="list-item">
              <div className="body">
                <div className="name">
                  <span className="t">{f.name}</span>
                  <span className={`chip ${f.releaseType}`}>{f.releaseType}</span>
                </div>
                <div className="desc mono">
                  {f.gameVersions.slice(0, 3).join(', ')}
                  {f.loaders.length ? ` · ${f.loaders.join(', ')}` : ''} · {formatBytes(f.size)} · {formatDate(f.date)}
                </div>
              </div>
              {!f.downloadable && (
                <span className="chip" style={{ color: 'var(--warn)' }} title="Author disallows API downloads">
                  manual
                </span>
              )}
              <button className="btn btn-sm" disabled={busy !== null} onClick={() => start(f)}>
                {busy === f.id ? <Spinner /> : 'Install'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function ImportSummary({ result }: { result: ModpackResult }) {
  if (!result) return null;
  return (
    <div className="mt">
      <div className="alert ok">
        <b>{result.name}</b> imported — {result.installed} mod{result.installed === 1 ? '' : 's'} installed, server set
        to{' '}
        <b>
          {result.loader} {result.loaderVersion}
        </b>{' '}
        / Minecraft <b>{result.version}</b>.
        {result.skipped > 0 && (
          <>
            {' '}
            {result.skipped} client-only file{result.skipped === 1 ? '' : 's'} skipped.
          </>
        )}
      </div>
      {result.unresolved.length > 0 && (
        <div className="alert warn mt">
          <b>
            {result.unresolved.length} mod{result.unresolved.length === 1 ? '' : 's'} could not be downloaded
            automatically
          </b>{' '}
          (author disallows API distribution). Download them manually and drop the .jar files in the Mods tab:
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {result.unresolved.map((u, i) => (
              <li key={i}>
                <a className="link" href={u.url} target="_blank" rel="noreferrer">
                  {u.name}
                </a>
                {u.fileName && <span className="muted mono"> — {u.fileName}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
