'use client';

import { ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';

import type { SeedFormProps } from '@/components/content-type/SeedButton';
import { Button, Field, Input, Segmented, Textarea } from '@/components/ui';
import { SEED_BUTTON } from '@/lib/content-type/seed-verticals';

/**
 * Wild Card's seed (hub-wiring decisions 9, 11, 12): a topic (required), an optional link, an optional format (blank =
 * the agent picks), optional notes and images. The link, notes and images are how a post about our own work gets its
 * facts and pictures. It posts to /api/wild-card/seed, which stores the images and queues the seed for the Wild Card
 * worker; the post is made at once and waits for approval. The click approves that one seed's spend (its $5 cap).
 */

const TOPIC_MAX = 600;
const MAX_IMAGES = 6;
/** Photos are shrunk in the browser so the whole form stays under the 4 MB request limit. */
const MAX_SIDE = 1600;

type Format = '' | 'photo' | 'carousel';
const FORMATS: Array<{ value: Format; label: string }> = [
  { value: '', label: 'Agent picks' },
  { value: 'photo', label: 'Photo' },
  { value: 'carousel', label: 'Carousel' },
];

/** One picked image as a JPEG at most MAX_SIDE on its long edge (PNG kept as PNG when it is small already). */
async function shrink(file: File): Promise<Blob> {
  if (file.size < 600_000) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that image.'))), 'image/jpeg', 0.88));
}

export function WildCardSeedForm({ done }: SeedFormProps) {
  const [topic, setTopic] = useState('');
  const [link, setLink] = useState('');
  const [format, setFormat] = useState<Format>('');
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('topic', topic);
      if (link.trim()) form.set('link', link.trim());
      if (format) form.set('format', format);
      if (notes.trim()) form.set('notes', notes);
      for (const [i, file] of images.entries()) {
        const blob = await shrink(file);
        form.append('images', blob, `${i + 1}.${blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'}`);
      }
      const res = await fetch('/api/wild-card/seed', { method: 'POST', body: form });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(out.error ?? `Request failed (${res.status})`);
      done('Queued for the Wild Card worker. The post lands at the top of the pool in about 10–15 minutes.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ex-form rh-seed-form hx" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 className="rh-detail__archetype">{SEED_BUTTON.title}</h2>
      <Field id="wc-topic" label="Topic" hint={`${topic.length} of ${TOPIC_MAX} characters.`}>
        <Textarea id="wc-topic" rows={3} placeholder="What the post is about, in a sentence or two." maxLength={TOPIC_MAX + 200} value={topic} onChange={(e) => setTopic(e.target.value)} />
      </Field>
      <Field id="wc-link" label="Link" hint="Optional. Where the facts are, for a post about our own work.">
        <Input id="wc-link" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
      </Field>
      <Field id="wc-format" label="Format">
        <Segmented label="Format" options={FORMATS} value={format} onChange={setFormat} />
      </Field>
      <Field id="wc-notes" label="Notes" hint="Optional. Anything the post must say or avoid.">
        <Textarea id="wc-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Field id="wc-images" label="Images" hint={`Optional, up to ${MAX_IMAGES}. Used before any stock photo.`}>
        <input
          ref={picker}
          id="wc-images"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            setImages((was) => [...was, ...picked].slice(0, MAX_IMAGES));
            e.target.value = '';
          }}
        />
        {images.map((f, i) => (
          <Button key={`${f.name}-${i}`} size="sm" variant="ghost" icon={X} onClick={() => setImages((was) => was.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
            {f.name}
          </Button>
        ))}
        {images.length < MAX_IMAGES ? <Button size="sm" icon={ImagePlus} onClick={() => picker.current?.click()}>Add images</Button> : null}
      </Field>
      <Button type="submit" variant="primary" loading={busy} disabled={!topic.trim() || topic.length > TOPIC_MAX}>
        Make it · about $2–3 ($5 limit)
      </Button>
      {error ? <p className="hx-field__hint hx-field__hint--error" role="alert">{error}</p> : null}
    </form>
  );
}
