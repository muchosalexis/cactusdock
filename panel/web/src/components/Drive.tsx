import { useEffect, useState } from 'react';
import { request, formatBytes, formatDate, type Job, type Backup } from '../api';

interface Connection {
  configured: boolean;
  connected: boolean;
  email?: string;
  folder?: string;
  lastUpload?: string;
  busy: boolean;
  errors?: Record<string, string>;
}
interface Remote {
  daily?: string;
  id: string;
  name: string;
  size: number;
  createdAt: string;
}
interface Props {
  id: string;
  offline: boolean;
  backups: Backup[] | null;
  onJob: (title: string) => (fn: () => Promise<Job>) => Promise<void>;
}
export function Drive({ id, offline, backups, onJob }: Props) {
  const base = '/servers/' + id + '/drive';
  const [state, setState] = useState<Connection>();
  const [files, setFiles] = useState<Remote[]>([]);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let closed = false;
    const load = async () => {
      try {
        const data = await request<Connection>(base);
        if (closed) return;
        setState(data);
        const remote = data.connected ? await request<Remote[]>(base + '/backups') : [];
        if (!closed) {
          setFiles(remote);
          setError('');
        }
      } catch (e) {
        if (!closed) setError((e as Error).message);
      }
    };
    load();
    const timer = setInterval(load, 60000);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }, [base, backups, refresh]);
  const toggle = async () => {
    setPending(true);
    try {
      if (state?.connected) {
        if (!window.confirm('Disconnect this server? Files on Drive will be kept.')) return;
        await request(base, { method: 'DELETE' });
        setRefresh((n) => n + 1);
      } else {
        const { url } = await request<{ url: string }>(base + '/connect', { method: 'POST' });
        window.location.assign(url);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  const action = (value: string, restore: boolean) => {
    if (restore && !window.confirm('Replace the current world with this Drive backup?')) return;
    onJob(restore ? 'Restore from Drive' : 'Upload to Drive')(() =>
      request<Job>(base + '/backups/' + encodeURIComponent(value) + (restore ? '/restore' : '/retry'), {
        method: 'POST',
      }),
    );
  };
  return (
    <section className="card card-pad drive-list">
      <div className="row between">
        <h3>Google Drive</h3>
        <button className="btn btn-sm" onClick={() => setRefresh((n) => n + 1)}>
          Refresh
        </button>
      </div>
      {error && <div className="alert err">{error}</div>}
      {state && !state.configured && (
        <div className="muted">Google OAuth is not configured. See the setup instructions in the README.</div>
      )}
      {state?.connected && (
        <>
          <strong>{state.email}</strong>
          <a target="_blank" rel="noreferrer" href={'https://drive.google.com/drive/folders/' + state.folder}>
            muchosblock / {id} ↗
          </a>
          <div className="muted">
            {files.filter((f) => !f.daily).length} / 5 regular · {files.filter((f) => f.daily).length} / 7 daily ·{' '}
            {state.busy
              ? 'Transfer in progress'
              : state.lastUpload
                ? 'Last upload ' + formatDate(state.lastUpload)
                : 'Waiting for first backup'}
          </div>
          {Object.entries(state.errors || {}).map(([name, message]) => (
            <div className="alert warn" key={name}>
              {name} · {message}{' '}
              {backups?.some((b) => b.name === name) && (
                <button className="btn btn-sm" onClick={() => action(name, false)}>
                  Retry
                </button>
              )}
            </div>
          ))}
          {files.map((file) => (
            <div className="row between drive-file" key={file.id}>
              <div>
                {file.name}
                <small>
                  {file.daily && 'Daily · '}
                  {formatDate(file.createdAt)} · {formatBytes(file.size)}
                </small>
              </div>
              <button
                className="btn btn-sm"
                disabled={!offline || state.busy}
                title={offline ? 'Restore world' : 'Stop the server first'}
                onClick={() => action(file.id, true)}
              >
                Restore
              </button>
            </div>
          ))}
        </>
      )}
      <button className="btn" disabled={!state?.configured || pending || state.busy} onClick={toggle}>
        {state?.connected ? 'Disconnect' : 'Connect Google Drive'}
      </button>
    </section>
  );
}
