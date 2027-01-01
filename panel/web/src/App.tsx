import { Maps } from './pages/Maps';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { Logout } from './components/Icons';
import { ToastProvider } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { ServerPage } from './pages/ServerPage';

type Route = { page: 'dashboard' } | { page: 'server'; id: string };

function parseHash(): Route {
  const m = window.location.hash.match(/^#\/server\/([a-z0-9-]+)/);
  return m ? { page: 'server', id: m[1] } : { page: 'dashboard' };
}

export function App() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [route, setRoute] = useState<Route>(parseHash);

  useEffect(() => {
    api.me().then((r) => setAuth(r.authenticated)).catch(() => setAuth(false));
    const onHash = () => setRoute(parseHash());
    const onUnauthorized = () => setAuth(false);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('muchosblock:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('muchosblock:unauthorized', onUnauthorized);
    };
  }, []);

  const goHome = useCallback(() => { window.location.hash = ''; }, []);
  const openServer = useCallback((id: string) => { window.location.hash = `#/server/${id}`; }, []);

  const logout = async () => {
    try {
      await api.logout();
      setAuth(false);
    } catch {
      window.alert('Sign out failed. Check your connection and try again.');
    }
  };

  if (/^\/maps\/?$/.test(location.pathname)) return <Maps />;
  if (auth === null) return null;
  if (!auth) return <ToastProvider><Login onSuccess={() => setAuth(true)} /></ToastProvider>;

  return (
    <ToastProvider>
      <div className="app">
        <header className="topbar">
          <a className="brand" href="#" onClick={(e) => { e.preventDefault(); goHome(); }}>
            <img src="/favicon.svg?v=2" width="36" height="36" alt="" />
            muchosblock <small>Minecraft</small>
          </a>
          <div className="topbar-actions">
            <a className="btn btn-ghost btn-sm" href="/maps">Dynamic Maps</a>
            <button className="btn btn-ghost btn-sm" onClick={logout}><Logout /> Sign out</button>
          </div>
        </header>
        {route.page === 'dashboard' ? <Dashboard onOpen={openServer} /> : <ServerPage id={route.id} onBack={goHome} />}
      </div>
    </ToastProvider>
  );
}
