import { verticalInfo } from '@/lib/social-hub/verticals';
import type { HubDataset } from '@/lib/social-hub/dataset';
import { DataNotesBadge, type DataNote } from '@/components/social-hub/DataNotesBadge';

/** Per-vertical read failures and cost notes, tagged at the source: failures are red, cost checks are informational. */
export function dataNotes(dataset: HubDataset, cost = false): DataNote[] {
  const failed = (text: string): DataNote => ({ text, severity: 'failed' });
  return [
    ...(dataset.staleNote ? [failed(dataset.staleNote)] : []),
    ...dataset.errors.map((e) => failed(`${verticalInfo(e.vertical).label} could not be read: ${e.message}`)),
    ...(cost ? dataset.costNotes.map(failed) : []),
    ...(cost ? (dataset.costChecks ?? []).map((text): DataNote => ({ text, severity: 'info' })) : []),
  ];
}

export function dataNoteLines(dataset: HubDataset, cost = false): string[] {
  return dataNotes(dataset, cost).map((n) => n.text);
}

/** A small "!" beside the page title (§S6 degrade: the rest of the hub keeps working). Nothing when there are no notes. */
export function DataNotes({ dataset, cost = false }: { dataset: HubDataset; cost?: boolean }) {
  const notes = dataNotes(dataset, cost);
  return notes.length ? <DataNotesBadge notes={notes} /> : null;
}
