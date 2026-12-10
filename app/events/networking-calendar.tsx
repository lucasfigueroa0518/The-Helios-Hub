'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import {
  Briefcase,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';

import { Menu, MenuItem } from '@/components/ui/Menu';
import { Segmented } from '@/components/ui/Segmented';
import { requestJson } from '@/lib/client-request';
import { INDUSTRIES } from '@/lib/networking/taxonomy';
import {
  INTERNAL_METROS,
  type AccessType,
  type Bucket,
  type IngestRunSummary,
  type InternalMetro,
  type Metro,
  type StoredNetworkingEvent,
} from '@/lib/networking/types';

type Counts = {
  total: number;
  boston: number;
  miami: number;
  tech: number;
  vertical: number;
  open: number;
  paid: number;
  inviteOnly: number;
};

/** The event fields the calendar reads. The page sends only these on first load (app/events/page.tsx). */
export type CalendarEvent = Pick<StoredNetworkingEvent, 'id' | 'title' | 'description' | 'canonicalUrl' | 'listingUrls' | 'startAt' | 'venueName' | 'address' | 'city' | 'metro' | 'access' | 'accessEvidence' | 'bucket' | 'industries' | 'hostName'>;

export type EventsResponse = {
  events: CalendarEvent[];
  counts: Counts;
  ingest: IngestRunSummary | null;
};

/** POST /api/networking/publish: the public snapshot for heliosgroup.ai (all four metros). */
type PublishResponse = {
  ok: true;
  events: number;
  picks: number;
  weekKey: string | null;
  changed: boolean;
  hook: { fired: true; ok: boolean; status: number | null } | { fired: false; reason: 'no_hook_url' | 'unchanged' | 'throttled' };
};

const HOOK_SKIP_LABEL: Record<'no_hook_url' | 'unchanged' | 'throttled', string> = {
  no_hook_url: 'no deploy hook configured',
  unchanged: 'site already current',
  throttled: 'site rebuild waits for the hourly limit',
};

function publishSummary(result: PublishResponse, at: Date): string {
  const parts = [
    `Published ${result.events} events at ${format(at, 'p')}`,
    result.picks ? `${result.picks} picks` : 'no picks',
    result.changed ? null : 'no content change',
    result.hook.fired
      ? result.hook.ok
        ? 'site rebuild started'
        : `site rebuild failed${result.hook.status ? ` (HTTP ${result.hook.status})` : ''}`
      : HOOK_SKIP_LABEL[result.hook.reason],
  ];
  return parts.filter(Boolean).join(' · ');
}

type MetroFilter = 'all' | InternalMetro;
type WindowFilter = '30' | '90';
type ViewMode = 'calendar' | 'list';
type MenuSection = 'location' | 'duration' | 'rooms' | 'access' | 'industry' | 'view' | 'add';

const ACCESS_LABEL: Record<AccessType, string> = {
  open: 'Open',
  paid: 'Paid',
  invite_only: 'Invite-only',
};

/** Every metro has a label; the internal calendar only ever shows INTERNAL_METROS. */
const METRO_LABEL: Record<Metro, string> = {
  boston: 'Boston',
  miami: 'Miami',
  nyc: 'New York',
  sf: 'SF Bay Area',
};

const BUCKET_LABEL: Record<Bucket, string> = {
  tech: 'Tech',
  vertical: 'Vertical',
  both: 'Both',
};

const ACCESS_ACRONYMS = new Set(['rsvp', 'url', 'usd', 'ai', 'ml', 'llm']);
const CELL_PREVIEW = 3;
const PAGE_SIZE = 30;

function titleCaseAccess(value: string): string {
  return value
    .split(/([^\p{L}\p{N}]+)/u)
    .map((part) => {
      const lower = part.toLowerCase();
      if (ACCESS_ACRONYMS.has(lower)) return lower.toUpperCase();
      if (!/[\p{L}\p{N}]/u.test(part)) return part;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}

function industryLabel(slug: string): string {
  return INDUSTRIES.find((item) => item.slug === slug)?.label || slug;
}

function eventDayKey(event: CalendarEvent): string {
  return format(new Date(event.startAt), 'yyyy-MM-dd');
}

function placeLines(event: CalendarEvent): { primary: string; secondary?: string } {
  const venue = event.venueName?.trim() || '';
  const city = event.city?.trim() || '';
  const address = event.address?.trim() || '';
  const primary = venue || city || METRO_LABEL[event.metro];
  const extras = [address, city].filter((part) => {
    if (!part) return false;
    return part.toLowerCase() !== primary.toLowerCase();
  });
  const unique = [...new Set(extras)];
  return unique.length ? { primary, secondary: unique.join(' · ') } : { primary };
}

function windowRange(days: WindowFilter): { from: string; to: string } {
  const from = new Date();
  const to = new Date(from.getTime() + Number(days) * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

function cellPreview(events: CalendarEvent[]) {
  if (events.length <= CELL_PREVIEW) return { preview: events, overflow: 0 };
  return {
    preview: events.slice(0, CELL_PREVIEW - 1),
    overflow: events.length - (CELL_PREVIEW - 1),
  };
}

function metroLabel(metro: MetroFilter): string {
  return metro === 'all' ? 'Both cities' : METRO_LABEL[metro];
}

function BucketDots({ bucket }: { bucket: Bucket }) {
  return (
    <span className="nw-dots" aria-hidden="true">
      {(bucket === 'tech' || bucket === 'both') && <span className="nw-dot nw-dot--tech" />}
      {(bucket === 'vertical' || bucket === 'both') && <span className="nw-dot nw-dot--vertical" />}
    </span>
  );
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
    <div className="hx-pop nw-pick" ref={ref}>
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

export function NetworkingCalendar({ initial }: { initial?: EventsResponse | null }) {
  const [metro, setMetro] = useState<MetroFilter>('all');
  const [bucket, setBucket] = useState<'' | Bucket>('');
  const [industry, setIndustry] = useState('');
  const [access, setAccess] = useState<'' | AccessType>('');
  const [windowDays, setWindowDays] = useState<WindowFilter>('90');
  const [view, setView] = useState<ViewMode>('calendar');
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());
  const [page, setPage] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openSection, setOpenSection] = useState<MenuSection | null>(null);
  const [data, setData] = useState<EventsResponse | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initial);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [importUrl, setImportUrl] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [ingestBusy, setIngestBusy] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishNote, setPublishNote] = useState<string | null>(null);
  const agendaRef = useRef<HTMLElement | null>(null);
  /** Write guards: state only disables after a re-render, so two clicks in one frame would both send. */
  const inFlight = useRef({ import: false, ingest: false, publish: false });
  /** Only the newest load may write data (fast filter clicks used to let an older reply win). */
  const loadSeq = useRef(0);
  const skipFirstLoad = useRef(Boolean(initial));

  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setView('list');
  }, []);

  async function load() {
    const seq = ++loadSeq.current;
    setError(null);
    const range = windowRange(windowDays);
    const params = new URLSearchParams({ from: range.from, to: range.to });
    if (metro !== 'all') params.set('metro', metro);
    if (bucket) params.set('bucket', bucket);
    if (industry) params.set('industry', industry);
    if (access) params.set('access', access);
    const payload = await requestJson<EventsResponse>(`/api/networking/events?${params}`);
    if (seq === loadSeq.current) setData(payload);
  }

  useEffect(() => {
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    load()
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load events');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metro, bucket, industry, access, windowDays]);

  useEffect(() => {
    setPage(1);
  }, [metro, bucket, industry, access, windowDays, view]);

  useEffect(() => {
    if (!selected && !menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (selected) setSelected(null);
      else setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [selected, menuOpen]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of data?.events ?? []) {
      const key = eventDayKey(event);
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startAt.localeCompare(b.startAt));
    }
    return map;
  }, [data]);

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [month]);

  const accessOptions = useMemo(
    () => [
      { value: '', label: 'All access' },
      { value: 'open', label: 'Open' },
      { value: 'paid', label: 'Paid' },
      { value: 'invite_only', label: 'Invite-only' },
    ],
    []
  );

  const industryOptions = useMemo(
    () => [
      { value: '', label: 'All industries' },
      ...INDUSTRIES.map((item) => ({ value: item.slug, label: item.label })),
    ],
    []
  );

  const listEvents = data?.events ?? [];
  const pageCount = Math.max(1, Math.ceil(listEvents.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageEvents = listEvents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const selectedDayEvents = eventsByDay.get(format(selectedDay, 'yyyy-MM-dd')) ?? [];

  function showDay(day: Date) {
    setSelectedDay(day);
    if (!isSameMonth(day, month)) setMonth(startOfMonth(day));
    setView('calendar');
    setMenuOpen(false);
    requestAnimationFrame(() => {
      agendaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function toggleSection(section: MenuSection) {
    setOpenSection((current) => (current === section ? null : section));
  }

  async function onImport(event: FormEvent) {
    event.preventDefault();
    if (!importUrl.trim() || inFlight.current.import) return;
    inFlight.current.import = true;
    setImportBusy(true);
    setError(null);
    try {
      await requestJson('/api/networking/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: importUrl.trim(), force: true }),
      });
      setImportUrl('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      inFlight.current.import = false;
      setImportBusy(false);
    }
  }

  async function onRunIngest() {
    if (inFlight.current.ingest) return;
    inFlight.current.ingest = true;
    setIngestBusy(true);
    setError(null);
    try {
      await requestJson('/api/networking/ingest', { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not queue ingest');
    } finally {
      inFlight.current.ingest = false;
      setIngestBusy(false);
    }
  }

  async function onPublish() {
    if (inFlight.current.publish) return;
    inFlight.current.publish = true;
    setPublishBusy(true);
    setPublishNote(null);
    try {
      const result = await requestJson<PublishResponse>('/api/networking/publish', { method: 'POST' });
      setPublishNote(publishSummary(result, new Date()));
    } catch (err) {
      setPublishNote(`Publish failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      inFlight.current.publish = false;
      setPublishBusy(false);
    }
  }

  const counts = data?.counts;
  const industryValue = industry ? industryLabel(industry) : 'All industries';
  const accessValue = access ? ACCESS_LABEL[access] : 'All access';
  const roomsValue = bucket ? `${BUCKET_LABEL[bucket]} rooms` : 'All rooms';
  const viewValue = view === 'list' ? 'List' : 'Calendar';
  const mobileSummary = [metroLabel(metro), `${windowDays} days`, roomsValue, viewValue].join(' · ');
  const ingestLine = data?.ingest
    ? `Last ingest ${format(new Date(data.ingest.startedAt), 'MMM d, yyyy p')} · kept ${data.ingest.keptCount} · rejected ${data.ingest.rejectedCount}${data.ingest.status === 'running' ? ' · running' : ''}`
    : 'No ingest has run yet. Queue one to populate the calendar.';

  const importForm = (
    <form className="nw-import" onSubmit={onImport}>
      <input
        className="hx-input"
        type="url"
        value={importUrl}
        onChange={(e) => setImportUrl(e.target.value)}
        placeholder="Paste a Luma, Meetup, or Eventbrite URL"
        aria-label="Event URL"
      />
      <button className="hx-btn hx-btn--primary" type="submit" disabled={importBusy}>
        {importBusy ? 'Adding…' : 'Add event'}
      </button>
      <button className="hx-btn" type="button" onClick={onRunIngest} disabled={ingestBusy}>
        {ingestBusy ? 'Queueing…' : 'Run ingest'}
      </button>
      <button className="hx-btn" type="button" onClick={onPublish} disabled={publishBusy}>
        {publishBusy ? 'Publishing…' : 'Publish'}
      </button>
    </form>
  );

  return (
    <main className="nw">
      <header className="hx-glow nw-head">
        <h1 className="hx-title">Networking</h1>
        <p className="nw-sub">In-person events in Boston and Miami metros, next {windowDays} days.</p>
      </header>

      <div className="nw-desk">
        <div className="hx-tiles nw-tiles">
          <div className="hx-tile">
            <div className="hx-tile__label"><span>Upcoming</span></div>
            <div className="hx-tile__value">{loading && !data ? '…' : counts?.total ?? 0}</div>
          </div>
        </div>

        <div className="nw-bar">
          <Segmented
            label="Location"
            value={metro}
            onChange={setMetro}
            options={(['all', ...INTERNAL_METROS] as const).map((id) => ({ value: id, label: id === 'all' ? 'Both' : METRO_LABEL[id] }))}
          />
          <Segmented
            label="Duration"
            value={windowDays}
            onChange={setWindowDays}
            options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }]}
          />
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[{ value: 'calendar', label: 'Calendar' }, { value: 'list', label: 'List' }]}
          />
          <PickMenu label="Access" value={access} options={accessOptions} onChange={(val) => setAccess(val as '' | AccessType)} />
          <PickMenu label="Industry" value={industry} options={industryOptions} onChange={setIndustry} />
        </div>

        {importForm}
        <p className="nw-note">{ingestLine}</p>
        {publishNote ? <p className="nw-note">{publishNote}</p> : null}
      </div>

      <button type="button" className="nw-mbar" onClick={() => setMenuOpen(true)}>
        <SlidersHorizontal aria-hidden="true" />
        <span className="nw-mbar__copy">
          <strong>Filters & add</strong>
          <span>{mobileSummary}</span>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>

      {error && <p className="nw-error" role="alert">{error}</p>}

      {view === 'calendar' ? (
        <div className="nw-cal" aria-busy={loading}>
          <div className="nw-cal__nav">
            <button type="button" className="hx-btn hx-btn--icon" onClick={() => setMonth((current) => addMonths(current, -1))} aria-label="Previous month">
              <ChevronLeft aria-hidden="true" />
            </button>
            <h2 className="hx-section-title">{format(month, 'MMMM yyyy')}</h2>
            <button type="button" className="hx-btn hx-btn--icon" onClick={() => setMonth((current) => addMonths(current, 1))} aria-label="Next month">
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="nw-cal__weekdays" aria-hidden="true">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => (
              <div key={label}>{label}</div>
            ))}
          </div>
          <div className="nw-cal__grid">
            {days.map((day) => {
              const key = format(day, 'yyyy-MM-dd');
              const dayEvents = eventsByDay.get(key) ?? [];
              const { preview, overflow } = cellPreview(dayEvents);
              const isSelected = isSameDay(day, selectedDay);
              return (
                <div
                  key={key}
                  className={`nw-cell${isSameMonth(day, month) ? '' : ' is-muted'}${isSameDay(day, new Date()) ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="nw-cell__hit"
                    onClick={() => showDay(day)}
                    aria-pressed={isSelected}
                    aria-label={`${format(day, 'EEEE, MMMM d')}${dayEvents.length ? `, ${dayEvents.length} events` : ''}`}
                  >
                    <span className="nw-cell__date">{format(day, 'd')}</span>
                    <span className="nw-cell__dots" aria-hidden="true">
                      {dayEvents.slice(0, 3).map((item) => <BucketDots key={item.id} bucket={item.bucket} />)}
                      {dayEvents.length > 3 ? <span className="nw-dot nw-dot--more" /> : null}
                    </span>
                  </button>
                  {preview.map((item) => (
                    <button key={item.id} type="button" className="nw-chip" onClick={() => setSelected(item)}>
                      <BucketDots bucket={item.bucket} />
                      <span>{item.title}</span>
                    </button>
                  ))}
                  {overflow > 0 && (
                    <button type="button" className="nw-more" onClick={() => showDay(day)}>
                      +{overflow} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <section className="nw-agenda" ref={agendaRef} aria-live="polite">
            <div className="nw-agenda__head">
              <h2 className="hx-section-title">{format(selectedDay, 'EEEE, MMMM d')}</h2>
              <span className="nw-count">{selectedDayEvents.length === 1 ? '1 event' : `${selectedDayEvents.length} events`}</span>
            </div>
            <EventAgendaList events={selectedDayEvents} onOpen={setSelected} empty="No events this day." />
          </section>
        </div>
      ) : (
        <div aria-busy={loading}>
          <EventAgendaList events={pageEvents} onOpen={setSelected} empty={loading && !data ? 'Loading events…' : 'No events match these filters.'} showDate />
          <Pagination page={safePage} pageCount={pageCount} total={listEvents.length} onPage={setPage} />
        </div>
      )}

      {menuOpen && (
        <div className="nw-scrim" role="presentation" onClick={() => setMenuOpen(false)}>
          <div className="nw-sheet nw-sheet--menu" role="dialog" aria-modal="true" aria-labelledby="nw-menu-title" onClick={(e) => e.stopPropagation()}>
            <div className="nw-sheet__head">
              <div>
                <h2 id="nw-menu-title" className="nw-sheet__title">Calendar controls</h2>
                <p className="nw-sheet__sub">Location, duration, filters, view, and add event.</p>
              </div>
              <button type="button" className="hx-btn hx-btn--icon hx-btn--ghost" onClick={() => setMenuOpen(false)} aria-label="Close">
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="nw-sheet__body">
              <FilterAccordion label="Location" value={metroLabel(metro)} open={openSection === 'location'} onToggle={() => toggleSection('location')}>
                <ChoiceList
                  options={[{ id: 'all', label: 'Both cities' }, ...INTERNAL_METROS.map((id) => ({ id, label: METRO_LABEL[id] }))]}
                  value={metro}
                  onChange={(id) => setMetro(id as MetroFilter)}
                />
              </FilterAccordion>
              <FilterAccordion label="Duration" value={`${windowDays} days`} open={openSection === 'duration'} onToggle={() => toggleSection('duration')}>
                <ChoiceList
                  options={[{ id: '30', label: 'Next 30 days' }, { id: '90', label: 'Next 90 days' }]}
                  value={windowDays}
                  onChange={(id) => setWindowDays(id as WindowFilter)}
                />
              </FilterAccordion>
              <FilterAccordion label="Rooms" value={roomsValue} open={openSection === 'rooms'} onToggle={() => toggleSection('rooms')}>
                <ChoiceList
                  options={[
                    { id: '', label: 'All rooms' },
                    { id: 'tech', label: 'Tech rooms' },
                    { id: 'vertical', label: 'Vertical rooms' },
                    { id: 'both', label: 'Both' },
                  ]}
                  value={bucket}
                  onChange={(id) => setBucket(id as '' | Bucket)}
                />
              </FilterAccordion>
              <FilterAccordion label="Access" value={accessValue} open={openSection === 'access'} onToggle={() => toggleSection('access')}>
                <ChoiceList
                  options={accessOptions.map((o) => ({ id: o.value, label: o.label }))}
                  value={access}
                  onChange={(id) => setAccess(id as '' | AccessType)}
                />
              </FilterAccordion>
              <FilterAccordion label="Industry" value={industryValue} open={openSection === 'industry'} onToggle={() => toggleSection('industry')}>
                <ChoiceList options={industryOptions.map((o) => ({ id: o.value, label: o.label }))} value={industry} onChange={setIndustry} />
              </FilterAccordion>
              <FilterAccordion label="View" value={viewValue} open={openSection === 'view'} onToggle={() => toggleSection('view')}>
                <ChoiceList
                  options={[{ id: 'list', label: 'List' }, { id: 'calendar', label: 'Calendar' }]}
                  value={view}
                  onChange={(id) => setView(id as ViewMode)}
                />
              </FilterAccordion>
              <FilterAccordion label="Add event" value="Paste a URL" open={openSection === 'add'} onToggle={() => toggleSection('add')} icon={<Plus aria-hidden="true" />}>
                {importForm}
                <p className="nw-note">{ingestLine}</p>
                {publishNote ? <p className="nw-note">{publishNote}</p> : null}
              </FilterAccordion>
            </div>
            <div className="nw-sheet__foot">
              <button type="button" className="hx-btn hx-btn--primary" onClick={() => setMenuOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {selected && <EventDetailDialog event={selected} onClose={() => setSelected(null)} />}
    </main>
  );
}

function FilterAccordion({ label, value, open, onToggle, children, icon }: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={`nw-acc${open ? ' is-open' : ''}`}>
      <button type="button" className="nw-acc__head" onClick={onToggle} aria-expanded={open}>
        <span className="nw-acc__copy">
          <span className="nw-acc__label">{icon}{label}</span>
          <span className="nw-acc__value">{value}</span>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? <div className="nw-acc__body">{children}</div> : null}
    </div>
  );
}

function ChoiceList({ options, value, onChange }: {
  options: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="nw-choices" role="listbox">
      {options.map((option) => (
        <button
          key={option.id || 'all'}
          type="button"
          role="option"
          aria-selected={value === option.id}
          className="nw-choice"
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Pagination({ page, pageCount, total, onPage }: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= PAGE_SIZE) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return (
    <div className="nw-pager">
      <button type="button" className="hx-btn hx-btn--sm" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>
        Previous
      </button>
      <span>{from}–{to} of {total}</span>
      <button type="button" className="hx-btn hx-btn--sm" disabled={page >= pageCount} onClick={() => onPage(Math.min(pageCount, page + 1))}>
        Next
      </button>
    </div>
  );
}

function EventAgendaList({ events, onOpen, empty, showDate = false }: {
  events: CalendarEvent[];
  onOpen: (event: CalendarEvent) => void;
  empty: string;
  showDate?: boolean;
}) {
  if (events.length === 0) return <p className="hx-empty">{empty}</p>;
  return (
    <ul className="hx-list nw-list">
      {events.map((item) => {
        const place = placeLines(item);
        const start = new Date(item.startAt);
        return (
          <li key={item.id} className="hx-list__item">
            <button type="button" className="hx-row hx-row--nopos hx-row--link nw-row" onClick={() => onOpen(item)}>
              <span className="hx-row__text">
                <span className="hx-row__title"><span>{item.title}</span></span>
                <span className="hx-row__meta">
                  <time dateTime={item.startAt}>{showDate ? `${format(start, 'MMM d')} · ` : ''}{format(start, 'p')}</time>
                  {' · '}{place.primary}
                  {item.city && item.city !== place.primary ? ` · ${item.city}` : ''}
                </span>
              </span>
              <span className="hx-row__state nw-room"><BucketDots bucket={item.bucket} />{BUCKET_LABEL[item.bucket]}</span>
              <span className="hx-row__acts" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function EventDetailDialog({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const extraUrls = event.listingUrls.filter((url) => url !== event.canonicalUrl);
  const place = placeLines(event);
  const start = new Date(event.startAt);

  return (
    <div className="nw-scrim" role="presentation" onClick={onClose}>
      <div className="nw-sheet" role="dialog" aria-modal="true" aria-labelledby="nw-event-title" onClick={(e) => e.stopPropagation()}>
        <div className="nw-sheet__head">
          <h2 id="nw-event-title" className="nw-sheet__title">{event.title}</h2>
          <button type="button" className="hx-btn hx-btn--icon hx-btn--ghost" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="nw-sheet__body nw-detail">
          <a className="hx-btn hx-btn--primary nw-detail__cta" href={event.canonicalUrl} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" />
            Open event
          </a>
          {extraUrls.length > 0 && (
            <div className="nw-detail__links">
              {extraUrls.map((url) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">{url}</a>
              ))}
            </div>
          )}

          <div className="nw-detail__pills">
            <span className="nw-pill">{ACCESS_LABEL[event.access]}</span>
            {event.accessEvidence && <span className="nw-pill">{titleCaseAccess(event.accessEvidence)}</span>}
            <span className="nw-pill"><BucketDots bucket={event.bucket} />{BUCKET_LABEL[event.bucket]}</span>
          </div>

          <dl className="nw-facts">
            <div className="nw-fact">
              <Clock aria-hidden="true" />
              <div>
                <dt>When</dt>
                <dd>
                  {format(start, 'EEEE, MMM d, yyyy')}
                  <span className="nw-fact__sub">{format(start, 'p')}</span>
                </dd>
              </div>
            </div>
            <div className="nw-fact">
              <MapPin aria-hidden="true" />
              <div>
                <dt>Where</dt>
                <dd>
                  {place.primary}
                  {place.secondary ? <span className="nw-fact__sub">{place.secondary}</span> : null}
                </dd>
              </div>
            </div>
            {event.industries.length > 0 && (
              <div className="nw-fact">
                <Briefcase aria-hidden="true" />
                <div>
                  <dt>Industry</dt>
                  <dd>{event.industries.map(industryLabel).join(', ')}</dd>
                </div>
              </div>
            )}
            {event.hostName && (
              <div className="nw-fact">
                <Building2 aria-hidden="true" />
                <div>
                  <dt>Host</dt>
                  <dd>{event.hostName}</dd>
                </div>
              </div>
            )}
          </dl>

          {event.description && (
            <div className="nw-notes" tabIndex={0}>
              {event.description}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
