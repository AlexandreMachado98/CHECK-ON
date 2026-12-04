'use client';

import { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { ArrowRight, Camera, CircleDot, ImagePlus, Loader2, Repeat, ShieldAlert, Smartphone, Truck, UserRound, X, type LucideIcon } from 'lucide-react';
import api from '@/lib/api';
import { shrinkImage } from '@/lib/image';
import { apiErrorMessage, type NC, type NCStatus } from '@/lib/types';
import { NC_STATUS, NcSeverityBadge, VEHICLE_STATUS } from '@/lib/status';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { photoAtWidth } from '@/lib/photo-url';

const MAX_PHOTOS = 3;
const ACTIVE: NCStatus[] = ['OPEN', 'IN_PROGRESS'];

function when(iso?: string | null) {
  return iso ? format(new Date(iso), 'dd/MM/yyyy HH:mm') : '—';
}

/** Miniatura que abre a foto em tamanho real. */
function Thumb({ src, alt, onRemove }: { src: string; alt: string; onRemove?: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="relative">
      {broken ? (
        <div className="flex h-24 w-24 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 p-2 text-center text-[11px] text-slate-500">
          Foto indisponível
        </div>
      ) : (
        <a href={src} target="_blank" rel="noreferrer" title="Abrir foto em tamanho real">
          <img src={photoAtWidth(src, 320)} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-24 w-24 rounded-lg border border-slate-200 object-cover transition hover:opacity-90 hover:ring-2 hover:ring-emerald-600/40" />
        </a>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remover foto"
          className="absolute -right-2 -top-2 rounded-full bg-slate-900 p-1 text-white shadow hover:bg-rose-600"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

/** Bloco do resumo: rótulo pequeno com ícone e o valor embaixo. */
function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
      </p>
      <div className="flex items-center text-sm">{children}</div>
    </div>
  );
}

/** Quadro de fotos (antes ou depois), com a faixa de cor no topo. */
function PhotoPanel({ title, subtitle, tone, photos, empty, alt }: { title: string; subtitle: string; tone: 'rose' | 'emerald'; photos: string[]; empty: string; alt: string }) {
  const bar = tone === 'rose' ? 'bg-rose-500' : 'bg-emerald-600';
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className={`h-1 ${bar}`} aria-hidden="true" />
      <div className="p-3">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="mb-2 text-xs text-slate-500">{subtitle}</p>
        {photos.length ? (
          <div className="flex flex-wrap gap-2">{photos.map((src) => <Thumb key={src} src={src} alt={alt} />)}</div>
        ) : (
          <div className="flex h-16 items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
            <Camera className="h-4 w-4" aria-hidden="true" />{empty}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Tratativa da NC: o "antes" (foto do motorista), o histórico (quem fez o quê, com fotos)
 * e o registro de uma nova ação. Resolver exige descrever o que foi feito; NC crítica exige foto.
 */
export function NcTreatmentDialog({ nc, onClose, onSaved }: { nc: NC | null; onClose: () => void; onSaved: () => void }) {
  const [detail, setDetail] = useState<NC | null>(null);
  const [status, setStatus] = useState<NCStatus>('IN_PROGRESS');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  // Outra NC: o formulário recomeça (ajuste na própria renderização) e o detalhe é buscado de novo.
  const [formFor, setFormFor] = useState<NC | null>(null);
  if (nc !== formFor) {
    setFormFor(nc);
    if (nc) {
      setDetail(null);
      setStatus(nc.status === 'OPEN' ? 'IN_PROGRESS' : nc.status);
      setText('');
      setPhotos([]);
      setError('');
    }
  }
  useEffect(() => {
    if (!nc) return;
    api.get<NC>(`/ncs/${nc.id}`).then((res) => setDetail(res.data)).catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a NC.')));
  }, [nc]);

  if (!nc) return null;
  const current = detail ?? nc;
  const closed = current.status === 'CLOSED';
  const resolving = ACTIVE.includes(current.status) && (status === 'RESOLVED' || status === 'CLOSED');
  const critical = current.severity === 'CRITICAL';
  const hadPhoto = (detail?.actions ?? []).some((a) => a.photoUrls.length > 0);
  const needsPhoto = resolving && critical && !hadPhoto && photos.length === 0;
  const needsText = resolving && !text.trim();
  const before = [current.answer?.photoUrl, ...(current.report?.photos ?? []).map((p) => p.photoUrl), ...(detail?.recurrences ?? []).map((r) => r.photoUrl)].filter((u): u is string => !!u);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, MAX_PHOTOS - photos.length)) {
        const form = new FormData();
        form.append('file', await shrinkImage(file));
        const res = await api.post<{ photoUrl: string }>('/ncs/photos', form);
        setPhotos((list) => [...list, res.data.photoUrl].slice(0, MAX_PHOTOS));
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível enviar a foto.'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const changed = status !== current.status;
      const res = await api.post<NC>(`/ncs/${current.id}/actions`, {
        text: text.trim() || undefined,
        status: changed ? status : undefined,
        photoUrls: photos.length ? photos : undefined,
      });
      // Confirma o que foi gravado e, se mudou a situação, como ficou o veículo (é recalculado).
      const saved = res.data;
      const savedVehicle = saved?.vehicle ?? saved?.answer?.checklist?.vehicle;
      const vehicleLabel = savedVehicle?.status ? VEHICLE_STATUS[savedVehicle.status as keyof typeof VEHICLE_STATUS]?.label : undefined;
      notify(
        changed
          ? `NC ${NC_STATUS[status].label.toLowerCase()}.${savedVehicle?.plate && vehicleLabel ? ` Veículo ${savedVehicle.plate} agora: ${vehicleLabel}.` : ''}`
          : 'Tratativa registrada.',
        'success',
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a tratativa.'));
    } finally {
      setSaving(false);
    }
  }

  const item = current.item ?? current.answer?.item;
  const vehicle = current.vehicle ?? current.answer?.checklist?.vehicle;
  const openedBy = current.report?.driverName ?? current.answer?.checklist?.driver?.name ?? null;
  const story = current.report?.text ?? current.answer?.observations ?? null;
  const after = (detail?.actions ?? []).flatMap((a) => a.photoUrls);
  const statusInfo = NC_STATUS[current.status];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader className="gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] tracking-wide text-slate-600">NC #{current.id.substring(0, 6).toUpperCase()}</span>
            <span>Aberta em {when(current.createdAt)}</span>
            {current.report && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-700 ring-1 ring-sky-200">
                <Smartphone className="h-3 w-3" aria-hidden="true" />Relato do motorista
              </span>
            )}
          </div>
          <DialogTitle className="text-xl">{item?.text ?? 'Não conformidade'}</DialogTitle>
          <DialogDescription>
            {closed
              ? 'Esta NC foi encerrada e não pode mais ser alterada.'
              : 'Registre o que foi feito, com fotos. Ao resolver, o status do veículo é recalculado.'}
          </DialogDescription>
        </DialogHeader>

        {/* Resumo em blocos */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Fact icon={Truck} label="Veículo"><span className="font-semibold text-slate-900">{vehicle?.plate ?? '—'}</span></Fact>
          <Fact icon={ShieldAlert} label="Severidade"><NcSeverityBadge severity={current.severity} /></Fact>
          <Fact icon={CircleDot} label="Situação">
            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${statusInfo?.className ?? ''}`}>{statusInfo?.label ?? current.status}</span>
          </Fact>
          <Fact icon={Repeat} label="Ocorrências">
            <span className="font-semibold text-slate-900">{current.occurrences}</span>
            {current.occurrences > 1 && <span className="ml-1 text-xs text-slate-500">reincidente</span>}
          </Fact>
        </div>

        {(story || openedBy) && (
          <figure className="relative rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 pl-5">
            <span className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-emerald-600/70" aria-hidden="true" />
            {story ? (
              <blockquote className="text-[15px] leading-relaxed text-slate-800">{story}</blockquote>
            ) : (
              <p className="text-sm text-slate-500">Sem descrição do problema.</p>
            )}
            {openedBy && (
              <figcaption className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                {openedBy} · {current.report ? 'pelo aplicativo' : 'na inspeção'} · {when(current.createdAt)}
              </figcaption>
            )}
          </figure>
        )}

        {/* Antes e depois */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <PhotoPanel title="Antes" subtitle={current.report ? 'Fotos do relato' : 'Foto da inspeção'} tone="rose" photos={before} empty="Sem foto do problema." alt="Foto do problema" />
          <PhotoPanel title="Depois" subtitle="Fotos da correção" tone="emerald" photos={after} empty="Nenhuma foto da correção ainda." alt="Foto da correção" />
        </div>

        {/* Histórico */}
        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Histórico da tratativa</h3>
          {!detail ? (
            <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> Carregando...</p>
          ) : detail.actions?.length ? (
            <ol data-testid="nc-history" className="space-y-4">
              {detail.actions.map((a, index) => (
                <li key={a.id} className="relative flex gap-3 text-sm">
                  <div className="flex flex-col items-center">
                    <span className="mt-1 h-2.5 w-2.5 rounded-full bg-emerald-600 ring-4 ring-emerald-50" />
                    {index < detail.actions!.length - 1 && <span className="mt-1 w-px flex-1 bg-slate-200" />}
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <p className="text-xs text-slate-500"><span className="font-semibold text-slate-700">{a.userName}</span> · {when(a.createdAt)}</p>
                    {a.toStatus && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        {a.fromStatus ? NC_STATUS[a.fromStatus]?.label : ''} <ArrowRight className="h-3 w-3" /> {NC_STATUS[a.toStatus]?.label ?? a.toStatus}
                      </p>
                    )}
                    {a.text && <p className="mt-1 whitespace-pre-wrap text-slate-800">{a.text}</p>}
                    {a.photoUrls.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">{a.photoUrls.map((src) => <Thumb key={src} src={src} alt="Foto da tratativa" />)}</div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">{current.notes ? `Parecer anterior: ${current.notes}` : 'Nenhum registro ainda. A primeira ação aparece aqui.'}</p>
          )}
        </section>

        {!closed && (
          <form id="nc-treatment-form" onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">Registrar tratativa</h3>
            <div className="space-y-2">
              <Label htmlFor="nc-status">Situação</Label>
              <Select value={status} onValueChange={(v) => setStatus((v || 'IN_PROGRESS') as NCStatus)}>
                <SelectTrigger id="nc-status"><SelectValue placeholder="Selecione a situação" /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(NC_STATUS) as NCStatus[]).map((s) => <SelectItem key={s} value={s}>{NC_STATUS[s].label}</SelectItem>)}
                </SelectContent>
              </Select>
              {status === 'CLOSED' && <p className="text-xs text-amber-800">Depois de encerrada, a NC não pode ser reaberta.</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="nc-text">{resolving ? 'O que foi feito (obrigatório para resolver)' : 'O que foi feito / observação'}</Label>
              <textarea
                id="nc-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                maxLength={2000}
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="Ex.: pneu trocado e calibrado na borracharia parceira em 06/11"
              />
            </div>

            <div className="space-y-2">
              <Label>Fotos da correção ({photos.length}/{MAX_PHOTOS}){critical && resolving && !hadPhoto ? ' · obrigatória para resolver NC crítica' : ''}</Label>
              <div className="flex flex-wrap items-center gap-3">
                {photos.map((src) => <Thumb key={src} src={src} alt="Foto a enviar" onRemove={() => setPhotos((list) => list.filter((p) => p !== src))} />)}
                {photos.length < MAX_PHOTOS && (
                  <Button type="button" variant="outline" disabled={uploading} onClick={() => fileInput.current?.click()} data-testid="add-photo">
                    {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
                    {uploading ? 'Enviando...' : 'Adicionar foto'}
                  </Button>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  className="hidden"
                  data-testid="photo-input"
                  onChange={(e) => addPhotos(e.target.files)}
                />
              </div>
              <p className="flex items-center gap-1 text-[11px] text-slate-500"><Camera className="h-3 w-3" /> No celular, abre a câmera. A foto é reduzida antes do envio.</p>
            </div>

            {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
            {!error && (needsText || needsPhoto) && (
              <p className="text-xs text-amber-800">
                {needsText ? 'Descreva o que foi feito para resolver a NC.' : 'Anexe ao menos uma foto da correção: NC crítica.'}
              </p>
            )}

          </form>
        )}
        {!closed && (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" form="nc-treatment-form" disabled={saving || uploading || needsText || needsPhoto} data-testid="save-treatment">
              {saving ? 'Salvando...' : resolving ? 'Resolver NC' : 'Registrar'}
            </Button>
          </DialogFooter>
        )}
        {closed && (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
