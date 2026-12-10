import Link from 'next/link';
import { Check, Star, X } from 'lucide-react';

import { GameDaysPanel } from '@/components/resource-tracker/GameDaysPanel';
import { QuestionsStepper } from '@/components/resource-tracker/QuestionsStepper';
import { TrackerChart } from '@/components/resource-tracker/TrackerChart';
import { shortDate } from '@/components/resource-tracker/short-date';
import type { CalendarStats, GameQuestionRow, GameStats, TrackerRange } from '@/lib/resource-tracker/types';

/**
 * Resource Tracker (migration 14): server-drawn on components/ui classes and brand tokens. The page reads the stats
 * on the server; only the charts, the questions stepper and Today and tomorrow are client code.
 */
export type Resource = 'calendar' | 'game';

const RESOURCES: Array<[Resource, string]> = [['calendar', 'Networking calendar'], ['game', 'Are you smarter than AI?']];
export const RANGES: Array<[TrackerRange, string]> = [['14d', '14 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']];

/** Series colours: the brand chart hues (same orange, blue and teal as before). */
const C = { players: 'var(--hx-chart-1)', ai: 'var(--hx-chart-2)', fresh: 'var(--hx-chart-6)', clicks: 'var(--hx-chart-1)', visitors: 'var(--hx-chart-2)' };

const METRO_LABEL: Record<string, string> = { miami: 'Miami', boston: 'Boston', nyc: 'New York', sf: 'San Francisco', unknown: 'Unknown' };
const pct = (v: number | null, digits = 0) => (v === null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`);
const int = (v: number | null) => (v === null ? '—' : Math.round(v).toLocaleString('en-US'));

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="hx-tile">
      <div className="hx-tile__label"><span>{label}</span></div>
      <div className="hx-tile__value">{value}</div>
      <div className="hx-tile__delta">{sub}</div>
    </div>
  );
}

/** A sheet with its title (and optional sub line / tools) on the page above it. */
export function Sheet({ title, sub, tools, children, id }: { title: string; sub?: string; tools?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section className="rt-sec" aria-labelledby={id}>
      <header className="rt-head">
        <div>
          <h3 id={id} className="rt-head__title">{title}</h3>
          {sub ? <p className="rt-head__sub">{sub}</p> : null}
        </div>
        {tools ? <div className="rt-head__tools">{tools}</div> : null}
      </header>
      <div className="rt-sheet">{children}</div>
    </section>
  );
}

function BarList({ title, rows }: { title: string; rows: Array<{ key: string; label: string; sub?: string; value: number }> }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Sheet title={title} tools={<span>RSVP clicks</span>}>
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
    </Sheet>
  );
}

export function TrackerError({ message }: { message: string }) {
  return <p className="rt-error" role="alert">{message}</p>;
}

/* ── Networking calendar ─────────────────────────────────────────────── */

export function CalendarView({ data }: { data: CalendarStats }) {
  const dates = data.days.map((d) => d.date);
  const rate = data.totals.visitors ? data.totals.clicks / data.totals.visitors : null;
  return (
    <>
      <p className="rt-note">
        {data.trackingSince
          ? `Counting RSVP clicks since ${shortDate(data.trackingSince)}. Crawlers and link previews are left out${data.totals.botHits ? ` (${data.totals.botHits} in this range)` : ''}.`
          : 'No RSVP clicks counted yet. Counting starts with the first calendar publish after this deploy.'}
        {data.viewsNote ? ` ${data.viewsNote}` : ''}
      </p>
      <div className="hx-tiles">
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
        extra={data.days.map((d) => [['Calendar visitors', int(d.visitors)], ['Click-through', pct(d.visitors ? d.clicks / d.visitors : null, 1)]])}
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
        <BarList title="Top events" rows={data.topEvents.map((e) => ({ key: e.id, label: e.title, sub: [METRO_LABEL[e.metro] ?? e.metro, e.start ? shortDate(e.start.slice(0, 10)) : null].filter(Boolean).join(' · '), value: e.clicks }))} />
        <BarList title="By city" rows={data.metros.map((m) => ({ key: m.metro, label: METRO_LABEL[m.metro] ?? m.metro, value: m.clicks }))} />
      </div>
    </>
  );
}

/* ── Are you smarter than AI? ────────────────────────────────────────── */

function ScoreCell({ cell }: { cell: { score: number; beatAi: boolean } | undefined }) {
  if (!cell) return <td className="rt-heat rt-heat--none" aria-label="Did not play">·</td>;
  return (
    <td className="rt-heat" style={{ ['--heat' as string]: `${12 + cell.score * 17}%` }} title={`${cell.score} of 5${cell.beatAi ? ', beat the AI' : ''}`}>
      {cell.score}{cell.beatAi ? <Star className="rt-heat__star" aria-label="beat the AI" /> : null}
    </td>
  );
}

/** One day's questions, drawn on the server; the stepper (client) shows one day at a time. */
function QuestionList({ qs }: { qs: GameQuestionRow[] }) {
  return (
    <ol className="rt-questions">
      {qs.map((q) => {
        const rightShare = q.answers ? q.right / q.answers : null;
        return (
          <li key={q.position} className="rt-question">
            <span className="rt-question__n" aria-hidden="true">{q.position}</span>
            <div>
              <div className="rt-question__text">{q.question}</div>
              <div className="rt-question__opts">
                {q.options.map((o) => (
                  <span key={o.letter} className={o.letter === q.correct ? 'rt-opt--correct' : undefined}>
                    {o.letter}. {o.text}{o.letter === q.correct ? <Check aria-label="correct" /> : null}
                  </span>
                ))}
              </div>
              <div className="rt-question__stats">
                <span className="rt-ai">{q.aiRight ? <Check aria-hidden="true" /> : <X aria-hidden="true" />} AI picked {q.aiPicked}</span>
                <span className="rt-meter" aria-label={`Players right: ${pct(rightShare)}`}>
                  <span className="rt-meter__track"><span className="rt-meter__fill" style={{ width: `${(rightShare ?? 0) * 100}%` }} /></span>
                  <span>{pct(rightShare)} of players right</span>
                </span>
                <span>{q.medianSeconds === null ? 'no answers yet' : `median ${q.medianSeconds.toFixed(1)} s`}{q.timeouts ? ` · ${q.timeouts} timed out` : ''}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function GameView({ data }: { data: GameStats }) {
  if (!data.configured) {
    return (
      <>
        <p className="rt-note">
          Game stats live in the website&apos;s Supabase. Create the read-only login with <code>db/site_game_reader_role.sql</code>, then set <code>GAME_STATS_DATABASE_URL</code> in the hub.
        </p>
        <GameDaysPanel />
      </>
    );
  }
  const dates = data.days.map((d) => d.date);
  const recent = data.days.slice(-14);
  const qDays = data.days.filter((d) => data.questions[d.dayNumber]?.length);
  return (
    <>
      {data.error ? <TrackerError message={`Could not read the game database: ${data.error}`} /> : null}
      {data.viewsNote ? <p className="rt-note">{data.viewsNote}</p> : null}
      <div className="hx-tiles">
        <Tile label="Players" value={int(data.totals.players)} sub={`${int(data.totals.plays)} finished games`} />
        <Tile label="Beat the AI" value={pct(data.totals.beatAiShare)} sub="Share of finished games" />
        <Tile label="Returning" value={pct(data.totals.returningShare)} sub="Games by players who played before" />
        <Tile label="Finish rate" value={pct(data.totals.finishRate)} sub="Finished of started" />
      </div>
      <TrackerChart
        title="Players per day"
        subtitle="Finished daily games, by first-time and returning players"
        dates={dates}
        kind="stacked"
        series={[
          { key: 'returning', label: 'Returning', color: C.players, values: data.days.map((d) => d.returningPlayers) },
          { key: 'new', label: 'New', color: C.fresh, values: data.days.map((d) => d.newPlayers) },
        ]}
        extra={data.days.map((d) => [['Players', int(d.players)], ['Started', int(d.started)], ['Game page visitors', int(d.visitors)]])}
        emptyText="No games played in this range yet."
      />
      <TrackerChart
        title="Players vs the AI"
        subtitle="Correct answers out of 5: the players' average and the AI's score"
        dates={dates}
        kind="lines"
        yMax={5}
        series={[
          { key: 'players', label: 'Players (avg)', color: C.players, values: data.days.map((d) => d.avgScore) },
          { key: 'ai', label: 'AI', color: C.ai, values: data.days.map((d) => d.aiScore) },
        ]}
        extra={data.days.map((d) => [['Players avg points', int(d.avgPoints)], ['AI points', int(d.aiPoints)], ['Beat the AI', d.players ? `${d.beatAi} of ${d.players}` : '—']])}
      />
      <Sheet title="Most games played" sub="Correct answers each day (darker is higher); the star means they beat the AI. Players who saved progress show their email.">
        {!data.topPlayers.length ? <p className="rt-muted">No finished games yet.</p> : (
          <div className="rt-tablewrap">
            <table className="rt-table rt-players">
              <thead>
                <tr>
                  <th scope="col">Player</th><th scope="col">Games</th><th scope="col">Avg</th><th scope="col">Wins</th>
                  {recent.map((d) => <th key={d.dayNumber} scope="col" className="rt-heat__head" title={`Day ${d.dayNumber}`}>{shortDate(d.date).replace(/^[A-Za-z]+ /, '')}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.topPlayers.map((p) => (
                  <tr key={p.key}>
                    <th scope="row" className="rt-players__name" title={p.name}>{p.name}</th>
                    <td>{p.games}</td><td>{p.avgScore.toFixed(1)}</td><td>{p.wins}</td>
                    {recent.map((d) => <ScoreCell key={d.dayNumber} cell={p.byDay[d.dayNumber]} />)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Sheet>
      {qDays.length ? (
        <QuestionsStepper
          days={qDays.map((d) => ({
            title: `Questions · Day ${d.dayNumber}`,
            sub: `${shortDate(d.date)} · ${d.players} players · AI right on ${d.aiScore ?? '—'} of 5`,
          }))}
        >
          {qDays.map((d) => <QuestionList key={d.dayNumber} qs={data.questions[d.dayNumber] ?? []} />)}
        </QuestionsStepper>
      ) : null}
      <GameDaysPanel />
    </>
  );
}

/* ── Page frame ──────────────────────────────────────────────────────── */

export function TrackerFrame({ resource, range, children }: { resource: Resource; range: TrackerRange; children: React.ReactNode }) {
  const href = (view: Resource, r: TrackerRange) => `/resource-tracker?view=${view}&range=${r}`;
  return (
    <main className="app-shell">
      <div className="hx rt">
        <header className="rt-pagehead hx-glow">
          <h1 className="hx-title">Resource Tracker</h1>
          <p className="hx-muted">How people use the free tools on heliosgroup.ai</p>
        </header>
        <nav className="rt-toolbar" aria-label="Resource Tracker views">
          <div className="hx-seg hx-seg--accent" role="group" aria-label="Resource">
            {RESOURCES.map(([id, label]) => (
              <Link key={id} href={href(id, range)} replace scroll={false} className="hx-seg__opt" aria-current={resource === id ? 'page' : undefined}>{label}</Link>
            ))}
          </div>
          <div className="hx-seg" role="group" aria-label="Date range">
            {RANGES.map(([id, label]) => (
              <Link key={id} href={href(resource, id)} replace scroll={false} className="hx-seg__opt" aria-current={range === id ? 'page' : undefined}>{label}</Link>
            ))}
          </div>
        </nav>
        {children}
      </div>
    </main>
  );
}
