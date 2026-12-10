'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { ChevronDown, X } from 'lucide-react';
import { Menu, MenuItem } from '@/components/ui/Menu';
import {
  ChoiceList,
  FilterAccordion,
  MobileFilterBar,
  MobileFilterMenu,
} from '@/app/components/mobile-filter-menu';

import { hubGetJson } from '@/app/hub/hub-data';
import { HubLoadingSpinner } from '@/app/hub/hub-loading';
import { RequestError, requestJson } from '@/lib/client-request';
import type {
  ConversationListItem,
  ConversationStats,
  ConversationThread,
} from '@/lib/drafting/conversations';
import { usePoll } from '@/lib/use-poll';
import { formatWhen, replyChipClass, replyStatusLabel, secondsRemaining } from '@/app/hub/conversations/format';
import type { ThreadDrawerProps } from '@/app/hub/conversations/thread-drawer';

// The thread drawer only opens on a click; load it on first use.
const ThreadDrawer = dynamic<ThreadDrawerProps>(
  () => import('@/app/hub/conversations/thread-drawer').then((m) => m.ThreadDrawer),
  { ssr: false },
);

type ListResponse = {
  stats: ConversationStats;
  items: ConversationListItem[];
};

type CampaignOption = { id: string; name: string };

export function ConversationsHub() {
  const searchParams = useSearchParams();
  const threadParam = searchParams.get('thread');

  const [data, setData] = useState<ListResponse | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailId, setDetailId] = useState<string | null>(threadParam);
  const [thread, setThread] = useState<ConversationThread | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openSection, setOpenSection] = useState<'campaign' | null>(null);
  const hasDataRef = useRef(false);

  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  /** Set when the fallback beat us; the next Send confirms a second reply. */
  const [duplicateWarning, setDuplicateWarning] = useState<'sent' | 'in_flight' | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Ref lock: two clicks in the same frame send one reply. */
  const replyLock = useRef(false);

  const load = useCallback(async () => {
    if (!hasDataRef.current) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (campaignId) params.set('campaign_id', campaignId);
      const qs = params.toString();
      const result = await hubGetJson<ListResponse>(
        `/api/conversations${qs ? `?${qs}` : ''}`,
      );
      setData(result);
      hasDataRef.current = true;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversations');
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void hubGetJson<{ campaigns: CampaignOption[] }>('/api/campaigns')
      .then((res) => setCampaigns(res.campaigns.map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => setCampaigns([]));
  }, []);

  useEffect(() => {
    if (threadParam) setDetailId(threadParam);
  }, [threadParam]);

  const sendReply = useCallback(async (confirmDuplicate: boolean) => {
    if (!detailId || !replyText.trim()) return;
    if (replyLock.current) return;
    replyLock.current = true;
    setReplySending(true);
    setReplyError(null);
    try {
      await requestJson(`/api/conversations/${detailId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ body_text: replyText, confirm_duplicate: confirmDuplicate }),
      });
      setReplyText('');
      setDuplicateWarning(null);
      const refreshed = await requestJson<{ thread: ConversationThread }>(
        `/api/conversations/${detailId}`,
      );
      setThread(refreshed.thread);
      void load();
    } catch (err) {
      const automated = err instanceof RequestError && err.status === 409
        ? (err.body?.automated_reply as 'sent' | 'in_flight' | undefined)
        : undefined;
      if (automated) setDuplicateWarning(automated);
      else setReplyError(err instanceof Error ? err.message : 'Unable to send reply');
    } finally {
      replyLock.current = false;
      setReplySending(false);
    }
  }, [detailId, replyText, load]);

  useEffect(() => {
    setReplyText('');
    setReplyError(null);
    setDuplicateWarning(null);
  }, [detailId]);

  useEffect(() => {
    if (!detailId) {
      setThread(null);
      return;
    }
    let cancelled = false;
    void requestJson<{ thread: ConversationThread }>(`/api/conversations/${detailId}`)
      .then((res) => {
        if (!cancelled) setThread(res.thread);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load thread');
          setDetailId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detailId]);

  const stats = data?.stats;
  const threadWaiting = secondsRemaining(thread?.human_window_expires_at ?? null, now) !== null;
  const waitingActive = Boolean(
    data?.items.some((item) => secondsRemaining(item.human_window_expires_at, now) !== null)
    || threadWaiting,
  );
  useEffect(() => {
    if (!waitingActive) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waitingActive]);

  const items = useMemo(() => {
    const list = [...(data?.items ?? [])];
    list.sort((a, b) => {
      const aWait = secondsRemaining(a.human_window_expires_at, now) !== null ? 0 : 1;
      const bWait = secondsRemaining(b.human_window_expires_at, now) !== null ? 0 : 1;
      return aWait - bWait;
    });
    return list;
  }, [data, now]);

  usePoll(load, waitingActive ? 15_000 : null);

  if (loading && !data) {
    return <HubLoadingSpinner label="Loading conversations" />;
  }

  const campaignLabel = campaignId ? (campaigns.find((c) => c.id === campaignId)?.name ?? 'Campaign') : 'All campaigns';

  return (
    <main className="ox-cv">
      <header className="hx-glow ox-cv-head">
        <h1 className="hx-title">Conversations</h1>
        <p className="ox-cv-sub">Lead replies · a thread waiting for you sits at the top for five minutes</p>
      </header>

      <MobileFilterBar
        title="Filters"
        summary={campaignLabel}
        onOpen={() => setMenuOpen(true)}
      />

      <div className="hx-tiles ox-cv-tiles">
        <div className="hx-tile">
          <div className="hx-tile__label">Conversations</div>
          <div className="hx-tile__value">{stats?.conversations ?? 0}</div>
        </div>
        <div className="hx-tile">
          <div className="hx-tile__label">Replied</div>
          <div className="hx-tile__value">{stats?.replied ?? 0}</div>
        </div>
      </div>

      <div className="ox-cv-bar hub-desktop-toolbar">
        <CampaignPick value={campaignId} current={campaignLabel} campaigns={campaigns} onChange={setCampaignId} />
      </div>

      {error && <p className="ox-cv-error">{error}</p>}

      {!loading && items.length === 0 ? (
        <p className="hx-muted ox-cv-empty">
          No conversations yet. When a lead replies to outreach, the thread shows up here.
        </p>
      ) : null}

      {items.length > 0 ? (
        <>
          <div className="ox-cv-tablewrap">
            <table className="ox-cv-table">
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Campaign</th>
                  <th>Latest reply</th>
                  <th>Auto-reply</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const waiting = secondsRemaining(item.human_window_expires_at, now);
                  return (
                    <tr
                      key={item.drafting_item_id}
                      className="ox-cv-click"
                      onClick={() => setDetailId(item.drafting_item_id)}
                    >
                      <td>
                        <div className="ox-cv-strong">{item.lead_name || item.lead_email}</div>
                        {item.lead_company ? <div className="hx-muted ox-cv-small">{item.lead_company}</div> : null}
                      </td>
                      <td>{item.campaign_name}</td>
                      <td className="ox-cv-preview">{item.last_inbound_preview || item.outbound_subject}</td>
                      <td>
                        <span className={replyChipClass(item.reply_status, waiting != null)}>
                          {replyStatusLabel(item.reply_status, waiting)}
                        </span>
                      </td>
                      <td>{formatWhen(item.last_inbound_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ox-cv-cards">
            {items.map((item) => {
              const waiting = secondsRemaining(item.human_window_expires_at, now);
              return (
                <button
                  key={item.drafting_item_id}
                  type="button"
                  className="ox-cv-card"
                  onClick={() => setDetailId(item.drafting_item_id)}
                >
                  <span className="ox-cv-strong">{item.lead_name || item.lead_email}</span>
                  <span className="hx-muted ox-cv-small">
                    {item.campaign_name}
                    {item.lead_company ? ` · ${item.lead_company}` : ''}
                  </span>
                  <span className="hx-muted ox-cv-small">{item.last_inbound_preview || item.outbound_subject}</span>
                  <span className={replyChipClass(item.reply_status, waiting != null)}>
                    {replyStatusLabel(item.reply_status, waiting)} · {formatWhen(item.last_inbound_at)}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <MobileFilterMenu
        title="Conversation filters"
        subtitle="Filter by campaign."
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      >
        <FilterAccordion
          label="Campaign"
          value={campaignId ? (campaigns.find((c) => c.id === campaignId)?.name ?? 'Campaign') : 'All campaigns'}
          open={openSection === 'campaign'}
          onToggle={() => setOpenSection((current) => (current === 'campaign' ? null : 'campaign'))}
        >
          <ChoiceList
            options={[
              { id: '', label: 'All campaigns' },
              ...campaigns.map((campaign) => ({ id: campaign.id, label: campaign.name })),
            ]}
            value={campaignId}
            onChange={setCampaignId}
          />
        </FilterAccordion>
      </MobileFilterMenu>

      {detailId && thread ? (
        <ThreadDrawer
          thread={thread}
          now={now}
          replyText={replyText}
          replySending={replySending}
          replyError={replyError}
          duplicateWarning={duplicateWarning}
          onClose={() => setDetailId(null)}
          onReplyText={(value) => {
            setReplyText(value);
            setDuplicateWarning(null);
          }}
          onSend={() => void sendReply(duplicateWarning !== null)}
          onCancelDuplicate={() => setDuplicateWarning(null)}
        />
      ) : null}
    </main>
  );
}

/** Tinted button + hub Menu in place of the native campaign select: same options, value and onChange. */
function CampaignPick({ value, current, campaigns, onChange }: {
  value: string;
  current: string;
  campaigns: CampaignOption[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const options = [{ id: '', name: 'All campaigns' }, ...campaigns];
  return (
    <div className="hx-pop hx-pop--left ox-cv-pick" ref={ref}>
      <button type="button" className="hx-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Campaign: ${current}`} onClick={() => setOpen((v) => !v)}>
        {current}
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? (
        <Menu label="Campaign">
          {options.map((o) => (
            <MenuItem
              key={o.id || 'all'}
              aria-checked={o.id === value}
              data-state={o.id === value ? 'selected' : undefined}
              onClick={() => { onChange(o.id); setOpen(false); }}
            >
              {o.name}
            </MenuItem>
          ))}
        </Menu>
      ) : null}
    </div>
  );
}
