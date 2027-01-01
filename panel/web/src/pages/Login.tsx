import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Back, X, Lock } from '../components/Icons';
import { Spinner } from '../components/ui';
import './home.css';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [contact, setContact] = useState('');
  useEffect(() => {
    fetch('/api/public/site').then(r => r.json()).then(site => setContact(site.contact)).catch(() => {});
  }, []);
  const login = useRef<HTMLDialogElement>(null);
  const about = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.login(password);
      onSuccess();
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 429) setError('Trop de tentatives. Réessaie dans 15 minutes.');
      else if (status === 401) setError('Mot de passe incorrect.');
      else setError('Connexion impossible. Réessaie dans un instant.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="night">
      <img className="night-scene" src="/desert.webp" alt="" />
      <header>
        <a href="/" className="night-brand">
          <img src="/favicon.svg?v=2" width="32" height="36" alt="" />
          muchosblock
        </a>
        <nav className="night-links">
          <a href="/maps">Dynamic Maps</a>
          <button className="night-about" onClick={() => about.current?.showModal()}>
            À propos <Back style={{ transform: 'rotate(135deg)' }} />
          </button>
        </nav>
      </header>
      <main>
        <div className="night-label">Minecraft Java Edition</div>
        <h1>muchosblock</h1>
        <p>Gérez vos serveurs Minecraft, vos mods et vos sauvegardes.</p>
        <button className="night-action" onClick={() => login.current?.showModal()}>
          Connexion <Back width="20" height="20" style={{ transform: 'rotate(180deg)' }} />
        </button>
      </main>
      <footer>
        <span>© {new Date().getFullYear()} muchosblock</span>
        <nav>
          <a href="/privacy">Confidentialité</a>
          <a href="/terms">Conditions d’utilisation</a>
          {contact && <a href={`mailto:${contact}`}>Contact</a>}
        </nav>
      </footer>
      <dialog
        ref={login}
        aria-labelledby="login-title"
        onClose={() => {
          setPassword('');
          setError('');
        }}
      >
        <button className="night-close" aria-label="Fermer" onClick={() => login.current?.close()}>
          <X />
        </button>
        <Lock width="24" height="24" />
        <h2 id="login-title">Connexion</h2>
        <form onSubmit={submit}>
          <label htmlFor="access">Mot de passe du panel</label>
          <input
            id="access"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && (
            <div role="alert" className="alert err">
              {error}
            </div>
          )}
          <button className="night-action" disabled={!password || busy}>
            {busy ? <Spinner /> : 'Se connecter'}
          </button>
        </form>
      </dialog>
      <dialog ref={about} aria-labelledby="about-title">
        <button className="night-close" aria-label="Fermer" onClick={() => about.current?.close()}>
          <X />
        </button>
        <img src="/favicon.svg?v=2" width="32" alt="" />
        <h2 id="about-title">À propos de muchosblock</h2>
        <p>
          Ce panel auto-hébergé permet aux administrateurs de démarrer leurs serveurs Minecraft, de suivre le chat, d’installer
          des mods et de restaurer leurs mondes.
        </p>
        <p>
          Dans l’onglet World, vous pouvez connecter Google Drive pour y copier les sauvegardes d’un serveur et les
          restaurer plus tard. Cette connexion est facultative.
        </p>
        <p>v1.0.0 · AGPL-3.0-only · Space Grotesk (OFL) · BlueMap (MIT)</p>
        <a href="https://github.com/muchosalexis/muchosblock" target="_blank" rel="noreferrer">Code source et crédits ↗</a>
        <a href="/privacy">Comment vos données sont utilisées ↗</a>
      </dialog>
    </div>
  );
}
