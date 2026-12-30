'use client';

import { useEffect, useRef, useState } from 'react';
import { Eraser, FileUp, PenLine, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { confirmAction, notify } from '@/components/feedback';

/** Perfis que assinam a conferência dos checklists (basta um). */
export const SIGNER_ROLES = ['SUPERVISOR', 'TST', 'GESTOR', 'ADMIN_EMPRESA'];
export const SIGNER_LABEL: Record<string, string> = { SUPERVISOR: 'Supervisor', TST: 'TST', GESTOR: 'Gestor', ADMIN_EMPRESA: 'Administrador' };

export interface MySignature { signatureUrl: string | null; updatedAt: string | null; canSign: boolean }

/** Lê a assinatura salva do usuário logado (Supervisor/TST). */
export async function loadMySignature(): Promise<MySignature> {
  const { data } = await api.get<MySignature>('/checklists/signature/me');
  return data;
}

/**
 * Cadastro da assinatura do responsável: desenhar na tela (mouse, dedo ou caneta) ou importar uma imagem PNG/JPEG.
 * A imagem fica salva e é usada em todas as conferências de checklist.
 */
export function SignaturePad({ current, onSaved, compact = false }: { current: string | null; onSaved: (url: string | null) => void; compact?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [mode, setMode] = useState<'draw' | 'import'>('draw');
  const [hasInk, setHasInk] = useState(false);
  const [imported, setImported] = useState<{ file: File; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!current);

  // Canvas na resolução da tela (traço nítido), fundo transparente. O tamanho é conferido de novo ao tocar:
  // dentro de uma janela que abre com animação, a primeira medida pode sair menor e o traço ficaria deslocado.
  const fit = (force = false) => {
    const c = canvas.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(rect.width * ratio);
    const h = Math.round(rect.height * ratio);
    if (!force && (c.width === w && c.height === h)) return;
    if (!force && hasInk) return; // não apaga o que já foi desenhado
    c.width = w;
    c.height = h;
  };
  useEffect(() => {
    if (mode !== 'draw' || !editing) return;
    fit(true);
    // A janela termina de abrir depois do primeiro desenho da tela.
    const t = window.setTimeout(() => fit(), 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, editing]);

  useEffect(() => () => { if (imported) URL.revokeObjectURL(imported.preview); }, [imported]);

  /** Ponto do toque em pixels do canvas (vale com qualquer tamanho na tela). */
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height, k: c.width / r.width };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    fit();
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const p = point(e);
    ctx.lineWidth = 2.4 * p.k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0b1220';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
    setHasInk(true);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const up = () => { drawing.current = false; };
  const clear = () => {
    const c = canvas.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
  };

  async function save() {
    let blob: Blob | null = null;
    if (mode === 'draw') {
      if (!hasInk || !canvas.current) { notify('Desenhe a assinatura no quadro.'); return; }
      blob = await new Promise<Blob | null>((ok) => canvas.current!.toBlob(ok, 'image/png'));
    } else {
      if (!imported) { notify('Escolha a imagem da assinatura (PNG ou JPEG).'); return; }
      blob = imported.file;
    }
    if (!blob) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', blob, mode === 'draw' ? 'assinatura.png' : imported!.file.name);
      const { data } = await api.post<{ signatureUrl: string }>('/checklists/signature/me', body);
      notify('Assinatura salva.', 'success');
      setEditing(false);
      clear();
      setImported(null);
      onSaved(data.signatureUrl);
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar a assinatura.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmAction({ title: 'Remover assinatura', message: 'Você precisará cadastrar de novo antes de assinar outro checklist. As conferências já assinadas continuam com a assinatura da época.', confirmLabel: 'Remover', danger: true }))) return;
    try {
      await api.delete('/checklists/signature/me');
      onSaved(null);
      setEditing(true);
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível remover a assinatura.'));
    }
  }

  if (current && !editing) {
    return (
      <div className="space-y-2">
        <div className="flex h-28 items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
          <img src={current} alt="Sua assinatura" className="max-h-full max-w-full object-contain" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}><PenLine className="mr-1.5 h-4 w-4" />Trocar assinatura</Button>
          {!compact && <Button type="button" variant="ghost" size="sm" className="text-rose-700" onClick={() => void remove()}><Trash2 className="mr-1.5 h-4 w-4" />Remover</Button>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="Como cadastrar a assinatura" className="inline-flex overflow-hidden rounded-lg border border-slate-200">
        {(['draw', 'import'] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`px-3 py-1.5 text-xs font-semibold ${mode === m ? 'bg-rail-950 text-white dark:bg-slate-900 dark:text-slate-50' : 'text-slate-600 hover:bg-slate-50'} ${m === 'import' ? 'border-l border-slate-200' : ''}`}>
            {m === 'draw' ? 'Desenhar' : 'Importar imagem'}
          </button>
        ))}
      </div>
      {mode === 'draw' ? (
        <div>
          <canvas
            ref={canvas}
            aria-label="Quadro para desenhar a assinatura"
            className="h-36 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerLeave={up}
          />
          <p className="mt-1 text-xs text-slate-500">Assine com o mouse, o dedo ou a caneta.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="flex h-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 bg-white text-sm text-slate-600 hover:bg-slate-50">
            {imported
              ? <img src={imported.preview} alt="Prévia da assinatura" className="max-h-28 max-w-full object-contain" />
              : <><FileUp className="h-5 w-5" aria-hidden="true" />Escolher imagem (PNG ou JPEG, até 4 MB)</>}
            <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 4 * 1024 * 1024) { notify('A imagem precisa ter até 4 MB.'); return; }
              setImported({ file: f, preview: URL.createObjectURL(f) });
            }} />
          </label>
          <p className="text-xs text-slate-500">Dica: assinatura em papel branco, fotografada ou escaneada, recortada bem perto do traço.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || (mode === 'draw' ? !hasInk : !imported)} onClick={() => void save()}>{busy ? 'Salvando…' : 'Salvar assinatura'}</Button>
        {mode === 'draw' && <Button type="button" variant="outline" size="sm" onClick={clear} disabled={!hasInk}><Eraser className="mr-1.5 h-4 w-4" />Limpar</Button>}
        {current && <Button type="button" variant="ghost" size="sm" onClick={() => { setEditing(false); clear(); setImported(null); }}>Cancelar</Button>}
      </div>
    </div>
  );
}
