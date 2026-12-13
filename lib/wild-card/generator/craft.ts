/**
 * The craft library (generator.md G1): the weaknesses posts made by models fall into, each with
 * its counter and its check. One shared durable layer, read whole for every post; the architect
 * picks the notes this post risks and writes their counters into its charter. Provenance, the
 * concrete symptoms and the precedence reasoning live in planning/Wild Card/craft-library.md;
 * this file is the model-facing source of truth. A lesson from a rejected post lands here (or in a
 * look or tool note), never in one post's charter.
 */

export interface CraftNote {
  key: string;
  name: string;
  /** How it goes wrong, in general terms (no concrete instances: they pull outputs toward them). */
  goesWrong: string;
  counter: string;
  check: string;
}

export const CRAFT_NOTES: readonly CraftNote[] = [
  {
    key: 'W1',
    name: 'Reports the event, not why it matters',
    goesWrong: "The words relay what someone announced, in the source's tone, and leave why it matters to the viewer for later or for the caption.",
    counter: 'Say the thing itself and what it changes for the viewer. Credit a claim only when it is disputed, exclusive or a company speaking for itself, inside the line.',
    check: 'Someone who reads only this line knows what happened and why they should care.',
  },
  {
    key: 'W2',
    name: "Plain words carrying ideas the viewer never met",
    goesWrong: 'Simple-looking words rest on terms, benchmarks or earlier posts the viewer never saw, or simplify into something untrue.',
    counter: "Say what a thing does before what it's called. Every idea the post turns on is one the viewer already has or the post shows. Simple may leave detail out, never say something untrue. Each post stands alone.",
    check: 'A non-technical viewer with no context can restate the point correctly.',
  },
  {
    key: 'W3',
    name: 'Machine tells, filler and repetition',
    goesWrong: "The words fall into a model's default rhythms for sounding engaging, and repeat themselves as emphasis.",
    counter: 'Every word earns its place, and each line adds what the last left out. Say it once, plainly, as a person would.',
    check: 'Cutting any word would lose meaning, and nothing reads as generated.',
  },
  {
    key: 'W4',
    name: 'Formula and tease instead of the thing',
    goesWrong: 'Lines copy one shape, hide the subject behind a teaser, or open a curiosity gap the viewer cannot name.',
    counter: 'State the main thing outright and let its most striking true detail colour it. One device at most. A gap creates curiosity only when the viewer knows exactly what they are missing.',
    check: 'No line could sit on another post unchanged, and no two lines share a shape unless a working factor gives them one.',
  },
  {
    key: 'V1',
    name: 'Too many things to look at at once',
    goesWrong: 'Each element seems justified alone, so a frame fills with equal weights, several mediums and no clear first look.',
    counter: 'One focal point per frame; everything else quieter through light, value and size; one medium per frame unless the frame is a planned composite. An element with no job goes.',
    check: 'Blur the frame: first, second and third are obvious, and the first is the point.',
  },
  {
    key: 'V2',
    name: 'Cards and labels standing in for the thing',
    goesWrong: 'A labelled box or text tile stands in for something the post could have shown, and labels repeat what the eye already gets.',
    counter: 'Show the real thing doing the thing. Text names, never explains. Label only what the eye cannot get otherwise. A text tile is the last resort.',
    check: 'With every card and label removed, the picture still shows what happens.',
  },
  {
    key: 'V3',
    name: 'Effects with no job',
    goesWrong: 'Effects, styling layers and movement are added to look designed.',
    counter: 'Every mark, effect and movement has a job you can name. Depth comes from light; motion is calm and has a reason.',
    check: "Each effect's job can be named; any effect without one comes off.",
  },
  {
    key: 'N1',
    name: 'Space left undecided',
    goesWrong: "Space is filled by habit or left as a template's emptiness, so frames end up crammed, hollow or evenly flat.",
    counter: "Set each frame's space on purpose for its job. The subject takes its share and reads at phone size. Focus comes from light, value and size, never from emptiness alone. Tight inside a group, generous between groups; clear space around faces, marks and text.",
    check: 'The focal point is large and has room, every empty area does a job, and groups read as groups.',
  },
  {
    key: 'C1',
    name: 'Accent everywhere, palette drift',
    goesWrong: 'Accent colour is spread as energy, new colours creep in, a thing changes colour between frames, or colour alone carries meaning.',
    counter: "Neutrals carry the frame. Our accent, when the post has one, marks the one place the eye should land; our second colour gives structure. Other colours come only from our looks, each with a fixed job. A thing keeps its colour across the post.",
    check: "Every accent mark has a named job, and no colour we add falls outside our palette; pictures keep their own.",
  },
  {
    key: 'T1',
    name: "Text that can't be read in time",
    goesWrong: 'Type is fitted to the copy instead of the copy cut to fit the eye.',
    counter: "On-screen words read in one pass at a glance. Cut or split before shrinking. Never below the look's minimum size; contrast measured against what is behind the text.",
    check: "At phone size every word meets the look's minimum size and contrast, and can be read in the time it is on screen.",
  },
  {
    key: 'T2',
    name: 'Text placed without looking',
    goesWrong: 'Words go at fixed spots instead of where the picture leaves room.',
    counter: "Words go on calm areas, clear of faces, the subject and the platform's covered areas; lines break between phrases.",
    check: 'No text sits over a face or the subject, is cut by an edge, or falls in a covered area.',
  },
  {
    key: 'D1',
    name: 'Identity marks misused, overused or missing',
    goesWrong: 'Marks are sprinkled as decoration, altered, redrawn from memory, or left off a post about their series.',
    counter: "Use each durable asset exactly as its look note defines it. Our mark appears whole, with clear space, where it signs the post, or not at all. A post about a series carries that series' assets.",
    check: "Every durable asset obeys its note's never list, and where and how often each mark appears is deliberate.",
  },
  {
    key: 'S1',
    name: "The picture doesn't show the subject",
    goesWrong: 'The first match for a keyword is fitted to a box without checking that it shows this subject, whole and clear.',
    counter: "Every found picture shows what it stands for, whole, large and clear. A logo names something; it never stands in for a scene.",
    check: 'The image could not sit on another post unchanged, and its subject reads at phone size.',
  },
  {
    key: 'S2',
    name: "Media that misleads, or isn't there",
    goesWrong: 'The plan assumes media exists, then improvises when it does not, or alters what real media shows.',
    counter: 'Every asset has a confirmed source and a fallback before anything is made. One depiction per subject; true scale; never change what real media shows; drawn things stay visibly drawn.',
    check: 'Each planned asset names its source and fallback, and no subject changes style or truth.',
  },
  {
    key: 'L1',
    name: 'Hook, picture and point drift apart',
    goesWrong: 'Each piece is made by a step that never sees the whole post, so pieces tell different stories.',
    counter: 'One question or point runs from the hook to the close, and every element answers to it. One loop open at a time; the caption continues the same story.',
    check: "State the post's point in a sentence: every element serves it, and nothing opens a second story.",
  },
  {
    key: 'L2',
    name: 'The borrowed trick used wrong',
    goesWrong: "The surface of the inspiring post is copied instead of the reason it worked, or the format is used against its own logic.",
    counter: 'Carry each working factor faithfully, as the brief names it; make it carry our point on its own, with the link visible inside the post. Take the device, never the bait.',
    check: "Someone who never saw the inspiring post gets the point, and the format's own logic still holds.",
  },
  {
    key: 'L3',
    name: 'The viewer leaves with nothing',
    goesWrong: 'The post summarises what was said instead of handing over something a viewer can do or picture.',
    counter: 'Hand over one concrete thing: the exact how, the number, the consequence or the named resource.',
    check: 'You can name what the viewer can do, use or picture afterwards.',
  },
];

/** When two sources of craft disagree. */
export const CRAFT_PRECEDENCE =
  "A look note wins inside its own look. Helios's own decisions win over general design craft. A newer decision wins over an older one.";

export function craftLibraryCard(notes: readonly CraftNote[] = CRAFT_NOTES): string {
  return [
    '# The craft library',
    '',
    'The ways posts made by models tend to go wrong, each with its counter and its check.',
    CRAFT_PRECEDENCE,
    '',
    ...notes.map((n) => [`## ${n.key}. ${n.name}`, `Goes wrong: ${n.goesWrong}`, `Counter: ${n.counter}`, `Check: ${n.check}`].join('\n')),
  ].join('\n\n');
}
