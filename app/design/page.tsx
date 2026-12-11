/**
 * /design: every part of the Helios Hub design system in every state.
 * The sign-off stop before any hub page moves over (planning/Design System/DECISIONS.md).
 */
import { Fragment } from 'react';
import { Archive, Calendar, CircleAlert, Pin, Plus, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';

import { tokens } from '@/brand/tokens';
import {
  Badge, Button, ConfirmButton, ConfirmCard, EmptyState, Field, Input, ListRow, MediaFrame, MediaSpread, Menu, MenuItem, MenuSeparator,
  NumberTile, Panel, PostCard, Skeleton, Textarea, Thumb, Toast, TypeMark, type TypeKey,
} from '@/components/ui';

import { SegmentedDemo } from './demos';
import { SAMPLE } from './samples';

const TYPE_LABEL: Record<TypeKey, string> = {
  reels: 'Text on Screen', explainers: 'Explainer Reels', carousels: 'Carousels', stories: 'Morning Download', last_few_days: 'Last Few Days',
  ai_events: 'AI Events This Week', field_notes: 'Field Notes', reel_ai_drama: 'AI Drama Reels', ai_trivia: 'Are you smarter than AI?', real_or_ai: 'Real or AI?', wild_card: 'Wild Card',
};

const FORMATS = [
  { name: 'Reel', media: SAMPLE.reel, shape: 'tall', type: 'reels', title: 'Meta open-sources a 400B parameter model', time: 'Today 7:00 PM' },
  { name: 'Explainer', media: SAMPLE.explainer, shape: 'tall', type: 'explainers', title: 'Why AI agents need tools', time: 'Published Tue' },
  { name: 'Story', media: SAMPLE.story, shape: 'tall', type: 'stories', title: 'Morning Download: Thursday', time: 'Tomorrow 7:30 AM' },
  { name: 'Carousel', media: SAMPLE.carousel, shape: 'feed', type: 'carousels', title: 'The EU’s AI Act enforcement starts this week', time: 'Fri 12:00 PM' },
  { name: 'Image', media: SAMPLE.image, shape: 'feed', type: 'field_notes', title: 'Desk at golden hour', time: 'Posted Mon' },
] as const;
const STATES = [
  { name: 'Not made yet', media: SAMPLE.idle, hint: 'Make it builds this card.' },
  { name: 'Making', media: SAMPLE.making, state: { state: 'making', label: 'Making' } },
  { name: 'Failed', media: SAMPLE.failed, state: { state: 'failed', label: 'Failed' } },
] as const;

const C = tokens.color;
const SWATCHES: Array<[string, Array<[string, string]>]> = [
  ['Surfaces and ink', [['ground', C.ground], ['surface', C.surface], ['well', C.well], ['track', C.track], ['ink', C.ink], ['muted', C.muted], ['subtle', C.subtle]]],
  ['Helios orange, rationed', [['orange', C.orange], ['orange-hover', C['orange-hover']], ['orange-ink', C['orange-ink']], ['orange-wash', C['orange-wash']]]],
  ['State', [['failed-solid', C['failed-solid']], ['failed', C.failed], ['failed-wash', C['failed-wash']], ['green (Health, cost)', C.green], ['amber', C.amber], ['toast', C.toast]]],
  ['The sun (glow only)', [['sun-gold', C['sun-gold']], ['sun-orange', C['sun-orange']], ['sun-red', C['sun-red']]]],
];

const STATE_LABEL = ['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled', 'Working'];
const STATE_ATTR = [undefined, 'hover', 'focus', 'pressed'] as const;

export default function DesignPage() {
  return (
    <div className="ds-wrap">
      <header className="ds-head hx-glow">
        <h1 className="hx-title">Helios Hub design system</h1>
        <p>Porcelain, set in Inter, with titles in Pragmatica Extended. Version 1.0, decided 9 December 2026. Every part in every state. This page is the sign-off stop before any hub page moves over.</p>
        <nav className="ds-nav" aria-label="Sections">
          <a href="#foundations">Foundations</a><a href="#content">Content</a><a href="#parts">Parts</a><a href="#states">Empty, loading, error</a>
        </nav>
      </header>

      {/* ---------------- Foundations ---------------- */}
      <section className="ds-sec" id="foundations">
        <h2 className="hx-title">Foundations</h2>
        <p>Every value comes from <code>brand/tokens.json</code>. Pages use the <code>--hx-*</code> variables and never raw values.</p>
        {SWATCHES.map(([group, items]) => (
          <div className="ds-block" key={group}>
            <h3 className="hx-section-title">{group}</h3>
            <div className="ds-grid" style={{ ['--ds-min' as string]: '120px' }}>
              {items.map(([name, value]) => (
                <div className="ds-swatch" key={name}><i style={{ background: value }} /><b>{name}</b><code>{value}</code></div>
              ))}
            </div>
          </div>
        ))}
        <div className="ds-block">
          <h3 className="hx-section-title">Content types</h3>
          <p>A 7px dot in the type&apos;s hue, never coloured text.</p>
          <div className="ds-row" style={{ gap: 18 }}>{(Object.keys(TYPE_LABEL) as TypeKey[]).map((k) => <TypeMark key={k} type={k} label={TYPE_LABEL[k]} />)}</div>
        </div>
        <div className="ds-block">
          <h3 className="hx-section-title">Type</h3>
          <p>Six sizes; four at most on one screen. Numbers are tabular.</p>
          <div className="ds-stage ds-type">
            <div><span className="ds-cap">Title · Pragmatica 24</span><span className="hx-title">Today</span></div>
            <div><span className="ds-cap">Section · Pragmatica 16</span><span className="hx-section-title">Each type, night by night</span></div>
            <div><span className="ds-cap">Number · Inter 600 28</span><span className="hx-num" style={{ font: `600 ${tokens.size.kpi}/1.1 var(--hx-font-body)`, letterSpacing: tokens.tracking.numbers }}>639.4K</span></div>
            <div><span className="ds-cap">Body · Inter 14</span><span>Why your AI forgets halfway through a long chat</span></div>
            <div><span className="ds-cap">Small · Inter 13</span><span style={{ fontSize: tokens.size.small, color: C.muted }}>Today 7:00 PM · syllabus · added 3 d ago</span></div>
            <div><span className="ds-cap">Label · Inter 500 12</span><span style={{ fontSize: tokens.size.label, fontWeight: 500, color: C.muted }}>Seed from a topic or link</span></div>
          </div>
        </div>
        <div className="ds-block">
          <h3 className="hx-section-title">Space and radius</h3>
          <div className="ds-stage ds-space">
            {(['1', '2', '3', '4', '6', '8', '12', '16'] as const).map((k) => <span key={k}><i style={{ width: tokens.space[k], height: tokens.space[k] }} />{tokens.space[k]}</span>)}
            {(['thumb', 'control', 'media', 'menu', 'panel'] as const).map((k) => <span key={k}><i style={{ width: 52, height: 52, borderRadius: tokens.radius[k] }} />{k} {tokens.radius[k]}</span>)}
          </div>
        </div>
        <div className="ds-block">
          <h3 className="hx-section-title">Depth</h3>
          <p>Light, not lines: a translucent ring and a soft shadow. Fields sink in.</p>
          <div className="ds-stage ds-stage--ground ds-depth">
            <div style={{ boxShadow: tokens.shadow.panel }}>Panel</div>
            <div style={{ boxShadow: tokens.shadow.float }}>Float (menus)</div>
            <div style={{ boxShadow: tokens.shadow.control }}>Control</div>
            <div style={{ boxShadow: tokens.shadow.well, background: C.well }}>Well (fields)</div>
            <div style={{ boxShadow: tokens.shadow.today }}>Today (sun glow)</div>
          </div>
        </div>
        <div className="ds-block">
          <h3 className="hx-section-title">Motion</h3>
          <p>150ms for hover and press, 200ms for panels, 350ms for slides, all easing out. One live signal per screen: <span className="hx-pulse" aria-hidden="true" /> Up next. Reduced motion turns everything off.</p>
        </div>
      </section>

      {/* ---------------- Content ---------------- */}
      <section className="ds-sec" id="content">
        <h2 className="hx-title">Content</h2>
        <p>The format sets the shape: 9:16 for reels and stories, 4:5 for carousels and images. Every list, card and post page uses these same parts. Hover a reel to play it muted; hover a series for its arrows.</p>

        <div className="ds-block">
          <h3 className="hx-section-title">Thumbnail in lists</h3>
          <p>Videos show their length; series show their count on a stacked edge. Before the media exists, a small state glyph.</p>
          <div className="ds-thumbs ds-list">
            {FORMATS.map((f) => (
              <div key={f.name}><Thumb media={f.media} shape={f.shape} /><span><b>{f.title}</b><span className="ds-cap">{f.name}</span></span></div>
            ))}
            {STATES.map((s) => (
              <div key={s.name}><Thumb media={s.media} shape="tall" /><span><b>Crusoe raises $3.9B for AI data centers</b><span className="ds-cap">{s.name}</span></span></div>
            ))}
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Post card</h3>
          <p>Framed: media inset, details below.</p>
          <div className="ds-grid ds-cards">
            {FORMATS.map((f) => (
              <PostCard key={f.name} media={f.media} shape={f.shape} type={f.type} typeLabel={TYPE_LABEL[f.type]} time={f.time} title={f.title}
                state={f.time.startsWith('P') ? { state: 'published', label: 'Published' } : { state: 'scheduled', label: 'Scheduled' }} />
            ))}
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Not made yet, making, failed</h3>
          <p>The post&apos;s title sits faintly where the media will go, with the state in a pill. While it&apos;s being made, a soft sheen moves across.</p>
          <div className="ds-grid ds-cards">
            {STATES.map((s) => (
              <PostCard key={s.name} media={s.media} shape="tall" type="reels" typeLabel={TYPE_LABEL.reels} time="Today 7:00 PM" title="Crusoe raises $3.9B for AI data centers"
                state={'state' in s ? s.state : undefined} hint={'hint' in s ? s.hint : undefined} />
            ))}
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Video and series markers</h3>
          <p>Videos carry a length pill and a sound toggle on hover. Series show dots, with arrows on hover; touch swipes.</p>
          <div className="ds-frames">
            <div className="ds-cell"><MediaFrame media={SAMPLE.reel} shape="tall" /><span className="ds-cap">Reel, rest (hover plays)</span></div>
            <div className="ds-cell"><MediaFrame media={SAMPLE.reel} shape="tall" data-state="hover" /><span className="ds-cap">Reel, hover</span></div>
            <div className="ds-cell"><MediaFrame media={SAMPLE.reelNoLength} shape="tall" /><span className="ds-cap">Length read from the file</span></div>
            <div className="ds-cell"><MediaFrame media={SAMPLE.story} shape="tall" /><span className="ds-cap">Story, rest</span></div>
            <div className="ds-cell"><MediaFrame media={SAMPLE.carousel} shape="feed" data-state="hover" /><span className="ds-cap">Carousel, hover</span></div>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Opened post</h3>
          <p>Every slide side by side, scrolling sideways, as the post page does today.</p>
          <div className="ds-stage"><MediaSpread media={SAMPLE.story} shape="tall" title="Morning Download: Thursday" height={360} /></div>
          <div className="ds-stage" style={{ marginTop: 12 }}><MediaSpread media={SAMPLE.carousel} shape="feed" title="The EU’s AI Act" height={300} /></div>
          <div className="ds-row" style={{ marginTop: 12, alignItems: 'start' }}>
            <div className="ds-stage"><MediaSpread media={SAMPLE.reel} shape="tall" title="Meta open-sources a 400B model" height={300} /></div>
            <div className="ds-stage"><MediaSpread media={SAMPLE.making} shape="tall" title="Crusoe raises $3.9B for AI data centers" height={300} /></div>
          </div>
        </div>
      </section>

      {/* ---------------- Parts ---------------- */}
      <section className="ds-sec" id="parts">
        <h2 className="hx-title">Parts</h2>
        <p>Each part the hub already uses, restyled. Nothing here adds a control a screen doesn&apos;t have.</p>

        <div className="ds-block">
          <h3 className="hx-section-title">Buttons</h3>
          <p>Primary is flat orange, one per screen. Secondary is a quiet tint. Ghost is text that tints on hover. A disabled button says why nearby.</p>
          <div className="ds-stage ds-matrix">
            <span />{STATE_LABEL.map((l) => <span key={l} className="ds-cap">{l}</span>)}
            {(['primary', 'secondary', 'ghost'] as const).map((v) => (
              <Fragment key={v}>
                <span key={`${v}-l`} className="ds-cap">{v[0].toUpperCase() + v.slice(1)}</span>
                {STATE_ATTR.map((s) => <span key={`${v}-${s}`}><Button variant={v} data-state={s}>{v === 'primary' ? 'Make it' : v === 'secondary' ? 'Regenerate' : 'Cancel'}</Button></span>)}
                <span key={`${v}-d`}><Button variant={v} disabled>{v === 'primary' ? 'Publish now' : v === 'secondary' ? 'Regenerate' : 'Cancel'}</Button></span>
                <span key={`${v}-w`}><Button variant={v} loading>{v === 'primary' ? 'Making' : 'Working'}</Button></span>
              </Fragment>
            ))}
          </div>
          <div className="ds-row" style={{ marginTop: 12 }}>
            <Button variant="primary" size="sm">Make it</Button>
            <Button size="sm" icon={Plus}>Seed</Button>
            <Button icon={Calendar}>Schedules</Button>
            <Button variant="ghost" size="icon" aria-label="Filters" icon={SlidersHorizontal} />
            <span className="ds-cap">Publish now is off: it&apos;s outside the posting window.</span>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">State badges</h3>
          <p>Loud only when urgent: Needs you and Failed are solid pills. Everything else is quiet grey text.</p>
          <div className="ds-stage ds-row" style={{ gap: 16 }}>
            <Badge state="needs">Needs you · 2 h left</Badge><Badge state="failed">Failed</Badge><Badge state="making">Making</Badge>
            <Badge state="scheduled">Scheduled</Badge><Badge state="published">Published</Badge><Badge state="idea">Idea</Badge>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Segmented control</h3>
          <p>A sunken track; the chosen option fills. Orange only where a pool marks where you are.</p>
          <div className="ds-stage"><SegmentedDemo /></div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">List rows</h3>
          <p>Each row is its own card. Actions show on hover or focus; on touch they always show.</p>
          <div className="ds-list">
            <div className="hx-list__head"><span><i className="hx-pulse" aria-hidden="true" />Up next</span><span>3 queued</span></div>
            <ul className="hx-list">
              <ListRow next pos={1} title="Why your AI forgets halfway through a long chat" meta="Today 7:00 PM · syllabus · added 3 d ago" state={<Badge state="making">Making</Badge>} />
              <ListRow next pos={2} titleIcon={Pin} title="Temperature, explained with a jazz pianist" meta="Fri 7:00 PM · trend · added 1 d ago" state={<Badge state="idea">Idea</Badge>}
                data-state="hover" actions={<><Button variant="ghost" size="icon" icon={RefreshCw} aria-label="Regenerate" /><Button variant="ghost" size="icon" icon={Archive} aria-label="Archive" /></>} />
              <ListRow next pos={3} title="Context windows: why bigger isn't always better" meta="Sat 9:00 AM · syllabus · added 5 d ago" state={<Badge state="idea">Idea</Badge>} />
            </ul>
            <div className="hx-list__head hx-list__head--later" style={{ marginTop: 10 }}><span>Later</span></div>
            <ul className="hx-list">
              <ListRow pos={4} title="Tokens are not words: the tokenizer, shown with Scrabble" meta="The last try stopped · 2 h ago" state={<Badge state="failed">Failed</Badge>} />
              <ListRow pos={5} title="Fine-tuning vs. prompting, as a chef and a recipe card" meta="trend · added 6 d ago" state={<Badge state="needs">Needs you · 2 h left</Badge>} />
            </ul>
            <span className="ds-cap">Row 2 shows the hover state.</span>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Number tiles</h3>
          <div className="hx-tiles">
            <NumberTile label="Posts" value="141" delta="+70%" up trend={[3, 4, 3, 5, 6, 5, 7, 8, 7, 9]} />
            <NumberTile label="Views" value="639.4K" delta="+48%" up trend={[2, 3, 5, 4, 6, 8, 7, 9, 10, 12]} />
            <NumberTile label="Likes" value="21.8K" delta="+12%" up trend={[5, 5, 6, 5, 7, 6, 7, 8, 8, 9]} />
            <NumberTile label="Shares" value="1,204" delta="−8%" up={false} trend={[9, 8, 8, 7, 8, 6, 7, 6, 5, 6]} />
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Menu and toast</h3>
          <div className="ds-row" style={{ alignItems: 'start', gap: 32 }}>
            <Menu label="Row actions">
              <MenuItem icon={Pin}>Pin to top</MenuItem>
              <MenuItem icon={RefreshCw} data-state="hover">Regenerate</MenuItem>
              <MenuSeparator />
              <MenuItem icon={Archive} danger>Archive</MenuItem>
            </Menu>
            <div className="ds-cell">
              <Toast action="Undo">Archived &quot;Fine-tuning vs. prompting&quot;</Toast>
              <span className="ds-cap">Toasts are dark in every view.</span>
            </div>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Text fields</h3>
          <p>A sunken well. It turns white with an orange ring while you type.</p>
          <div className="ds-stage ds-grid ds-fields">
            <Field id="f1" label="Seed from a topic or link"><Input id="f1" placeholder="Why do models hallucinate" /></Field>
            <Field id="f2" label="Typing"><Input id="f2" defaultValue="Why do models hallucinate" data-state="focus" /></Field>
            <Field id="f3" label="Caption" hint="Shown under the post."><Input id="f3" defaultValue="Your AI forgets because its notes run out" /></Field>
            <Field id="f4" label="Link" error="That link doesn't open."><Input id="f4" defaultValue="htps://example" aria-invalid="true" aria-describedby="f4-msg" /></Field>
            <Field id="f5" label="Off" hint="Locked while it's being made."><Input id="f5" defaultValue="Morning Download: Thursday" disabled /></Field>
            <Field id="f6" label="Notes"><Textarea id="f6" placeholder="Anything the writer should know" /></Field>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Panel</h3>
          <p>The title sits on the page; the sheet holds only the content.</p>
          <div style={{ maxWidth: 520 }}>
            <Panel label="Performance" action={<Button variant="ghost" size="sm">All metrics</Button>}>
              <div className="ds-stats">
                <div><span>Views</span><b>675</b><small>0.1× typical</small></div>
                <div><span>Avg watch</span><b>7.0s</b><small>about typical</small></div>
                <div><span>Cost to make</span><b>$1.11</b><small>606 views per $</small></div>
              </div>
            </Panel>
          </div>
        </div>

        <div className="ds-block">
          <h3 className="hx-section-title">Confirm</h3>
          <p>A small card floats from the button with the cost and today&apos;s spend as a line. Esc, Cancel or a click away closes it. On a phone it sits at the bottom of the screen.</p>
          <div className="ds-row ds-confirms">
            <div className="ds-cell"><ConfirmButton cost={0.06} spent={1.1} budget={1.8} /><span className="ds-cap">Try it</span></div>
            <div className="ds-cell">
              <Button variant="primary" icon={Sparkles}>Make it</Button>
              <div style={{ marginTop: 10 }}>
                <ConfirmCard question="Make this now?" cost={0.06} spent={1.1} budget={1.8}>
                  <Button variant="primary" size="sm">Make it</Button>
                  <Button variant="ghost" size="sm">Cancel</Button>
                </ConfirmCard>
              </div>
              <span className="ds-cap">Asking</span>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- States ---------------- */}
      <section className="ds-sec" id="states">
        <h2 className="hx-title">Empty, loading, error</h2>
        <p>Every list and panel has all three. Each says what happened in plain words.</p>
        <div className="ds-grid" style={{ ['--ds-min' as string]: '260px' }}>
          <Panel label="Empty"><EmptyState title="Nothing in this pool yet">Seed an idea to start it.</EmptyState></Panel>
          <Panel label="Loading">
            <div style={{ display: 'grid', gap: 10, padding: '8px 0' }}><Skeleton width="80%" /><Skeleton width="60%" /><Skeleton width="72%" /><Skeleton width="40%" /></div>
          </Panel>
          <Panel label="Error"><EmptyState error icon={CircleAlert} title="This pool didn't load">The database didn&apos;t answer. Try again in a minute.</EmptyState></Panel>
        </div>
      </section>
    </div>
  );
}
