/**
 * The live Messages call for Wild Card runners. Only runners build it, and only after the spend
 * cap check; tests and stub runs never import it.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import Anthropic from '@anthropic-ai/sdk';

import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

/**
 * A value straight from .env.local. @next/env skips any variable the shell already has, and a
 * Claude Code shell has its own ANTHROPIC_* variables, so the project key must be read from the file.
 */
export function fromEnvFile(name: string): string | undefined {
  const file = path.resolve('.env.local');
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)\\s*$`));
    if (m) return m[1].replace(/^(['"])(.*)\1$/, '$2').trim() || undefined;
  }
  return undefined;
}

/** Streams each call (long thinking turns) and returns the final message. */
export function liveCreate(): MessagesCreate {
  const apiKey = fromEnvFile('ANTHROPIC_API_KEY');
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is missing from .env.local');
  const client = new Anthropic({ apiKey, authToken: null, baseURL: fromEnvFile('ANTHROPIC_BASE_URL') ?? 'https://api.anthropic.com' });
  return (params) => client.messages.stream(params).finalMessage();
}
