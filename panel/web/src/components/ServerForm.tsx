import { NeoVersions } from './NeoVersions';
import { useEffect, useState } from 'react';
import { api, type Meta, type ServerConfig, type ServerType } from '../api';
import { Check, Field } from './ui';

export type ServerFormValues = Omit<
  ServerConfig,
  'id' | 'createdAt' | 'updatedAt' | 'whitelist' | 'ops' | 'extraEnv'
> & {
  whitelist: string;
  ops: string;
  extraEnv: string;
};

const TYPE_LABEL: Record<ServerType, string> = {
  VANILLA: 'Vanilla',
  PAPER: 'Paper (plugins, optimized)',
  PURPUR: 'Purpur (fork Paper)',
  FABRIC: 'Fabric (mods)',
  FORGE: 'Forge (mods)',
  NEOFORGE: 'NeoForge (mods)',
};

const MODDED: ServerType[] = ['FABRIC', 'FORGE', 'NEOFORGE'];

export function defaultValues(meta?: Meta | null): ServerFormValues {
  return {
    name: '',
    type: 'NEOFORGE',
    version: '1.21.1',
    loaderVersion: '',
    memory: '4G',
    port: meta?.suggestedPort ?? 25565,
    motd: '',
    difficulty: 'normal',
    gamemode: 'survival',
    maxPlayers: 20,
    viewDistance: 10,
    onlineMode: true,
    whitelistEnabled: false,
    whitelist: '',
    ops: '',
    seed: '',
    levelType: 'minecraft:normal',
    spawnProtection: 0,
    commandBlocks: true,
    extraEnv: '',
    backups: { enabled: false, intervalMinutes: 60, maxCount: 5 },
  };
}

export function fromServer(s: ServerConfig): ServerFormValues {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = s;
  return {
    ...rest,
    whitelist: s.whitelist.join(', '),
    ops: s.ops.join(', '),
    extraEnv: Object.entries(s.extraEnv || {})
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  };
}

export function toPayload(v: ServerFormValues): Partial<ServerConfig> {
  const extraEnv: Record<string, string> = {};
  for (const line of v.extraEnv.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i > 0) extraEnv[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return {
    ...v,
    port: Number(v.port),
    maxPlayers: Number(v.maxPlayers),
    viewDistance: Number(v.viewDistance),
    spawnProtection: Number(v.spawnProtection),
    whitelist: v.whitelist
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
    ops: v.ops
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
    extraEnv,
  };
}

interface Props {
  values: ServerFormValues;
  onChange: (v: ServerFormValues) => void;
  mode: 'create' | 'edit';
}

export function ServerForm({ values, onChange, mode }: Props) {
  const [meta, setMeta] = useState<Meta | null>(null);
  useEffect(() => {
    api
      .meta()
      .then(setMeta)
      .catch(() => {});
  }, []);

  const set = <K extends keyof ServerFormValues>(k: K, val: ServerFormValues[K]) => onChange({ ...values, [k]: val });
  const modded = MODDED.includes(values.type);
  const loaderLabel =
    values.type === 'NEOFORGE'
      ? 'NeoForge version'
      : values.type === 'FORGE'
        ? 'Forge version'
        : 'Fabric Loader version';

  return (
    <>
      <div className="form-grid">
        <Field label="Server name" span2>
          <input
            className="input"
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="e.g. Survival with friends"
            autoFocus={mode === 'create'}
          />
        </Field>
        <Field label="Type">
          <select
            className="select"
            value={values.type}
            onChange={(e) => onChange({ ...values, type: e.target.value as ServerType, loaderVersion: '' })}
          >
            {(meta?.types ?? (Object.keys(TYPE_LABEL) as ServerType[])).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t] ?? t}
              </option>
            ))}
          </select>
        </Field>
        {values.type === 'NEOFORGE' ? (
          <NeoVersions values={values} onChange={onChange} mode={mode} />
        ) : (
          <>
            <Field label="Minecraft version" hint="e.g. 1.21.1, 1.20.4 or LATEST">
              <input
                className="input mono"
                value={values.version}
                onChange={(e) => set('version', e.target.value)}
                placeholder="1.21.1"
              />
            </Field>
            {modded && (
              <Field label={loaderLabel} hint="Leave empty for the recommended version">
                <input
                  className="input mono"
                  value={values.loaderVersion}
                  onChange={(e) => set('loaderVersion', e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        <Field label="Memory (Xmx)" hint="e.g. 4G, 6G, 2048M">
          <input
            className="input mono"
            value={values.memory}
            onChange={(e) => set('memory', e.target.value.toUpperCase())}
          />
        </Field>
        <Field label="Port (host)" hint={mode === 'create' ? 'Auto-assigned if free' : 'Requires a restart'}>
          <input
            className="input mono"
            type="number"
            min={1024}
            max={65535}
            value={values.port}
            onChange={(e) => set('port', Number(e.target.value))}
          />
        </Field>
        <Field label="MOTD" span2>
          <input
            className="input"
            value={values.motd}
            onChange={(e) => set('motd', e.target.value)}
            placeholder="Message shown in the server list"
          />
        </Field>
      </div>

      <div className="form-section">
        <h4>Gameplay</h4>
        <div className="form-grid">
          <Field label="Difficulty">
            <select
              className="select"
              value={values.difficulty}
              onChange={(e) => set('difficulty', e.target.value as ServerFormValues['difficulty'])}
            >
              <option value="peaceful">Peaceful</option>
              <option value="easy">Easy</option>
              <option value="normal">Normal</option>
              <option value="hard">Hard</option>
            </select>
          </Field>
          <Field label="Game mode">
            <select
              className="select"
              value={values.gamemode}
              onChange={(e) => set('gamemode', e.target.value as ServerFormValues['gamemode'])}
            >
              <option value="survival">Survival</option>
              <option value="creative">Creative</option>
              <option value="adventure">Adventure</option>
              <option value="spectator">Spectator</option>
            </select>
          </Field>
          <Field label="Max players">
            <input
              className="input"
              type="number"
              min={1}
              max={1000}
              value={values.maxPlayers}
              onChange={(e) => set('maxPlayers', Number(e.target.value))}
            />
          </Field>
          <Field label="View distance" hint="Chunks (3–32)">
            <input
              className="input"
              type="number"
              min={3}
              max={32}
              value={values.viewDistance}
              onChange={(e) => set('viewDistance', Number(e.target.value))}
            />
          </Field>
          <Field label="Seed" hint="Empty = random">
            <input className="input mono" value={values.seed} onChange={(e) => set('seed', e.target.value)} />
          </Field>
          <Field label="World type" hint="Applies to newly generated worlds">
            <select className="select" value={values.levelType} onChange={(e) => set('levelType', e.target.value)}>
              {(meta?.levelTypes ?? [{ id: 'minecraft:normal', label: 'Default' }]).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Spawn protection" hint="Radius in blocks, 0 = disabled">
            <input
              className="input"
              type="number"
              min={0}
              max={100}
              value={values.spawnProtection}
              onChange={(e) => set('spawnProtection', Number(e.target.value))}
            />
          </Field>
        </div>
      </div>

      <div className="form-section">
        <h4>Access</h4>
        <div className="form-grid">
          <Field label="Operators" hint="Comma-separated usernames">
            <input
              className="input"
              value={values.ops}
              onChange={(e) => set('ops', e.target.value)}
              placeholder="Alex, Steve"
            />
          </Field>
          <Field label="Whitelist" hint="Comma-separated usernames">
            <input className="input" value={values.whitelist} onChange={(e) => set('whitelist', e.target.value)} />
          </Field>
          <Check
            label="Whitelist enabled"
            hint="Only listed players can join"
            checked={values.whitelistEnabled}
            onChange={(v) => set('whitelistEnabled', v)}
          />
          <Check
            label="Online mode"
            hint="Mojang authentication (disable for offline accounts)"
            checked={values.onlineMode}
            onChange={(v) => set('onlineMode', v)}
          />
          <Check label="Command blocks" checked={values.commandBlocks} onChange={(v) => set('commandBlocks', v)} />
        </div>
      </div>

      <div className="form-section">
        <h4>Advanced</h4>
        <Field label="Extra environment variables" hint="One per line, KEY=value (itzg/minecraft-server image)">
          <textarea
            className="textarea"
            value={values.extraEnv}
            onChange={(e) => set('extraEnv', e.target.value)}
            placeholder={'ALLOW_FLIGHT=TRUE\nMAX_TICK_TIME=-1'}
          />
        </Field>
      </div>
    </>
  );
}
