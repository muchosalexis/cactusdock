import { useEffect, useId, useRef, useState } from 'react';
import { request } from '../api';
import { Field, Spinner } from './ui';
import type { ServerFormValues } from './ServerForm';

interface Release {
  version: string;
  java: number;
  recommended: string;
}
interface Catalog {
  updatedAt: string;
  versions: Release[];
}
interface Builds extends Release {
  builds: string[];
}
const endpoint = '/versions/neoforge';

function Picker({
  label,
  value,
  options,
  choose,
  hint,
  recommended,
}: {
  label: string;
  value: string;
  options: string[];
  choose: (version: string) => void;
  hint?: string;
  recommended?: string;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  const search = (query || '').trim().toLowerCase();
  const visible = options.filter((v) => v.includes(search)).sort((a, b) => Number(b === search) - Number(a === search));
  const select = (v: string) => {
    choose(v);
    setQuery(null);
    ref.current?.blur();
  };
  useEffect(() => {
    if (query !== null) document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [id, active, query]);
  return (
    <Field label={label} hint={hint}>
      <div className="neo-picker">
        <input
          ref={ref}
          className="select mono"
          aria-label={label}
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={query !== null}
          aria-controls={id}
          aria-activedescendant={query !== null && visible.length ? id + '-' + active : undefined}
          placeholder={value || 'Search…'}
          value={query ?? value}
          onFocus={() => {
            setActive(0);
            setQuery('');
          }}
          onBlur={() => setQuery(null)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              ref.current?.blur();
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (visible[active]) select(visible[active]);
              return;
            }
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault();
              setActive((i) => Math.max(0, Math.min(visible.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
            }
          }}
        />
        {query !== null && (
          <div className="neo-options" id={id} role="listbox" aria-label={label}>
            {!visible.length && <div className="muted">No matching release</div>}
            {visible.map((v, i) => (
              <button
                type="button"
                key={v}
                id={id + '-' + i}
                role="option"
                aria-selected={value === v}
                tabIndex={-1}
                data-active={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(v)}
              >
                {v}
                {v === recommended && <small>Recommended</small>}
              </button>
            ))}
          </div>
        )}
      </div>
    </Field>
  );
}

export function NeoVersions({
  values,
  onChange,
  mode,
}: {
  values: ServerFormValues;
  onChange: (v: ServerFormValues) => void;
  mode: 'edit' | 'create';
}) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [builds, setBuilds] = useState<Builds>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const version = values.version;
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    request<Catalog>(endpoint + (refresh ? '/refresh' : ''), { method: refresh ? 'POST' : 'GET' })
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);
  const row = catalog?.versions.find((v) => v.version === version);
  useEffect(() => {
    let cancelled = false;
    setBuilds(undefined);
    if (row)
      request<Builds>(endpoint + '/' + row.version)
        .then((data) => {
          if (!cancelled) setBuilds(data);
        })
        .catch((e) => {
          if (!cancelled) setError(e.message);
        });
    return () => {
      cancelled = true;
    };
  }, [row]);
  const build = values.loaderVersion || (mode === 'create' ? row?.recommended : '');
  const items = builds?.version === version ? builds.builds : [];
  return (
    <>
      <Picker
        label="Minecraft version"
        value={version}
        options={catalog?.versions.map((v) => v.version) || []}
        choose={(v) => {
          const chosen = catalog?.versions.find((r) => r.version === v);
          if (chosen && (v !== version || !values.loaderVersion))
            onChange({ ...values, version: v, loaderVersion: chosen.recommended });
        }}
        hint={catalog ? catalog.versions.length + ' compatible releases' : 'Loading catalog…'}
      />
      <Picker
        label="NeoForge version"
        value={build || 'Automatic'}
        options={items}
        recommended={row?.recommended}
        choose={(loaderVersion) => onChange({ ...values, loaderVersion })}
        hint={row ? 'Recommended: ' + row.recommended : 'Choose a Minecraft release'}
      />
      <Field label="Java runtime">
        <div className="row between">
          <span className="chip mono">{row ? 'Java ' + row.java + ' · Auto' : '—'}</span>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            disabled={loading}
            title={catalog ? 'Last sync: ' + new Date(catalog.updatedAt).toLocaleString() : undefined}
            onClick={() => setRefresh((n) => n + 1)}
          >
            {loading ? <Spinner /> : 'Refresh'}
          </button>
        </div>
      </Field>
      {error && <div className="alert err span-2">{error}</div>}
      {catalog && !row && (
        <div className="alert err span-2">Select a supported Minecraft release. NeoForge starts at 1.20.1.</div>
      )}
      {row && (build || row.recommended).endsWith('-beta') && (
        <div className="alert warn span-2">
          <strong>BETA</strong> · This NeoForge build is experimental. Check mod compatibility before use.
        </div>
      )}
      {version === '1.20.1' && (
        <div className="alert warn span-2">
          Legacy NeoForge installer · Minecraft 1.20.1 has limited NeoForge support.
        </div>
      )}
    </>
  );
}
