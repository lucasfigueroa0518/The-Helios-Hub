'use client';

import type { ComponentProps } from 'react';

import { wildCardMake } from '@/components/content-type/TypeControls';
import { TypeHub } from '@/components/content-type/TypeHub';

/**
 * The Wild Card page (hub-wiring decision 6): the shared type page, with Make it on each idea
 * (POST /api/wild-card/make-now, decision 15), as AI Drama has it (ReelAiDramaHub). Made posts show inline in the pool
 * with their state; approve, archive and revise are the post panel's own actions.
 */
export function WildCardHub(props: Omit<ComponentProps<typeof TypeHub>, 'make' | 'generate'>) {
  return <TypeHub {...props} make={wildCardMake} generate={wildCardMake} />;
}
