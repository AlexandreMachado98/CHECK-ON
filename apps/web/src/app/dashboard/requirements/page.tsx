'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, ListPlus, Plus, Scale, Search } from 'lucide-react';
import api from '@/lib/api';
import { canManage, seesAllUnits } from '@/lib/roles';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import {
  KIND_LABEL,
  SCHEDULE_STYLE,
  downloadMatrixCsv,
  downloadMatrixPdf,
  scheduleText,
  type Requirement,
  type RequirementKind,
  type RequirementMatrix,
  type RequirementSummary,
} from '@/lib/requirements';
import { useStoredUser } from '@/lib/use-stored-user';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notify } from '@/components/feedback';
import { unitLabel, useUnits } from '@/components/unit-picker';
import { RequirementFormDialog } from '@/components/requirement-form';
import { RequirementDialog, ResultBadge } from '@/components/requirement-dialog';

const ALL = 'ALL';
const COMPANY = 'COMPANY';

/** Filtros rápidos da situação, na ordem de urgência. */
const QUICK: { key: string; label: string; count: (s: RequirementSummary) => number; match: (r: Requirement) => boolean; style: string; dot: string }[] = [
  { key: 'ATRASADA', label: 'Verificação atrasada', count: (s) => s.atrasadas, match: (r) => r.schedule.state === 'ATRASADA', style: 'border-rose-200 bg-rose-50 text-rose-800', dot: 'bg-rose-500' },
  { key: 'NAO_ATENDE', label: 'Não atendem', count: (s) => s.naoAtende, match: (r) => r.lastResult === 'NAO_ATENDE', style: 'border-rose-200 bg-rose-50 text-rose-800', dot: 'bg-rose-500' },
  { key: 'PARCIAL', label: 'Atendem parcialmente', count: (s) => s.parcial, match: (r) => r.lastResult === 'PARCIAL', style: 'border-amber-200 bg-amber-50 text-amber-900', dot: 'bg-amber-500' },
  { key: 'VENCE_EM_BREVE', label: 'Verificar em breve', count: (s) => s.venceEmBreve, match: (r) => r.schedule.state === 'VENCE_EM_BREVE', style: 'border-amber-200 bg-amber-50 text-amber-900', dot: 'bg-amber-500' },
  { key: 'NAO_VERIFICADO', label: 'Não verificados', count: (s) => s.naoVerificado, match: (r) => !r.lastResult, style: 'border-slate-200 bg-white text-slate-700', dot: 'bg-slate-400' },
  { key: 'ATENDE', label: 'Atendem', count: (s) => s.atende, match: (r) => r.lastResult === 'ATENDE', style: 'border-emerald-200 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' },
  { key: 'ACOES', label: 'Com ação aberta', count: (s) => s.acoesAbertas, match: (r) => (r.openActions?.length ?? 0) > 0, style: 'border-sky-200 bg-sky-50 text-sky-900', dot: 'bg-sky-500' },
];

export default function RequirementsPage() {
  const user = useStoredUser();
  const manager = canManage(user?.role);
  const admin = seesAllUnits(user?.role);
  const { active: units } = useUnits();
  const [matrix, setMatrix] = useState<RequirementMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quick, setQuick] = useState<string>(ALL);
  const [kind, setKind] = useState<RequirementKind | typeof ALL>(ALL);
  const [unitFilter, setUnitFilter] = useState(ALL);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ requirement?: Requirement } | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Estado só muda quando a resposta chega.
  const load = useCallback(
    () =>
      api
        .get<RequirementMatrix>('/requirements')
        .then((res) => {
          setMatrix(res.data);
          setError('');
        })
        .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a matriz de requisitos.')))
        .finally(() => setLoading(false)),
    [],
  );
  useEffect(() => { void load(); }, [load]);

  const items = useMemo(() => {
    const rule = QUICK.find((q) => q.key === quick);
    return (matrix?.items ?? []).filter(
      (r) =>
        (!rule || rule.match(r)) &&
        (kind === ALL || r.kind === kind) &&
        (unitFilter === ALL || (unitFilter === COMPANY ? r.unitId === null : r.unitId === unitFilter)) &&
        matchesSearch(search, r.title, r.source, r.responsible, r.unit?.name),
    );
  }, [matrix, quick, kind, unitFilter, search]);

  const filtered = quick !== ALL || kind !== ALL || unitFilter !== ALL || search.trim() !== '';
  const filterText = [
    unitFilter === COMPANY ? 'Requisitos da empresa toda' : unitFilter !== ALL ? `Frente: ${units.find((u) => u.id === unitFilter)?.name ?? ''}` : null,
    kind !== ALL ? `Tipo: ${KIND_LABEL[kind]}` : null,
    quick !== ALL ? QUICK.find((q) => q.key === quick)?.label : null,
    search.trim() ? `Busca: "${search.trim()}"` : null,
  ].filter(Boolean).join(' · ');

  /** Resumo do que está sendo exportado (com filtro, recalculado sobre as linhas da tela). */
  function exportSummary(rows: Requirement[]): RequirementSummary {
    if (!filtered && matrix) return matrix.summary;
    const actions = rows.flatMap((r) => r.openActions ?? []);
    return {
      total: rows.length,
      atende: rows.filter((r) => r.lastResult === 'ATENDE').length,
      parcial: rows.filter((r) => r.lastResult === 'PARCIAL').length,
      naoAtende: rows.filter((r) => r.lastResult === 'NAO_ATENDE').length,
      naoVerificado: rows.filter((r) => !r.lastResult).length,
      atrasadas: rows.filter((r) => r.schedule.state === 'ATRASADA').length,
      venceEmBreve: rows.filter((r) => r.schedule.state === 'VENCE_EM_BREVE').length,
      acoesAbertas: actions.length,
      acoesAtrasadas: actions.filter((a) => a.overdue).length,
    };
  }

  async function exportAs(type: 'pdf' | 'csv') {
    const context = { companyName: user?.tenantName, generatedBy: user?.name, filterText: filterText || null };
    setExporting(true);
    try {
      if (type === 'pdf') await downloadMatrixPdf(items, exportSummary(items), context);
      else downloadMatrixCsv(items, exportSummary(items), context);
    } catch {
      notify('Não foi possível gerar o arquivo. Tente de novo.');
    } finally {
      setExporting(false);
    }
  }

  const empty = matrix !== null && matrix.items.length === 0;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Requisitos legais e contratuais</h1>
          <p className="mt-1 text-sm text-slate-500">Matriz do que a empresa precisa cumprir, com verificação periódica, evidência e ação corretiva.</p>
        </div>
        {!empty && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => exportAs('pdf')} disabled={exporting || loading}><FileDown className="mr-2 h-4 w-4" aria-hidden="true" /> PDF</Button>
            <Button variant="outline" onClick={() => exportAs('csv')} disabled={exporting || loading}><FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" /> Planilha</Button>
            {manager && <Button variant="outline" onClick={() => setSuggestOpen(true)}><ListPlus className="mr-2 h-4 w-4" aria-hidden="true" /> Sugeridos</Button>}
            {manager && <Button onClick={() => setForm({})}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Novo requisito</Button>}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
          <p>{error}</p>
          <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={() => { setLoading(true); void load(); }}>Tentar de novo</Button>
        </div>
      )}

      {empty ? (
        <Card className="border-dashed shadow-sm">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <Scale className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">A matriz ainda está vazia</h2>
            <p className="max-w-lg text-sm text-slate-600">
              Liste o que a empresa precisa cumprir por lei (CTB, Lei do Motorista, NRs) e pelos contratos com os clientes. Cada requisito tem responsável e
              periodicidade; o portal avisa quando a verificação vence e guarda as evidências para a auditoria.
            </p>
            {manager ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={() => setSuggestOpen(true)}><ListPlus className="mr-2 h-4 w-4" aria-hidden="true" /> Começar com os requisitos sugeridos</Button>
                <Button variant="outline" onClick={() => setForm({})}>Cadastrar um requisito</Button>
              </div>
            ) : (
              <p className="text-sm text-slate-500">O gestor ou o administrador monta a matriz.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar por situação">
            {QUICK.map((q) => {
              const count = matrix ? q.count(matrix.summary) : 0;
              if (count === 0 && quick !== q.key && q.key !== 'ATENDE') return null;
              const on = quick === q.key;
              return (
                <button
                  key={q.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setQuick(on ? ALL : q.key)}
                  className={`inline-flex items-center rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${on ? 'border-slate-900 bg-slate-900 text-white' : `${q.style} hover:border-slate-400`}`}
                >
                  <span className={`mr-2 h-2 w-2 rounded-full ${q.dot}`} aria-hidden="true" />
                  {q.label}
                  <span className="ml-2 font-bold tabular-nums">{loading ? '—' : count}</span>
                </button>
              );
            })}
          </div>

          <Card className="shadow-sm">
            <CardHeader className="flex flex-col gap-3 border-b lg:flex-row lg:items-center lg:justify-between">
              <CardTitle className="text-base font-semibold text-slate-800">
                Requisitos ({loading ? '—' : items.length}{filtered && matrix ? ` de ${matrix.items.length}` : ''})
              </CardTitle>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar requisito, fonte ou responsável" aria-label="Buscar requisitos" className="h-9 pl-8 sm:w-64" />
                </div>
                <Select value={kind} onValueChange={(v) => setKind((v as RequirementKind) || ALL)}>
                  <SelectTrigger aria-label="Filtrar por tipo" className="h-9 sm:w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Legais e contratuais</SelectItem>
                    <SelectItem value="LEGAL">Só legais</SelectItem>
                    <SelectItem value="CONTRATUAL">Só contratuais</SelectItem>
                  </SelectContent>
                </Select>
                {units.length > 0 && (
                  <Select value={unitFilter} onValueChange={(v) => setUnitFilter((v as string) || ALL)}>
                    <SelectTrigger aria-label="Filtrar por frente de trabalho" className="h-9 sm:w-48"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Todas as frentes</SelectItem>
                      <SelectItem value={COMPANY}>Empresa toda</SelectItem>
                      {units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {loading ? (
                <p className="p-8 text-center text-sm text-slate-500">Carregando...</p>
              ) : items.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">Nenhum requisito com estes filtros.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Requisito</TableHead>
                      <TableHead className="hidden md:table-cell">Responsável</TableHead>
                      <TableHead className="hidden sm:table-cell">Atendimento</TableHead>
                      <TableHead className="hidden lg:table-cell">Verificação</TableHead>
                      <TableHead className="hidden text-right sm:table-cell"><span className="sr-only">Ações</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((r) => {
                      const actions = r.openActions ?? [];
                      const late = actions.filter((a) => a.overdue).length;
                      return (
                        <TableRow key={r.id}>
                          <TableCell className="whitespace-normal">
                            <button type="button" onClick={() => setOpenId(r.id)} className="text-left font-medium text-slate-900 hover:underline">{r.title}</button>
                            <span className="block text-xs text-slate-500">{KIND_LABEL[r.kind]} · {r.source}</span>
                            <span className="block text-xs text-slate-500">{r.unit ? unitLabel(r.unit) : 'Empresa toda'}</span>
                            {actions.length > 0 && (
                              <span className={`block text-xs font-medium ${late ? 'text-rose-700' : 'text-sky-800'}`}>
                                {actions.length} {actions.length === 1 ? 'ação corretiva aberta' : 'ações corretivas abertas'}{late ? ` (${late} atrasada${late > 1 ? 's' : ''})` : ''}
                              </span>
                            )}
                            {/* No celular, situação e botão ficam embaixo dos dados. */}
                            <span className="mt-2 flex flex-wrap items-center gap-2 sm:hidden">
                              <ResultBadge result={r.lastResult} />
                              <span className={`text-xs ${SCHEDULE_STYLE[r.schedule.state]}`}>{scheduleText(r)}</span>
                            </span>
                            <span className="mt-2 block sm:hidden">
                              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpenId(r.id)} aria-label={`Abrir ${r.title}`}>{manager ? 'Verificar' : 'Abrir'}</Button>
                            </span>
                          </TableCell>
                          <TableCell className="hidden whitespace-normal text-sm text-slate-700 md:table-cell">{r.responsible}</TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <ResultBadge result={r.lastResult} />
                            <span className={`mt-1 block whitespace-normal text-xs lg:hidden ${SCHEDULE_STYLE[r.schedule.state]}`}>{scheduleText(r)}</span>
                          </TableCell>
                          <TableCell className={`hidden whitespace-normal text-sm lg:table-cell ${SCHEDULE_STYLE[r.schedule.state]}`}>{scheduleText(r)}</TableCell>
                          <TableCell className="hidden text-right sm:table-cell">
                            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpenId(r.id)} aria-label={`Abrir ${r.title}`}>{manager ? 'Verificar' : 'Abrir'}</Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {openId && (
        <RequirementDialog
          requirementId={openId}
          manager={manager}
          onClose={() => setOpenId(null)}
          onChanged={load}
          onEdit={(requirement) => { setOpenId(null); setForm({ requirement }); }}
        />
      )}
      {form && <RequirementFormDialog requirement={form.requirement} units={units} allowAll={admin} onClose={() => setForm(null)} onSaved={load} />}
      {suggestOpen && <SuggestDialog units={units} allowAll={admin} defaultResponsible={user?.name ?? ''} onClose={() => setSuggestOpen(false)} onDone={load} />}
    </>
  );
}

/** Inclui na matriz os requisitos sugeridos que ainda faltam (na empresa toda ou numa frente). */
function SuggestDialog({ units, allowAll, defaultResponsible, onClose, onDone }: { units: { id: string; name: string; client?: string | null }[]; allowAll: boolean; defaultResponsible: string; onClose: () => void; onDone: () => void }) {
  const [unitId, setUnitId] = useState<string>(allowAll ? ALL : units[0]?.id ?? ALL);
  const [responsible, setResponsible] = useState(defaultResponsible);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.post<{ created: number }>('/requirements/suggested', { responsible: responsible.trim(), ...(unitId !== ALL ? { unitId } : {}) });
      notify(res.data.created ? `${res.data.created} ${res.data.created === 1 ? 'requisito incluído' : 'requisitos incluídos'} na matriz. Confira as fontes e ajuste.` : 'Os requisitos sugeridos já estão na matriz.', 'success');
      onDone();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível incluir os requisitos sugeridos.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Requisitos sugeridos para frota</DialogTitle>
          <DialogDescription>
            CNH, exame toxicológico, jornada do motorista, licenciamento, equipamentos obrigatórios, ASO e PGR, mais os contratuais mais comuns (eletromecânica, checklist diário,
            manutenção e treinamentos), já ligados aos indicadores do CHECK-ON. Entram só os que faltam, com a 1ª verificação para hoje. Confira as fontes com o jurídico ou o SESMT e
            informe o número do contrato e a cláusula.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sg-unit">Frente de trabalho / contrato</Label>
            <Select value={unitId} onValueChange={(v) => setUnitId((v as string) || ALL)}>
              <SelectTrigger id="sg-unit" className="w-full"><SelectValue placeholder="Escolha a frente" /></SelectTrigger>
              <SelectContent>
                {allowAll && <SelectItem value={ALL}>Empresa toda</SelectItem>}
                {units.map((u) => <SelectItem key={u.id} value={u.id}>{unitLabel(u)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sg-resp">Responsável pelos requisitos</Label>
            <Input id="sg-resp" value={responsible} maxLength={120} onChange={(e) => setResponsible(e.target.value)} placeholder="Nome ou cargo (dá para mudar em cada um depois)" required />
          </div>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving || responsible.trim().length < 2 || (!allowAll && unitId === ALL)}>{saving ? 'Incluindo...' : 'Incluir na matriz'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
