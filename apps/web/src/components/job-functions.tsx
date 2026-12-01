'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';

/** As quatro funções fixas do sistema: o valor é o que fica gravado no colaborador. */
export const BUILT_IN_FUNCTIONS = [
  { value: 'MOTORISTA', label: 'Motorista' },
  { value: 'TECNICO', label: 'Técnico de Manutenção' },
  { value: 'OPERADOR', label: 'Operador de Frota' },
  { value: 'SUPERVISOR', label: 'Supervisor Operacional' },
];

export type CustomFunction = { id: string; name: string; employees: number };

/** Funções cadastradas pelo gestor; o estado só muda quando a resposta chega. */
export function useJobFunctions() {
  const [custom, setCustom] = useState<CustomFunction[]>([]);
  const reload = useCallback(
    () =>
      api
        .get<CustomFunction[]>('/job-functions')
        .then((res) => setCustom(res.data))
        .catch(() => undefined),
    [],
  );
  useEffect(() => { void reload(); }, [reload]);
  const options = [...BUILT_IN_FUNCTIONS, ...custom.map((f) => ({ value: f.name, label: f.name }))];
  return { custom, options, reload };
}

/** Cadastrar, renomear e excluir funções (as quatro fixas não mudam). */
export function JobFunctionsDialog({ custom, onClose, onChanged }: { custom: CustomFunction[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    try {
      await api.post('/job-functions', { name });
      setName('');
      notify('Função cadastrada.', 'success');
      onChanged();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível cadastrar a função.'));
    } finally {
      setAdding(false);
    }
  }

  async function saveEdit(item: CustomFunction) {
    if (!editName.trim()) return;
    setBusy(true);
    try {
      await api.patch(`/job-functions/${item.id}`, { name: editName });
      setEditingId(null);
      notify(item.employees > 0 ? `Função renomeada (${item.employees} ${item.employees === 1 ? 'colaborador atualizado' : 'colaboradores atualizados'}).` : 'Função renomeada.', 'success');
      onChanged();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível renomear a função.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: CustomFunction) {
    const ok = await confirmAction({
      title: `Excluir "${item.name}"?`,
      message: item.employees > 0
        ? `${item.employees} ${item.employees === 1 ? 'colaborador usa' : 'colaboradores usam'} esta função. Troque a função deles antes de excluir.`
        : 'A função sai da lista. Não tem como desfazer.',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/job-functions/${item.id}`);
      notify('Função excluída.', 'success');
      onChanged();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir a função.'));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Funções dos colaboradores</DialogTitle>
          <DialogDescription>Cadastre as funções da sua empresa. Elas aparecem no cadastro dos colaboradores e na planilha de importação.</DialogDescription>
        </DialogHeader>

        <form onSubmit={add} className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Nova função (ex.: Auxiliar de pátio)" aria-label="Nome da nova função" />
          <Button type="submit" disabled={adding || !name.trim()} className="shrink-0">
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />{adding ? 'Salvando...' : 'Adicionar'}
          </Button>
        </form>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Cadastradas por você</p>
          {custom.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">Nenhuma função cadastrada ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {custom.map((item) => (
                <li key={item.id} className="flex items-center gap-2 p-2.5">
                  {editingId === item.id ? (
                    <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void saveEdit(item); }}>
                      <Input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={60} aria-label={`Novo nome de ${item.name}`} className="h-9" />
                      <Button type="submit" size="icon" className="h-9 w-9 shrink-0" disabled={busy || !editName.trim()} aria-label="Salvar nome"><Check className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" onClick={() => setEditingId(null)} aria-label="Cancelar"><X className="h-4 w-4" /></Button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">{item.employees === 0 ? 'Nenhum colaborador' : `${item.employees} ${item.employees === 1 ? 'colaborador' : 'colaboradores'}`}</p>
                      </div>
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-slate-500" aria-label={`Renomear ${item.name}`} onClick={() => { setEditingId(item.id); setEditName(item.name); }}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-rose-700" aria-label={`Excluir ${item.name}`} onClick={() => remove(item)}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Fixas do sistema</p>
          <p className="text-sm text-slate-600">{BUILT_IN_FUNCTIONS.map((f) => f.label).join(' · ')}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
