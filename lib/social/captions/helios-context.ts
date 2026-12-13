/**
 * The "Who Helios is" facts block, now used only by the carousel Fact-checker
 * (lib/social/factcheck/prompt.ts), plus the HELIOS_NAME check. Caption voice
 * (2026-12-13): CAPTION_SHARED_RULES is gone; every caption writer uses the
 * Helios voice file and a code-written Helios line (helios-line.ts).
 * Static text: it belongs in the cached system prefix. Bump HELIOS_CONTEXT_VERSION on any wording change.
 *
 * History:
 * CAPTION_SHARED_RULES copy fix (Tommy, 2026-10-20, after the first live check):
 * the Helios line makes one concrete point for the named
 * industry (what Helios builds only when include_build_line says so); no
 * handed-over opener, vary where "Helios" sits; the stock tags are named and
 * banned; a follow invite is rare. Prompt-only: no code gate on phrasing.
 * Fix round 3 (Tommy, 2026-10-20, after the live Reels check): the Helios line
 * is described by its content (what a business in that industry should start,
 * stop, or watch, said in Helios's voice), with no label noun the model can echo
 * ("Our call at Helios..."), and never opens on a label or framing phrase; a
 * reasonable industry match never stretches to an adjacent industry; staged
 * reveal and run-up phrases ("Here's the catch") are banned for every format.
 */
export const HELIOS_CONTEXT_VERSION = 'helios-context-v1';

/** The one "names Helios" check every caption type uses: case-sensitive, since the brand is capitalised. */
export const HELIOS_NAME = /\bHelios\b/;

export const HELIOS_CONTEXT = `## Who Helios is

Helios is a team of forward-deployed AI engineers who build and ship, not advise from the sidelines. Helios integrates systems and builds proprietary tools when off-the-shelf doesn't cut it. The focus is agentic marketing and sales: automating repetitive work while improving conversion, connecting the stack, and surfacing the intelligence buried in a company's data.

Who Helios builds for, and what each cares about:
- Founder/CEO: systems that remove the bottleneck slowing growth, without hiring a team to run them.
- Marketing/growth: scaling efforts without more headcount or agency fees.
- Operator/COO: automation that replaces manual, repeatable busywork with a system.
- Technical lead: systems integration, stack modernization, custom agents.

What sets Helios apart:
- Builders, not advisors. Helios does both the strategy and the engineering, has built AI content systems at scale since October 2025, and has shipped several full-stack products to production, not prototypes.
- Full-stack visual AI. Image generation, video generation and generative HTML-first design run in production for clients, so Helios knows where they break.

Industries Helios works with (use one as a concrete example only when the story fits; never list them):
Professional services: real estate, law firms, financial services, hospitality and nightlife, accounting and tax, wealth management and RIAs, insurance agencies and brokers, architecture and design, engineering and construction consulting, healthcare practices (dental, med spa, cosmetic, dermatology, concierge medicine), home services (HVAC, roofing, remodeling, landscaping), staffing and recruiting, IT/MSPs, property management.
Consumer brands: food and beverage products, beauty and personal care, supplements and wellness, apparel and footwear, home goods and furniture, pet products, beverage (alcohol, RTD cocktails, non-alc and functional), fitness and boutique studios, automotive (dealerships, detailing, EV/aftermarket), education (tutoring, certification, ed-tech), travel and experiences.

Outcomes Helios works toward (direction only; never state a number or a client result):
- Cutting labor and software spend by replacing manual workflows and stacked subscriptions with owned systems.
- An integrated, AI-forward stack instead of duct-taped tools and manual handoffs.
- Scaling outreach and content without scaling headcount or agency retainers.
- Removing operational bottlenecks so the team works on growth.

Facts about Helios are limited to this block. Never invent a client, a project, a result, or something Helios "is already doing".`;
