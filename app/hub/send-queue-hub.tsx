'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { PERF_QUEUE_CV } from '@/lib/perf/flags';
import { ChevronDown, ChevronLeft, ChevronRight, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { Menu, MenuItem } from '@/components/ui/Menu';
import { Segmented } from '@/components/ui/Segmented';

import {
  ChoiceList,
  FilterAccordion,
  MobileFilterBar,
  MobileFilterMenu,
} from '@/app/components/mobile-filter-menu';
import { hubGetJson, invalidateHubCache } from '@/app/hub/hub-data';
import { HubLoadingSpinner } from '@/app/hub/hub-loading';
import { requestJson } from '@/lib/client-request';
import {
  addCalendarDays,
  formatNyDateLabel,
  formatNyWeekday,
  isNyCalendarWeekend,
} from '@/lib/drafting/send-queue-schedule';
import type {
  QueueCampaignDayStat,
  QueueDayBucket,
  QueueListItem,
  QueueMailboxDayStat,
  SendQueueBoard,
} from '@/lib/drafting/send-queue';

type CampaignOption = { id: string; name: string };

function QueueMetric({
  label,
  value,
  tip,
}: {
  label: string;
  value: number | string;
  tip: string;
}) {
  return (
    <div className="hx-tile ox-q-metric" tabIndex={0}>
      <div className="hx-tile__label"><span>{label}</span></div>
      <div className="hx-tile__value">{value}</div>
      <span className="ox-q-metric__tip" role="tooltip">{tip}</span>
    </div>
  );
}

const DELIVERY_LABELS: Record<QueueListItem['delivery_status'], string> = {
  held: 'Held',
  queued: 'Queued',
  handed_off: 'Handed off',
  sent: 'Sent',
  bounced: 'Bounced',
  replied: 'Replied',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

const WAITING_LABELS: Record<string, string> = {
  no_capacity: 'No mailbox capacity in the next two weeks',
  lane_not_ready: 'Smartlead campaign not ready yet',
  monthly_ceiling: 'Held back by the monthly Smartlead allowance',
};

function deliveryChipClass(status: QueueListItem['delivery_status']): string {
  if (status === 'bounced' || status === 'failed' || status === 'cancelled') return 'hx-badge hx-badge--failed';
  if (status === 'held') return 'hx-badge hx-badge--needs';
  return 'hx-badge';
}

/** A tinted button that opens the hub Menu; closes on pick, outside click or Escape. */
function PickMenu({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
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
  const current = options.find((o) => o.value === value)?.label ?? label;
  return (
    <div className="hx-pop hx-pop--left ox-qi-pick" ref={ref}>
      <button type="button" className="hx-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${current}`} onClick={() => setOpen((v) => !v)}>
        {current}
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? (
        <Menu label={label}>
          {options.map((o) => (
            <MenuItem key={o.value || 'all'} aria-checked={o.value === value} data-state={o.value === value ? 'selected' : undefined} onClick={() => { onChange(o.value); setOpen(false); }}>
              {o.label}
            </MenuItem>
          ))}
        </Menu>
      ) : null}
    </div>
  );
}

export function SendQueueHub() {
  const [board, setBoard] = useState<SendQueueBoard | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [identity, setIdentity] = useState('');
  const [inboxEmail, setInboxEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const actLock = useRef(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<QueueListItem | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openSection, setOpenSection] = useState<'campaign' | 'identity' | 'inbox' | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const hasDataRef = useRef(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const scrolledToToday = useRef(false);

  const load = useCallback(async () => {
    if (!hasDataRef.current) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (campaignId) params.set('campaign_id', campaignId);
      if (identity) params.set('identity', identity);
      if (inboxEmail) params.set('inbox', inboxEmail);
      const qs = params.toString();
      setBoard(await hubGetJson<SendQueueBoard>(`/api/send-queue${qs ? `?${qs}` : ''}`));
      hasDataRef.current = true;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the queue');
    } finally {
      setLoading(false);
    }
  }, [campaignId, identity, inboxEmail]);

  useEffect(() => {
    void load();
  }, [load]);

  // The board includes the prior week, so scrollLeft 0 is last Monday.
  // Land on today before paint or the live cards look missing.
  useLayoutEffect(() => {
    if (!board || scrolledToToday.current) return;
    const scroller = scrollerRef.current;
    const today = scroller?.querySelector<HTMLElement>('[data-today="true"]');
    if (!scroller || !today) return;
    const delta = today.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
    scroller.scrollLeft += delta;
    scrolledToToday.current = true;
  }, [board]);

  useEffect(() => {
    void hubGetJson<{ campaigns: CampaignOption[] }>('/api/campaigns')
      .then((res) => setCampaigns(res.campaigns.map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => setCampaigns([]));
  }, []);

  const act = useCallback(async (
    run: () => Promise<unknown>,
    message: string,
  ) => {
    if (actLock.current) return;
    actLock.current = true;
    setBusy(true);
    setError(null);
    try {
      await run();
      setNotice(message);
      setSelected(new Set());
      invalidateHubCache();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      actLock.current = false;
      setBusy(false);
    }
  }, [load]);

  const ids = useMemo(() => [...selected], [selected]);

  const sendNow = () => act(
    () => requestJson('/api/send-queue/send-now', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
    `Handing ${ids.length} ${ids.length === 1 ? 'draft' : 'drafts'} to Smartlead now.`,
  );

  const cancel = () => act(
    () => requestJson('/api/send-queue', {
      method: 'DELETE',
      body: JSON.stringify({ ids }),
    }),
    `Cancelled ${ids.length} ${ids.length === 1 ? 'draft' : 'drafts'}.`,
  );

  const retry = () => act(
    () => requestJson('/api/send-queue/retry', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
    `Retrying ${ids.length} failed ${ids.length === 1 ? 'handoff' : 'handoffs'}.`,
  );

  const moveTo = (targetDate: string, moveIds: string[]) => act(
    () => requestJson('/api/send-queue', {
      method: 'PATCH',
      body: JSON.stringify({ ids: moveIds, target_date: targetDate }),
    }),
    `Moved to ${formatNyDateLabel(targetDate)}.`,
  );

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const scrollBy = (direction: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: direction * 360, behavior: 'smooth' });
  };

  if (loading && !board) return <HubLoadingSpinner label="Loading queue" />;
  if (!board) {
    return (
      <main className="ox-qi-page">
        <p className="ox-qi-error">{error ?? 'Unable to load the queue'}</p>
      </main>
    );
  }

  const unassigned = board.days[0]?.totals.queued_unassigned ?? 0;
  const todayBucket = board.days.find((day) => day.date === board.today) ?? null;
  const sendingToday = todayBucket?.totals.planned ?? 0;
  const activeInboxes = board.inboxes.filter(
    (inbox) => inbox.stage === 'ramping' || inbox.stage === 'production',
  );
  const mailboxCap = (day: QueueDayBucket) => day.mailboxes.reduce((sum, mailbox) => sum + mailbox.cap, 0);
  const todayCapacity = todayBucket ? mailboxCap(todayBucket) : 0;
  const weekEnd = addCalendarDays(board.today, 6);
  const weekCapacity = board.days
    .filter((day) => day.date >= board.today && day.date <= weekEnd)
    .reduce((sum, day) => sum + mailboxCap(day), 0);
  const rampingOnlyWeekend = isNyCalendarWeekend(board.today)
    && activeInboxes.some((inbox) => inbox.stage === 'ramping')
    && todayCapacity === 0
    && weekCapacity > 0;

  return (
    <main className="ox-qi-page">
      <section className="ox-q">
        <header className="ox-qi-head">
          <h1 className="hx-title">Send queue</h1>
          <p className="ox-qi-sub">America/New_York · drag to move by day</p>
        </header>

        <div className="ox-q__body">
          <MobileFilterBar
            title="Filters"
            summary={[
              campaignId ? (campaigns.find((c) => c.id === campaignId)?.name ?? 'Campaign') : 'All campaigns',
              identity || 'Both identities',
            ].join(' · ')}
            onOpen={() => setMenuOpen(true)}
          />

          <div className="ox-q__layout">
          <div className="ox-q__toolbar hub-desktop-toolbar">
            <div className="hx-tiles ox-q__tiles">
              <QueueMetric
                label="Sending today"
                value={sendingToday}
                tip="Drafts on today’s handoff day — the volume leaving the hub today."
              />
              <QueueMetric
                label="Today’s capacity"
                value={todayCapacity}
                tip={activeInboxes.length
                  ? rampingOnlyWeekend
                    ? `${activeInboxes.length} ramping ${activeInboxes.length === 1 ? 'mailbox sends' : 'mailboxes send'} on weekdays, so today is 0. The next 7 days total ${weekCapacity}, the same count as Inboxes.`
                    : `${activeInboxes.length} ramping or production ${activeInboxes.length === 1 ? 'mailbox' : 'mailboxes'}. This is the sum of their campaign caps, the same number as Inboxes.`
                  : 'No mailboxes are in ramping or production, so campaign capacity is 0.'}
              />
              <QueueMetric
                label="Next 7 days"
                value={weekCapacity}
                tip="Campaign emails these mailboxes can send over the next 7 days, including today. Each ramping mailbox adds one campaign email per weekday."
              />
            </div>
            <div className="ox-q__filters">
              <PickMenu
                label="Campaign"
                value={campaignId}
                options={[{ value: '', label: 'All campaigns' }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]}
                onChange={setCampaignId}
              />
              <Segmented
                label="Identity"
                value={identity}
                options={[
                  { value: '', label: 'Both' },
                  ...board.identities.map((slug) => ({ value: slug, label: slug === 'lucas' ? 'Lucas' : 'Tommy' })),
                ]}
                onChange={setIdentity}
              />
              <PickMenu
                label="Mailbox"
                value={inboxEmail}
                options={[{ value: '', label: 'All mailboxes' }, ...board.inboxes.map((inbox) => ({ value: inbox.email, label: inbox.email }))]}
                onChange={setInboxEmail}
              />
            </div>
          </div>

          {error ? <p className="ox-qi-error">{error}</p> : null}
          {notice ? <p className="ox-qi-note">{notice}</p> : null}

          {unassigned > 0 ? (
            <p className="ox-qi-note">
              {unassigned} approved {unassigned === 1 ? 'draft has' : 'drafts have'} no handoff day
              yet. Check the lane status and mailbox capacity below.
            </p>
          ) : null}

          {ids.length > 0 ? (
            <div className="ox-q__selection">
              <strong>{ids.length} selected</strong>
              <button type="button" className="hx-btn hx-btn--primary hx-btn--sm" disabled={busy} onClick={() => void sendNow()}>
                <Send size={14} strokeWidth={1.75} aria-hidden="true" /> Send now
              </button>
              <button type="button" className="hx-btn hx-btn--sm" disabled={busy} onClick={() => void retry()}>
                <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" /> Retry failed
              </button>
              <button type="button" className="hx-btn hx-btn--sm" disabled={busy} onClick={() => void cancel()}>
                <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" /> Cancel
              </button>
              <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
          ) : null}

          <div className="ox-q__board">
            <button type="button" className="hx-btn hx-btn--icon" aria-label="Scroll left" onClick={() => scrollBy(-1)}>
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div className={`ox-q__scroller${PERF_QUEUE_CV ? ' ox-q__scroller--cv' : ''}`} ref={scrollerRef}>
              {board.days.map((day) => (
                <DayColumn
                  key={day.date}
                  day={day}
                  today={board.today}
                  selected={selected}
                  dragId={dragId}
                  onToggle={toggle}
                  onOpen={setDetail}
                  onDragStart={setDragId}
                  onDrop={(date) => {
                    const moving = dragId ? [dragId] : ids;
                    setDragId(null);
                    if (moving.length) void moveTo(date, moving);
                  }}
                />
              ))}
            </div>
            <button type="button" className="hx-btn hx-btn--icon" aria-label="Scroll right" onClick={() => scrollBy(1)}>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          </div>

          <p className="ox-qi-note">
            {board.forecast_note}
          </p>
        </div>
      </section>

      <MobileFilterMenu
        title="Queue filters"
        subtitle="Campaign, identity and mailbox."
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      >
        <FilterAccordion
          label="Campaign"
          value={campaignId ? (campaigns.find((c) => c.id === campaignId)?.name ?? 'Campaign') : 'All campaigns'}
          open={openSection === 'campaign'}
          onToggle={() => setOpenSection((s) => (s === 'campaign' ? null : 'campaign'))}
        >
          <ChoiceList
            options={[{ id: '', label: 'All campaigns' }, ...campaigns.map((c) => ({ id: c.id, label: c.name }))]}
            value={campaignId}
            onChange={setCampaignId}
          />
        </FilterAccordion>
        <FilterAccordion
          label="Identity"
          value={identity || 'Both identities'}
          open={openSection === 'identity'}
          onToggle={() => setOpenSection((s) => (s === 'identity' ? null : 'identity'))}
        >
          <ChoiceList
            options={[
              { id: '', label: 'Both identities' },
              ...board.identities.map((slug) => ({ id: slug, label: slug === 'lucas' ? 'Lucas' : 'Tommy' })),
            ]}
            value={identity}
            onChange={setIdentity}
          />
        </FilterAccordion>
        <FilterAccordion
          label="Mailbox"
          value={inboxEmail || 'All mailboxes'}
          open={openSection === 'inbox'}
          onToggle={() => setOpenSection((s) => (s === 'inbox' ? null : 'inbox'))}
        >
          <ChoiceList
            options={[
              { id: '', label: 'All mailboxes' },
              ...board.inboxes.map((inbox) => ({ id: inbox.email, label: inbox.email })),
            ]}
            value={inboxEmail}
            onChange={setInboxEmail}
          />
        </FilterAccordion>
      </MobileFilterMenu>

      {detail ? <QueueDetailDrawer item={detail} onClose={() => setDetail(null)} /> : null}
    </main>
  );
}

function DayColumn(props: {
  day: QueueDayBucket;
  today: string;
  selected: Set<string>;
  dragId: string | null;
  onToggle: (id: string) => void;
  onOpen: (item: QueueListItem) => void;
  onDragStart: (id: string) => void;
  onDrop: (date: string) => void;
}) {
  const { day, today } = props;
  const isToday = day.date === today;
  const isPast = day.date < today;
  const weekend = isNyCalendarWeekend(day.date);

  return (
    <div
      className={['ox-q-day', isToday && 'is-today', weekend && 'is-weekend', isPast && 'is-past'].filter(Boolean).join(' ')}
      data-today={isToday ? 'true' : undefined}
      onDragOver={(event: DragEvent) => event.preventDefault()}
      onDrop={() => props.onDrop(day.date)}
    >
      <div className="ox-q-day__head">
        <strong>{formatNyDateLabel(day.date)}</strong>
        <span className="ox-qi-muted">{formatNyWeekday(day.date)}{isToday ? ' · today' : ''}</span>
      </div>

      <div className="ox-q-day__summary">
        {daySummary(day)}
      </div>

      {day.campaigns.length > 0 ? (
        <div className="ox-q-day__group">
          {day.campaigns.map((campaign) => (
            <CampaignRow key={campaign.campaign_id} campaign={campaign} />
          ))}
        </div>
      ) : null}

      {day.mailboxes.some((mailbox) => mailbox.cap > 0 || mailbox.actual > 0) ? (
        <details className="ox-q-day__group">
          <summary className="ox-q-day__summary ox-q-day__toggle">
            Mailboxes
          </summary>
          {day.mailboxes
            .filter((mailbox) => mailbox.cap > 0 || mailbox.actual > 0)
            .map((mailbox) => <MailboxRow key={mailbox.inbox_id} mailbox={mailbox} />)}
        </details>
      ) : null}

      <div className="ox-q-day__items">
        {day.campaigns.filter((campaign) => campaign.held > 0).map((campaign) => (
          <div
            key={`held-${campaign.campaign_id}`}
            className="ox-q-card ox-q-card--held"
            style={campaign.queue_color ? ({ '--ox-lane': campaign.queue_color } as CSSProperties) : undefined}
          >
            <div className="ox-q-card__top">
              <span className="ox-q-card__name">
                {campaign.held} {campaign.held === 1 ? 'email' : 'emails'}
              </span>
              <span className={deliveryChipClass('held')}>{DELIVERY_LABELS.held}</span>
            </div>
            <div className="ox-q-card__meta">{campaign.name}</div>
            <div className="ox-q-card__meta">
              Forecast. These seats move if the day&apos;s capacity changes.
            </div>
          </div>
        ))}
        {day.items.length === 0 && day.campaigns.every((campaign) => campaign.held === 0) ? (
          <span className="ox-q-day__summary">Nothing scheduled.</span>
        ) : null}
        {day.items.map((item) => (
          <button
            key={item.id}
            type="button"
            draggable={item.status === 'queued' || item.status === 'handed_off'}
            onDragStart={() => props.onDragStart(item.id)}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) props.onToggle(item.id);
              else props.onOpen(item);
            }}
            className={props.selected.has(item.id) ? 'ox-q-card is-selected' : 'ox-q-card'}
            style={item.queue_color ? ({ '--ox-lane': item.queue_color } as CSSProperties) : undefined}
          >
            <div className="ox-q-card__top">
              <span className="ox-q-card__name">{item.recipient_name || item.to_email}</span>
              <span className={deliveryChipClass(item.delivery_status)}>
                {DELIVERY_LABELS[item.delivery_status]}
              </span>
            </div>
            <div className="ox-q-card__meta">{item.campaign_name}</div>
            {item.waiting_reason ? (
              <div className="ox-q-card__meta">
                {WAITING_LABELS[item.waiting_reason] ?? item.waiting_reason}
              </div>
            ) : null}
            {item.overdue ? (
              <div className="ox-q-card__meta">Past its handoff day.</div>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function daySummary(day: QueueDayBucket): string {
  const held = day.campaigns.reduce((sum, campaign) => sum + campaign.held, 0);
  const queued = day.items.filter((item) => item.delivery_status === 'queued').length;
  const parts = [
    day.totals.handed_off > 0 ? `${day.totals.handed_off} handed off` : null,
    queued > 0 ? `${queued} queued` : null,
    held > 0 ? `${held} held` : null,
    `${day.totals.actual} sent`,
    `capacity ${day.totals.capacity}`,
  ].filter((part): part is string => Boolean(part));
  return parts.join(' · ');
}

function campaignStateLabel(campaign: QueueCampaignDayStat): string {
  const parts = [
    campaign.handed_off > 0 ? `${campaign.handed_off} handed off` : null,
    campaign.queued > 0 ? `${campaign.queued} queued` : null,
    campaign.held > 0 ? `${campaign.held} held` : null,
    campaign.actual > 0 ? `${campaign.actual} sent` : null,
  ].filter((part): part is string => Boolean(part));
  return parts.join(' · ') || '—';
}

function CampaignRow({ campaign }: { campaign: QueueCampaignDayStat }) {
  return (
    <div className="ox-q-day__line">
      <span className="ox-q-day__clip">
        <span
          aria-hidden
          className="ox-q-lane"
          style={campaign.queue_color ? ({ '--ox-lane': campaign.queue_color } as CSSProperties) : undefined}
        />
        {campaign.name}
        {campaign.lane_status && campaign.lane_status !== 'ready' ? (
          <span className="ox-qi-muted"> · lane {campaign.lane_status}</span>
        ) : null}
      </span>
      <span className="ox-qi-muted">{campaignStateLabel(campaign)}</span>
    </div>
  );
}

function MailboxRow({ mailbox }: { mailbox: QueueMailboxDayStat }) {
  return (
    <div className="ox-q-day__line">
      <span className="ox-q-day__clip">
        {mailbox.email}
        <span className="ox-qi-muted"> · {mailbox.stage}</span>
        {mailbox.variance_flag ? <span className="ox-qi-muted"> · under plan</span> : null}
      </span>
      <span className="ox-qi-muted" title="Estimated share / actual / cap">
        {mailbox.planned}/{mailbox.actual}/{mailbox.cap}
      </span>
    </div>
  );
}

function QueueDetailDrawer({ item, onClose }: { item: QueueListItem; onClose: () => void }) {
  return (
    <div className="ox-qi-scrim" role="presentation" onClick={onClose}>
      <div className="ox-qi-sheet" role="dialog" aria-label="Queued draft" onClick={(e) => e.stopPropagation()}>
        <div className="ox-qi-sheet__head">
          <div>
            <div className="ox-qi-sheet__title">{item.recipient_name || item.to_email}</div>
            <div className="ox-qi-sub">{item.campaign_name}</div>
          </div>
          <button type="button" className="hx-btn hx-btn--icon hx-btn--ghost" aria-label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div className="ox-qi-sheet__body">
          <Field label="To">{item.to_email}</Field>
          <Field label="Subject">{item.subject}</Field>
          <Field label="Status">{DELIVERY_LABELS[item.delivery_status]}</Field>
          <Field label="Handoff day">
            {item.handoff_date ? formatNyDateLabel(item.handoff_date) : 'Not scheduled yet'}
          </Field>
          {item.handed_off_at ? (
            <Field label="Handed to Smartlead">{new Date(item.handed_off_at).toLocaleString()}</Field>
          ) : null}
          {item.sent_date ? <Field label="Sent">{formatNyDateLabel(item.sent_date)}</Field> : null}
          {item.inbox_email ? <Field label="Mailbox">{item.inbox_email}</Field> : null}
          {item.smartlead_lead_id ? (
            <Field label="Smartlead lead">{item.smartlead_lead_id}</Field>
          ) : null}
          {item.waiting_reason ? (
            <Field label="Waiting because">
              {WAITING_LABELS[item.waiting_reason] ?? item.waiting_reason}
            </Field>
          ) : null}
          {item.error_message ? <Field label="Error">{item.error_message}</Field> : null}
          <p className="ox-qi-note">
            Smartlead chooses the sending mailbox and the exact minute inside the campaign
            schedule. The hub controls only which day this is handed over.
          </p>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="ox-qi-kv__label">{label}</div>
      <div>{children}</div>
    </div>
  );
}
