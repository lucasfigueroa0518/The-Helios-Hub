import Link from 'next/link';
import { Camera, Check, Sparkles, Star, X } from 'lucide-react';

import { GameDaysPanel } from '@/components/resource-tracker/GameDaysPanel';
import { QuestionsStepper } from '@/components/resource-tracker/QuestionsStepper';
import { TrackerChart } from '@/components/resource-tracker/TrackerChart';
import { shortDate } from '@/components/resource-tracker/short-date';
import { GAME_TITLE, type CalendarStats, type GameDayRow, type GameImageRow, type GameKey, type GameQuestionRow, type GamesOverview, type GameStats, type TrackerRange } from '@/lib/resource-tracker/types';

/**
 * Resource Tracker (migration 14): server-drawn on components/ui classes and brand tokens. The page reads the stats
 * on the server; only the charts, the day steppers and Today and tomorrow are client code.
 */
export type Resource = 'calendar' | 'game';

const RESOURCES: Array<[Resource, string]> = [['calendar', 'Networking calendar'], ['game', 'Daily games']];
export const RANGES: Array<[TrackerRange, string]> = [['14d', '14 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']];

/** Series colours: the brand chart hues (same orange, blue and teal as before). */
const C = { players: 'var(--hx-chart-1)', ai: 'var(--hx-chart-2)', fresh: 'var(--hx-chart-6)', clicks: 'var(--hx-chart-1)', visitors: 'var(--hx-chart-2)' };

const METRO_LABEL: Record<string, string> = { miami: 'Miami', boston: 'Boston', nyc: 'New York', sf: 'San Francisco', unknown: 'Unknown' };
const pct = (v: number | null, digits = 0) => (v === null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`);
const int = (v: number | null) => (v === null ? '—' : Math.round(v).toLocaleString('en-US'));
const one = (v: number | null) => (v === null ? '—' : v.toFixed(1));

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

/* ── The daily games ─────────────────────────────────────────────────── */

const GAMES: Array<[GameKey | 'both', string]> = [['both', 'Both games'], ['stai', GAME_TITLE.stai], ['roa', GAME_TITLE.roa]];
/** Each game keeps one color everywhere it is a series (validated: CVD ΔE 23, normal 36; orange sits under 3:1, so lines carry end labels and a table view). */
const GAME_COLOR: Record<GameKey, string> = { stai: 'var(--hx-chart-1)', roa: 'var(--hx-chart-2)' };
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
      {cell.score}{cell.win ? <Star className="rt-heat__star" aria-label={winLabel} /> : null}
    </td>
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
                <Meter share={rightShare} label="of players right" />
                <span>{q.medianSeconds === null ? 'no answers yet' : `median ${q.medianSeconds.toFixed(1)} s`}{q.timeouts ? ` · ${q.timeouts} timed out` : ''}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function PlayersTable({ data, winLabel, winsHead }: { data: GameStats; winLabel: string; winsHead: string }) {
  const recent = data.days.slice(-14);
  return (
    <Sheet title="Most games played" sub={`Correct answers each day (darker is higher); the star means ${winLabel}. Players who saved progress show their email.`}>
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
    </Sheet>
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
      extra={data.days.map((d) => [['Players', int(d.players)], ['Started', int(d.started)], ['Game page visitors', int(d.visitors)]])}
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

function StaiView({ data }: { data: GameStats }) {
  const qDays = data.days.filter((d) => data.questions[d.dayNumber]?.length);
  return (
    <>
      {data.viewsNote ? <p className="rt-note">{data.viewsNote}</p> : null}
      <div className="hx-tiles">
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
        extra={data.days.map((d) => [['Players avg points', int(d.avgPoints)], ['AI points', int(d.aiPoints)], ['Beat the AI', d.players ? `${d.beatAi} of ${d.players}` : '—']])}
      />
      <PlayersTable data={data} winLabel="they beat the AI" winsHead="Wins" />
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

/** "Real or AI?": how well people tell real photos from AI images, and which pictures fooled them. */
function SpotPanel({ data }: { data: GameStats }) {
  const rows: Array<[string, number | null]> = [['Real photos', data.totals.realRight ?? null], ['AI images', data.totals.aiRight ?? null]];
  return (
    <Sheet title="How often players call it right" sub="Every answer in this range, by what the picture really was. Lower means harder to tell.">
      <ul className="rt-bars">
        {rows.map(([label, share]) => (
          <li key={label} className="rt-bar">
            <span className="rt-bar__fill" style={{ width: `${(share ?? 0) * 100}%` }} aria-hidden="true" />
            <span className="rt-bar__label">{label}</span>
            <span className="rt-bar__value">{pct(share)}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** One day's pictures, drawn on the server; the stepper (client) shows one day at a time. */
function PictureList({ imgs }: { imgs: GameImageRow[] }) {
  const shares = imgs.map((i) => (i.answers ? i.right / i.answers : null));
  const answered = shares.filter((v): v is number => v !== null);
  // Flag only a clear lowest: a tie names no picture.
  const low = Math.min(...answered);
  const hardest = answered.length > 1 && answered.filter((v) => v === low).length === 1 ? shares.indexOf(low) : -1;
  return (
    <ol className="rt-images">
      {imgs.map((img, k) => (
        <li key={img.position} className="rt-image">
          <div className="rt-image__frame">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt={`Picture ${img.position}`} loading="lazy" />
            {k === hardest ? <span className="hx-badge hx-badge--needs rt-image__flag">Fooled the most</span> : null}
          </div>
          <span className="hx-badge">
            {img.truth === 'ai' ? <Sparkles aria-hidden="true" /> : <Camera aria-hidden="true" />} {img.truth === 'ai' ? 'AI image' : 'Real photo'}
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
  );
}

function RoaView({ data }: { data: GameStats }) {
  const pDays = data.days.filter((d) => data.images[d.dayNumber]?.length);
  return (
    <>
      {data.viewsNote ? <p className="rt-note">{data.viewsNote}</p> : null}
      <div className="hx-tiles">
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
      {pDays.length ? (
        <QuestionsStepper
          days={pDays.map((d) => {
            const imgs = data.images[d.dayNumber] ?? [];
            return {
              title: `Pictures · Day ${d.dayNumber}`,
              sub: `${shortDate(d.date)} · ${d.players} players · ${imgs.filter((i) => i.truth === 'ai').length} AI, ${imgs.filter((i) => i.truth === 'real').length} real`,
            };
          })}
        >
          {pDays.map((d) => <PictureList key={d.dayNumber} imgs={data.images[d.dayNumber] ?? []} />)}
        </QuestionsStepper>
      ) : null}
      <TrackerChart
        title="Average score per day"
        subtitle="Right answers out of 5"
        dates={data.days.map((d) => d.date)}
        kind="lines"
        yMax={5}
        height={180}
        series={[{ key: 'avg', label: 'Average score', color: GAME_COLOR.roa, values: data.days.map((d) => d.avgScore) }]}
        extra={data.days.map((d) => [['Perfect 5/5', d.players ? `${d.perfect} of ${d.players}` : '—']])}
      />
      <PlayersTable data={data} winLabel="a perfect 5/5" winsHead="5/5" />
    </>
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
    <>
      <div className="hx-tiles">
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
        extra={dates.map((date) => games.map((g): [string, string] => [`${SHORT[g]} new`, int(maps[g].get(date)?.newPlayers ?? null)]))}
        emptyText="No games played in this range yet."
      />
      <Sheet title="Side by side" sub="The same measures for each game over this range.">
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
      </Sheet>
    </>
  );
}

export function GameView({ data, game }: { data: GameStats | GamesOverview; game: GameKey | 'both' }) {
  if (!data.configured) return <><NotConfigured />{game === 'stai' ? <GameDaysPanel /> : null}</>;
  return (
    <>
      {data.error ? <TrackerError message={`Could not read the game database: ${data.error}`} /> : null}
      {game === 'both' ? <OverviewView data={data as GamesOverview} /> : game === 'roa' ? <RoaView data={data as GameStats} /> : <StaiView data={data as GameStats} />}
    </>
  );
}

/* ── Page frame ──────────────────────────────────────────────────────── */

export function TrackerFrame({ resource, range, game = 'both', children }: { resource: Resource; range: TrackerRange; game?: GameKey | 'both'; children: React.ReactNode }) {
  const href = (view: Resource, r: TrackerRange, g: GameKey | 'both' = game) => `/resource-tracker?view=${view}&range=${r}${view === 'game' ? `&game=${g}` : ''}`;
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
          {resource === 'game' ? (
            <div className="hx-seg" role="group" aria-label="Game">
              {GAMES.map(([id, label]) => (
                <Link key={id} href={href('game', range, id)} replace scroll={false} className="hx-seg__opt" aria-current={game === id ? 'page' : undefined}>{label}</Link>
              ))}
            </div>
          ) : null}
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
