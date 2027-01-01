// BlueMap owns the WebGL canvas and gesture handling. Only replace its controls.
(async () => {
  const shared = location.hash.split(':').length === 10;
  const mobile = matchMedia('(max-width: 720px), (pointer: coarse)').matches;
  const hud = document.createElement('div');
  hud.id = 'mb-view';
  hud.lang = 'fr';
  hud.innerHTML = `
 <header class="mb-glass"><a href="/maps" title="Retour aux cartes" aria-label="Retour aux cartes">←</a>
 <div><b id="mb-name">Dynamic Maps</b><small id="mb-status">Chargement…</small><small id="mb-progress"></small></div>
 <select id="mb-dim" aria-label="Dimension"></select></header>
 <aside class="mb-glass">
 <button id="mb-north" title="Orienter au nord"><svg viewBox="0 0 24 24"><path d="M12 1 4 21l8-5 8 5Z" fill="currentColor"/></svg></button>
 <button id="mb-plus" title="Zoom avant">+</button><button id="mb-minus" title="Zoom arrière">−</button>
 <button id="mb-spawn" title="Recentrer la carte"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/></svg></button>
 <button id="mb-share" title="Partager cette vue"><svg viewBox="0 0 24 24"><path d="m8 7 4-4 4 4m-4-4v12M6 10H4v11h16V10h-2"/></svg></button></aside>
 <button id="mb-full" class="mb-glass" title="Plein écran"><svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/></svg></button>
 <section id="mb-drawer" class="mb-glass" hidden></section>
 <div id="mb-coords"></div>
 <footer class="mb-glass"><button id="mb-flat">2D</button><button id="mb-perspective">3D</button>
 <button id="mb-places" aria-expanded="false" aria-controls="mb-drawer"><svg viewBox="0 0 24 24"><circle cx="12" cy="10" r="2.5"/><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/></svg> Explorer</button></footer>
 <output role="status">Chargement de la carte…</output>`;
  document.body.append(hud);
  const $ = (s) => hud.querySelector(s);
  const click = (id, fn) => {
    $('#mb-' + id).onclick = fn;
  };
  const drawer = $('section'),
    select = $('select'),
    full = $('#mb-full');
  let timeout, info, places;
  function notice(text, delay = 2700) {
    clearTimeout(timeout);
    $('output').textContent = text;
    if (delay) timeout = setTimeout(() => ($('output').textContent = ''), delay);
  }
  function toggle(open) {
    drawer.hidden = !open;
    $('#mb-places').setAttribute('aria-expanded', String(open));
  }
  let lastTiles = Date.now();
  async function refresh() {
    const response = await fetch('info.json', { cache: 'no-store' });
    if ([401, 403, 404].includes(response.status)) {
      location.replace('/maps');
      return;
    }
    if (!response.ok) throw Error();
    const next = await response.json();
    if (info && (!next.ready || JSON.stringify(info.dimensions) !== JSON.stringify(next.dimensions))) {
      location.replace('/maps');
      return;
    }
    if (info && (next.updatedAt !== info.updatedAt || ((!next.updatedAt || next.progress) && Date.now() - lastTiles > 30000))) {
      lastTiles = Date.now();
      await window.bluemap?.updateMap();
    }
    $('#mb-progress').textContent = next.progress || (!next.updatedAt ? 'Carte partielle' : '');
    if (!info) for (const d of next.dimensions) select.add(new Option(d.name, d.id));
    info = next;
    $('#mb-name').textContent = info.name;
    $('#mb-status').textContent =
      (info.online ? 'En ligne' : 'Hors ligne') +
      (info.count != null ? ' · ' + info.count + ' joueur' + (info.count === 1 ? '' : 's') : '');
    $('#mb-status').classList.toggle('online', info.online);
    if (!drawer.hidden) places();
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    await refresh();
    for (let i = 0; !window.bluemap?.updateLoop || window.bluemap?.mapViewer?.data?.mapState !== 'loaded'; i++) {
      if (i >= 450) throw Error();
      await wait(100);
    }
    const app = window.bluemap,
      viewer = app.mapViewer,
      cm = viewer.controlsManager;
    if (mobile) {
      viewer.data.loadedHiresViewDistance = 64;
      viewer.data.loadedLowresViewDistance = 900;
      viewer.superSampling = 0.8;
    }
    const mode = () => app.appState.controls.state;
    function setMode(flat) {
      if (flat) app.setFlatView(300);
      else {
        cm.angle = 0.78;
        app.setPerspectiveView(0);
      }
      try {
        localStorage.setItem('mb-mode', flat ? 'flat' : 'perspective');
      } catch {}
    }
    function center(flat) {
      app.resetCamera();
      cm.distance = flat ? 300 : 155;
      setMode(flat);
    }
    if (!shared) {
      let flat = mobile;
      try {
        flat = (localStorage.getItem('mb-mode') || (mobile ? 'flat' : 'perspective')) === 'flat';
      } catch {}
      center(flat);
    }
    notice('');
    click('flat', () => setMode(true));
    click('perspective', () => setMode(false));
    click('north', () => {
      cm.rotation = 0;
      app.updatePageAddress();
    });
    click('spawn', () => center(mode() === 'flat'));
    function zoom(factor) {
      cm.distance = Math.min(
        app.settings.maxZoomDistance,
        Math.max(app.settings.minZoomDistance, cm.distance * factor),
      );
      app.updatePageAddress();
    }
    click('plus', () => zoom(0.65));
    click('minus', () => zoom(1 / 0.65));
    async function go(dim, position) {
      const flat = mode() === 'flat';
      toggle(false);
      try {
        if (viewer.map.data.id !== dim) {
          await app.switchMap(dim);
          center(flat);
        }
        if (position) {
          cm.position.set(position.x, position.y, position.z);
          cm.distance = flat ? 180 : 95;
          setMode(flat);
        }
        app.updatePageAddress();
      } catch {
        notice('Dimension indisponible');
      }
    }
    select.onchange = () => go(select.value);
    places = () => {
      const items = [];
      for (const [label, list] of [
        ['Lieux', info.markers],
        ['Joueurs', info.players],
      ]) {
        if (!list.length) continue;
        const h = document.createElement('strong');
        h.textContent = label;
        items.push(h);
        for (const p of list) {
          const row = document.createElement('button'),
            pos = p.position || p;
          row.dataset.pin = '';
          row.onclick = () => go(p.dimension, pos);
          if (p.uuid) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = 'maps/' + p.dimension + '/assets/playerheads/' + p.uuid + '.png';
            row.append(img);
          }
          const name = document.createElement('span');
          name.textContent = p.label || p.name;
          const desc = document.createElement('small');
          desc.textContent =
            info.dimensions.find((d) => d.id === p.dimension)?.name +
            ' · ' +
            [pos.x, pos.y, pos.z].map(Math.round).join(' / ');
          name.append(desc);
          row.append(name);
          items.push(row);
        }
      }
      if (!items.length) items.push('Aucun lieu à afficher pour le moment.');
      drawer.replaceChildren(...items);
    };
    click('places', () => {
      places();
      toggle(drawer.hidden);
    });
    click('share', async () => {
      app.updatePageAddress();
      try {
        await navigator.clipboard.writeText(location.href);
        notice('Lien de cette vue copié');
      } catch {
        prompt('Lien de cette vue', location.href);
      }
    });
    function immerse(on) {
      hud.classList.toggle('mb-immersive', on);
      full.title = on ? 'Quitter le plein écran' : 'Plein écran';
      full.setAttribute('aria-pressed', String(on));
      toggle(false);
    }
    click('full', async () => {
      const on = !hud.classList.contains('mb-immersive');
      immerse(on);
      try {
        if (on) await document.documentElement.requestFullscreen?.();
        else if (document.fullscreenElement) await document.exitFullscreen();
      } catch {}
    });
    document.addEventListener('fullscreenchange', () => immerse(!!document.fullscreenElement));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') immerse(false);
    });
    document.querySelector('#map-container').addEventListener('pointerdown', () => toggle(false));
    setInterval(() => {
      if (!viewer.map || document.hidden) return;
      select.value = viewer.map.data.id;
      $('#mb-flat').setAttribute('aria-pressed', String(mode() === 'flat'));
      $('#mb-perspective').setAttribute('aria-pressed', String(mode() !== 'flat'));
      $('#mb-north svg').style.transform = 'rotate(' + -cm.rotation + 'rad)';
      $('#mb-coords').textContent = 'X ' + Math.round(cm.position.x) + '   Z ' + Math.round(cm.position.z);
    }, 160);
    async function poll() {
      if (!document.hidden) await refresh().catch(() => notice('Actualisation impossible'));
      setTimeout(poll, info.showPlayers ? 3500 : 12000);
    }
    setTimeout(poll, 3500);
  } catch {
    notice('Carte indisponible. Vérifiez WebGL et rechargez la page.', 0);
  }
})();
