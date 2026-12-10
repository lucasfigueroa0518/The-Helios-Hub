'use client';

import { useRef, useState } from 'react';

export default function CopyUrlButton({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  async function copy() {
    await navigator.clipboard.writeText(`${window.location.origin}/d/${token}`);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" onClick={() => void copy()} className="hx-btn hx-btn--sm">
      {copied ? 'Copied!' : 'Copy URL'}
    </button>
  );
}
