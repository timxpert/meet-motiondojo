'use client';
import { useState } from 'react';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Input, Problem } from './ui/form';

/** Asks what the class is about, for a new one or to change it. `optional` lets it be left empty. */
export function TopicDialog({ open, onClose, topic = '', placeholder, optional, action, onSave }: { open: boolean; onClose: () => void; topic?: string; placeholder?: string; optional?: boolean; action: string; onSave: (topic: string) => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (text: string) => {
    setBusy(true);
    setError('');
    try {
      await onSave(text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Class topic">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(String(new FormData(e.currentTarget).get('topic')).trim()); }}>
        <Input name="topic" autoFocus required={!optional} minLength={3} maxLength={120} defaultValue={topic} placeholder={placeholder} aria-label="Class topic" autoComplete="off" />
        <Problem>{error}</Problem>
        <Button type="submit" className="w-full" disabled={busy}>{action}</Button>
      </form>
    </Dialog>
  );
}
