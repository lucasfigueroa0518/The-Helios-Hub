'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, Camera, Check, ChevronLeft, ChevronRight, Gamepad2, Sparkles, X } from 'lucide-react';

import { HubLoadingSpinner } from '@/app/hub/hub-loading';
import { GameDaysPanel } from '@/components/resource-tracker/GameDaysPanel';
import { shortDate, TrackerChart } from '@/components/resource-tracker/TrackerChart';
import { GAME_TITLE, parseGame, type CalendarStats, type GameDayRow, type GameKey, type GamesOverview, type GameStats, type TrackerRange } from '@/lib/resource-tracker/types';

type Resource = 'calendar' | 'game';

const RESOURCES: Array<{ id: Resource; label: string; Icon: typeof CalendarDays }> = [
  { id: 'calendar', label: 'Networking calendar', Icon: CalendarDays },
  { id: 'game', label: 'Daily games', Icon: Gamepad2 },
];
const RANGES: Array<[TrackerRange, string]> = [['14d', '14 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']];

/** Series colors (validated with the dataviz skill's checker: CVD and normal-vision separation pass on white). */
const C = { players: 'var(--chart-1)', ai: 'var(--chart-2)', fresh: 'var(--chart-6)', clicks: 'var(--chart-1)', visitors: 'var(--chart-2)' };

const METRO_LABEL: Record<string, string> = { miami: 'Miami', boston: 'Boston', nyc: 'New York', sf: 'San Francisco', unknown: 'Unknown' };
const pct = (v: number | null, digits = 0) => (v === null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`);
const one = (v: number | null) => (v === null ? '—' : v.toFixed(1));
const int = (v: number | null) => (v === null ? '—' : Math.round(v).toLocaleString('en-US'));

function useJson<T>(url: string): { data: T | null; error: string | null; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fetch(url, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setState({ data: null, error: body.error ?? `HTTP ${res.status}`, loading: false });
        else setState({ data: body as T, error: null, loading: false });
      })
      .catch((err: unknown) => live && setState({ data: null, error: err instanceof Error ? err.message : String(err), loading: false }));
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile rt-tile">
      <span className="stat-tile__label">{label}</span>
      <span className="stat-tile__value">{value}</span>
      {sub ? <span className="stat-tile__sub">{sub}</span> : null}
    </div>
  );
}

function BarList({ title, rows, unit }: { title: string; rows: Array<{ key: string; label: string; sub?: string; value: number }>; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="rt-panel">
      <header className="rt-panel__head"><h3 className="rt-chart__title">{title}</h3><span className="rt-muted rt-small">{unit}</span></header>
      {!rows.length ? <p className="rt-muted">No clicks in this range yet.</p> : (
        <ul className="rt-bars">
          {rows.map((r) => (
            <li key={r.key} className="rt-bar">
              <span className="rt-bar__fill" style={{ width: `${(r.value / max) * 100}%` }} aria-hidden="true" />
              <span className="rt-bar__label" title={r.label}>{r.label}{r.sub ? <small>{r.sub}</small> : null}</span>
              <span className="rt-bar__value">{r.value.toLocaleString('en-US')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ── Networking calendar ─────────────────────────────────────────────── */

function CalendarView({ range }: { range: TrackerRange }) {
  const { data, error, loading } = useJson<CalendarStats>(`/api/resource-tracker/calendar?range=${range}`);
  if (loading && !data) return <HubLoadingSpinner />;
  if (error) return <p className="field__error">{error}</p>;
  if (!data) return null;
  const dates = data.days.map((d) => d.date);
  const rate = data.totals.visitors ? data.totals.clicks / data.totals.visitors : null;
  return (
    <div className="rt-view">
      <p className="rt-note">
        {data.trackingSince
          ? `Counting RSVP clicks since ${shortDate(data.trackingSince)}. Crawlers and link previews are left out${data.totals.botHits ? ` (${data.totals.botHits} in this range)` : ''}.`
          : 'No RSVP clicks counted yet. Counting starts with the first calendar publish after this deploy.'}
        {data.viewsNote ? ` ${data.viewsNote}` : ''}
      </p>
      <div className="rt-tiles">
        <Tile label="RSVP clicks" value={int(data.totals.clicks)} sub="People sent to an event page" />
        <Tile label="Calendar visitors" value={int(data.totals.visitors)} sub="Vercel Web Analytics" />
        <Tile label="Click-through" value={pct(rate, 1)} sub="RSVP clicks per visitor" />
        <Tile label="Events clicked" value={int(data.totals.eventsClicked)} sub="Distinct events" />
      </div>
      <TrackerChart
        title="RSVP clicks per day"
        subtitle="New York days"
        dates={dates}
        kind="bars"
        series={[{ key: 'clicks', label: 'RSVP clicks', color: C.clicks, values: data.days.map((d) => d.clicks) }]}
        extra={(i) => [['Calendar visitors', int(data.days[i]!.visitors)], ['Click-through', pct(data.days[i]!.visitors ? data.days[i]!.clicks / data.days[i]!.visitors! : null, 1)]]}
        emptyText="No RSVP clicks in this range yet."
      />
      {data.totals.visitors !== null ? (
        <TrackerChart
          title="Calendar visitors per day"
          subtitle="Vercel Web Analytics (UTC days, at most the last 62)"
          dates={dates}
          kind="lines"
          height={180}
          series={[{ key: 'visitors', label: 'Visitors', color: C.visitors, values: data.days.map((d) => d.visitors) }]}
        />
      ) : null}
      <div className="rt-split">
        <BarList title="Top events" unit="RSVP clicks" rows={data.topEvents.map((e) => ({ key: e.id, label: e.title, sub: [METRO_LABEL[e.metro] ?? e.metro, e.start ? shortDate(e.start.slice(0, 10)) : null].filter(Boolean).join(' · '), value: e.clicks }))} />
        <BarList title="By city" unit="RSVP clicks" rows={data.metros.map((m) => ({ key: m.metro, label: METRO_LABEL[m.metro] ?? m.metro, value: m.clicks }))} />
      </div>
    </div>
  );
}

/* ── The daily games ─────────────────────────────────────────────────── */

const GAMES: Array<[GameKey | 'both', string]> = [['both', 'Both games'], ['stai', GAME_TITLE.stai], ['roa', GAME_TITLE.roa]];
/** Each game keeps one color everywhere it is a series (validated: CVD ΔE 23, normal 36; orange sits under 3:1, so lines carry end labels and a table view). */
const GAME_COLOR: Record<GameKey, string> = { stai: 'var(--chart-1)', roa: 'var(--chart-2)' };
const SHORT: Record<GameKey, string> = { stai: 'Smarter than AI', roa: 'Real or AI?' };

function addDay(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function ScoreCell({ cell, winLabel }: { cell: { score: number; win: boolean } | undefined; winLabel: string }) {
  if (!cell) return <td className="rt-heat rt-heat--none" aria-label="Did not play">·</td>;
  return (
    <td className="rt-heat" style={{ ['--heat' as string]: `${12 + cell.score * 17}%` }} title={`${cell.score} of 5${cell.win ? `, ${winLabel}` : ''}`}>
      {cell.score}{cell.win ? <sup aria-label={winLabel}>★</sup> : null}
    </td>
  );
}

function PlayersTable({ data, winLabel, winsHead }: { data: GameStats; winLabel: string; winsHead: string }) {
  const recent = data.days.slice(-14);
  return (
    <section className="rt-panel">
      <header className="rt-panel__head">
        <div>
          <h3 className="rt-chart__title">Most games played</h3>
          <p className="rt-chart__sub">Correct answers each day (darker is higher); ★ {winLabel}. Players who saved progress show their email.</p>
        </div>
      </header>
      {!data.topPlayers.length ? <p className="rt-muted">No finished games in this range yet.</p> : (
        <div className="rt-tablewrap">
          <table className="rt-table rt-players">
            <thead>
              <tr>
                <th scope="col">Player</th><th scope="col">Games</th><th scope="col">Avg</th><th scope="col">{winsHead}</th>
                {recent.map((d) => <th key={d.dayNumber} scope="col" className="rt-heat__head" title={`Day ${d.dayNumber}`}>{shortDate(d.date).replace(/^[A-Za-z]+ /, '')}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.topPlayers.map((p) => (
                <tr key={p.key}>
                  <th scope="row" className="rt-players__name" title={p.name}>{p.name}</th>
                  <td>{p.games}</td><td>{p.avgScore.toFixed(1)}</td><td>{p.wins}</td>
                  {recent.map((d) => <ScoreCell key={d.dayNumber} cell={p.byDay[d.dayNumber]} winLabel={winLabel} />)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PlayersPerDay({ data }: { data: GameStats }) {
  return (
    <TrackerChart
      title="Players per day"
      subtitle="Finished daily games, by first-time and returning players"
      dates={data.days.map((d) => d.date)}
      kind="stacked"
      series={[
        { key: 'returning', label: 'Returning', color: C.players, values: data.days.map((d) => d.returningPlayers) },
        { key: 'new', label: 'New', color: C.fresh, values: data.days.map((d) => d.newPlayers) },
      ]}
      extra={(i) => [['Players', int(data.days[i]!.players)], ['Started', int(data.days[i]!.started)], ['Game page visitors', int(data.days[i]!.visitors)]]}
      emptyText="No games played in this range yet."
    />
  );
}

function NotConfigured() {
  return (
    <p className="rt-note">
      Game stats live in the website&apos;s Supabase. Create the read-only login with <code>db/site_game_reader_role.sql</code>, then set <code>GAME_STATS_DATABASE_URL</code> in the hub.
    </p>
  );
}

function QuestionsForDay({ data }: { data: GameStats }) {
  const days = data.days.filter((d) => data.questions[d.dayNumber]?.length);
  const [idx, setIdx] = useState<number | null>(null);
  const at = idx ?? days.length - 1;
  const day = days[at];
  if (!day) return null;
  const qs = data.questions[day.dayNumber] ?? [];
  return (
    <section className="rt-panel">
      <header className="rt-panel__head">
        <div>
          <h3 className="rt-chart__title">Questions · Day {day.dayNumber}</h3>
          <p className="rt-chart__sub">{shortDate(day.date)} · {day.players} players · AI right on {day.aiScore ?? '—'} of 5</p>
        </div>
        <DayStepper at={at} count={days.length} onChange={setIdx} />
      </header>
      <ol className="rt-questions">
        {qs.map((q) => {
          const rightShare = q.answers ? q.right / q.answers : null;
          return (
            <li key={q.position} className="rt-question">
              <div className="rt-question__text">{q.question}</div>
              <div className="rt-question__opts">
                {q.options.map((o) => (
                  <span key={o.letter} className={`rt-opt${o.letter === q.correct ? ' rt-opt--correct' : ''}`}>
                    {o.letter}. {o.text}{o.letter === q.correct ? <Check size={12} aria-label="correct" /> : null}
                  </span>
                ))}
              </div>
              <div className="rt-question__stats">
                <span className={`rt-pill ${q.aiRight ? 'rt-pill--ai' : 'rt-pill--miss'}`}>
                  {q.aiRight ? <Check size={12} aria-hidden="true" /> : <X size={12} aria-hidden="true" />} AI picked {q.aiPicked}
                </span>
                <Meter share={rightShare} label="of players right" />
                <span className="rt-muted rt-small">{q.medianSeconds === null ? 'no answers yet' : `median ${q.medianSeconds.toFixed(1)} s`}{q.timeouts ? ` · ${q.timeouts} timed out` : ''}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function DayStepper({ at, count, onChange }: { at: number; count: number; onChange: (i: number) => void }) {
  return (
    <div className="rt-stepper">
      <button type="button" className="btn btn--quiet" aria-label="Earlier day" disabled={at <= 0} onClick={() => onChange(at - 1)}><ChevronLeft size={16} /></button>
      <button type="button" className="btn btn--quiet" aria-label="Later day" disabled={at >= count - 1} onClick={() => onChange(at + 1)}><ChevronRight size={16} /></button>
    </div>
  );
}

function Meter({ share, label }: { share: number | null; label: string }) {
  return (
    <span className="rt-meter" aria-label={`${pct(share)} ${label}`}>
      <span className="rt-meter__track"><span className="rt-meter__fill" style={{ width: `${(share ?? 0) * 100}%` }} /></span>
      <span>{pct(share)} {label}</span>
    </span>
  );
}

function StaiView({ data }: { data: GameStats }) {
  return (
    <div className="rt-view">
      {data.viewsNote ? <p className="rt-note">{data.viewsNote}</p> : null}
      <div className="rt-tiles">
        <Tile label="Players" value={int(data.totals.players)} sub={`${int(data.totals.plays)} finished games`} />
        <Tile label="Beat the AI" value={pct(data.totals.beatAiShare)} sub="Share of finished games" />
        <Tile label="Returning" value={pct(data.totals.returningShare)} sub="Games by players who played before" />
        <Tile label="Finish rate" value={pct(data.totals.finishRate)} sub="Finished of started" />
      </div>
      <PlayersPerDay data={data} />
      <TrackerChart
        title="Players vs the AI"
        subtitle="Correct answers out of 5: the players' average and the AI's score"
        dates={data.days.map((d) => d.date)}
        kind="lines"
        yMax={5}
        series={[
          { key: 'players', label: 'Players (avg)', color: C.players, values: data.days.map((d) => d.avgScore) },
          { key: 'ai', label: 'AI', color: C.ai, values: data.days.map((d) => d.aiScore) },
        ]}
        extra={(i) => {
          const d = data.days[i]!;
          return [['Players avg points', int(d.avgPoints)], ['AI points', int(d.aiPoints)], ['Beat the AI', d.players ? `${d.beatAi} of ${d.players}` : '—']];
        }}
      />
      <PlayersTable data={data} winLabel="beat the AI" winsHead="Wins" />
      <QuestionsForDay data={data} />
      <GameDaysPanel />
    </div>
  );
}

/** "Real or AI?": how well people tell real photos from AI images, and which pictures fooled them. */
function SpotPanel({ data }: { data: GameStats }) {
  const rows: Array<[string, number | null]> = [['Real photos', data.totals.realRight ?? null], ['AI images', data.totals.aiRight ?? null]];
  return (
    <section className="rt-panel">
      <header className="rt-panel__head">
        <div>
          <h3 className="rt-chart__title">How often players call it right</h3>
          <p className="rt-chart__sub">Every answer in this range, by what the picture really was. Lower means harder to tell.</p>
        </div>
      </header>
      <ul className="rt-bars rt-spot">
        {rows.map(([label, share]) => (
          <li key={label} className="rt-bar">
            <span className="rt-bar__fill" style={{ width: `${(share ?? 0) * 100}%` }} aria-hidden="true" />
            <span className="rt-bar__label">{label}</span>
            <span className="rt-bar__value">{pct(share)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PicturesForDay({ data }: { data: GameStats }) {
  const days = data.days.filter((d) => data.images[d.dayNumber]?.length);
  const [idx, setIdx] = useState<number | null>(null);
  const at = idx ?? days.length - 1;
  const day = days[at];
  if (!day) return null;
  const imgs = data.images[day.dayNumber] ?? [];
  const shares = imgs.map((i) => (i.answers ? i.right / i.answers : null));
  const answered = shares.filter((v): v is number => v !== null);
  // Flag only a clear lowest: a tie names no picture.
  const low = Math.min(...answered);
  const hardest = answered.length > 1 && answered.filter((v) => v === low).length === 1 ? shares.indexOf(low) : -1;
  return (
    <section className="rt-panel">
      <header className="rt-panel__head">
        <div>
          <h3 className="rt-chart__title">Pictures · Day {day.dayNumber}</h3>
          <p className="rt-chart__sub">{shortDate(day.date)} · {day.players} players · {imgs.filter((i) => i.truth === 'ai').length} AI, {imgs.filter((i) => i.truth === 'real').length} real</p>
        </div>
        <DayStepper at={at} count={days.length} onChange={setIdx} />
      </header>
      <ol className="rt-images">
        {imgs.map((img, k) => (
          <li key={img.position} className="rt-image">
            <div className="rt-image__frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt={`Picture ${img.position}`} loading="lazy" />
              {k === hardest ? <span className="rt-image__flag">Fooled the most</span> : null}
            </div>
            <span className={`rt-pill ${img.truth === 'ai' ? 'rt-pill--ai' : 'rt-pill--real'}`}>
              {img.truth === 'ai' ? <Sparkles size={12} aria-hidden="true" /> : <Camera size={12} aria-hidden="true" />} {img.truth === 'ai' ? 'AI image' : 'Real photo'}
            </span>
            <Meter share={shares[k] ?? null} label="right" />
            <span className="rt-muted rt-small">
              {img.answers ? `${img.calledAi} of ${img.answers} said AI` : 'no answers yet'}
              {img.medianSeconds !== null ? ` · ${img.medianSeconds.toFixed(1)} s` : ''}
              {img.timeouts ? ` · ${img.timeouts} timed out` : ''}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RoaView({ data }: { data: GameStats }) {
  return (
    <div className="rt-view">
      {data.viewsNote ? <p className="rt-note">{data.viewsNote}</p> : null}
      <div className="rt-tiles">
        <Tile label="Players" value={int(data.totals.players)} sub={`${int(data.totals.plays)} finished games`} />
        <Tile label="Average score" value={data.totals.avgScore === null ? '—' : `${one(data.totals.avgScore)} / 5`} sub="Right answers per game" />
        <Tile label="Perfect 5/5" value={pct(data.totals.perfectShare)} sub="Share of finished games" />
        <Tile label="Returning" value={pct(data.totals.returningShare)} sub="Games by players who played before" />
        <Tile label="Finish rate" value={pct(data.totals.finishRate)} sub="Finished of started" />
      </div>
      <div className="rt-split">
        <PlayersPerDay data={data} />
        <SpotPanel data={data} />
      </div>
      <PicturesForDay data={data} />
      <TrackerChart
        title="Average score per day"
        subtitle="Right answers out of 5"
        dates={data.days.map((d) => d.date)}
        kind="lines"
        yMax={5}
        height={180}
        series={[{ key: 'avg', label: 'Average score', color: GAME_COLOR.roa, values: data.days.map((d) => d.avgScore) }]}
        extra={(i) => [['Perfect 5/5', data.days[i]!.players ? `${data.days[i]!.perfect} of ${data.days[i]!.players}` : '—']]}
      />
      <PlayersTable data={data} winLabel="perfect 5/5" winsHead="5/5" />
    </div>
  );
}

/** Both games side by side: is each one growing, do people come back, and do players cross over. */
function OverviewView({ data }: { data: GamesOverview }) {
  const games: GameKey[] = ['stai', 'roa'];
  const firsts = games.map((g) => data[g].days[0]?.date).filter((d): d is string => Boolean(d)).sort();
  const lasts = games.map((g) => data[g].days.at(-1)?.date).filter((d): d is string => Boolean(d)).sort();
  const dates: string[] = [];
  if (firsts.length) for (let d = firsts[0]!; d <= lasts.at(-1)! && dates.length < 400; d = addDay(d, 1)) dates.push(d);
  const byDate = (g: GameKey) => new Map(data[g].days.map((d) => [d.date, d]));
  const maps = { stai: byDate('stai'), roa: byDate('roa') };
  const plays = data.stai.totals.plays + data.roa.totals.plays;
  const sumDays = (f: (d: GameDayRow) => number) => games.reduce((n, g) => n + data[g].days.reduce((m, d) => m + f(d), 0), 0);
  const started = sumDays((d) => d.started);
  const visitors = (g: GameKey) => (data[g].days.some((d) => d.visitors !== null) ? data[g].days.reduce((n, d) => n + (d.visitors ?? 0), 0) : null);

  const rows: Array<[string, (s: GameStats) => string]> = [
    ['Days live in range', (s) => int(s.days.length)],
    ['Players', (s) => int(s.totals.players)],
    ['Finished games', (s) => int(s.totals.plays)],
    ['Games per player', (s) => (s.totals.players ? one(s.totals.plays / s.totals.players) : '—')],
    ['Returning', (s) => pct(s.totals.returningShare)],
    ['Finish rate', (s) => pct(s.totals.finishRate)],
    ['Average score (of 5)', (s) => one(s.totals.avgScore)],
    ['Perfect 5/5', (s) => pct(s.totals.perfectShare)],
    ['Beat the AI', (s) => (s.game === 'stai' ? pct(s.totals.beatAiShare) : 'no AI player')],
    ['Page visitors', (s) => int(visitors(s.game))],
  ];
  return (
    <div className="rt-view">
      <div className="rt-tiles">
        <Tile label="Players" value={int(data.players)} sub="Across both games, each person once" />
        <Tile label="Played both" value={int(data.playedBoth)} sub={data.players ? `${pct(data.playedBoth / data.players)} of players` : 'No players yet'} />
        <Tile label="Finished games" value={int(plays)} sub={`${int(data.stai.totals.plays)} ${SHORT.stai} · ${int(data.roa.totals.plays)} ${SHORT.roa}`} />
        <Tile label="Returning" value={pct(plays ? sumDays((d) => d.returningPlayers) / plays : null)} sub="Games by players who played that game before" />
        <Tile label="Finish rate" value={pct(started ? plays / started : null)} sub="Finished of started, both games" />
      </div>
      <TrackerChart
        title="Players per day, by game"
        subtitle="Finished daily games. A line starts on the game's first day."
        dates={dates}
        kind="lines"
        series={games.map((g) => ({ key: g, label: SHORT[g], color: GAME_COLOR[g], values: dates.map((d) => maps[g].get(d)?.players ?? (data[g].days[0] && d >= data[g].days[0]!.date ? 0 : null)) }))}
        extra={(i) => games.map((g): [string, string] => [`${SHORT[g]} new`, int(maps[g].get(dates[i]!)?.newPlayers ?? null)])}
        emptyText="No games played in this range yet."
      />
      <section className="rt-panel">
        <header className="rt-panel__head">
          <div>
            <h3 className="rt-chart__title">Side by side</h3>
            <p className="rt-chart__sub">The same measures for each game over this range.</p>
          </div>
        </header>
        <div className="rt-tablewrap">
          <table className="rt-table rt-compare">
            <thead>
              <tr>
                <th scope="col">Measure</th>
                {games.map((g) => <th key={g} scope="col"><i className="rt-key" style={{ background: GAME_COLOR[g] }} aria-hidden="true" />{SHORT[g]}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, f]) => (
                <tr key={label}><th scope="row">{label}</th>{games.map((g) => <td key={g}>{f(data[g])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function GamesView({ range, game }: { range: TrackerRange; game: GameKey | 'both' }) {
  const { data, error, loading } = useJson<GameStats | GamesOverview>(`/api/resource-tracker/game?range=${range}&game=${game}`);
  if (loading && !data) return <HubLoadingSpinner />;
  if (error) return <p className="field__error">{error}</p>;
  if (!data) return null;
  if (!data.configured) return <div className="rt-view"><NotConfigured />{game === 'stai' ? <GameDaysPanel /> : null}</div>;
  return (
    <>
      {data.error ? <p className="field__error">Could not read the game database: {data.error}</p> : null}
      {game === 'both' ? <OverviewView data={data as GamesOverview} /> : game === 'roa' ? <RoaView data={data as GameStats} /> : <StaiView data={data as GameStats} />}
    </>
  );
}

/* ── Page ────────────────────────────────────────────────────────────── */

export function ResourceTracker() {
  const router = useRouter();
  const path = usePathname() ?? '/resource-tracker';
  const params = useSearchParams();
  const resource: Resource = params?.get('view') === 'game' ? 'game' : 'calendar';
  const game = parseGame(params?.get('game'));
  const range = (RANGES.find(([r]) => r === params?.get('range'))?.[0] ?? '30d') as TrackerRange;

  const set = useCallback((patch: Record<string, string>) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  }, [params, path, router]);

  return (
    <main className="app-shell">
      <section className="card">
        <div className="card__header">
          <div>
            <div className="card__title">Resource Tracker</div>
            <div className="card__subtitle">How people use the free tools on heliosgroup.ai</div>
          </div>
        </div>
        <div className="card__body rt">
          <div className="rt-toolbar">
            <div className="segmented rt-resources" role="tablist" aria-label="Resource">
              {RESOURCES.map(({ id, label, Icon }) => (
                <button key={id} type="button" role="tab" aria-selected={resource === id}
                  className={`segmented__item${resource === id ? ' segmented__item--active' : ''}`} onClick={() => set({ view: id })}>
                  <Icon size={14} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
            {resource === 'game' ? (
              <div className="segmented" role="tablist" aria-label="Game">
                {GAMES.map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={game === id}
                    className={`segmented__item${game === id ? ' segmented__item--active' : ''}`} onClick={() => set({ game: id })}>{label}</button>
                ))}
              </div>
            ) : null}
            <div className="segmented" aria-label="Date range">
              {RANGES.map(([id, label]) => (
                <button key={id} type="button" className={`segmented__item${range === id ? ' segmented__item--active' : ''}`} onClick={() => set({ range: id })}>{label}</button>
              ))}
            </div>
          </div>
          <div role="tabpanel">{resource === 'game' ? <GamesView key={`${game}-${range}`} range={range} game={game} /> : <CalendarView key={range} range={range} />}</div>
        </div>
      </section>
    </main>
  );
}
