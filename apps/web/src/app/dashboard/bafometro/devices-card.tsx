'use client';

import { useState } from 'react';
import { Edit2, Plus, Power } from 'lucide-react';
import api from '@/lib/api';
import { CALIBRATION_LABEL, calibrationState, type BreathDevice } from '@/lib/breath';
import { dayBr, localIsoToday } from '@/lib/electromechanical';
import { apiErrorMessage } from '@/lib/types';
import { confirmAction, notify } from '@/components/feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const EMPTY = { brand: '', model: '', serialNumber: '', calibrationExpiresAt: '' };
const TONE = { OK: 'border-emerald-200 bg-emerald-50 text-emerald-700', BREVE: 'border-amber-200 bg-amber-50 text-amber-800', VENCIDA: 'border-rose-200 bg-rose-50 text-rose-700', SEM_DATA: 'border-slate-200 bg-slate-100 text-slate-600' };

/** Aparelhos de bafômetro: o motorista escolhe um dos ativos no app. */
export function DevicesCard({ devices, manager, onChanged }: { devices: BreathDevice[]; manager: boolean; onChanged: () => Promise<unknown> }) {
  const [editing, setEditing] = useState<BreathDevice | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const today = localIsoToday();
  const field = (key: keyof typeof EMPTY) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  function start(device: BreathDevice | null) {
    setEditing(device);
    setForm(device ? { brand: device.brand, model: device.model ?? '', serialNumber: device.serialNumber, calibrationExpiresAt: device.calibrationExpiresAt ?? '' } : EMPTY);
    setOpen(true);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, calibrationExpiresAt: form.calibrationExpiresAt || null };
      if (editing) await api.put(`/breath-devices/${editing.id}`, body);
      else await api.post('/breath-devices', body);
      setOpen(false);
      await onChanged();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível salvar o aparelho.'));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(d: BreathDevice) {
    if (d.isActive && !(await confirmAction({ title: 'Desativar aparelho', message: `Desativar ${d.label}? Ele deixa de aparecer no app. Os testes já feitos continuam no histórico.`, confirmLabel: 'Desativar', danger: true }))) return;
    try {
      await api.put(`/breath-devices/${d.id}`, { brand: d.brand, model: d.model ?? '', serialNumber: d.serialNumber, calibrationExpiresAt: d.calibrationExpiresAt, isActive: !d.isActive });
      await onChanged();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível alterar o aparelho.'));
    }
  }

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between border-b">
        <p className="text-sm text-slate-500">O motorista escolhe no aplicativo um dos aparelhos ativos.</p>
        {manager && <Button size="sm" onClick={() => start(null)}><Plus className="mr-2 h-4 w-4" />Novo aparelho</Button>}
      </CardHeader>
      <CardContent className="p-0">
        {devices.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500">Nenhum aparelho cadastrado. Sem aparelho, o motorista não consegue registrar o teste.</p>
        ) : (
          <Table>
            <TableHeader className="bg-slate-50/50"><TableRow><TableHead>Aparelho</TableHead><TableHead>Nº de série</TableHead><TableHead>Calibração</TableHead>{manager && <TableHead className="text-right">Ações</TableHead>}</TableRow></TableHeader>
            <TableBody>
              {devices.map((d) => {
                const state = calibrationState(d.calibrationExpiresAt, today);
                return (
                  <TableRow key={d.id} className={d.isActive ? '' : 'opacity-70'}>
                    <TableCell className="font-medium text-slate-900">{[d.brand, d.model].filter(Boolean).join(' ')}{!d.isActive && <span className="ml-2 text-xs font-normal text-slate-500">Inativo</span>}</TableCell>
                    <TableCell>{d.serialNumber}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className={TONE[state]}>{CALIBRATION_LABEL[state]}</Badge>
                      {d.calibrationExpiresAt && <span className="ml-2 text-xs text-slate-500">até {dayBr(d.calibrationExpiresAt)}</span>}
                    </TableCell>
                    {manager && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" aria-label={`Editar ${d.label}`} title="Editar" onClick={() => start(d)}><Edit2 className="h-4 w-4 text-slate-500" /></Button>
                        <Button variant="ghost" size="icon" aria-label={`${d.isActive ? 'Desativar' : 'Reativar'} ${d.label}`} title={d.isActive ? 'Desativar' : 'Reativar'} onClick={() => toggle(d)}><Power className={`h-4 w-4 ${d.isActive ? 'text-amber-600' : 'text-brand-600'}`} /></Button>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar aparelho' : 'Novo aparelho'}</DialogTitle>
            <DialogDescription>Os dados ficam na etiqueta do aparelho e no certificado de calibração.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="dev-brand">Marca *</Label><Input id="dev-brand" maxLength={60} {...field('brand')} /></div>
            <div className="space-y-1.5"><Label htmlFor="dev-model">Modelo</Label><Input id="dev-model" maxLength={60} {...field('model')} /></div>
            <div className="space-y-1.5"><Label htmlFor="dev-serial">Nº de série *</Label><Input id="dev-serial" maxLength={60} {...field('serialNumber')} /></div>
            <div className="space-y-1.5"><Label htmlFor="dev-cal">Calibração válida até</Label><Input id="dev-cal" type="date" {...field('calibrationExpiresAt')} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving || form.brand.trim().length < 2 || !form.serialNumber.trim()}>{saving ? 'Salvando...' : 'Salvar'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
