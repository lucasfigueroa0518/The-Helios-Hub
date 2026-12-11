'use client';

import { useEffect, useState, type CSSProperties } from 'react';

import { Badge, EmptyState, Panel, Segmented } from '@/components/ui';
import type { BotHealth } from '@/lib/comments/store';

const usd = (n: number) => `$${n.toFixed(2)}`;

/**
 * The comment bot's switches on Health (lib/comments): on/off, auto-send for laughs and thank-yous, and today's spend
 * against the daily cap. Loaded after the page, so Health's own load is unchanged.
 */
export function CommentBotCard() {
  const [bot, setBot] = useState<BotHealth | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/social-hub/comments/settings')
      .then(async (r) => (await r.json()) as { bot?: BotHealth; error?: string })
      .then((b) => (b.bot ? setBot(b.bot) : setError(b.error ?? 'Couldn’t load the comment bot.')))
      .catch(() => setError('Couldn’t load the comment bot.'));
  }, []);

  async function change(patch: { enabled?: boolean; autoSend?: boolean }) {
    setError(null);
    const res = await fetch('/api/social-hub/comments/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { bot?: BotHealth; error?: string } | null;
    if (body?.bot) setBot(body.bot);
    else setError(body?.error ?? 'That didn’t save. Try again.');
  }

  const pct = bot && bot.capUsd > 0 ? `${Math.min(100, (bot.spentTodayUsd / bot.capUsd) * 100).toFixed(1)}%` : '0%';
  return (
    <section aria-labelledby="h-comment-bot">
      <div className="sh-ops-sechead">
        <h2 id="h-comment-bot" className="hx-section-title">Comment bot</h2>
      </div>
      {error ? <EmptyState title="Comment bot" error>{error}</EmptyState> : null}
      {bot ? (
        <Panel
          label={bot.enabled ? (bot.lastError ? <Badge state="failed">Last check failed</Badge> : 'Running') : 'Off'}
          action={<Segmented label="Comment bot" value={bot.enabled ? 'on' : 'off'} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} onChange={(v) => change({ enabled: v === 'on' })} />}
        >
          <p className="sh-ops-sub">
            {bot.lastPollAt ? `Last check ${new Date(bot.lastPollAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })}` : 'Not checked yet'}
            {' · '}{bot.sentToday} {bot.sentToday === 1 ? 'reply' : 'replies'} today
            {bot.waiting ? <> · <Badge state="needs">{bot.waiting} need you</Badge></> : null}
          </p>
          {bot.lastError ? <p className="sh-ops-sub">{bot.lastError}</p> : null}
          <div className="sh-ops-sechead">
            <p className="sh-ops-sub">Laughs and thank-yous send on their own after 15 minutes. Questions wait for a tap; negative comments never send.</p>
            <Segmented label="Auto-send" value={bot.autoSend ? 'on' : 'off'} options={[{ value: 'on', label: 'Auto-send on' }, { value: 'off', label: 'Every reply needs a tap' }]} onChange={(v) => change({ autoSend: v === 'on' })} />
          </div>
          <div className="hx-meter" style={{ '--hx-meter-spent': pct, '--hx-meter-cost': '0%' } as CSSProperties}>
            <span className="hx-meter__bar" aria-hidden="true" />
            <span>{usd(bot.spentTodayUsd)} of today&apos;s {usd(bot.capUsd)} cap. Past it, comments wait undrafted until tomorrow.</span>
          </div>
        </Panel>
      ) : null}
    </section>
  );
}
