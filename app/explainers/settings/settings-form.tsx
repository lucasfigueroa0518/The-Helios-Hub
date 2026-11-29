'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { HeliosMenu } from '@/app/components/helios-menu';
import { requestJson } from '@/lib/client-request';
import type { ExplainersSettings, SettingKey } from '@/lib/explainers/settings';

type Field = {
  key: SettingKey;
  label: string;
  help: string;
  kind: 'bool' | 'number' | 'text' | 'optional-text' | 'mode' | 'opener';
};

const FIELDS: Field[] = [
  { key: 'mode', label: 'Mode', help: 'Labels runs and costs. Production also applies the daily render cap (E-17).', kind: 'mode' },
  { key: 'auto_render', label: 'Auto-render', help: 'On runs the daily idea cycle and renders the top topic (A-5, A-7).', kind: 'bool' },
  { key: 'per_reel_cap_usd', label: 'Per-reel cap (USD)', help: 'Kills a render past this spend. Always on.', kind: 'number' },
  { key: 'daily_render_cap', label: 'Daily render cap', help: 'Production only.', kind: 'number' },
  { key: 'daily_spend_cap_usd', label: 'Daily spend cap (USD)', help: 'Renders plus the idea run (A-4). Applies in every mode.', kind: 'number' },
  { key: 'pool_size', label: 'Pool size', help: 'Candidates kept after each idea run (E-16).', kind: 'number' },
  { key: 'ideas_per_day', label: 'Ideas per day', help: 'Generated in one call (E-16).', kind: 'number' },
  { key: 'dedupe_lookback_days', label: 'Duplicate lookback (days)', help: 'Rendered topics checked for repeats (A-2).', kind: 'number' },
  { key: 'voice_id', label: 'HeyGen voice ID', help: 'Voice "Lucas Figueroa" (E-19). Fill after the lookup.', kind: 'optional-text' },
  { key: 'director_model', label: 'Director model', help: 'Explainers 4.2: Session A (the voiceover, then the shots) and its one fix session.', kind: 'text' },
  { key: 'orchestrator_model', label: 'Orchestrator model', help: 'Explainers 4.2: Session B, which dispatches the builders, assembles, and fixes what the picture check finds.', kind: 'text' },
  { key: 'scene_builder_model', label: 'Scene builder model', help: 'Explainers 4.1: draws the places, the cast and the identity map.', kind: 'text' },
  { key: 'frame_worker_model', label: 'Frame builder model', help: 'Explainers 4.2: the world and blend frame builders, and the legacy frame worker Real Case uses.', kind: 'text' },
  { key: 'tech_frame_worker_model', label: 'Mechanism frame builder model', help: 'Explainers 4.3: the frame builders for `look: mechanism` frames (Opus by default).', kind: 'text' },
  { key: 'picture_check_model', label: 'Picture check model', help: 'One vision call over contact grids of every frame\'s shot stills (needs vision; Haiku by default).', kind: 'text' },
  { key: 'reader_model', label: 'Reader model', help: 'Explainers 4.2: the understanding test\'s two readers and its diagnosis.', kind: 'text' },
  { key: 'idea_model', label: 'Idea generator model', help: 'E-16.', kind: 'text' },
  { key: 'analogy_model', label: 'Analogy writer model', help: 'EX3-123: two calls per topic, a third when neither passes.', kind: 'text' },
  { key: 'music_enabled', label: 'Background music', help: 'E-20.', kind: 'bool' },
  { key: 'sfx_enabled', label: 'Sound effects', help: 'E-20.', kind: 'bool' },
  { key: 'opener_on', label: 'Opener frame', help: 'Off (the default) opens straight on the quick definition; on restores the opener bank (2026-11-28).', kind: 'bool' },
  { key: 'opener_voice', label: 'Opener', help: 'Silent opens on the visual hook; Spoken says "In the next minute, this ___ will teach you…" (EX6-14).', kind: 'opener' },
];

const MODE_OPTIONS = [
  { value: 'development', label: 'Development' },
  { value: 'production', label: 'Production' },
];

const OPENER_OPTIONS = [
  { value: 'silent', label: 'Silent' },
  { value: 'spoken', label: 'Spoken' },
];

type Draft = Record<SettingKey, string | boolean>;
type Confirm = 'auto_render' | 'production';

const CONFIRM: Record<Confirm, { title: string; body: string; accept: string }> = {
  auto_render: {
    title: 'Turn on auto-render?',
    body: 'Once the worker is running, it will generate ideas and render a reel every day without a click, and that spends money.',
    accept: 'Turn on',
  },
  production: {
    title: 'Switch to production?',
    body: 'The daily render cap starts applying. The daily spend cap applies in every mode.',
    accept: 'Switch',
  },
};

function toDraft(settings: ExplainersSettings): Draft {
  const draft = {} as Draft;
  for (const field of FIELDS) {
    const value = settings[field.key];
    draft[field.key] = typeof value === 'boolean' ? value : value == null ? '' : String(value);
  }
  return draft;
}

function fromDraft(field: Field, value: string | boolean): unknown {
  if (field.kind === 'bool') return value;
  if (field.kind === 'number') return value === '' ? NaN : Number(value);
  if (field.kind === 'optional-text') return String(value).trim() === '' ? null : String(value).trim();
  return String(value).trim();
}

/** What the Explainers Settings tab shows; everything else is on the Advanced page (/explainers/settings). */
export const TAB_KEYS: readonly SettingKey[] = ['music_enabled', 'sfx_enabled', 'opener_on', 'opener_voice', 'per_reel_cap_usd', 'daily_spend_cap_usd'];

export function SettingsForm({ initial, hide = [], only }: {
  initial: ExplainersSettings;
  /** Settings shown elsewhere (the Settings tab's State owns auto-render; the Calendar owns the daily count). */
  hide?: SettingKey[];
  /** Show only these, in this order (the Settings tab's short list). */
  only?: readonly SettingKey[];
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);

  const baseline = useMemo(() => toDraft(saved), [saved]);
  const changed = FIELDS.filter((field) => draft[field.key] !== baseline[field.key]);

  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  function changes(): Record<string, unknown> {
    const next: Record<string, unknown> = {};
    for (const field of changed) next[field.key] = fromDraft(field, draft[field.key]);
    return next;
  }

  async function commit(next: Record<string, unknown>) {
    setBusy(true);
    setNote(null);
    try {
      const result = await requestJson<{ settings: ExplainersSettings }>('/api/explainers/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changes: next }),
      });
      setSaved(result.settings);
      setDraft(toDraft(result.settings));
      setNote('Saved.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  function askSave() {
    const next = changes();
    if (Object.keys(next).length === 0) return;
    setPending(next);
    if (next.auto_render === true) {
      setConfirm('auto_render');
      return;
    }
    if (next.mode === 'production') {
      setConfirm('production');
      return;
    }
    void commit(next);
  }

  function acceptConfirm() {
    if (!pending || !confirm) return;
    if (confirm === 'auto_render' && pending.mode === 'production') {
      setConfirm('production');
      return;
    }
    const next = pending;
    setConfirm(null);
    setPending(null);
    void commit(next);
  }

  const dialog = confirm ? CONFIRM[confirm] : null;

  return (
    <>
      <form
        className="ex-settings"
        onSubmit={(event) => {
          event.preventDefault();
          askSave();
        }}
      >
        {(only ? only.map((key) => FIELDS.find((f) => f.key === key)!).filter(Boolean) : FIELDS.filter((field) => !hide.includes(field.key))).map((field) => {
          const id = `ex-setting-${field.key}`;
          const value = draft[field.key];
          const set = (next: string | boolean) => setDraft((d) => ({ ...d, [field.key]: next }));
          return (
            <div className="rh-card" key={field.key}>
              <div className="rh-card__row">
                <div>
                  <h2 className="rh-card__title rh-card__title--flush">{field.label}</h2>
                  <p className="rh-muted">{field.help}</p>
                </div>
                {field.kind === 'bool' ? (
                  <label className="rh-switch">
                    <input
                      id={id}
                      type="checkbox"
                      checked={value === true}
                      aria-label={field.label}
                      onChange={(e) => set(e.target.checked)}
                    />
                    <span className="rh-switch__track" aria-hidden="true" />
                    {value === true ? 'On' : 'Off'}
                  </label>
                ) : field.kind === 'mode' ? (
                  <HeliosMenu value={String(value)} options={MODE_OPTIONS} onChange={set} />
                ) : field.kind === 'opener' ? (
                  <HeliosMenu value={String(value)} options={OPENER_OPTIONS} onChange={set} />
                ) : (
                  <input
                    id={id}
                    className="helios-field-input"
                    type={field.kind === 'number' ? 'number' : 'text'}
                    step={field.kind === 'number' ? 'any' : undefined}
                    value={String(value)}
                    aria-label={field.label}
                    placeholder={field.kind === 'optional-text' ? 'not set' : undefined}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
              </div>
            </div>
          );
        })}
        <div className="ex-actions">
          <button type="submit" className="rh-btn rh-btn--primary" disabled={busy || changed.length === 0}>
            {busy && <Loader2 size={14} className="rh-spin" />}
            Save{changed.length > 0 ? ` (${changed.length})` : ''}
          </button>
          {changed.length > 0 && !busy && (
            <button type="button" className="rh-btn rh-btn--quiet" onClick={() => setDraft(baseline)}>
              Discard
            </button>
          )}
        </div>
      </form>

      {dialog && (
        <div className="rh-confirm" role="presentation" onClick={() => { setConfirm(null); setPending(null); }}>
          <div
            className="rh-confirm__card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ex-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="ex-confirm-title">{dialog.title}</h2>
            <p>{dialog.body}</p>
            <div className="rh-confirm__actions">
              <button type="button" className="rh-btn" onClick={() => { setConfirm(null); setPending(null); }}>
                Cancel
              </button>
              <button type="button" className="rh-btn rh-btn--primary" onClick={acceptConfirm}>
                {dialog.accept}
              </button>
            </div>
          </div>
        </div>
      )}

      {note && (
        <p className="rh-toast" role="status">
          {note}
        </p>
      )}
    </>
  );
}
