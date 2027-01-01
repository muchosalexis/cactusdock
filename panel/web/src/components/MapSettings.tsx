import { useEffect, useState } from 'react';
import { request, formatDate } from '../api';
import { Check, Field, useToast } from './ui';
type Pin = { label: string; dimension: string; x: number; y: number; z: number };
interface Settings {
  enabled: boolean;
  public: boolean;
  players: boolean;
  description: string;
  dimensions: string[];
  available: string[];
  accepted: boolean;
  markers: Pin[];
  working: boolean;
  error?: string;
  ready: boolean;
  progress?: string;
  updatedAt?: string;
}
export function MapSettings({ id }: { id: string }) {
  const url = '/servers/' + id + '/map';
  const [data, setData] = useState<Settings>();
  const [status, setStatus] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let active = true;
    const refresh = () =>
      request<Settings>(url)
        .then((r) => {
          if (active) {
            setStatus(r);
            setData((old) => old ?? r);
          }
        })
        .catch((e) => toast(e.message, 'err'));
    refresh();
    const t = setInterval(refresh, 6000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [url, toast]);
  if (!data || !status) return <p>Loading map settings…</p>;
  const patch = (p: Partial<Settings>) => setData({ ...data, ...p });
  const change = (i: number, p: Partial<Pin>) =>
    patch({ markers: data.markers.map((m, j) => (j === i ? { ...m, ...p } : m)) });
  const save = async (force = false) => {
    setBusy(true);
    try {
      const r = await request<Settings>(
        url + (force ? '/render' : ''),
        force ? { method: 'POST' } : { method: 'PUT', body: JSON.stringify(data) },
      );
      if (!force) setData(r);
      setStatus(r);
      toast(force ? 'Rendering started' : 'Map settings saved', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card card-pad map-config">
      <div className="row between">
        <h3>Dynamic Maps</h3>
        <span className="chip">
          {!status.enabled
            ? 'Disabled'
            : status.working
              ? status.progress || 'Rendering…'
              : status.error
                ? 'Render failed'
                : status.updatedAt
                  ? 'Updated ' + formatDate(status.updatedAt)
                  : 'Queued'}
        </span>
      </div>
      {status.error && <div className="alert err">{status.error}</div>}
      <Check
        label="Enable BlueMap"
        hint="Incremental renders every 5 minutes. The last render stays available while Minecraft is offline."
        checked={data.enabled}
        onChange={(enabled) => patch({ enabled, public: enabled && data.public })}
      />
      {data.enabled && (
        <>
          {!status.accepted && (
            <div>
              <Check
                label="I own Minecraft Java, accept the Minecraft EULA and authorize BlueMap to download client resources from Mojang."
                checked={data.accepted}
                onChange={(accepted) => patch({ accepted })}
              />
              <a className="link" href="https://www.minecraft.net/eula" target="_blank" rel="noreferrer">
                Minecraft EULA ↗
              </a>
            </div>
          )}
          <Check
            label="Public access"
            hint="Anyone can explore all selected dimensions, including bases and markers. Off keeps this map private to panel admins."
            checked={data.public}
            onChange={(v) => patch({ public: v })}
          />
          <Check
            label="Live players"
            hint="Show names, player heads and exact positions to map visitors. Inform players before enabling."
            checked={data.players}
            onChange={(players) => patch({ players })}
          />
          <Field label="Gallery description">
            <input
              className="input"
              value={data.description}
              maxLength={180}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </Field>
          <h4>Dimensions</h4>
          <div className="row">
            {data.available.map((d) => (
              <Check
                key={d}
                label={d}
                checked={data.dimensions.includes(d)}
                onChange={(v) =>
                  patch({ dimensions: v ? [...data.dimensions, d] : data.dimensions.filter((a) => a !== d) })
                }
              />
            ))}
          </div>
          {!data.available.length && <div className="alert warn">Start Minecraft to generate a world first.</div>}
          <div className="row between">
            <h4>Places</h4>
            <button
              className="btn btn-sm"
              disabled={!data.dimensions.length}
              onClick={() =>
                patch({ markers: [...data.markers, { label: '', dimension: data.dimensions[0], x: 0, y: 70, z: 0 }] })
              }
            >
              + Add marker
            </button>
          </div>
          {data.markers.map((m, i) => (
            <div className="map-pin" key={i}>
              <input
                className="input"
                placeholder="Place name"
                aria-label="Place name"
                maxLength={60}
                value={m.label}
                onChange={(e) => change(i, { label: e.target.value })}
              />
              <select
                className="select"
                aria-label="Dimension"
                value={m.dimension}
                onChange={(e) => change(i, { dimension: e.target.value })}
              >
                {data.available.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
              {(['x', 'y', 'z'] as const).map((axis) => (
                <label key={axis}>
                  {axis.toUpperCase()}
                  <input
                    className="input"
                    type="number"
                    value={m[axis]}
                    onChange={(e) => change(i, { [axis]: Number(e.target.value) })}
                  />
                </label>
              ))}
              <button
                className="btn btn-danger btn-sm"
                onClick={() => patch({ markers: data.markers.filter((_, k) => k !== i) })}
              >
                Remove
              </button>
            </div>
          ))}
        </>
      )}
      <div className="row between">
        <div className="row">
          {status.enabled && status.ready && (
            <a href={'/maps/' + id + '/'} target="_blank" rel="noreferrer" className="btn">
              Open map ↗
            </a>
          )}
          {status.enabled && (
            <button className="btn" disabled={busy || status.working} onClick={() => save(true)}>
              Re-render
            </button>
          )}
        </div>
        <button
          className="btn btn-primary"
          disabled={busy || (data.enabled && (!data.accepted || !data.dimensions.length))}
          onClick={() => save()}
        >
          Save
        </button>
      </div>
    </div>
  );
}
