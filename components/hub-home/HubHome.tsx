import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { Badge, TypeMark } from '@/components/ui';
import { Ghost, type HxMedia } from '@/components/ui/media-base';
import { WelcomeClock } from '@/components/hub-home/WelcomeClock';
import type { HomeBoard, HomePayload } from '@/lib/home/loadHome';
import type { SocialHome } from '@/lib/home/loadSocialHome';

export { formatWelcomeDateTime } from '@/components/hub-home/welcome-time';

export const HOME_UNAVAILABLE_COPY = {
  boards: 'Boards could not be loaded. Refresh to try again.',
  projects: 'Dashboards could not be loaded. Refresh to try again.',
  campaigns: 'Campaigns could not be loaded. Refresh to try again.',
} as const;

const SOCIAL_UNAVAILABLE = 'The Social Hub could not be loaded. Refresh to try again.';

export function homeSectionStatus(count: number, unavailable: boolean): 'ready' | 'empty' | 'unavailable' {
  if (unavailable) return 'unavailable';
  return count === 0 ? 'empty' : 'ready';
}

function Head({ title, href, action }: { title: string; href: string; action: string }) {
  return (
    <header className="hub-home__head">
      <h2 className="hx-section-title">{title}</h2>
      <Link href={href} className="hx-btn hx-btn--sm">{action}</Link>
    </header>
  );
}

/** The cover's still image, if it has one. Videos without a poster stay a ghost: Home never loads video. */
function coverSrc(media: HxMedia): string | null {
  if (media.kind === 'image') return media.src;
  if (media.kind === 'video') return media.poster ?? null;
  if (media.kind === 'series') return media.frames.find((f) => f.src)?.src ?? null;
  return null;
}

/** A still cover drawn as a background over the faint title, so a picture that isn't rendered yet (404) leaves the
 *  title showing instead of a broken image. No client code. */
function Cover({ media, title }: { media: HxMedia; title: string }) {
  const src = coverSrc(media);
  return (
    <>
      <Ghost state={media.kind === 'none' ? media.state : 'idle'} title={title} />
      {src ? <span className="hub-home-cover__img" style={{ backgroundImage: `url("${src.replace(/"/g, '%22')}")` }} /> : null}
    </>
  );
}

function BoardThumb({ board }: { board: HomeBoard }) {
  const lists = board.lists ?? [];
  return (
    <Link href={`/trello?board=${board.id}`} className="hub-home-board">
      <span className="hub-home-board__face" style={{ '--board-bg': board.accent } as CSSProperties}>
        {lists.length === 0 ? <span className="hub-home-board__none">No lists yet</span> : lists.map((l, i) => (
          <span key={`${l.name}-${i}`} className="hub-home-board__list">
            {Array.from({ length: Math.min(l.count, 3) }, (_, j) => <i key={j} />)}
          </span>
        ))}
      </span>
      <span className="hub-home-board__name">{board.name}</span>
    </Link>
  );
}

const DEFAULT_ACCENT = 'var(--hx-color-orange)';

export function HubHome({ data, social }: { data: HomePayload; social?: SocialHome }) {
  const boardsStatus = homeSectionStatus(data.boards.length, data.unavailable?.boards === true);
  const dashboardsStatus = homeSectionStatus(data.projects.length, data.unavailable?.projects === true);
  const stats = data.outreachStats;
  const outreachStatus = homeSectionStatus((stats?.liveCampaignsCount ?? 0) + (stats?.totalSent ?? 0), data.unavailable?.campaigns === true);
  const approvals = social?.approvals;
  const performance = social?.performance;
  const today = social?.today;
  const hasAside = Boolean(performance || today);

  let sideNote: ReactNode = null;
  if (social?.unavailable) sideNote = <p className="hub-home__empty">{SOCIAL_UNAVAILABLE}</p>;

  return (
    <div className={`hub-home hx${hasAside ? ' hub-home--aside' : ''}`}>
      <div className="hub-home__wall-col">
        <header className="hub-home__welcome hx-glow">
          <h1 className="hx-title">Welcome, {data.displayName}</h1>
          <WelcomeClock />
        </header>
        {sideNote}

        {approvals ? (
          <section className="hub-home__section">
            <Head title="Needs your approval" href="/social" action={approvals.total > 0 ? `Open Content · ${approvals.total}` : 'Open Content'} />
            {approvals.items.length === 0 ? (
              <p className="hub-home__empty">Nothing waiting on you</p>
            ) : (
              <ul className="hub-home__wall">
                {approvals.items.map((p) => (
                  <li key={p.id}>
                    <Link href={p.href} className="hub-home-cover">
                      <span className={`hub-home-cover__media${p.feed ? ' is-feed' : ''}`}>
                        <Cover media={p.media} title={p.title} />
                        <span className="hub-home-cover__badge"><Badge state="needs">Needs you</Badge></span>
                      </span>
                      <span className="hub-home-cover__title">{p.title}</span>
                      <span className="hub-home-cover__meta"><TypeMark type={p.vertical} label={p.typeLabel} />{p.when ? <span> · {p.when}</span> : null}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section className={`hub-home__section${boardsStatus !== 'ready' ? ' hub-home__section--empty' : ''}`}>
          <Head title="My boards" href="/trello" action="Open Trello" />
          {boardsStatus === 'unavailable' ? (
            <p className="hub-home__empty">{HOME_UNAVAILABLE_COPY.boards}</p>
          ) : boardsStatus === 'empty' ? (
            <p className="hub-home__empty">No boards yet</p>
          ) : (
            <div className="hub-home__boards">
              {data.boards.map((board) => <BoardThumb key={board.id} board={board} />)}
            </div>
          )}
        </section>

        <section className={`hub-home__section${dashboardsStatus !== 'ready' ? ' hub-home__section--empty' : ''}`}>
          <Head title="My client dashboards" href="/dashboards" action="Open dashboards" />
          {dashboardsStatus === 'unavailable' ? (
            <p className="hub-home__empty">{HOME_UNAVAILABLE_COPY.projects}</p>
          ) : dashboardsStatus === 'empty' ? (
            <p className="hub-home__empty">No Active Dashboards</p>
          ) : (
            <div className="hub-home__chips">
              {data.projects.map((project) => (
                <Link key={project.id} href={`/dashboards/projects/${project.id}`} className="hub-home-chip">
                  <i aria-hidden="true" style={{ background: DEFAULT_ACCENT }} />{project.name}
                </Link>
              ))}
              <Link href="/dashboards/projects/new" className="hub-home-chip hub-home-chip--new">+ New</Link>
            </div>
          )}
        </section>
      </div>

      <aside className="hub-home__aside">
        {performance ? (
          <section>
            <Head title="Last 7 days" href="/social/analytics" action="Analytics" />
            <div className="hub-home__stats">
              {performance.kpis.map((k) => (
                <div key={k.label}>
                  <span className="hx-muted">{k.label}</span>
                  <b className="hx-num">{k.value}</b>
                  <span className="hub-home__delta">{k.delta}</span>
                </div>
              ))}
            </div>
            {performance.top.length === 0 ? (
              <p className="hub-home__empty">No posts in the last 7 days</p>
            ) : (
              <ul className="hub-home__top">
                {performance.top.map((p) => (
                  <li key={p.id}>
                    <Link href={p.href}>
                      <span className="hub-home__top-thumb"><Cover media={p.media} title="" /></span>
                      <span className="hub-home__top-title">{p.title}</span>
                      <span className="hx-num">{p.views}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {today ? (
          <section>
            <Head title="Today" href="/social/calendar" action="Calendar" />
            {today.length === 0 ? <p className="hub-home__empty">Nothing posts today</p> : (
              <ol className="hub-home__today">
                {today.map((t) => (
                  <li key={t.id} className={t.next ? 'is-next' : t.done ? 'is-done' : undefined}>
                    {t.next ? <span className="hx-pulse" aria-hidden="true" /> : <i aria-hidden="true" />}
                    <Link href={t.href}><b className="hx-num">{t.next ? `Up next ${t.time}` : t.time}</b> · {t.typeLabel}</Link>
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : null}

        <section className={`hub-home__outreach${outreachStatus !== 'ready' ? ' is-quiet' : ''}`}>
          <span className="hub-home__outreach-name">Outreach</span>
          {outreachStatus === 'unavailable' ? (
            <span>{HOME_UNAVAILABLE_COPY.campaigns}</span>
          ) : outreachStatus === 'empty' ? (
            <span>No active campaigns</span>
          ) : (
            <>
              <span><b className="hx-num">{stats.liveCampaignsCount}</b> live</span>
              {stats.takingActionCampaignsCount > 0 ? <span><b className="hx-num">{stats.takingActionCampaignsCount}</b> taking action</span> : null}
              <span><b className="hx-num">{(stats.emailsThisWeek ?? 0).toLocaleString()}</b> this week</span>
              <span><b className="hx-num">{stats.totalSent.toLocaleString()}</b> sent</span>
            </>
          )}
          <Link href="/hub" className="hx-btn hx-btn--sm">Open</Link>
        </section>
      </aside>
    </div>
  );
}
