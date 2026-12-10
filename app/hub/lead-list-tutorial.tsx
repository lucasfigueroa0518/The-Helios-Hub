'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

const pages = [
  {
    eyebrow: 'Workflow 01 · Primary Method',
    title: 'Claude Cowork x Apollo (bd-lead-finder)',
    description:
      'Connect Claude Cowork to Apollo using the bd-lead-finder skill to find verified decision-makers (CEOs, CTOs, VPs of Engineering/AI) in target markets like Richmond, VA. Claude validates email formats against strict 3-tier rules and delivers an Excel workbook plus CSV files directly to HELIOS/OUTREACH.',
    prompt:
      'Use bd-lead-finder to build a list of 25 validated decision-maker POCs across top IT & MSP companies in Richmond, VA.',
    downloadSkill: true,
    steps: [
      'Download bd-lead-finder.skill using the button below and install it into your Claude Desktop / Cowork skills folder.',
      'Ensure your Apollo integration is connected in Claude Cowork so Claude can execute Apollo searches.',
      'Ask Claude to build a lead list — specify target companies or vertical, location (e.g. Richmond, VA), and total lead count.',
      'Claude searches Apollo for decision-makers (CEO, CTO, VP Eng, Ops, Innovation), applying strict 3-tier email validation rules.',
      'Claude generates an Excel workbook (.xlsx) and per-company CSV files, saving them directly into your HELIOS/OUTREACH/ folder.',
      'Upload the resulting CSV or Excel sheet to Outreach Hub for enrichment, drafting, and dispatch.',
    ],
    capabilities:
      'Apollo-first verified emails, target decision-maker persona filtering (CEO, CTO, VP, Ops, Innovation), strict 3-tier email validation (verified, verbatim web match, or 95%+ format inferral), automatic delivery to HELIOS/OUTREACH/ as Excel + CSV.',
  },
  {
    eyebrow: 'Workflow 02 · Secondary Method',
    title: 'Using Cowork for Open-Web Research',
    description:
      'Use Claude Cowork when you need to assemble lead lists from public web sources across portfolio companies, conference bios, or press releases. Define your criteria; Cowork researches public sources and structures a clean export.',
    prompt:
      'Map operating partners and tech leads at lower-middle-market healthcare PE firms in the Southeast.',
    downloadSkill: false,
    steps: [
      'Open Claude Cowork and state the exact market, industry, geography, and target roles you want to map.',
      'Provide criteria: industry, geography, company types, target roles, and exclusion rules.',
      'Ask Cowork to research public sources and compile matching contacts with source links.',
      'Review the sources and export the list as a CSV or Excel file.',
      'Upload the file to Outreach Hub for enrichment and drafting.',
    ],
    capabilities:
      'Public web research across leadership teams, portfolio companies, conference bios, and press releases. Outputs CSV, Excel, Word, PDF, or Markdown files.',
  },
] as const;

export function LeadListTutorial() {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key === 'ArrowLeft') setPage((current) => (current + pages.length - 1) % pages.length);
      if (event.key === 'ArrowRight') setPage((current) => (current + 1) % pages.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = pages[page];
  const previousPage = () => setPage((currentPage) => (currentPage + pages.length - 1) % pages.length);
  const nextPage = () => setPage((currentPage) => (currentPage + 1) % pages.length);

  return (
    <>
      <div
        className="hx-panel ox-play"
        role="button"
        tabIndex={0}
        onClick={() => {
          setPage(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setPage(0);
            setOpen(true);
          }
        }}
      >
        <span className="ox-play__label">Lead-List Playbook</span>
        <strong className="ox-play__title">Building Lead Lists with Claude & Apollo</strong>
        <span className="ox-play__text">
          Sourcing verified decision-makers using Claude Cowork x Apollo (
          <code className="ox-pill">bd-lead-finder.skill</code>
          ).
        </span>
        <div className="ox-play__acts">
          <a
            href="/skills/bd-lead-finder.skill"
            download="bd-lead-finder.skill"
            className="hx-btn hx-btn--primary"
            onClick={(event) => event.stopPropagation()}
          >
            <Download aria-hidden="true" />
            Download bd-lead-finder.skill
          </a>
          <button className="hx-btn ox-play__trigger" type="button" tabIndex={-1}>
            30 Second Playbook
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>

      {open && (
        <div className="ox-overlay" role="presentation" onMouseDown={() => setOpen(false)}>
          <div className="ox-tut" onMouseDown={(event) => event.stopPropagation()}>
            <button
              className="hx-btn hx-btn--icon ox-tut__nav ox-tut__nav--prev"
              type="button"
              onClick={previousPage}
              aria-label="Previous workflow"
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <div
              ref={dialogRef}
              className="ox-sheet ox-tut__dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="lead-list-tutorial-title"
              tabIndex={-1}
            >
              <header className="ox-sheet__head">
                <div className="ox-tut__headline">
                  <span className="ox-sheet__title">Claude lead-list playbook</span>
                  <span className="ox-pill">
                    {page + 1} of {pages.length}
                  </span>
                </div>
                <button
                  className="hx-btn hx-btn--ghost hx-btn--icon"
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close tutorial"
                >
                  <X aria-hidden="true" />
                </button>
              </header>

              <article className="ox-tut__page" key={page}>
                <div className="ox-tut__stage">
                  {page === 0 && <CoworkApolloVisual />}
                  {page === 1 && <WebResearchVisual />}
                </div>
                <div className="ox-tut__copy">
                  <span className="ox-quiet">{current.eyebrow}</span>
                  <h2 id="lead-list-tutorial-title" className="ox-tut__title">{current.title}</h2>
                  <p className="ox-tut__desc">{current.description}</p>

                  {current.downloadSkill && (
                    <div className="ox-tut__download">
                      <div className="ox-tut__download-info">
                        <span className="ox-pill">bd-lead-finder.skill</span>
                        <strong>Download Skill for Claude Cowork</strong>
                        <p className="ox-quiet">Save to your Claude skills folder & enable Apollo in Cowork.</p>
                      </div>
                      <a
                        href="/skills/bd-lead-finder.skill"
                        download="bd-lead-finder.skill"
                        className="hx-btn hx-btn--primary hx-btn--sm"
                      >
                        <Download aria-hidden="true" />
                        Download Skill
                      </a>
                    </div>
                  )}

                  <div className="ox-tut__prompt">
                    <span className="ox-quiet">Example</span>
                    <q>{current.prompt}</q>
                  </div>
                  <div className="ox-tut__section">
                    <span className="hx-field__label">How it works</span>
                    <ol className="ox-tut__steps">
                      {current.steps.map((step, index) => (
                        <li key={step}>
                          <span className="ox-quiet">Step {index + 1}</span>
                          <p>{step}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="ox-tut__section">
                    <span className="hx-field__label">Capabilities</span>
                    <p className="ox-tut__desc">{current.capabilities}</p>
                  </div>
                </div>
              </article>

              <footer className="ox-tut__foot">
                <span className="ox-quiet ox-tut__help">
                  <ArrowUpRight aria-hidden="true" />
                  Confused? Screenshot and ask Claude for help!
                </span>
                <div className="ox-tut__dots" aria-label="Tutorial pages">
                  {pages.map((item, index) => (
                    <button
                      key={item.eyebrow}
                      className="ox-tut__dot"
                      type="button"
                      onClick={() => setPage(index)}
                      aria-label={`Go to workflow ${index + 1}`}
                      aria-current={index === page ? 'step' : undefined}
                    />
                  ))}
                </div>
              </footer>
            </div>
            <button
              className="hx-btn hx-btn--icon ox-tut__nav ox-tut__nav--next"
              type="button"
              onClick={nextPage}
              aria-label="Next workflow"
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function CoworkApolloVisual() {
  const stages = [
    { title: 'Apollo Search', sub: 'Richmond IT & MSPs', icon: <Database aria-hidden="true" /> },
    { title: 'Decision Makers', sub: 'CEO, CTO, VP Eng', icon: <ShieldCheck aria-hidden="true" /> },
    { title: '3-Tier Email Rules', sub: 'Verified & Inferred', icon: <CheckCircle2 aria-hidden="true" /> },
    { title: 'HELIOS Delivery', sub: 'Saved to OUTREACH/', icon: <FileSpreadsheet aria-hidden="true" /> },
  ];

  return (
    <div className="ox-vis" aria-hidden="true">
      <div className="ox-vis__chat">
        <div className="ox-vis__chat-head">
          <strong>Claude Cowork</strong>
          <span className="ox-pill">bd-lead-finder.skill</span>
          <span className="ox-pill">Apollo Connected</span>
        </div>
        <div className="ox-vis__msg ox-vis__msg--user">
          Use bd-lead-finder to build a list of 25 POCs across top IT & MSP firms in Richmond, VA.
        </div>
        <div className="ox-vis__msg">
          <Sparkles aria-hidden="true" />
          Sourcing via Apollo... 25 verified decision-maker POCs compiled with 100% valid emails.
        </div>
      </div>

      <div className="ox-vis__stages">
        {stages.map((stage) => (
          <div key={stage.title} className="ox-vis__stage">
            {stage.icon}
            <strong>{stage.title}</strong>
            <span className="ox-quiet">{stage.sub}</span>
          </div>
        ))}
      </div>

      <div className="ox-vis__out">
        <div className="ox-vis__out-head">
          <span className="ox-quiet">Deliverable</span>
          <span className="ox-quiet ox-vis__ok"><Check aria-hidden="true" />HELIOS/OUTREACH/</span>
        </div>
        <strong>Richmond_IT_MSP_Leads.xlsx</strong>
        <span className="ox-quiet">25 Verified POCs · Excel Workbook + CSVs</span>
      </div>
    </div>
  );
}

function WebResearchVisual() {
  const sources = ['Portfolio pages', 'Conference bios', 'Trade associations'];
  return (
    <div className="ox-vis" aria-hidden="true">
      <div className="ox-vis__chat">
        <div className="ox-vis__chat-head">
          <strong>Claude Cowork</strong>
          <span className="ox-quiet">New lead-list research</span>
        </div>
        <div className="ox-vis__msg ox-vis__msg--user">
          Find operating partners at healthcare PE firms in the Southeast.
        </div>
        <div className="ox-vis__msg">
          <Sparkles aria-hidden="true" />
          I’ll research public sources and organize the results.
        </div>
      </div>
      <div className="ox-vis__out">
        <span className="ox-quiet">Claude checks public sources</span>
        <div className="ox-vis__stages">
          {sources.map((source, index) => (
            <div className="ox-vis__stage" key={source}>
              <span className="ox-quiet">{String(index + 1).padStart(2, '0')}</span>
              <strong>{source}</strong>
            </div>
          ))}
        </div>
      </div>
      <div className="ox-vis__out">
        <span className="ox-quiet">Lead list</span>
        <strong>Healthcare PE operating partners</strong>
        <span className="ox-quiet">Names · titles · firms · sources</span>
      </div>
      <div className="ox-vis__out">
        <span className="ox-quiet">Export in the format you need</span>
        <div className="ox-vis__types">
          {['CSV', 'XLSX', 'DOCX', 'PDF', 'MD'].map((type) => (
            <span className="ox-pill" key={type}>{type}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
