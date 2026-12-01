'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Edit2, Layers, Plus, Power } from 'lucide-react';
import api from '@/lib/api';
import { canManage } from '@/lib/roles';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage, type WorkFront } from '@/lib/types';
import { useStoredUser } from '@/lib/use-stored-user';
import { useUnits } from '@/components/unit-picker';
import { confirmAction, notify } from '@/components/feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const ALL = 'ALL';

/**
 * Frentes de trabalho: o gestor cadastra as de cada contrato. No aplicativo, o motorista escolhe uma ao
 * iniciar a rota, e ela sai no relatório de km. Só desativa, não exclui (o histórico das rotas guarda o nome).
 */
export default function WorkFrontsPage() {
  const manager = canManage(useStoredUser()?.role);
  const { units, loaded: unitsLoaded } = useUnits();
  const [fronts, setFronts] = useState<WorkFront[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState(ALL);
  const [editing, setEditing] = useState<WorkFront | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [unitId, setUnitId] = useState('');
  const [saving, setSaving] = useState(false);

  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);

  // O estado só muda quando a resposta chega.
  const load = useCallback(
    () =>
      api
        .get<WorkFront[]>('/work-fronts')
        .then((res) => {
          setFronts(res.data);
          setError('');
        })
        .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar as frentes de trabalho.')))
        .finally(() => setLoaded(true)),
    [],
  );
  useEffect(() => { void load(); }, [load]);

  const shown = fronts.filter((f) => (unitFilter === ALL || f.unitId === unitFilter) && matchesSearch(search, f.name, f.unit.name));

  function startCreate() {
    setEditing(null);
    setName('');
    // Com um contrato só, ele já vem escolhido.
    setUnitId(activeUnits.length === 1 ? activeUnits[0].id : unitFilter !== ALL ? unitFilter : '');
    setOpen(true);
  }

  function startEdit(front: WorkFront) {
    setEditing(front);
    setName(front.name);
    setUnitId(front.unitId);
    setOpen(true);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing) await api.patch(`/work-fronts/${editing.id}`, { name: name.trim() });
      else await api.post('/work-fronts', { unitId, name: name.trim() });
      setOpen(false);
      await load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível salvar a frente de trabalho.'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(front: WorkFront) {
    const off = front.isActive;
    const ok = await confirmAction({
      message: off
        ? `Desativar a frente de trabalho "${front.name}"? Ela deixa de aparecer para o motorista escolher no aplicativo. As rotas já feitas continuam no relatório.`
        : `Reativar a frente de trabalho "${front.name}"? Ela volta a aparecer para o motorista no aplicativo.`,
      title: off ? 'Desativar frente de trabalho' : 'Reativar frente de trabalho',
      confirmLabel: off ? 'Desativar' : 'Reativar',
      danger: off,
    });
    if (!ok) return;
    try {
      await api.patch(`/work-fronts/${front.id}`, { isActive: !off });
      await load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível alterar a frente de trabalho.'));
    }
  }

  const canSave = name.trim().length > 0 && (!!editing || unitId !== '');

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Frentes de trabalho</h1>
          <p className="mt-1 text-sm text-slate-500">
            Cadastre as frentes de trabalho de cada contrato. No aplicativo, o motorista escolhe uma ao iniciar a rota, e ela aparece no relatório Km por rota.
          </p>
        </div>
        {manager && (
          <Button onClick={startCreate} disabled={!unitsLoaded || activeUnits.length === 0} className="w-full sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />Nova frente de trabalho
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
          <p>{error}</p>
          <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={() => void load()}>Tentar de novo</Button>
        </div>
      )}

      <Card className="shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-slate-800">Frentes cadastradas ({loaded ? shown.length : '—'})</CardTitle>
          <div className="flex flex-col gap-2 sm:flex-row">
            {activeUnits.length > 1 && (
              <Select value={unitFilter} onValueChange={(v) => setUnitFilter((v as string) || ALL)}>
                <SelectTrigger aria-label="Filtrar por contrato" className="h-9 w-full sm:w-52"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todos os contratos</SelectItem>
                  {units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Input aria-label="Buscar frentes de trabalho" placeholder="Buscar frente ou contrato..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full text-sm sm:w-64" />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {!loaded ? (
            <div className="flex flex-col items-center p-8 text-center text-sm text-slate-500">
              <Activity className="mb-2 h-6 w-6 animate-pulse text-slate-300" />
              Carregando frentes de trabalho...
            </div>
          ) : shown.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {fronts.length > 0 ? 'Nenhuma frente de trabalho para os filtros escolhidos.' : manager ? 'Nenhuma frente de trabalho cadastrada. Toque em "Nova frente de trabalho" para começar.' : 'Nenhuma frente de trabalho cadastrada.'}
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow>
                  <TableHead>Frente de trabalho</TableHead>
                  <TableHead className="hidden sm:table-cell">Contrato</TableHead>
                  <TableHead className="hidden sm:table-cell">Situação</TableHead>
                  {manager && <TableHead className="text-right">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((front) => (
                  <TableRow key={front.id}>
                    <TableCell className="font-medium text-slate-900">
                      <div className="flex items-center">
                        <Layers className="mr-2 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        <span>{front.name}</span>
                      </div>
                      <div className="ml-6 text-xs text-slate-500 sm:hidden">{front.unit.name}{front.isActive ? '' : ' · Inativa'}</div>
                    </TableCell>
                    <TableCell className="hidden text-slate-600 sm:table-cell">{front.unit.name}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge variant="secondary" className={front.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-500'}>
                        {front.isActive ? 'Ativa' : 'Inativa'}
                      </Badge>
                    </TableCell>
                    {manager && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" title="Renomear" aria-label={`Renomear ${front.name}`} onClick={() => startEdit(front)}>
                            <Edit2 className="h-4 w-4 text-slate-500" />
                          </Button>
                          <Button variant="ghost" size="icon" title={front.isActive ? 'Desativar' : 'Reativar'} aria-label={`${front.isActive ? 'Desativar' : 'Reativar'} ${front.name}`} onClick={() => toggleActive(front)}>
                            <Power className={`h-4 w-4 ${front.isActive ? 'text-amber-600' : 'text-emerald-600'}`} />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Renomear frente de trabalho' : 'Nova frente de trabalho'}</DialogTitle>
            <DialogDescription>
              {editing ? `Contrato: ${editing.unit.name}. O nome novo vale também nas rotas já feitas.` : 'A frente pertence a um contrato. O motorista escolhe entre as frentes do contrato do veículo.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            {!editing && (
              <div className="space-y-1.5">
                <Label htmlFor="front-unit">Contrato *</Label>
                {activeUnits.length === 1 ? (
                  <p id="front-unit" className="rounded-md border bg-slate-50 px-3 py-2 text-sm text-slate-800">{activeUnits[0].name}</p>
                ) : (
                  <Select value={unitId} onValueChange={(v) => setUnitId((v as string) || '')}>
                    <SelectTrigger id="front-unit" className="w-full"><SelectValue placeholder="Escolha o contrato" /></SelectTrigger>
                    <SelectContent>{activeUnits.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
                  </Select>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="front-name">Nome da frente de trabalho *</Label>
              <Input id="front-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Coleta Norte" autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving || !canSave}>{saving ? 'Salvando...' : 'Salvar'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
