'use client';

/* Upload a card's welcome kit, agreement or notice. The file is stored at once; Claude
   reads it in the background and the sheet polls until the terms are ready (then the
   review sheet opens) or the read failed (Try again / Keep the file only). */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardDocumentView } from '@/lib/cards/types';
import { ACCEPT, acceptLabel, extractionErrorLabel, MAX_IMAGE_BYTES, MAX_PDF_BYTES, needsDownscale, POLL_MS } from '@/lib/cards/documents';
import Sheet from '@/components/motion/Sheet';
import { MUTED } from './panel';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';
const MAX_EDGE = 2500;

type Phase = { kind: 'idle' } | { kind: 'uploading' } | { kind: 'reading'; doc: CardDocumentView } | { kind: 'failed'; doc: CardDocumentView | null; message: string };

interface Props {
  open: boolean;
  accountId: string;
  onOpenChange: (open: boolean) => void;
  onDocumentChanged: () => void;
  onExtracted: (doc: CardDocumentView) => void;
}

/* The Messages API caps an image at 5 MB; a phone photo is often bigger, so shrink it here. */
async function downscale(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.(png|jpe?g)$/i, '') + '.jpg', { type: 'image/jpeg' });
}

async function errorMessage(res: Response): Promise<string> {
  const body = await res.json().catch(() => ({}));
  if (res.status === 429) return 'Up to 10 documents an hour — try again later.';
  if (typeof body?.message === 'string' && body.message) return body.message;
  if (res.status === 413) return 'That file is too big.';
  return 'The upload did not go through. Try again.';
}

export default function UploadDocumentSheet({ open, accountId, onOpenChange, onDocumentChanged, onExtracted }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (!open) { setPhase({ kind: 'idle' }); setDragging(false); } }, [open]);

  /* Poll the document until it is read or failed. */
  useEffect(() => {
    if (phase.kind !== 'reading') return;
    let cancelled = false;
    const tick = async () => {
      const res = await fetch(`${API}/cards/${accountId}/documents/${phase.doc.id}`, { credentials: 'include' }).catch(() => null);
      if (cancelled) return;
      const doc: CardDocumentView | null = res?.ok ? await res.json() : null;
      if (doc?.extractionStatus === 'done') { onDocumentChanged(); onExtracted(doc); return; }
      if (doc?.extractionStatus === 'failed') { onDocumentChanged(); setPhase({ kind: 'failed', doc, message: extractionErrorLabel(doc.extractionError) }); return; }
      timer.current = setTimeout(tick, POLL_MS);
    };
    timer.current = setTimeout(tick, POLL_MS);
    return () => { cancelled = true; if (timer.current) clearTimeout(timer.current); };
  }, [phase, accountId, onDocumentChanged, onExtracted]);

  const send = useCallback(async (file: File) => {
    const isPdf = file.type === 'application/pdf';
    if (!isPdf && !/^image\/(jpeg|png)$/.test(file.type)) { setPhase({ kind: 'failed', doc: null, message: 'Unsupported file type. Save it as a PDF or JPEG first.' }); return; }
    setPhase({ kind: 'uploading' });
    let upload = file;
    if (needsDownscale(file)) upload = await downscale(file).catch(() => file);
    if (upload.size > (isPdf ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) { setPhase({ kind: 'failed', doc: null, message: `That file is too big — the limit is ${isPdf ? '20 MB' : '5 MB'}.` }); return; }
    const form = new FormData();
    form.append('file', upload, upload.name);
    const res = await fetch(`${API}/cards/${accountId}/documents`, { method: 'POST', credentials: 'include', body: form }).catch(() => null);
    if (!res) { setPhase({ kind: 'failed', doc: null, message: 'The upload did not go through. Try again.' }); return; }
    if (!res.ok) { setPhase({ kind: 'failed', doc: null, message: await errorMessage(res) }); return; }
    const doc: CardDocumentView = await res.json();
    onDocumentChanged();
    if (doc.extractionStatus === 'done') { onExtracted(doc); return; }
    if (doc.extractionStatus === 'failed') { setPhase({ kind: 'failed', doc, message: extractionErrorLabel(doc.extractionError) }); return; }
    setPhase({ kind: 'reading', doc });
  }, [accountId, onDocumentChanged, onExtracted]);

  async function retry(doc: CardDocumentView) {
    setPhase({ kind: 'uploading' });
    const res = await fetch(`${API}/cards/${accountId}/documents/${doc.id}/extract`, { method: 'POST', credentials: 'include' }).catch(() => null);
    if (!res?.ok) { setPhase({ kind: 'failed', doc, message: res ? await errorMessage(res) : 'Could not start the read. Try again.' }); return; }
    const next: CardDocumentView = await res.json();
    if (next.extractionStatus === 'done') { onExtracted(next); return; }
    setPhase({ kind: 'reading', doc: next });
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) send(file);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Upload a card document"
      description="A welcome kit, card agreement, rewards rules or a notice from the bank. Cofre reads it and shows you what it found before anything is saved." showDescription>
      <div className="flex flex-col gap-4" data-testid="upload-document">
        {phase.kind === 'idle' && (
          <>
            <div role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
              className="rounded-2xl p-6 text-center flex flex-col items-center gap-2 cursor-pointer"
              style={{ border: `2px dashed ${dragging ? 'var(--color-primary)' : 'var(--color-border)'}`, background: dragging ? 'color-mix(in srgb, var(--color-primary) 10%, transparent)' : 'var(--color-elevated)' }}>
              <span className="text-2xl" aria-hidden="true">📄</span>
              <p className="text-sm font-semibold">Drop the file here or tap to choose</p>
              <p className="text-xs" style={MUTED}>{acceptLabel()}</p>
            </div>
            <input ref={input} type="file" accept={ACCEPT} className="sr-only" data-testid="upload-input"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ''; }} />
            <p className="text-xs" style={MUTED}>
              Reading a document uses 3 of your Ask Cofre messages. The file stays on this card so you and Ask Cofre can come back to it.
            </p>
          </>
        )}

        {phase.kind === 'uploading' && (
          <div className="flex flex-col gap-3" aria-live="polite">
            <p className="text-sm font-semibold">Uploading…</p>
            <div className="skel h-3 rounded w-2/3" /><div className="skel h-3 rounded w-1/2" />
          </div>
        )}

        {phase.kind === 'reading' && (
          <div className="flex flex-col gap-3" aria-live="polite" data-testid="upload-reading">
            <p className="text-sm font-semibold">Reading the document… this takes about a minute</p>
            <p className="text-xs" style={MUTED}>{phase.doc.fileName}{phase.doc.pageCount ? ` · ${phase.doc.pageCount} pages` : ''}. You can close this and the file stays on the card.</p>
            <div className="skel h-3 rounded w-5/6" /><div className="skel h-3 rounded w-2/3" /><div className="skel h-3 rounded w-3/4" />
          </div>
        )}

        {phase.kind === 'failed' && (
          <div className="flex flex-col gap-3" role="alert" data-testid="upload-failed">
            <p className="text-sm" style={{ color: 'var(--color-rose)' }}>{phase.message}</p>
            <div className="flex flex-wrap gap-2">
              {phase.doc
                ? <button type="button" onClick={() => retry(phase.doc!)} className="btn-gold px-4 py-2.5 rounded-xl text-sm font-semibold">Try again</button>
                : <button type="button" onClick={() => setPhase({ kind: 'idle' })} className="btn-gold px-4 py-2.5 rounded-xl text-sm font-semibold">Choose another file</button>}
              <button type="button" onClick={() => onOpenChange(false)} className="px-4 py-2.5 rounded-xl text-sm font-semibold" style={{ border: '1px solid var(--color-border)' }}>
                {phase.doc ? 'Keep the file only' : 'Cancel'}
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
