'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage, type Vehicle } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notify } from '@/components/feedback';

const dayOf = (iso?: string | null) => (iso ? iso.slice(0, 10) : '');

/** Editar os dados do veículo que mudam no dia a dia: prefixo, marca, modelo, ano e validade dos documentos. A placa e a frota ficam como estão. */
export function VehicleEditDialog({ vehicle, onClose, onSaved }: { vehicle: Vehicle; onClose: () => void; onSaved: () => void }) {
  const [prefix, setPrefix] = useState(vehicle.prefix ?? '');
  const [brand, setBrand] = useState(vehicle.brand ?? '');
  const [model, setModel] = useState(vehicle.model ?? '');
  const [year, setYear] = useState(vehicle.year ? String(vehicle.year) : '');
  const [crlv, setCrlv] = useState(dayOf(vehicle.crlvExpiresAt));
  const [insurance, setInsurance] = useState(dayOf(vehicle.insuranceExpiresAt));
  const [tachograph, setTachograph] = useState(dayOf(vehicle.tachographExpiresAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const yearNumber = year.trim() ? Number(year) : undefined;
    if (yearNumber !== undefined && (!Number.isInteger(yearNumber) || yearNumber < 1950 || yearNumber > new Date().getFullYear() + 1)) {
      setError('Informe um ano válido (ex.: 2021).');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.patch(`/vehicles/${vehicle.id}`, {
        prefix: prefix.trim(),
        brand: brand.trim(),
        model: model.trim(),
        ...(yearNumber !== undefined ? { year: yearNumber } : {}),
        crlvExpiresAt: crlv || null,
        insuranceExpiresAt: insurance || null,
        tachographExpiresAt: tachograph || null,
      });
      notify('Veículo atualizado.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar o veículo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar {vehicle.plate}</DialogTitle>
          <DialogDescription>O prefixo aparece nas inspeções, nos relatórios e no app dos motoristas.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-prefix">Prefixo</Label>
            <Input id="vehicle-prefix" autoFocus value={prefix} maxLength={20} onChange={(e) => setPrefix(e.target.value)} placeholder="Ex.: SM45" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="vehicle-brand">Marca</Label>
              <Input id="vehicle-brand" value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vehicle-model">Modelo</Label>
              <Input id="vehicle-model" value={model} maxLength={40} onChange={(e) => setModel(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-year">Ano</Label>
            <Input id="vehicle-year" inputMode="numeric" value={year} maxLength={4} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} className="sm:w-32" />
          </div>
          <fieldset className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Validade dos documentos</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="vehicle-crlv" className="text-xs">CRLV / licenciamento</Label>
                <Input id="vehicle-crlv" type="date" value={crlv} onChange={(e) => setCrlv(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vehicle-insurance" className="text-xs">Seguro</Label>
                <Input id="vehicle-insurance" type="date" value={insurance} onChange={(e) => setInsurance(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vehicle-tachograph" className="text-xs">Tacógrafo</Label>
                <Input id="vehicle-tachograph" type="date" value={tachograph} onChange={(e) => setTachograph(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-slate-500">Aparecem no painel de Vencimentos e avisam o motorista no app.</p>
          </fieldset>
          {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
