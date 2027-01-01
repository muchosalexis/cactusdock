import { useEffect, useState } from 'react';
import { Back, Globe } from '../components/Icons';
import './maps.css';

interface Card {
  id: string;
  name: string;
  description: string;
  type: string;
  version: string;
  online: boolean;
  count: number | null;
  ready: boolean;
  progress?: string;
  updatedAt?: string;
}
export function Maps() {
  const [maps, setMaps] = useState<Card[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    document.title = 'Dynamic Maps · muchosblock';
    const refresh = async () => {
      try {
        const response = await fetch('/api/public/maps');
        if (!response.ok) throw Error();
        setMaps(await response.json());
        setFailed(false);
      } catch {
        setFailed(true);
      }
    };
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="atlas">
      <header>
        <a className="night-brand" href="/">
          <img src="/favicon.svg" width="32" alt="" />
          muchosblock
        </a>
        <a href="/" className="row">
          <Back /> Accueil
        </a>
      </header>
      <main>
        <div className="atlas-eyebrow">MINECRAFT JAVA EDITION</div>
        <h1>Dynamic Maps</h1>
        <p>Explorez les mondes de muchosblock en 2D et en 3D.</p>
        {failed ? (
          <div className="alert err">Cartes indisponibles. Nouvelle tentative automatique…</div>
        ) : !maps ? (
          <p>Chargement…</p>
        ) : maps.length === 0 ? (
          <div className="atlas-empty">
            <Globe width={36} height={36} />
            <h2>Aucun monde public pour le moment</h2>
            <p>Les cartes apparaîtront ici dès leur publication.</p>
          </div>
        ) : (
          <div className="atlas-grid">
            {maps.map((m) => (
              <a key={m.id} className="atlas-card" href={m.ready ? '/maps/' + m.id + '/' : undefined}>
                <div className="atlas-art">
                  {m.updatedAt && (
                    <img
                      src={'/maps/' + m.id + '/preview.png?t=' + encodeURIComponent(m.updatedAt)}
                      onError={(e) => (e.currentTarget.style.display = 'none')}
                      alt=""
                    />
                  )}
                  <span className={'status ' + (m.online ? 'online' : 'offline')}>
                    <span className="dot" />
                    {m.online ? 'En ligne' : 'Hors ligne'}
                    {m.count !== null ? ' · ' + m.count + ' joueur' + (m.count === 1 ? '' : 's') : ''}
                  </span>
                </div>
                <section>
                  <small>
                    {m.type} · {m.version}
                  </small>
                  <h2>{m.name}</h2>
                  <p>{m.description}</p>
                  {m.progress && <div style={{marginBottom: 8}}>{m.progress}</div>}
                  <strong>{m.ready ? 'Explorer la carte ↗' : 'Premier rendu en cours…'}</strong>
                </section>
              </a>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
