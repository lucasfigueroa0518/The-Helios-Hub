import { Check } from 'lucide-react';

import { CostChart } from '@/components/social-hub/cost/CostChart';
import { dollars, money, perUnit, shortDay } from '@/components/social-hub/cost/format';
import { InfoPop } from '@/components/social-hub/cost/InfoPop';
import { RangeControls } from '@/components/social-hub/cost/RangeControls';
import { RefillTotal } from '@/components/social-hub/cost/RefillTotal';
import { WorthDrill, type WorthPost } from '@/components/social-hub/cost/WorthDrill';
import { hue, plain } from '@/components/social-hub/health/hx';
import { HubLink } from '@/components/social-hub/nav/HubNav';
import { fromHubMedia } from '@/components/ui/media-base';
import { Thumb } from '@/components/ui/Thumb';
import { CACHE_COVERED } from '@/lib/social-hub/cost-page/cache-covered';
import type { CostModel } from '@/lib/social-hub/cost-page/model';
import type { CostParams } from '@/lib/social-hub/cost-page/params';
import type { HubPost, Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';

const WASTE_PARTS = [
  { key: 'rejected', label: 'Rejected or regenerated', short: 'Rejected', cls: 'is-rejected' },
  { key: 'failed', label: 'Failed mid-pipeline', short: 'Failed', cls: 'is-failed' },
  { key: 'expired', label: 'Expired unused', short: 'Expired', cls: 'is-expired' },
] as const;

/** The page's URL with one thing changed (the same keys parseCostParams reads). */
function costHref(base: string, p: CostParams, changes: { type?: Vertical | null }): string {
  const q = new URLSearchParams();
  if (p.range !== 'month') q.set('range', p.range);
  if (p.range === 'custom') { q.set('from', p.from); q.set('to', p.to); }
  const type = 'type' in changes ? changes.type : p.vertical;
  if (type) q.set('type', type);
  if (p.mode !== 'all') q.set('mode', p.mode);
  const s = q.toString();
  return `${base}/analytics/cost${s ? `?${s}` : ''}`;
}

function eyebrow(p: CostParams, monthClosed: boolean): string {
  const month = new Date(`${p.to.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const when = p.range === 'month' ? `${month}${monthClosed ? '' : ' so far'}` : `${shortDay(p.from)}–${shortDay(p.to)}`;
  return `${when} · ${p.mode === 'all' ? 'all spend' : `${p.mode} only`} · usage only`;
}

/** Anthropic's own bill for the range against what the pipelines' ledgers recorded as Claude spend on the same days. */
function BillLine({ bill }: { bill: NonNullable<CostModel['bill']> }) {
  const gap = bill.billedMicros - bill.trackedMicros;
  const coverage = bill.days < bill.rangeDays ? ` (the report covers ${bill.days} of these ${bill.rangeDays} days)` : '';
  return (
    <p className={`sh-ops-meta sh-cost-bill${gap > 1_000_000 ? ' is-gap' : ''}`}>
      Anthropic billed {money(bill.billedMicros)}{coverage}; the pipelines recorded {money(bill.trackedMicros)} of Claude spend on those days.{' '}
      {gap > 1_000_000
        ? <b>{money(gap)} isn&apos;t in any pipeline&apos;s ledger and is not in the total above.</b>
        : 'They match within a dollar.'}
      <InfoPop title="Anthropic bill">From Anthropic&apos;s cost report, synced daily. It is for the whole API key, so it also holds spend no pipeline records (lab and local runs, scripts). Report days are UTC and the ledgers use New York days, so a single day can be off by a late-evening run.</InfoPop>
    </p>
  );
}

/** Meta ad / boost spend: its own line, never in the total above (decision D). Unconfigured reads as a quiet "not connected". */
function AdSpendLine({ ad, makingMicros }: { ad: NonNullable<CostModel['adSpend']>; makingMicros: number }) {
  if (!ad.connected) return <p className="sh-ops-meta">Ad spend: not connected</p>;
  const boosted = `Meta boosts, ${ad.boostedPosts} ${ad.boostedPosts === 1 ? 'post' : 'posts'}`;
  return (
    <p className="sh-ops-meta">
      Ad spend {money(ad.spendMicros)} · {boosted}
      {ad.unmatchedMicros > 0 ? ` · ${money(ad.unmatchedMicros)} unmatched` : ''}
      {' '}· not in the total above · making plus ads {money(makingMicros + ad.spendMicros)}
      <InfoPop title="Ad spend">From the Meta Marketing API, synced every few hours, the last 7 days re-read. Each ad is matched to the post it promotes; spend on an ad with no post we know is unmatched. Posts made outside the hub add $0 to making cost; ad spend counts whoever made the post.</InfoPop>
    </p>
  );
}

const ratio = (a: number, b: number) => (b > 0 ? Math.min(1, Math.max(0, a / b)) : 0);

/** Cost (spec: social health and cost §6): what the machine spent, whether that's on pace, what it was worth, and what was wasted. */
export function CostScreen({ model, params, posts, base }: { model: CostModel; params: CostParams; posts: HubPost[]; base: string }) {
  const { pace } = model;
  const wasted = model.waste.rejected + model.waste.failed + model.waste.expired;
  const best = model.worth.best;
  const bestFollows = best?.post.metrics.follows ?? null;
  const worthPosts: WorthPost[] = posts
    .filter((p) => p.status === 'published' && p.postedAt && p.costMicros != null
      && p.postedAt.slice(0, 10) >= params.from && p.postedAt.slice(0, 10) <= params.to
      && (!params.vertical || p.vertical === params.vertical))
    .map((p) => ({ id: p.id, vertical: p.vertical, name: p.name, costMicros: p.costMicros!, metrics: p.metrics }));
  const wasteDelta = model.waste.prevPct === null ? null : model.waste.prevPct - model.waste.pct;
  // Same-route navigation keeps client state; a new filter key remounts the client parts so nothing points at a stale day or type.
  const viewKey = `${params.range}|${params.from}|${params.to}|${params.vertical ?? ''}|${params.mode}`;
  const rejection = [...model.rejection].sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity));

  return (
    <div className="hx sh-ops sh-cost">
      <RangeControls key={`ctrls|${viewKey}`} params={params} />

      <header className="sh-ops-hero">
        <p className="sh-cost-big">
          <span className="sh-ops-total">{money(model.totalMicros)}</span>
          {model.unknownCalls > 0 && <span className="sh-ops-meta">+ {model.unknownCalls} {model.unknownCalls === 1 ? 'call' : 'calls'} with unknown cost</span>}
        </p>
        <p className="sh-ops-meta">{eyebrow(params, model.monthClosed)}</p>
        <h1 className="sh-ops-lede">{model.headline}</h1>
        {model.bill && <BillLine bill={model.bill} />}
        {model.adSpend && <AdSpendLine ad={model.adSpend} makingMicros={model.totalMicros} />}
        <div className="sh-cost-pace">
          <div className="sh-cost-pace__track">
            <i className={`sh-cost-pace__fill${pace.underWatch ? '' : ' is-over'}`} style={{ transform: `scaleX(${ratio(pace.spentMicros, pace.watchMicros)})` }} />
            <span className="sh-cost-pace__proj" style={{ left: `${ratio(pace.projectedMicros, pace.watchMicros) * 100}%` }} aria-hidden="true" />
          </div>
          <div className="sh-cost-pace__labels">
            <span>{dollars(pace.spentMicros)} spent</span>
            <span>projected {dollars(pace.projectedMicros)}</span>
            <span>watch {dollars(pace.watchMicros)}</span>
          </div>
        </div>
        {model.chips.length > 0 && (
          <p className="sh-ops-chips">
            {model.chips.map((c, i) => (
              <span key={c.id}>{i > 0 ? <span aria-hidden="true"> · </span> : null}<span className={c.best ? 'sh-ops-good' : undefined}>{plain(c.text)}</span></span>
            ))}
          </p>
        )}
        {model.months.length > 0 && (
          <p className="sh-ops-meta sh-cost-months">
            Months closed under watch:{' '}
            {model.months.map((m, i) => (
              <span key={m.month}>
                {i > 0 ? <span aria-hidden="true"> · </span> : null}
                <span className={m.under === true ? 'sh-ops-good' : undefined}>
                  {m.under === true ? m.label : m.under === false ? `${m.label} over` : `${m.label} ${pace.underWatch ? 'on track' : 'over pace'}`}
                </span>
              </span>
            ))}
          </p>
        )}
      </header>

      <CostChart key={`chart|${viewKey}`} series={model.series} rows={model.historyRows} base={base} />

      <section aria-labelledby="h-budget">
        <div className="sh-ops-sechead is-start">
          <h2 id="h-budget" className="hx-section-title">Budget</h2>
          <InfoPop title="Budget">Each type&apos;s spend this month against its monthly watch. Types with only a daily cap use the cap × days in the month; Morning Download, Are you smarter than AI? and Real or AI? each use their own daily cap × the days they post.</InfoPop>
        </div>
        <p className="sh-ops-sub">Each type against its monthly watch. Click a card to filter the page to that type.</p>
        <RefillTotal />
        <div className="hx-tiles sh-cost-budget">
          {model.budget.map((b) => {
            const v = verticalInfo(b.vertical);
            const selected = params.vertical === b.vertical;
            return (
              <HubLink
                key={b.vertical}
                href={costHref(base, params, { type: selected ? null : b.vertical })}
                history="replace"
                className="hx-tile sh-cost-tile"
                aria-current={selected ? 'page' : undefined}
                aria-label={`${v.label}: ${dollars(b.spentMicros)} of ${dollars(b.watchMicros)}, on pace for ${dollars(b.projectedMicros)}${b.onPace ? '' : ', over watch'}. ${selected ? 'Show all types' : 'Filter to this type'}`}
              >
                <span className="hx-tile__label">
                  <span className="hx-mark" style={hue(b.vertical)}><i aria-hidden="true" />{v.label}</span>
                  {b.onPace ? <Check className="sh-cost-ok" aria-hidden="true" /> : null}
                </span>
                <span className="hx-tile__value">{dollars(b.spentMicros)} <small>of {dollars(b.watchMicros)}</small></span>
                <span className="hx-tile__delta">on pace for {dollars(b.projectedMicros)}{b.onPace ? '' : ' · over watch'}</span>
                <span className="sh-cost-mini"><i className={b.onPace ? undefined : 'is-over'} style={{ transform: `scaleX(${ratio(b.spentMicros, b.watchMicros)})` }} /></span>
              </HubLink>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="h-worth">
        <div className="sh-ops-sechead is-start">
          <h2 id="h-worth" className="hx-section-title">Worth</h2>
          <InfoPop title="Worth">What it cost to make the posts published in this range, divided by their interactions. Stories count replies, shares, follows and profile visits; the other types count total interactions.</InfoPop>
        </div>
        <p className="sh-ops-sub">What each interaction costs. Click a type for the breakdown by kind, then see its posts ranked by cost.</p>
        <WorthDrill key={`worth|${viewKey}`} byType={model.worth.byType} posts={worthPosts} base={base} />
        {best && (
          <div className="sh-ops-sheet sh-cost-best">
            <Thumb media={fromHubMedia(best.post.media)} shape={best.post.format === 'feed' ? 'feed' : 'tall'} />
            <div className="sh-cost-best__text">
              <p className="sh-cost-best__name">{verticalInfo(best.post.vertical).short} · &ldquo;{best.post.name}&rdquo;</p>
              <p className="sh-ops-meta hx-num">
                Best value {params.range === 'month' ? 'this month' : 'in this range'} · {best.interactions.toLocaleString('en-US')} interactions{bestFollows ? ` · ${bestFollows.toLocaleString('en-US')} follows` : ''} · cost {money(best.post.costMicros ?? 0, 1)}
              </p>
            </div>
            <div className="sh-cost-best__per">
              <b className="hx-num">{perUnit(best.cpiMicros)}</b>
              <span className="sh-ops-meta">per interaction</span>
            </div>
          </div>
        )}
        {model.caching.covered.length ? (
          <div className="sh-ops-sheet sh-cost-save">
            <b className="sh-cost-save__n hx-num">{money(model.caching.savedMicros)}</b>
            <div>
              <b>saved by prompt caching {params.range === 'month' ? 'this month' : 'in this range'}</b>
              <p className="sh-ops-meta">
                {model.caching.covered.map((v) => verticalInfo(v).label).join(' and ')}, where cache use is recorded. Without caching, this range would have cost about {money(model.totalMicros + model.caching.savedMicros)}.
              </p>
            </div>
          </div>
        ) : (
          <div className="sh-ops-sheet sh-cost-save">
            <div>
              <b>Prompt caching savings</b>
              <p className="sh-ops-meta">Not recorded for this type. Only {CACHE_COVERED.map((v) => verticalInfo(v).label).join(' and ')} record cache use.</p>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="h-waste">
        <div className="sh-ops-sechead is-start">
          <h2 id="h-waste" className="hx-section-title">Waste</h2>
          <InfoPop title="Waste">Money spent on things that never posted. Rejected includes earlier attempts behind a regenerate. Filtered stories are the cost of choosing, shown separately and not counted as waste.</InfoPop>
        </div>
        <p className="sh-ops-sub">Money spent on things that never posted. Filtered stories are counted separately, as the cost of choosing.</p>
        <div className="sh-cost-waste">
          <div className="sh-ops-sheet sh-cost-waste__main">
            <div className="sh-cost-waste__hd">
              <b className="sh-cost-waste__n hx-num">{money(wasted, 1)} <span>wasted · {model.waste.pct}% of spend</span></b>
              {wasteDelta !== null && wasteDelta !== 0 && (
                <span className={`sh-ops-meta hx-num${wasteDelta > 0 ? ' sh-ops-good' : ''}`}>
                  {wasteDelta > 0 ? '−' : '+'}{Math.abs(wasteDelta)} pts vs {model.prevLabel}
                </span>
              )}
            </div>
            {wasted > 0 && (
              <div className="sh-cost-wbar" role="img" aria-label={WASTE_PARTS.map((w) => `${w.short} ${money(model.waste[w.key], 1)}`).join(', ')}>
                {WASTE_PARTS.map((w) => {
                  const share = model.waste[w.key] / wasted;
                  return share > 0 ? <div key={w.key} className={w.cls} style={{ flexGrow: share }}>{share >= 0.3 ? `${w.short} ${money(model.waste[w.key], 1)}` : share >= 0.12 ? money(model.waste[w.key], 1) : ''}</div> : null;
                })}
              </div>
            )}
            {WASTE_PARTS.map((w) => (
              <div key={w.key} className="sh-cost-kv"><span><i className={`sh-cost-dot ${w.cls}`} aria-hidden="true" />{w.label}</span><span className="hx-num">{money(model.waste[w.key], 1)}</span></div>
            ))}
            <div className="sh-cost-kv is-muted"><span><i className="sh-cost-dot" aria-hidden="true" />Selection cost (filtered, not waste)</span><span className="hx-num">{money(model.waste.selection, 1)}</span></div>
          </div>
          <section className="hx-panel">
            <header className="hx-panel__head"><h3 className="hx-panel__label">Rejection rate · 30 days</h3></header>
            <div className="hx-panel__body sh-cost-rejs">
              {rejection.map((r) => (
                <div key={r.vertical} className="sh-cost-rej">
                  <span>{r.label}</span>
                  <span className="sh-cost-rej__t"><i style={{ transform: `scaleX(${r.rate ?? 0})` }} /></span>
                  <span className="hx-num">{r.rate === null ? '—' : `${Math.round(r.rate * 100)}%`}</span>
                </div>
              ))}
              <p className="sh-ops-meta">Lower is closer to publish-ready. The same number feeds the readiness ring on Health.</p>
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
