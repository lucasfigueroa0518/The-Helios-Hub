'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';

import { Badge, ScoreSection, SidePanel, type PoolRun } from '@/components/content-type/pool/bits';
import { ActionBar } from '@/components/social-hub/house/ActionBar';
import { CaptionMore } from '@/components/social-hub/post/CaptionMore';
import { RegeneratingBar } from '@/components/social-hub/post/RegeneratingBar';
import { RevisionBox } from '@/components/social-hub/post/RevisionBox';
import '@/components/social-hub/post/review.css';
import { TypeMark } from '@/components/ui/parts';
import { Segmented } from '@/components/ui/Segmented';
import { fromHubMedia, MediaSpread } from '@/components/ui/media-base';
import type { TypeCard } from '@/lib/content-type/model';
import { lockReason, revisionRefs } from '@/lib/revisions/box-state';
import { actionEnabled } from '@/lib/social-hub/flags';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { isRegenerating, lockWhileRegenerating, type PoolRowState } from '@/lib/content-type/pool-rules';
import { runStatusText } from '@/lib/content-type/run-status';
import type { HubIdea, HubPost } from '@/lib/social-hub/types';
import { clock, displayName, shortDate } from '@/lib/social-hub/views/format';

/**
 * A made post's side panel (DESIGN.md Pool screen, Post panel). Every section of the type page's old PostDetail, in
 * order: the version toggle, the run's status (and, when it stopped, its error), the state and status line, the
 * post's own action bar (the first button orange), the reel or the carousel pages side by side, the caption, the
 * status note and review notes, the details, where the score comes from, the sources, then Open the full post and
 * View on Instagram. On the design system (planning/Design System/migration-02-opened-post.md): the state is one
 * quiet line, with a badge only for Needs you and Failed.
 * A type adds its own post controls through `extras` (Text on Screen: song, finish, publish).
 * While the post regenerates (D6: its own render in flight, or `state` says so) the panel shows the Regenerating bar
 * with the time so far and the type's usual time, and Approve, Publish now and Regenerate are off with the reason;
 * when it finishes, a short "Regenerated" note and the newest version.
 */
export function PostPanel({ card, versions, onVersion, state, meta, idea, run, now, readOnly, extras, onClose }: {
  card: TypeCard;
  /** Every made version of the post's idea, newest first (more than one: the toggle shows). */
  versions: TypeCard[];
  onVersion: (postId: string) => void;
  state: PoolRowState;
  /** "Posts Tue, 7:00 PM · made 2 d ago · archives in 28 d", when the post is in the Made window. */
  meta: string | null;
  idea: HubIdea | null;
  /** The post's run (bits.ts runForPost): only its own run (`own` not false) can mark it Regenerating. */
  run: PoolRun | null;
  now: number;
  readOnly: boolean;
  extras?: ReactNode;
  onClose: () => void;
}) {
  const { post, offer } = card;
  const when = post.postedAt ?? post.publishAt;
  const ownRun = run && run.own !== false ? run : null;
  const regenerating = state === 'regenerating' || isRegenerating(post, ownRun);
  const shownState: PoolRowState = regenerating ? 'regenerating' : state;
  const menu = lockWhileRegenerating(offer.menu, regenerating);
  const regenerated = useRegenerated(regenerating, versions, post.id, onVersion);
  const status = run && run.state !== 'failed' && !regenerating ? runStatusText(run, now) : null;
  const versionToggle = versions.length > 1 ? (
    <div className="pl-versions">
      <Segmented
        label="Versions"
        value={post.id}
        onChange={onVersion}
        options={versions.map((v, i) => ({ value: v.post.id, label: `v${versions.length - i}${i === 0 ? ' · current' : ''}${v.post.generatedAt ? `, ${shortDate(v.post.generatedAt)}` : ''}` }))}
      />
    </div>
  ) : null;
  const runLines = (
    <>
      {regenerating && ownRun && ownRun.state !== 'failed' ? <RegeneratingBar run={ownRun} usualSeconds={ownRun.typicalSeconds} /> : null}
      {regenerating && !ownRun ? <p className="pl-run" role="status">Regenerating · this post is unavailable until the new version is ready</p> : null}
      {regenerated && !regenerating ? <p className="pl-run" role="status">Regenerated · this is the new version</p> : null}
      {status ? <p className="pl-run">{status}</p> : null}
      {run?.state === 'failed' ? (
        <div className="pl-err pl-err--lead">
          <b>The last try stopped.</b>
          {run.error ? <code>{run.error}</code> : null}
        </div>
      ) : null}
    </>
  );

  // Not posted yet: the same review layout as the Social drawer (drawer option 1, 2026-12-10). Preview, caption,
  // then Revise and Approve pinned at the bottom; every other action sits in the ⋯ menu.
  if (post.status !== 'published') {
    const reviewMenu = { primary: menu.primary, secondary: [], more: [...menu.secondary, ...menu.more], links: [], offNote: menu.offNote };
    const reviseRefs = revisionRefs(post.vertical, post.refs);
    return (
      <SidePanel title={displayName(post)} label="Post details" onClose={onClose}>
        <div className="hx sh sh-review">
          {versionToggle}
          {runLines}
          <p className="sh-review__type">
            <TypeMark type={post.vertical} label={verticalInfo(post.vertical).label} />
            {shownState === 'needs_you' || shownState === 'failed' || shownState === 'regenerating' ? <Badge state={shownState} /> : null}
            <span>{when ? `${shortDate(when)} ${clock(when)}` : post.slot ? post.slot.label : 'No slot yet'}</span>
          </p>
          <Media key={post.id} post={post} making={state === 'making'} failed={state === 'failed'} />
          {post.description ? <CaptionMore text={post.description} /> : <p className="pl-meta">No caption.</p>}
          {offer.state.line ? <p className="pl-meta">{offer.state.line}</p> : null}
          {extras ? <div className="pl-extras">{extras}</div> : null}
          <div className="sh-review__foot">
            {!readOnly && actionEnabled('revise') && reviseRefs ? (
              <RevisionBox key={post.id} vertical={post.vertical} refs={reviseRefs} lock={lockReason({ status: post.status, stateId: offer.state.id })} dock />
            ) : null}
            <ActionBar menu={reviewMenu} readOnly={readOnly} align="start" />
          </div>
        </div>
      </SidePanel>
    );
  }

  return (
    <SidePanel title={displayName(post)} label="Post details" onClose={onClose}>
      {versionToggle}
      {runLines}
      <p className="pl-status">
        {state === 'needs_you' || state === 'failed' ? <Badge state={state} /> : null}
        <span>
          {offer.state.label}
          {when ? ` · ${shortDate(when)} ${clock(when)}` : ''}
          {post.slot ? ` · ${post.slot.label}` : ''}
        </span>
      </p>
      {offer.state.line ? <p className="pl-meta pl-meta--lead">{offer.state.line}</p> : null}
      <div className="sh pl-actbar">
        <ActionBar menu={menu} readOnly={readOnly} />
      </div>
      <Media key={post.id} post={post} making={state === 'making'} failed={state === 'failed'} />
      {post.description ? (
        <>
          <div className="pl-sec">Caption</div>
          <p className="pl-cap">{post.description}</p>
        </>
      ) : null}
      {meta ? <p className="pl-meta">{meta}</p> : null}
      {post.statusNote || post.reviewNotes?.length ? (
        <>
          <div className="pl-sec">Checks</div>
          {post.statusNote ? <p className="pl-meta pl-meta--top">{post.statusNote}</p> : null}
          {post.reviewNotes?.length ? (
            <ul className="pl-notes">
              {post.reviewNotes.map((n) => <li key={n}><Check className="pl-i" aria-hidden="true" />{n}</li>)}
            </ul>
          ) : null}
        </>
      ) : null}
      {post.native.length ? (
        <>
          <div className="pl-sec">Details</div>
          <dl className="pl-dl pl-dl--top">
            {post.native.slice(0, 14).map((f) => (
              <div key={`${f.group}:${f.label}`} className="pl-dl__pair"><dt>{f.label}</dt><dd>{f.value}</dd></div>
            ))}
          </dl>
        </>
      ) : null}
      {idea ? <ScoreSection idea={idea} /> : null}
      {post.sources.length ? (
        <p className="pl-meta pl-meta--sources">
          Sources: {post.sources.map((s, i) => <span key={s.url}>{i ? ', ' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.title ?? s.url}</a></span>)}
        </p>
      ) : null}
      <div className="pl-links">
        {post.permalink ? <a className="hx-btn hx-btn--ghost hx-btn--sm" href={post.permalink} target="_blank" rel="noreferrer">View on Instagram <ArrowUpRight aria-hidden="true" /></a> : null}
      </div>
      {extras ? <div className="pl-extras">{extras}</div> : null}
    </SidePanel>
  );
}

/**
 * After a regenerate ends: the "Regenerated" note shows, and once the new version arrives (it leads `versions`) the
 * panel switches to it. True from the end of the regenerate until the panel closes.
 */
function useRegenerated(regenerating: boolean, versions: readonly TypeCard[], postId: string, onVersion: (postId: string) => void): boolean {
  const was = useRef(regenerating);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (was.current && !regenerating) setDone(true);
    if (regenerating) setDone(false);
    was.current = regenerating;
  }, [regenerating]);
  const newest = versions[0]?.post.id ?? null;
  useEffect(() => {
    if (done && newest && newest !== postId) onVersion(newest);
    // Only when the newest version changes after a regenerate; picking an older version by hand stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, newest]);
  return done;
}

/** The playable reel, or every carousel / story page side by side (pick 7, C); before media exists, the ghost title. */
function Media({ post, making, failed }: { post: HubPost; making: boolean; failed: boolean }) {
  const m = post.media;
  if (m.kind === 'video' && m.src) return <FinishedVideo key={m.src} src={m.src} poster={m.poster ?? null} />;
  const media = fromHubMedia(m, { making, failed });
  return (
    <>
      <div className="pl-media"><MediaSpread media={media} shape={post.format === 'feed' ? 'feed' : 'tall'} title={displayName(post)} height={360} ghostLabel="No preview" /></div>
      {m.kind === 'none' && m.note ? <p className="pl-meta">{m.note}</p> : null}
    </>
  );
}

/** The finished video, to watch before approving. A record can outlive its file, so say so instead of showing a dead player. */
function FinishedVideo({ src, poster }: { src: string; poster: string | null }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="pl-meta">The video file isn’t available here. The render is recorded, but its file isn’t in storage.</p>;
  return <video className="pl-video" src={src} poster={poster ?? undefined} controls playsInline preload="metadata" onError={() => setMissing(true)} />;
}
