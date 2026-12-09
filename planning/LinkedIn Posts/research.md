# Research (stage 3): 2026-11-08

Seven web searches and two README reads, run on Claude Code credits with no API spend.
Every principle has the form "do X because Y". Lucas decides which to keep or cut. Each one names the role it would live in.

## Craft principles (proposed)
| # | Principle | Home | Source |
|---|---|---|---|
| I-1 | **Ask for the scene, not the summary.** When an answer is a judgment ("it was crazy"), ask for the moment: where, when, who said what. The handbook's Storytelling and Networking archetypes run on a specific moment and real dialogue. | Interviewer | [rivereditor: memoir from interviews](https://rivereditor.com/blogs/how-to-ghostwrite-memoir-from-interviews), [Blood-Red Pencil: eliciting details](https://bloodredpencil.blogspot.com/2013/06/eliciting-details.html) |
| I-2 | **Pin it down.** Turn a vague amount into a number, "someone" into a name, and "we decided" into the options and the reason. Numbers and names are what the top posts run on, and they are what the no-invention rule needs. | Interviewer | [cursa: interviewing for accurate quotes and details](https://cursa.app/en/page/journalism-basics-interviewing-for-accurate-useful-quotes-and-details) |
| I-3 | **Follow up from their own words, one question at a time, up to about three layers deep before moving on.** The telling detail usually surfaces in the second or third follow-up. | Interviewer | [Mallary Tenore: capturing details](https://mallary.substack.com/p/how-to-get-better-at-capturing-details), [WriterAccess](https://www.writeraccess.com/blog/nailing-the-ghostwriting-interview/) |
| I-4 | **Never lead.** Don't suggest an answer, a detail or a quote for Lucas to confirm. A suggested detail that gets confirmed is an invented detail, so leading breaks the no-invention rule (L-5). | Interviewer | [WriterAccess](https://www.writeraccess.com/blog/nailing-the-ghostwriting-interview/) |
| I-5 | **Read memory before asking, and never re-ask what's stored.** A shared story bank stops every session from starting cold. | Interviewer | [sergebulaev/linkedin-skills (MIT)](https://github.com/sergebulaev/linkedin-skills) |
| G-1 | **Rotate archetypes by gap.** Weight angle suggestions toward the archetypes the author's recent log is short on. The handbook says the most successful creators rotate between the four. | Idea Generator | handbook FAQ 6, [nirvanaguha/thoth (MIT)](https://github.com/nirvanaguha/thoth) |
| W-1 | **Cap AI tells by density, not bans,** and measure the caps from the corpus itself (how often Jake, Ryan and Mateo actually use em dashes, →, emoji and triads). A blanket ban sounds unnatural, while caps keep the real voice's rhythm. | Voice guide (Writer reads it) | [sergebulaev Humanizer](https://github.com/sergebulaev/linkedin-skills) |
| W-2 | **Run a mandatory self-check before output** against the voice guide's "anti-voice" list and the archetype's required sections. A fixed final check catches drift that a long prompt lets through. | Writer | [thoth](https://github.com/nirvanaguha/thoth) |

## Infrastructure findings
**Local prototype (now).** Nothing needs installing. The repos confirm the shape we already chose:
- plain files for persona and memory, stored outside the skill folder;
- a history log;
- one gated stage at a time.

Thoth uses `personas/<name>/` plus `history.yaml`, which matches our per-author memory and log.

**Hub version (later; noted here, not decided).**
- **Chat UI.** Use [assistant-ui](https://designrevision.com/alternatives/assistant-ui.md) components inside the existing hub, not [Vercel's Chatbot template](https://awesome.ecosyste.ms/projects/github.com%2Fvercel%2Fchatbot). The template is a whole app with its own auth and database, and we already have hub auth and Supabase.
- **Memory.** Anthropic's [memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool) (`memory_20250818`) lets the model write its own `/memories` files. Our rule is "propose, then write on approval" (stage 5), so a small custom "propose memory update" tool backed by Supabase fits better. Revisit this at port time.

**LinkedIn API (confirmed).**
- `r_member_social`, which reads your own posts, is closed. LinkedIn says it is "not accepting access requests at this time".
- Community Management is only for registered organizations with commercial use cases.
- Posting through Share on LinkedIn (`w_member_social`) is self-serve, but it can't read history.

The decision stands: keep a manual post log. Sources: [Microsoft Learn: Community Management review](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review), [Activepieces 2026](https://www.activepieces.com/blog/linkedin-api-access-limits-and-errors-in-2026.md), [bundle.social](https://bundle.social/blog/linkedin-api-permissions).

## Looked at, not borrowed
- [cnfcnf/linkedin-poster](https://github.com/cnfcnf/linkedin-poster): has 5 archetypes. We use the handbook's 4.
- [vanalex/linkedin-agent](https://github.com/vanalex/linkedin-agent): CrewAI style emulation, not Claude-native.
- [warpirate/linkedin-maxxing](https://awesome.ecosyste.ms/projects/github.com%2Fwarpirate%2Flinkedin-maxxing): new, unproven.
- Thoth's voice-by-questionnaire: L-1 makes the corpus the voice source.
