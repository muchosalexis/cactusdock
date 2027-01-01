import { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { api, formatBytes, formatDate, formatNumber, type ModrinthProject, type ModrinthVersion } from '../api';
import { Cube, Download } from './Icons';
import { Modal, Spinner, useToast } from './ui';

interface Props {
  projectId: string;
  serverId: string;
  loader: string;
  version: string;
  installedFiles: Set<string>;
  onClose: () => void;
  onInstalled: () => void;
}

export function ModDetail({ projectId, serverId, loader, version, installedFiles, onClose, onInstalled }: Props) {
  const [project, setProject] = useState<ModrinthProject | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'about' | 'versions'>('about');
  const [installing, setInstalling] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.modrinthProject(projectId, loader, version).then(setProject).catch((e) => setError((e as Error).message));
  }, [projectId, loader, version]);

  const html = useMemo(() => {
    if (!project?.body) return '';
    const raw = marked.parse(project.body, { async: false }) as string;
    return DOMPurify.sanitize(raw, { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'script', 'iframe'] });
  }, [project?.body]);

  const install = async (v?: ModrinthVersion) => {
    if (!project) return;
    setInstalling(v?.id ?? 'latest');
    try {
      const r = await api.installModrinth(serverId, project.projectId, v?.id);
      toast(`${project.title} ${r.installed.version} installed`, 'ok');
      for (const dep of r.requiredDependencies) {
        try {
          const d = await api.installModrinth(serverId, dep);
          toast(`Dependency ${d.installed.file} installed`, 'ok');
        } catch (err) {
          toast(`Dependency ${dep}: ${(err as Error).message}`, 'err');
        }
      }
      onInstalled();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setInstalling(null);
    }
  };

  const compatible = project?.versions ?? [];
  const alreadyInstalled = compatible.some((v) => installedFiles.has(v.fileName.toLowerCase()));

  return (
    <Modal title={project?.title ?? 'Mod details'} onClose={onClose} wide>
      {error && <div className="alert err">{error}</div>}
      {!project && !error && <div className="row" style={{ justifyContent: 'center', padding: 40 }}><Spinner /></div>}
      {project && (
        <>
          <div className="mod-head">
            <div className="mod-icon">{project.icon ? <img src={project.icon} alt="" /> : <Cube />}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mod-title">{project.title}</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{project.description}</div>
              <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                <span className="chip"><Download width={11} height={11} /> {formatNumber(project.downloads)}</span>
                <span className="chip">♥ {formatNumber(project.followers)}</span>
                {project.serverSide === 'unsupported' && <span className="chip" style={{ color: 'var(--warn)' }}>client only</span>}
                {project.clientSide === 'unsupported' && <span className="chip">server only</span>}
                {project.license && <span className="chip mono">{project.license}</span>}
                {project.categories.slice(0, 5).map((c) => <span key={c} className="chip">{c}</span>)}
              </div>
              <div className="row wrap" style={{ gap: 10, marginTop: 10, fontSize: 12 }}>
                <a className="link" href={project.url} target="_blank" rel="noreferrer">Modrinth ↗</a>
                {project.sourceUrl && <a className="link" href={project.sourceUrl} target="_blank" rel="noreferrer">Source ↗</a>}
                {project.issuesUrl && <a className="link" href={project.issuesUrl} target="_blank" rel="noreferrer">Issues ↗</a>}
                {project.wikiUrl && <a className="link" href={project.wikiUrl} target="_blank" rel="noreferrer">Wiki ↗</a>}
                {project.discordUrl && <a className="link" href={project.discordUrl} target="_blank" rel="noreferrer">Discord ↗</a>}
              </div>
            </div>
            <div>
              <button className="btn btn-primary" disabled={installing !== null || compatible.length === 0} onClick={() => install()}>
                {installing === 'latest' ? <Spinner /> : null} {alreadyInstalled ? 'Reinstall latest' : compatible.length ? 'Install latest' : 'Not compatible'}
              </button>
            </div>
          </div>

          <div className="tabs" style={{ marginTop: 18 }}>
            <button className={`tab ${tab === 'about' ? 'active' : ''}`} onClick={() => setTab('about')}>Description</button>
            <button className={`tab ${tab === 'versions' ? 'active' : ''}`} onClick={() => setTab('versions')}>Versions <span className="muted">({compatible.length} for {loader} {version})</span></button>
          </div>

          {tab === 'about' && (
            <>
              {project.gallery.length > 0 && (
                <div className="gallery">
                  {project.gallery.map((g) => <a key={g.url} href={g.url} target="_blank" rel="noreferrer"><img src={g.url} alt={g.title ?? ''} loading="lazy" /></a>)}
                </div>
              )}
              <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
            </>
          )}

          {tab === 'versions' && (
            <ul className="list" style={{ padding: 0 }}>
              {compatible.length === 0 && <li className="empty" style={{ padding: 30 }}>No version compatible with {loader} {version}</li>}
              {compatible.map((v) => {
                const done = installedFiles.has(v.fileName.toLowerCase());
                return (
                  <li key={v.id} className="list-item">
                    <div className="body">
                      <div className="name"><span className="t">{v.name}</span><span className={`chip ${v.type}`}>{v.type}</span></div>
                      <div className="desc mono">{v.number} · {v.fileName} · {formatBytes(v.size)} · {formatDate(v.date)}</div>
                    </div>
                    <span className="chip" title="Downloads"><Download width={11} height={11} /> {formatNumber(v.downloads)}</span>
                    <button className={`btn btn-sm ${done ? '' : 'btn-primary'}`} disabled={installing !== null || done} onClick={() => install(v)}>
                      {installing === v.id ? <Spinner /> : done ? 'Installed' : 'Install'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}
