'use client';

import { Upload } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';

import {
  removeDeck,
  uploadDeck,
} from '@/app/dashboards/(admin)/(main)/projects/actions';
import { Button } from '@/components/ui/Button';

const MAX_MB = 25;
const MAX_BYTES = MAX_MB * 1024 * 1024;

interface DeckUploadZoneProps {
  projectId: string;
  currentUrl: string | null;
}

export default function DeckUploadZone({ projectId, currentUrl }: DeckUploadZoneProps) {
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveUrl, setLiveUrl] = useState<string | null>(currentUrl);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function validateFile(f: File): string | null {
    if (f.type !== 'application/pdf') return 'File must be a PDF.';
    if (f.size > MAX_BYTES) {
      return `File must be ${MAX_MB} MB or smaller (got ${(f.size / 1024 / 1024).toFixed(1)} MB).`;
    }
    return null;
  }

  function pickFile(f: File) {
    const err = validateFile(f);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setPendingFile(f);
  }

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setIsDragging(false), []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) pickFile(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleUpload() {
    if (!pendingFile || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('deck', pendingFile);
      const result = await uploadDeck(projectId, fd);
      if ('error' in result) {
        setError(result.error);
      } else {
        setLiveUrl(result.url);
        setPendingFile(null);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (removing) return;
    setRemoving(true);
    try {
      await removeDeck(projectId, liveUrl);
      setLiveUrl(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Remove failed. Try again.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="dbx-stack">
      {liveUrl ? (
        <div className="dbx-split">
          <div className="dbx-min0">
            <p className="dbx-ok">Deck uploaded</p>
            <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="dbx-link dbx-trunc">
              {liveUrl}
            </a>
          </div>
          <Button size="sm" onClick={() => void handleRemove()} disabled={removing || uploading}>
            {removing ? 'Removing…' : 'Remove'}
          </Button>
        </div>
      ) : (
        <p className="dbx-note">No deck uploaded. Clients will still see the written About this project copy.</p>
      )}

      <div
        role="button"
        tabIndex={0}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`dbx-drop${isDragging ? ' is-over' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) pickFile(f);
            e.target.value = '';
          }}
        />
        <Upload aria-hidden="true" />
        {pendingFile ? (
          <b>{pendingFile.name}</b>
        ) : (
          <>
            <b>Drop PDF here or click to browse</b>
            <span>Max {MAX_MB} MB</span>
          </>
        )}
      </div>

      {error && <p className="dbx-err" role="alert">{error}</p>}

      {pendingFile && (
        <div className="dbx-acts">
          <Button variant="primary" size="sm" onClick={() => void handleUpload()} loading={uploading}>
            {uploading ? 'Uploading…' : liveUrl ? 'Replace deck' : 'Upload deck'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={uploading}
            onClick={() => {
              setPendingFile(null);
              setError(null);
            }}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
