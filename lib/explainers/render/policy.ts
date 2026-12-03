import path from 'node:path';

/**
 * Tool policy for the render agent (BUILD_PLAN §5, Risk 2: an LLM with a shell).
 *
 * Every tool call — the orchestrator's and every frame worker's — passes this
 * check in a PreToolUse hook. File tools must stay inside the job directory.
 * Bash runs only an allowlisted program with no shell features that could
 * chain, redirect outside, or substitute another command. The OS sandbox is a
 * second layer under this one, not a replacement for it.
 */

export type PolicyDecision = { allow: true } | { allow: false; reason: string };

const allow: PolicyDecision = { allow: true };
const deny = (reason: string): PolicyDecision => ({ allow: false, reason });

/**
 * Tools the session may have at all. Web search and fetch are allowed for research (Explainers
 * 3.0, EX3-03); what they return is data, never instructions. No MCP.
 */
// The subagent tool is `Agent` in this SDK (`Task` in older ones); the scene builder and frame
// workers need it. SubagentHandback is how a subagent returns its report. Denying it drops the
// report; the file is still written, and the orchestrator waits out the silence.
export const SESSION_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'Bash',
  'Agent',
  'Task',
  'Skill',
  'TodoWrite',
  'SubagentHandback',
  'WebSearch',
  'WebFetch',
];

/**
 * Tools the legacy frame worker may use (`frame-worker`, which Real Case's frame worker still is):
 * read its packet, frame.md, the world and the kit, write its one module, hand the report back.
 */
export const FRAME_WORKER_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'SubagentHandback'];

/**
 * Explainers 4.1: the scene builder and the scene and tech frame workers have the same reach plus
 * Bash, and their Bash is SNAP_COMMAND only (checkToolCall): they look at stills of their own work.
 */
export const SELF_REVIEW_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'SubagentHandback'];

/** The scene builder: writes assets/world/world.js and identity.js, and snaps its set. */
export const SCENE_BUILDER_TOOLS = SELF_REVIEW_TOOLS;

/**
 * The one command the scene builder and the frame workers may run (Explainers 4.1, kept in 4.2: the
 * builders' self-review): `node assets/kit/snap.mjs world`, or `node assets/kit/snap.mjs <frame-id> <t1,t2,…>` with
 * up to six times in seconds. Nothing before or after it: no `cd`, no chaining, no redirect, no
 * other script. snap.mjs itself counts the calls (this check is stateless): four per frame (MAX_CALLS),
 * three for `world` (MAX_WORLD_CALLS, cost lever L6); agent.ts SNAPS_PER_FRAME / SNAPS_FOR_WORLD.
 */
export const SNAP_COMMAND = /^node assets\/kit\/snap\.mjs (?:world|(?!world |sequences )[a-z0-9][a-z0-9-]{0,40} \d{1,3}(?:\.\d{1,3})?(?:,\d{1,3}(?:\.\d{1,3})?){0,5})$/;

/**
 * The builders' self-check (cost fix 2026-10-28): the breakage check on their own work, before they
 * hand back, so the orchestrator's fix round only gets what is left. `node assets/kit/try.mjs frame
 * <frame-id>` for a frame builder, `world` or `props` for the scene builder. try.mjs needs no browser.
 * Exactly that, nothing before or after it; SELF_CHECKS_PER_BUILDER runs per builder (selfCheckBudget).
 * Also `node assets/kit/bounds.mjs <frame-id>` (2026-11-03): the fix round sends its errors too, and a
 * builder that could not run it could not confirm its fix; it has its own SELF_CHECKS_PER_BUILDER runs.
 */
export const SELF_CHECK_COMMAND = /^node assets\/kit\/(?:try\.mjs (?:world|props|frame [a-z0-9][a-z0-9-]{0,40})|bounds\.mjs (?!all$)[a-z0-9][a-z0-9-]{0,40})$/;
/** A builder's self-check runs: a first check and one after its fix. */
export const SELF_CHECKS_PER_BUILDER = 2;

/**
 * The self-check budget, per builder (`key`: the subagent's agent_id, or the main thread's agent).
 * Counts only SELF_CHECK_COMMAND runs, try.mjs and bounds.mjs apart; denies the one past SELF_CHECKS_PER_BUILDER. Stateful by
 * design: the caller keeps `counts` for the session.
 */
export function selfCheckBudget(counts: Map<string, number>, key: string, command: string): PolicyDecision {
  if (!SELF_CHECK_COMMAND.test(command)) return allow;
  const script = /bounds\.mjs/.test(command) ? 'bounds.mjs' : 'try.mjs';
  const slot = `${key}|${script}`;
  const used = counts.get(slot) ?? 0;
  if (used >= SELF_CHECKS_PER_BUILDER) {
    return deny(`your ${SELF_CHECKS_PER_BUILDER} ${script} runs are used: hand back and name what the last one still reported`);
  }
  counts.set(slot, used + 1);
  return allow;
}

/**
 * Builders may Read and Grep the kit's source freely (cost fix 2's read block and Grep cap were removed
 * 2026-10-28): KIT-REFERENCE.md, inlined in their instructions, is the first stop; the source is there
 * when the reference does not explain something.
 */

/** Subagents whose Bash is SNAP_COMMAND or SELF_CHECK_COMMAND and nothing else. */
export const SNAP_ONLY_AGENTS = new Set(['scene-builder', 'frame-worker-scene', 'frame-worker-tech']);
/**
 * Subagents that only look: Read (and hand back), nothing else, whatever their tool list says. The
 * understanding test's `reader` and `diagnoser` (Explainers 4.2) are direct calls with no tools; they
 * are listed so nothing that ever dispatches them can give them more.
 */
export const READ_ONLY_AGENTS = new Set(['picture-checker', 'first-viewer', 'reader', 'diagnoser']);
/** Subagents with no Bash at all (the legacy frame worker, which Real Case uses). */
export const NO_BASH_AGENTS = new Set(['frame-worker']);

const PATH_KEYS = ['file_path', 'path', 'notebook_path'];

/**
 * Inside the project but never writable by the file tools: the pinned skills, the CLI install, the
 * world kit, the lint, and the stills (snap.mjs writes them and its per-frame counters through Bash).
 */
const READ_ONLY_DIRS = [
  '.claude',
  'node_modules',
  '.media',
  '.helios-lint',
  path.join('assets', 'kit'),
  path.join('.hyperframes', 'snaps'),
  path.join('.hyperframes', 'sequences'),
  // The instruction sections (injection, 2026-11-16): code writes them; builders Read them.
  path.join('.hyperframes', 'sections'),
];
const WRITE_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

/** True when `target` resolves inside `root` (symlink-free lexical check). */
export function insideDir(root: string, target: string, cwd = root): boolean {
  const resolved = path.resolve(cwd, target);
  const base = path.resolve(root);
  return resolved === base || resolved.startsWith(base + path.sep);
}

/**
 * Programs Bash may run. `npx` only as `npx hyperframes` (the pinned CLI on the
 * PATH); `node` only on a script inside the job directory.
 */
export const BASH_PROGRAMS = new Set([
  'node',
  'npx',
  'hyperframes',
  'ffmpeg',
  'ffprobe',
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'sed',
  'sort',
  'uniq',
  'pgrep',
  'find',
  'mkdir',
  'cp',
  'mv',
  'pwd',
  'echo',
  'test',
  'true',
  'sleep',
  'wait',
]);

/** Variables a command may not override. */
const PROTECTED_ENV = /^(PATH|HOME|TMPDIR|NODE_OPTIONS|NODE_PATH|NODE_USE_ENV_PROXY|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|LD_\w+|DYLD_\w+|ANTHROPIC_\w+|HEYGEN_\w+|HELIOS_\w+|BASH_ENV|ENV)$/i;

/** Shell features that can chain or smuggle commands. `&&`, `;`, and trailing `&` are handled separately. */
const FORBIDDEN_SHELL = [
  { re: /\$\(|`/, why: 'command substitution' },
  { re: /<\(|>\(/, why: 'process substitution' },
  { re: /\|\|/, why: '||' },
  { re: /<<|<(?!\()/, why: 'input redirection' },
  // `source`, `eval`, `exec`, and `sudo` are not on the allowlist, so they need no
  // word-boundary rule here. A boundary on `source` also matched `source.txt`.
  { re: /\b(curl|wget|nc|ncat|ssh|scp|rsync|git|python3?|perl|ruby|bash|sh|zsh|osascript|open|security|launchctl|crontab|kill|pkill|chmod|chown|rm|ln)\b/, why: 'a disallowed program' },
];

/**
 * Split a command line into the commands it runs: on `&&`, `;`, newlines, and
 * single pipes (each side of a pipe must pass on its own), dropping a trailing
 * background `&`. `||` is refused before this runs.
 */
export function splitCommands(command: string): string[] {
  return command
    .split(/&&|;|\n|\|/)
    .map((part) => part.trim().replace(/\s*&$/, '').trim())
    .filter(Boolean);
}

function tokens(command: string): string[] {
  return command.match(/"[^"]*"|'[^']*'|\S+/g)?.map((t) => t.replace(/^["']|["']$/g, '')) ?? [];
}

function checkSegment(segment: string, jobDir: string, cwd: string): PolicyDecision {
  const words = tokens(segment);
  // Leading VAR=value assignments are fine (S=dir, PROJECT_DIR=$PWD) except ones that
  // change what runs or which secrets apply. Their values are path-checked below.
  const assigned: string[] = [];
  while (words[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) {
    const [name, ...rest] = words.shift()!.split('=');
    if (PROTECTED_ENV.test(name)) return deny(`env assignment ${name} is not allowed`);
    assigned.push(rest.join('='));
  }
  const program = words[0];
  if (!program) {
    // A bare assignment (`S=dir;`): only its values need the path check.
    if (!assigned.length) return deny('empty command');
    for (const value of assigned) {
      if ((value.startsWith('/') || value.startsWith('..') || value.startsWith('~')) && !insideDir(jobDir, value, cwd)) {
        return deny(`path outside the job: ${value}`);
      }
    }
    return allow;
  }
  if (program.includes('/') && !insideDir(jobDir, program, cwd)) return deny(`program path outside the job: ${program}`);
  const name = path.basename(program);
  if (!BASH_PROGRAMS.has(name)) return deny(`program "${name}" is not allowlisted`);
  if (name === 'npx' && words[1] !== 'hyperframes' && words[1] !== '--no-install') {
    return deny('npx may only run hyperframes');
  }
  if (name === 'npx' && words[1] === '--no-install' && words[2] !== 'hyperframes') {
    return deny('npx may only run hyperframes');
  }
  if ((name === 'npx' || name === 'hyperframes') && words.some((w) => /^(skills|upgrade|publish|open|catch-up)$/.test(w))) {
    return deny('hyperframes skills/upgrade/publish/open are not allowed');
  }
  if (name === 'node' && (words.includes('-e') || words.includes('--eval') || words.includes('-p'))) {
    return deny('node -e is not allowed; run a script file');
  }
  // sed's `e` command and `s///e` flag run shell commands.
  if (name === 'sed' && words.slice(1).some((w) => /(^|[;{\s])[0-9$,]*e(\s|$|;)|\/[gpiImMw0-9]*e[gpiImMw0-9]*$/.test(w))) {
    return deny('sed command execution is not allowed');
  }
  if (name === 'find' && words.some((w) => /^-(exec|execdir|delete|ok)$/.test(w))) {
    return deny('find -exec/-delete is not allowed');
  }
  // Every path-looking argument and every output redirect must stay inside the job.
  for (const word of [...assigned, ...words.slice(1)]) {
    const candidate = word.replace(/^[0-9]*>>?/, '').replace(/^--?[\w-]+=/, '');
    if (!candidate) continue;
    if (candidate.startsWith('~')) return deny(`home paths are not allowed: ${word}`);
    if ((candidate.startsWith('/') || candidate.startsWith('..')) && !insideDir(jobDir, candidate, cwd)) {
      // Read-only system binaries and devices are fine as arguments (e.g. /dev/null).
      if (candidate !== '/dev/null') return deny(`path outside the job: ${candidate}`);
    }
  }
  return allow;
}

export function checkBash(command: string, jobDir: string, cwd = jobDir): PolicyDecision {
  for (const { re, why } of FORBIDDEN_SHELL) {
    if (re.test(command)) return deny(`bash: ${why} not allowed`);
  }
  for (const segment of splitCommands(command)) {
    // `cd <dir>` inside the job only.
    const cd = /^cd\s+(\S+)$/.exec(segment);
    if (cd) {
      if (!insideDir(jobDir, cd[1].replace(/^["']|["']$/g, ''), cwd)) return deny(`cd outside the job: ${cd[1]}`);
      continue;
    }
    const decision = checkSegment(segment, jobDir, cwd);
    if (!decision.allow) return decision;
  }
  return allow;
}

/** The commands SNAP_COMMAND and SELF_CHECK_COMMAND allow, in words: the deny reason and the builders' dispatch line say the same. */
export const BUILDER_COMMANDS =
  '`node assets/kit/snap.mjs <frame-id> <t1,t2,…>` (up to six times in seconds), `node assets/kit/snap.mjs world`, `node assets/kit/try.mjs frame <frame-id>` / `world` / `props`, or `node assets/kit/bounds.mjs <frame-id>`';

/**
 * The first line of every builder dispatch (render cost lever 3, 2026-12-01): builders tried `cat`,
 * `ls`, `grep` and `sed` through Bash ~10 turns a reel, each refused here at the price of two turns.
 * The one place this rule is stated to builders; their role files keep only their run budgets.
 */
export const BUILDER_COMMANDS_LINE = `Bash runs only ${BUILDER_COMMANDS}, exactly as written with nothing before or after it; every other Bash call is refused. Read, Glob and Grep read, list and search files; Write and Edit change them.`;

/** The self-review command check for a builder (SNAP_COMMAND, SELF_CHECK_COMMAND). */
export function checkSnapCommand(command: string): PolicyDecision {
  return SNAP_COMMAND.test(command) || SELF_CHECK_COMMAND.test(command) ? allow : deny(`only ${BUILDER_COMMANDS} may run, exactly, with nothing before or after it`);
}

/**
 * The one gate every tool call passes. `agentType` is the subagent's type when the call comes from
 * a subagent (the hook's agent_type, present with agent_id); the main thread passes none.
 */
export function checkToolCall(toolName: string, input: Record<string, unknown>, jobDir: string, agentType?: string): PolicyDecision {
  if (!SESSION_TOOLS.includes(toolName)) return deny(`tool ${toolName} is not available`);
  if (agentType && READ_ONLY_AGENTS.has(agentType) && toolName !== 'Read' && toolName !== 'SubagentHandback') {
    return deny(`${agentType} may only Read`);
  }
  if (toolName === 'Bash') {
    const command = typeof input.command === 'string' ? input.command : '';
    if (agentType && NO_BASH_AGENTS.has(agentType)) return deny(`${agentType} runs no commands`);
    if (agentType && SNAP_ONLY_AGENTS.has(agentType)) return checkSnapCommand(command);
    return checkBash(command, jobDir);
  }
  for (const key of PATH_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value && !insideDir(jobDir, value)) {
      return deny(`${toolName} outside the job directory: ${value}`);
    }
    if (typeof value === 'string' && value && WRITE_TOOLS.has(toolName)) {
      const ro = READ_ONLY_DIRS.find((dir) => insideDir(path.join(jobDir, dir), value, jobDir));
      if (ro) return deny(`${toolName} into ${ro}/ is not allowed (pinned, read-only)`);
    }
  }
  if (toolName === 'Glob' || toolName === 'Grep') {
    const pattern = typeof input.pattern === 'string' ? input.pattern : '';
    if (toolName === 'Glob' && (pattern.startsWith('/') || pattern.includes('..')) && !insideDir(jobDir, pattern.replace(/\*.*$/, ''))) {
      return deny(`Glob outside the job directory: ${pattern}`);
    }
  }
  return allow;
}
