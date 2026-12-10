'use client';

import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Input } from '@/components/ui/parts';

type Client = { id: string; name: string };

interface ClientComboboxProps {
  clients: Client[];
  defaultClientId?: string;
  defaultClientName?: string;
  /** Marks the field invalid; the form prints the message once, under the label (it used to print twice). */
  error?: string;
  id?: string;
}

export default function ClientCombobox({
  clients,
  defaultClientId = '',
  defaultClientName = '',
  error,
  id = 'clientName',
}: ClientComboboxProps) {
  const [query, setQuery] = useState(defaultClientName);
  const [clientId, setClientId] = useState(defaultClientId);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const filtered = clients.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()));
  const isExactMatch = clients.some((c) => c.name.toLowerCase() === query.toLowerCase());
  const showAddNew = query.trim().length > 0 && !isExactMatch;

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function select(client: Client) {
    setQuery(client.name);
    setClientId(client.id);
    setOpen(false);
  }

  function selectNew() {
    setClientId('');
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="dbx-combo">
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="clientName" value={query} />

      <Input
        id={id}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setClientId('');
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Search or type new client name…"
        autoComplete="off"
        aria-invalid={error ? true : undefined}
      />

      {open && (filtered.length > 0 || showAddNew) && (
        <div className="hx-menu" role="listbox">
          {filtered.map((c) => (
            <button key={c.id} type="button" role="option" aria-selected={c.id === clientId} className="hx-menu__item" onClick={() => select(c)}>
              {c.name}
            </button>
          ))}
          {showAddNew && (
            <>
              {filtered.length > 0 ? <div className="hx-menu__sep" role="separator" /> : null}
              <button type="button" role="option" aria-selected={false} className="hx-menu__item" onClick={selectNew}>
                <Plus aria-hidden="true" />
                Add new: {query.trim()}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
