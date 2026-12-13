import { ArrowRight } from 'lucide-react';
import type { CSSProperties } from 'react';

import { Delta, KpiStrip, Sparkline } from '@/components/social-hub/analytics/KpiStrip';
import { PostsTable } from '@/components/social-hub/analytics/PostsTable';
import { Toolbar } from '@/components/social-hub/analytics/Toolbar';
import { TrendChart } from '@/components/social-hub/analytics/TrendChart';
import { AudienceSection } from '@/components/social-hub/analytics/AudienceSection';
import { DataNotes } from '@/components/social-hub/DataNotes';
import { HubLink } from '@/components/social-hub/nav/HubNav';
import { PageHead } from '@/components/social-hub/ui/PageHead';
import { TypeMark } from '@/components/ui/parts';
import { summarizeAccount } from '@/lib/social-hub/account';
import { formatUsd } from '@/lib/social-hub/cost';
import type { HubDataset } from '@/lib/social-hub/dataset';
import { hubHref, withParams, type HubParams } from '@/lib/social-hub/links';
import { formatMetric, formatMetricKey, metricSpec, metricsFor } from '@/lib/social-hub/metrics';
import { nyDateOf, rangeLabel } from '@/lib/social-hub/time';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { ANALYTICS_TOP_POSTS, overviewKpis, parseQuery, trendSeries, typeRows } from '@/lib/social-hub/views/analytics';
import { datasetSplit, type AdSplit } from '@/lib/social-hub/views/ad-split';

const count = (n: number) => Math.round(n).toLocaleString('en-US');
const share = (part: number, whole: number) => `${whole > 0 ? Math.round((Math.min(part, whole) / whole) * 100) : 0}%`;

/**
 * Organic and paid apart (decisions B, D): reach and interactions with Meta's paid part split out, and posts made
 * outside the hub counted in (they stay out of the per-type rows). The split is an estimate: reach isn't additive.
 * Before ads are connected it is one quiet line; with nothing to show it is not drawn.
 */
function PaidSplit({ split }: { split: AdSplit }) {
  const outside = split.offHub.posts > 0
    ? `${split.offHub.posts} ${split.offHub.posts === 1 ? 'post' : 'posts'} made outside the hub add ${count(split.offHub.reach)} reach and ${count(split.offHub.interactions)} interactions.`
    : null;
  if (!split.connected || split.spendMicros === 0) {
    if (!outside && split.connected) return null;
    return <p className="sh-subtle">{[outside, split.connected ? null : 'Ad spend: not connected.'].filter(Boolean).join(' ')}</p>;
  }
  const tile = (label: string, total: number, organic: number, paid: number) => (
    <div className="hx-tile">
      <span className="hx-tile__label">{label}</span>
      <span className="hx-tile__value">{count(total)}</span>
      <div className="hx-meter" style={{ '--hx-meter-spent': share(organic, organic + paid) } as CSSProperties}>
        <span className="hx-meter__bar" aria-hidden="true" />
        <span>Organic {count(organic)} · Paid {count(paid)}</span>
      </div>
    </div>
  );
  return (
    <section className="sh-section" aria-labelledby="paid">
      <div className="sh-section__head">
        <h2 className="sh-title" id="paid">Organic and paid</h2>
        <span className="sh-subtle">Paid is what Meta&apos;s ads report; organic is the rest, an estimate.</span>
      </div>
      <div className="hx-tiles">
        {tile('Reach', split.reach.total, split.reach.organic, split.reach.paid)}
        {tile('Interactions', split.interactions.total, split.interactions.organic, split.interactions.paid)}
        <div className="hx-tile">
          <span className="hx-tile__label">Cost per 1k paid reach</span>
          <span className="hx-tile__value">{split.per1kPaidReachMicros == null ? '—' : formatUsd(split.per1kPaidReachMicros)}</span>
          <span className="hx-tile__delta">{formatUsd(split.spendMicros)} over {count(split.reach.paid)} paid reach{split.unmatchedMicros > 0 ? ` · ${formatUsd(split.unmatchedMicros)} unmatched` : ''}</span>
        </div>
      </div>
      {split.rows.length > 0 ? (
        <div className="hx-panel__body sh-ax-sheet">
          <div className="sh-table-wrap">
            <table className="sh-table sh-table--rows">
              <thead>
                <tr>
                  <th scope="col">Post</th>
                  <th scope="col" className="sh-num">Organic reach</th>
                  <th scope="col" className="sh-num">Paid reach</th>
                  <th scope="col" className="sh-num">Ad spend</th>
                </tr>
              </thead>
              <tbody>
                {split.rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}{r.nyDate ? ` · ${r.nyDate}` : ''}{r.offHub ? <span className="sh-subtle"> · outside the hub</span> : null}</td>
                    <td className="sh-num">{count(r.organicReach)}</td>
                    <td className="sh-num">{count(r.paidReach)}</td>
                    <td className="sh-num">{formatUsd(r.spendMicros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {outside ? <p className="sh-subtle">{outside}</p> : null}
    </section>
  );
}

/** Analytics overview (BRIEFS.md §3): how the account is doing, which type carries it, then the posts. */
/** The overview answers "how are we doing"; the full list is one click away. */
export function OverviewScreen({ dataset, base, params, now }: { dataset: HubDataset; base: string; params: HubParams; now: Date }) {
  const q = parseQuery(params, null, now);
  const allPosts = params.posts === 'all' || q.page > 1;
  const path = `${base}/analytics`;
  const { kpis, posts, days } = overviewKpis(dataset.posts, q, null);
  // Types with no posts in the range are left out (migration 6, call B).
  const rows = typeRows(dataset.posts, q, days).filter((r) => r.posts > 0);
  const { series, smoothed } = trendSeries(posts, days, q.metric);
  const spec = metricSpec(q.metric);
  const account = summarizeAccount(dataset.account, q.range);
  const metrics = metricsFor(['reel', 'feed', 'story']).map((m) => ({ value: m.key, label: m.label }));
  const split = datasetSplit(dataset.posts, dataset.offHub, q.range.from ?? '0000-01-01', q.range.to);

  return (
    <div className="hx sh-ax">
      <PageHead title="Analytics" after={<DataNotes dataset={dataset} cost />} aside={rangeLabel(q.range)} meta={`${posts.length.toLocaleString('en-US')} posts went out · compared with the ${q.range.id === 'all' ? 'whole history' : 'same span just before'}`} />
      <Toolbar range={q.range.id} from={q.range.from} to={q.range.to} today={nyDateOf(now)!} metric={q.metric} metrics={metrics} />

      <KpiStrip kpis={kpis} emphasis={q.metric} />
      <PaidSplit split={split} />

      <section className="sh-section" aria-labelledby="trend">
        <div className="sh-section__head"><h2 className="sh-title" id="trend">{spec.label} by type</h2></div>
        <div className="hx-panel__body">
          <TrendChart days={days} series={series} display={spec.display} metricLabel={smoothed ? `${spec.label}, 7-day average,` : spec.label} />
        </div>
      </section>

      <section className="sh-section" aria-labelledby="by-type">
        <div className="sh-section__head">
          <h2 className="sh-title" id="by-type">By content type</h2>
          <span className="sh-subtle">Median per post, so types that post more often compare fairly.</span>
        </div>
        <div className="hx-panel__body sh-ax-sheet">
          <div className="sh-table-wrap">
            <table className="sh-table sh-table--rows sh-table--stack">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col" className="sh-num">Posts</th>
                  <th scope="col" className="sh-num">Median {spec.label.toLowerCase()}</th>
                  <th scope="col">Trend</th>
                  <th scope="col">vs previous period</th>
                  <th scope="col" className="sh-num">Shares a post</th>
                  <th scope="col" className="sh-num">Cost a post</th>
                  <th scope="col"><span className="sh-sr">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.vertical} className="sh-row-link">
                    <td className="sh-stack-lead"><HubLink href={hubHref(`${path}/${r.vertical}`, '', { range: params.range, from: params.from, to: params.to, metric: params.metric })} className="sh-row-link__a"><TypeMark type={r.vertical} label={verticalInfo(r.vertical).label} /></HubLink></td>
                    <td className="sh-num" data-label={r.posts === 1 ? 'post' : 'posts'}>{r.posts}</td>
                    <td className="sh-num" data-label={`median ${spec.label.toLowerCase()}`}>{r.median == null ? <span className="hx-muted">n/a</span> : formatMetricKey(r.median, q.metric)}</td>
                    <td><Sparkline values={r.spark} color={`var(--hx-type-hue-${r.vertical.replace(/_/g, '-')})`} /></td>
                    <td data-label="vs before">{r.median == null ? null : <Delta value={r.median} previous={r.previousMedian} higherIsBetter={spec.higherIsBetter} suffix="" />}</td>
                    <td className="sh-num" data-label="shares a post">{r.sharesPerPost == null ? '—' : formatMetric(r.sharesPerPost, 'count')}</td>
                    <td className="sh-num" data-label="a post">{formatUsd(r.costPerPost)}</td>
                    <td className="sh-num sh-stack-hide"><ArrowRight size={14} aria-hidden="true" className="hx-muted" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="sh-section" aria-labelledby="posts">
        <div className="sh-section__head">
          <h2 className="sh-title" id="posts">{allPosts ? 'Posts' : 'Top posts'}<span className="sh-count">{posts.length}</span></h2>
          <span className="sh-subtle">Tick up to six to compare.</span>
        </div>
        <PostsTable
          posts={posts}
          q={q}
          path={path}
          params={params}
          columns={[q.metric === 'views' ? 'views' : q.metric, ...(q.metric === 'shares' ? [] : ['shares' as const])]}
          showType
          {...(allPosts ? {} : { limit: ANALYTICS_TOP_POSTS, moreHref: withParams(path, '', params, { posts: 'all', page: null }) })}
        />
      </section>

      {account ? <AudienceSection summary={account} /> : null}
    </div>
  );
}
