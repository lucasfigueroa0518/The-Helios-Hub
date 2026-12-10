'use client';

import { useRef, useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import { requestJson } from '@/lib/client-request';
import { TagBadge } from '@/app/components/tag-badge';
import { TagInputPopover } from '@/app/components/tag-input-popover';
import type { TagWithColor } from '@/lib/campaigns';

export function CampaignTagsHeader({
  campaignId,
  initialTags = [],
  initialTagDetails = [],
}: {
  campaignId: string;
  initialTags?: string[];
  initialTagDetails?: TagWithColor[];
}) {
  const [tagDetails, setTagDetails] = useState<TagWithColor[]>(
    initialTagDetails.length
      ? initialTagDetails
      : initialTags.map((t) => ({ tag: t, color: null })),
  );
  const [editing, setEditing] = useState(false);
  const busy = useRef(false);

  async function addTag(tagName: string, colorId: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      const data = await requestJson<{ tags: TagWithColor[] }>(`/api/campaigns/${campaignId}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: tagName, color: colorId }),
      });
      if (data.tags) {
        setTagDetails(data.tags);
      }
      setEditing(false);
    } catch {
      // Ignore
    } finally {
      busy.current = false;
    }
  }

  async function removeTag(tag: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      const data = await requestJson<{ tags: TagWithColor[] }>(`/api/campaigns/${campaignId}/tags?tag=${encodeURIComponent(tag)}`, {
        method: 'DELETE',
      });
      if (data.tags) {
        setTagDetails(data.tags);
      }
    } catch {
      // Ignore
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="ox-tags">
      <Tag size={14} strokeWidth={1.75} className="ox-tags__icon" aria-hidden="true" />
      {tagDetails.map((t) => (
        <TagBadge
          key={t.tag}
          tag={t.tag}
          color={t.color}
          onRemove={() => void removeTag(t.tag)}
          size="md"
        />
      ))}

      {editing ? (
        <TagInputPopover
          onAddTag={addTag}
          onCancel={() => setEditing(false)}
          excludeTags={tagDetails.map((t) => t.tag)}
        />
      ) : (
        <button
          type="button"
          className="hx-btn hx-btn--ghost hx-btn--sm"
          onClick={() => setEditing(true)}
        >
          <Plus aria-hidden="true" strokeWidth={1.75} /> Add Tag
        </button>
      )}
    </div>
  );
}
