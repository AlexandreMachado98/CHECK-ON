'use client';

import { formVersionText } from '@/components/template-form-version';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { apiErrorMessage, type Template } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ROW_EDGE, Segmented } from '@/components/ops';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ClipboardCheck, Plus, Search, Edit2, Archive, Activity, LayoutList, Copy, Trash2 } from 'lucide-react';
import { UnitMultiPicker, useUnits } from '@/components/unit-picker';
import { CopyTemplateDialog, TemplateUnitsLabel } from '@/components/template-units';
import { seesAllUnits } from '@/lib/roles';
import { notify, confirmAction } from '@/components/feedback';
import { useStoredUser } from '@/lib/use-stored-user';
import { ErrorState } from '@/components/page-states';

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [show, setShow] = useState<'ACTIVE' | 'INACTIVE' | 'ALL'>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const router = useRouter();
  // Copiar modelo (ex.: para outro contrato).
  const [copyTarget, setCopyTarget] = useState<Template | null>(null);
  // Contratos: o modelo vale em todos ou só nos escolhidos (só aparece com mais de um contrato).
  const { active: units, choose: chooseUnit } = useUnits();
  const admin = seesAllUnits(useStoredUser()?.role);
  const [allUnits, setAllUnits] = useState(true);
  const [unitIds, setUnitIds] = useState<string[]>([]);

  useEffect(() => { fetchTemplates(); }, []);

  async function fetchTemplates() {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.get<Template[]>('/templates');
      setTemplates(res.data);
    } catch (error) {
      // Sem isso a tela dizia "Nenhum modelo criado", como se os modelos tivessem sumido.
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar os modelos.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      setSaving(true);
      const units = !chooseUnit ? {} : admin && allUnits ? { allUnits: true } : { allUnits: false, unitIds };
      const res = await api.post<{ id?: string }>('/templates', { name, description, ...units });
      setCreateOpen(false);
      setName(''); 
      setDescription('');
      setAllUnits(true);
      setUnitIds([]);
      // O botão diz "Iniciar construção": leva direto ao construtor, como o Copiar já faz.
      if (res.data?.id) router.push(`/dashboard/templates/${res.data.id}`);
      else fetchTemplates();
    } catch (error) {
      notify(apiErrorMessage(error, 'Erro ao criar template.'));
    } finally {
      setSaving(false);
    }
  }

  /** Exclui o modelo. Modelo já usado em inspeção não é excluído (a API explica e sugere desativar). */
  async function handleDelete(tpl: Template) {
    if (!(await confirmAction({ message: `Excluir o modelo "${tpl.name}"? Não tem como desfazer.\n\nSe ele já foi usado em inspeções, não pode ser excluído: desative-o para que não apareça mais no aplicativo.`, title: 'Excluir modelo', confirmLabel: 'Excluir', danger: true }))) return;
    try {
      await api.delete(`/templates/${tpl.id}`);
      fetchTemplates();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível excluir o modelo.'));
    }
  }

  async function handleToggle(tpl: Template) {
    if (tpl.isActive && !(await confirmAction({ title: 'Desativar modelo', message: `"${tpl.name}" deixa de aparecer no aplicativo na hora. As inspeções já feitas continuam no histórico.`, confirmLabel: 'Desativar', danger: true }))) return;
    try {
      await api.patch(`/templates/${tpl.id}`, { isActive: !tpl.isActive });
      fetchTemplates();
    } catch (error) {
      notify(apiErrorMessage(error, 'Erro ao alterar status.'));
    }
  }

  const activeCount = templates.filter((t) => t.isActive).length;
  const filteredTemplates = templates.filter(t =>
    (show === 'ALL' || (show === 'ACTIVE' ? t.isActive : !t.isActive)) && (
    t.name.toLowerCase().includes(search.toLowerCase()) ||
    (t.description && t.description.toLowerCase().includes(search.toLowerCase())))
  );

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[26px]">Modelos de checklist</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Os checklists que os motoristas respondem no aplicativo. Só os modelos ativos aparecem no app.
          </p>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          {/* O próprio Trigger vira o botão (antes era um botão dentro de outro). */}
          <DialogTrigger render={<Button className="shrink-0 shadow-sm" size="default" />}>
              <Plus className="mr-2 h-4 w-4" />
              Novo modelo
            </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Novo modelo de checklist</DialogTitle>
              <DialogDescription>
                Defina o objetivo principal desta inspeção antes de adicionar as perguntas.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="tpl-name">Nome do Modelo *</Label>
                <Input
                  id="tpl-name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tpl-desc">Descrição / Instruções</Label>
                <Input
                  id="tpl-desc"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
              {chooseUnit && (
                <UnitMultiPicker
                  idPrefix="new-template-unit"
                  units={units}
                  value={unitIds}
                  onChange={setUnitIds}
                  allowAll={admin}
                  all={allUnits}
                  onAllChange={setAllUnits}
                  label="Vale para"
                  help="O checklist só aparece no aplicativo para os veículos dos contratos marcados."
                />
              )}
              <DialogFooter className="mt-6">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button>
                <Button type="submit" disabled={saving || !name || (chooseUnit && !(admin && allUnits) && unitIds.length === 0)}>
                  {saving ? 'Criando...' : 'Iniciar construção'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Segmented label="Situação do modelo" value={show} onChange={setShow} options={[
            { value: 'ALL', label: 'Todos', count: templates.length },
            { value: 'ACTIVE', label: 'Ativos', count: activeCount },
            { value: 'INACTIVE', label: 'Inativos', count: templates.length - activeCount },
          ]} />
          <div className="flex w-full gap-2 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <Input 
                type="text" 
                aria-label="Buscar modelo"
                placeholder="Nome do modelo"

                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-sm bg-slate-50" 
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center">
              <Activity className="h-6 w-6 animate-pulse text-slate-300 mb-2" />
              Buscando modelos...
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => void fetchTemplates()} />
          ) : templates.length === 0 ? (
            <div className="py-20 px-6 text-center flex flex-col items-center bg-slate-50/30">
              <div className="h-16 w-16 bg-white rounded-full flex items-center justify-center mb-4 border border-slate-200 shadow-sm">
                <ClipboardCheck className="h-8 w-8 text-slate-500" />
              </div>
              <h3 className="text-lg font-medium text-slate-900 mb-1">Nenhum modelo criado</h3>
              <p className="text-sm text-slate-500 max-w-sm mb-5">
                Você ainda não possui checklists configurados. Crie seu primeiro modelo de inspeção.
              </p>
              <Button onClick={() => setCreateOpen(true)} className="shadow-sm">
                <Plus className="mr-2 h-4 w-4" /> Criar modelo
              </Button>
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Nenhum modelo encontrado para a busca &quot;{search}&quot;.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow>
                  <TableHead className="w-[35%]">Título do modelo</TableHead>
                  <TableHead className="w-[30%] hidden sm:table-cell">Descrição</TableHead>
                  <TableHead className="w-[15%] hidden sm:table-cell">Situação</TableHead>
                  <TableHead className="text-right w-[20%]"><span className="hidden sm:inline">Configuração</span><span className="sr-only sm:hidden">Ações</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTemplates.map((tpl) => (
                  <TableRow key={tpl.id} className={`transition-colors ${ROW_EDGE[tpl.isActive ? 'ok' : 'none']} ${tpl.isActive ? '' : 'text-slate-500'}`}>
                    <TableCell>
                      <div className="font-semibold text-slate-900 flex items-center">
                        <LayoutList className="h-4 w-4 text-slate-500 mr-2" />
                        {tpl.name}
                      </div>
                      {formVersionText(tpl) && <div className="mt-0.5 text-xs text-slate-500">Versão do checklist: {formVersionText(tpl)}</div>}
                      {chooseUnit && <div className="mt-1"><TemplateUnitsLabel template={tpl} /></div>}
                      {/* Celular: a situação embaixo do nome (a coluna fica escondida). */}
                      <div className="mt-1 sm:hidden">
                        {tpl.isActive
                          ? <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 font-medium">Ativo no app</Badge>
                          : <Badge variant="secondary" className="bg-slate-100 text-slate-500 border-slate-200 font-medium">Inativo</Badge>}
                      </div>
                      {/* {tpl.categories?.length > 0 && <div className="text-xs text-slate-500 mt-1">{tpl.categories.length} sessões configuradas</div>} */}
                    </TableCell>
                    <TableCell className="text-slate-500 text-sm hidden sm:table-cell">
                      {tpl.description || '—'}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {tpl.isActive ? (
                        <Badge className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200 font-medium shadow-sm">
                          <span className="mr-1.5 h-1.5 w-1.5 rounded-full inline-block bg-emerald-500"></span>
                          Ativo no app
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 hover:bg-slate-200 border-slate-200 font-medium shadow-sm">
                          Inativo (não aparece no app)
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1 sm:gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-medium text-slate-700 bg-white"
                          onClick={() => setCopyTarget(tpl)}
                          title="Copiar este modelo (ex.: para outro contrato)"
                        >
                          <Copy className="h-3.5 w-3.5 sm:mr-2 text-slate-500" />
                          <span className="hidden sm:inline">Copiar</span>
                          <span className="sr-only sm:hidden">Copiar modelo</span>
                        </Button>
                        <Link href={`/dashboard/templates/${tpl.id}`}>
                          <Button variant="outline" size="sm" className="h-8 text-xs font-medium text-slate-700 bg-white">
                            <Edit2 className="h-3.5 w-3.5 sm:mr-2 text-primary" />
                            <span className="hidden sm:inline">Construtor</span>
                            <span className="sr-only sm:hidden">Abrir no construtor</span>
                          </Button>
                        </Link>
                        {tpl.canEdit !== false && <Button
                          variant="ghost"
                          size="icon"
                          className={`h-8 w-8 ${tpl.isActive ? 'text-slate-500 hover:text-amber-600 hover:bg-amber-50' : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'}`}
                          onClick={() => handleToggle(tpl)}
                          title={tpl.isActive ? "Desativar: o modelo some do aplicativo" : "Ativar: o modelo volta a aparecer no aplicativo"}
                        >
                          <Archive className="h-4 w-4" />
                        </Button>}
                        {tpl.canEdit !== false && <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                          onClick={() => handleDelete(tpl)}
                          title="Excluir modelo"
                          aria-label={`Excluir modelo ${tpl.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {copyTarget && (
        <CopyTemplateDialog
          template={copyTarget}
          units={units}
          allowAll={admin}
          onClose={() => setCopyTarget(null)}
          onCopied={(copy) => {
            setCopyTarget(null);
            router.push(`/dashboard/templates/${copy.id}`);
          }}
        />
      )}
    </>
  );
}
