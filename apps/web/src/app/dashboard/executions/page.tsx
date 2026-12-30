'use client';

import { ErrorState, ClearFilters } from '@/components/page-states';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { SIGNER_LABEL, SIGNER_ROLES, SignaturePad, loadMySignature } from '@/components/signature-pad';
import type { ChecklistSignature } from '@/lib/types';
import api from '@/lib/api';
import { apiErrorMessage, type Checklist, type ChecklistAnswer, type PageResult, answerPhotoList } from '@/lib/types';
import { Pagination } from '@/components/pagination';
import { useDebounced } from '@/lib/use-debounced';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { PageHeader, ROW_EDGE, Segmented } from '@/components/ops';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ClipboardList, Search, Activity, Calendar, Car, User, Clock, ArrowRight, MessageSquare, Download, Trash2 } from 'lucide-react';
import { canManage } from '@/lib/roles';
import { getStoredUser } from '@/lib/session';
import { NC_SEVERITY, NC_STATUS } from '@/lib/status';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { photoAtWidth } from '@/lib/photo-url';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notify, confirmAction } from '@/components/feedback';
import { formatKm } from '@/lib/utils';
import { useStoredUser } from '@/lib/use-stored-user';

// useSearchParams (filtro ?assinatura=pendente vindo do Painel do dia) precisa de Suspense na página pré-renderizada.
export default function ExecutionsPage() {
  return (
    <Suspense fallback={null}>
      <Executions />
    </Suspense>
  );
}

function Executions() {
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  // Conferência do responsável: ?assinatura=pendente abre já filtrado (aviso do Painel do dia).
  const [signFilter, setSignFilter] = useState<'ALL' | 'PENDING' | 'SIGNED'>(useSearchParams().get('assinatura') === 'pendente' ? 'PENDING' : 'ALL');
  const me = useStoredUser();
  const canSign = SIGNER_ROLES.includes(me?.role ?? '');
  const [mySignature, setMySignature] = useState<string | null | undefined>(undefined);
  const [signing, setSigning] = useState(false);
  const [selectedChecklist, setSelectedChecklist] = useState<Checklist | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [pdfWorking, setPdfWorking] = useState(false);
  // Excluir inspeção: administrador e gestor (não tem como desfazer).
  const canDelete = canManage(me?.role);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    const checklist = selectedChecklist;
    if (!checklist) return;
    const when = checklist.completedAt || checklist.startedAt;
    const label = `${checklist.vehicle?.plate ?? 'veículo'} · ${when ? format(new Date(when), "dd/MM/yyyy 'às' HH:mm") : ''}`;
    const ok = (await confirmAction({ message: `Excluir a inspeção ${label}?\n\nSerão apagadas as respostas, as fotos, a assinatura e as NCs abertas por ela. ` +
        'A situação do veículo é recalculada. Não tem como desfazer.', title: 'Excluir inspeção', confirmLabel: 'Excluir', danger: true }));
    if (!ok) return;
    setDeleting(true);
    try {
      await api.delete(`/checklists/${checklist.id}`);
      setSelectedChecklist(null);
      await fetchChecklists();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível excluir a inspeção.'));
    } finally {
      setDeleting(false);
    }
  }

  /** PDF da inspeção aberta (gerado no navegador, com as fotos). */
  async function handleDownloadPdf() {
    if (!selectedChecklist?.answers) return;
    setPdfWorking(true);
    try {
      const { downloadChecklistPdf } = await import('@/lib/checklist-pdf');
      const user = getStoredUser();
      await downloadChecklistPdf(selectedChecklist, { companyName: user?.tenantName, generatedBy: user?.name });
    } catch (error) {
      console.error('Falha ao gerar o PDF', error);
      notify('Não foi possível gerar o PDF desta inspeção. Tente de novo.');
    } finally {
      setPdfWorking(false);
    }
  }
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const debouncedSearch = useDebounced(search);
  const PAGE_SIZE = 50;

  // Nova busca ou filtro volta para a primeira página, já nesta renderização: assim a busca sai
  // uma vez só, na página 1 (antes saía também a página antiga, que podia chegar depois).
  const filterKey = `${debouncedSearch}|${statusFilter}|${signFilter}`;
  const [pageFilterKey, setPageFilterKey] = useState(filterKey);
  if (pageFilterKey !== filterKey) {
    setPageFilterKey(filterKey);
    setPage(1);
  }

  useEffect(() => {
    fetchChecklists();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, statusFilter, signFilter]);

  async function fetchChecklists() {
    try {
      setLoading(true);
      setLoadError('');
      // Lista paginada e filtrada no servidor; as respostas de cada inspeção vêm só nos detalhes.
      const res = await api.get<PageResult<Checklist>>('/checklists', {
        params: { page, pageSize: PAGE_SIZE, search: debouncedSearch.trim() || undefined, status: statusFilter, signature: signFilter },
      });
      setChecklists(res.data.items);
      setTotal(res.data.total);
    } catch (error) {
      console.error('Falha ao buscar checklists', error);
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar as inspeções.'));
    } finally {
      setLoading(false);
    }
  }

  function getStatusBadge(status: string) {
    switch (status) {
      case 'IN_PROGRESS':
        return <Badge className="bg-amber-50 text-amber-700 hover:bg-amber-100 border-amber-200">Em andamento</Badge>;
      case 'COMPLETED':
      case 'SYNCED':
        return <Badge className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200">Finalizado</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  }

  const filteredChecklists = checklists;
  const hasFilters = !!debouncedSearch.trim() || statusFilter !== 'ALL' || signFilter !== 'ALL';
  const signedByMe = (c: Checklist | null) => !!c?.signatures?.some((x) => x.userId === me?.id);

  /** Conferência: assina com a assinatura salva (se não tiver, cadastra ali mesmo). */
  async function handleSign() {
    const c = selectedChecklist;
    if (!c) return;
    setSigning(true);
    try {
      const { data } = await api.post<ChecklistSignature[]>(`/checklists/${c.id}/sign`);
      setSelectedChecklist({ ...c, signatures: data });
      notify('Checklist assinado.', 'success');
      void fetchChecklists();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível assinar.'));
    } finally {
      setSigning(false);
    }
  }

  async function openDetails(checklist: Checklist) {
    if (canSign && mySignature === undefined) loadMySignature().then((s) => setMySignature(s.signatureUrl)).catch(() => setMySignature(null));
    setSelectedChecklist(checklist);
    setDetailError('');
    setDetailLoading(true);
    try {
      const res = await api.get<Checklist>(`/checklists/${checklist.id}`);
      setSelectedChecklist(res.data);
    } catch (error) {
      setDetailError(apiErrorMessage(error, 'Não foi possível carregar os itens desta inspeção.'));
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Inspeções"
        subtitle={loading ? 'Checklists feitos pelos motoristas no aplicativo.' : `${total.toLocaleString('pt-BR')} ${total === 1 ? 'inspeção' : 'inspeções'}${hasFilters ? ' com os filtros' : ''} · clique numa linha para ver os itens, as fotos e a assinatura.`}
      />

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Segmented label="Situação" value={statusFilter === 'SYNCED' ? 'COMPLETED' : statusFilter} onChange={setStatusFilter} options={[
            { value: 'ALL', label: 'Todas' },
            { value: 'IN_PROGRESS', label: 'Em andamento' },
            { value: 'COMPLETED', label: 'Finalizadas' },
          ]} />
          <Segmented label="Conferência do responsável" value={signFilter} onChange={setSignFilter} options={[
            { value: 'ALL', label: 'Conferência: todas' },
            { value: 'PENDING', label: 'Aguardando assinatura' },
            { value: 'SIGNED', label: 'Assinadas' },
          ]} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <Input 
                type="text" 
                aria-label="Buscar placa, motorista ou modelo"
                placeholder="Placa, motorista ou modelo"

                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-sm bg-slate-50" 
              />
            </div>
            <ClearFilters active={hasFilters} onClear={() => { setSearch(''); setStatusFilter('ALL'); setSignFilter('ALL'); }} />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center">
              <Activity className="h-6 w-6 animate-pulse text-slate-300 mb-2" />
              Carregando inspeções...
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={fetchChecklists} />
          ) : total === 0 && !hasFilters ? (
            <div className="py-20 px-6 text-center flex flex-col items-center bg-slate-50/30">
              <div className="h-16 w-16 bg-white rounded-full flex items-center justify-center mb-4 border border-slate-200 shadow-sm">
                <ClipboardList className="h-8 w-8 text-slate-500" />
              </div>
              <h3 className="text-lg font-medium text-slate-900 mb-1">Nenhuma inspeção registrada</h3>
              <p className="text-sm text-slate-500 max-w-sm">
                As inspeções realizadas pelos motoristas no aplicativo aparecerão aqui.
              </p>
            </div>
          ) : total === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Nenhuma inspeção encontrada para os filtros selecionados.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow>
                  <TableHead className="w-[20%]">Data / Hora</TableHead>
                  <TableHead className="w-[20%] hidden md:table-cell">Modelo</TableHead>
                  <TableHead className="w-[20%]">Veículo</TableHead>
                  <TableHead className="w-[20%] hidden xl:table-cell">Condutor</TableHead>
                  <TableHead className="w-[10%] hidden sm:table-cell">Itens NC</TableHead>
                  <TableHead className="w-[10%] hidden sm:table-cell">Status</TableHead>
                  <TableHead className="text-right w-[10%]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredChecklists.map((c) => (
                  <TableRow key={c.id} className={`cursor-pointer transition-colors ${ROW_EDGE[c.status === 'IN_PROGRESS' ? 'warn' : (c.ncCount ?? c.answers?.filter((x) => !x.isCompliant).length ?? 0) > 0 ? 'bad' : 'ok']}`} onClick={() => openDetails(c)}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium text-slate-900 flex items-center">
                          <Calendar className="h-3 w-3 mr-1.5 text-slate-500" />
                          {format(new Date(c.startedAt), "dd 'de' MMM, yyyy", { locale: ptBR })}
                        </span>
                        <span className="text-xs text-slate-500 flex items-center mt-0.5">
                          <Clock className="h-3 w-3 mr-1.5 text-slate-500" />
                          {format(new Date(c.startedAt), "HH:mm")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium text-slate-800 hidden md:table-cell">
                      {c.templateName || c.template?.name || 'Modelo não identificado'}
                      {c.formVersion && <span className="block text-xs font-normal text-slate-500">Versão do checklist: {c.formVersion}</span>}
                    </TableCell>
                    <TableCell className="min-w-0">
                      {c.vehicle ? (
                        <div className="flex items-center">
                          <Car className="h-4 w-4 mr-2 text-slate-500" />
                          <span className="plate text-[13px] text-slate-900">{c.vehicle.plate}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500 text-sm">N/D</span>
                      )}
                      {/* Celular: o que as colunas escondidas mostram, embaixo da placa. */}
                      <p className="mt-0.5 max-w-[8.5rem] truncate text-xs text-slate-500 sm:max-w-[14rem] xl:hidden">
                        {c.driver?.name}
                        {/* O modelo tem coluna própria a partir do tablet. */}
                        <span className="md:hidden">{c.driver?.name ? ' · ' : ''}{c.templateName || c.template?.name}</span>
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 sm:hidden">
                        {getStatusBadge(c.status)}
                        <SignatureLine c={c} />
                        {(() => {
                          const nc = c.ncCount ?? c.answers?.filter(a => !a.isCompliant).length ?? 0;
                          return nc > 0 ? <span className="text-xs font-semibold text-rose-700">{nc} {nc === 1 ? 'item NC' : 'itens NC'}</span> : null;
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      {c.driver ? (
                        <div className="flex items-center">
                          <User className="h-4 w-4 mr-2 text-slate-500" />
                          <span className="text-sm">{c.driver.name}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500 text-sm">N/D</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {(() => {
                        const nc = c.ncCount ?? c.answers?.filter(a => !a.isCompliant).length ?? 0;
                        return nc > 0
                          ? <span className="text-sm font-semibold text-rose-700">{nc}</span>
                          : <span className="text-sm text-slate-500">0</span>;
                      })()}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {getStatusBadge(c.status)}
                      <SignatureLine c={c} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        className="text-primary hover:text-primary hover:bg-primary/10"
                        onClick={(event) => { event.stopPropagation(); openDetails(c); }}
                      >
                        <span className="hidden xl:inline">Ver detalhes</span>
                        <span className="sr-only xl:hidden">Ver detalhes</span>
                        <ArrowRight className="h-4 w-4 ml-1" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {!loading && !loadError && (
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} noun="inspeções" />
          )}
        </CardContent>
      </Card>

      {/* Checklist Details Dialog */}
      <Dialog open={!!selectedChecklist} onOpenChange={(open) => !open && setSelectedChecklist(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
          <DialogHeader>
            <DialogTitle>Detalhes da inspeção</DialogTitle>
            <DialogDescription>
              {selectedChecklist?.templateName || selectedChecklist?.template?.name || 'Inspeção operacional'}{selectedChecklist?.formVersion ? ` (versão do checklist ${selectedChecklist.formVersion})` : ''} realizada em {selectedChecklist?.startedAt ? format(new Date(selectedChecklist.startedAt), "dd/MM/yyyy 'às' HH:mm") : '—'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            {canDelete && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDelete}
                disabled={deleting || !selectedChecklist}
                className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                title="Excluir esta inspeção"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {deleting ? 'Excluindo...' : 'Excluir'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadPdf}
              disabled={detailLoading || !!detailError || !selectedChecklist?.answers || pdfWorking}
              title="Relatório da inspeção com as respostas e as fotos"
            >
              <Download className="mr-2 h-4 w-4" />
              {pdfWorking ? 'Gerando PDF...' : 'Baixar PDF'}
            </Button>
          </div>

          {selectedChecklist && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 bg-slate-50 rounded-lg border text-sm">
                <div>
                  <span className="text-xs text-slate-500 block">Veículo</span>
                  <span className="font-semibold text-slate-800">{selectedChecklist.vehicle?.plate || '—'}</span>
                  {selectedChecklist.vehicle?.model && (
                    <span className="text-xs text-slate-500 block">{selectedChecklist.vehicle.model}</span>
                  )}
                </div>
                {selectedChecklist.odometerKm != null && (
                  <div>
                    <span className="text-xs text-slate-500 block">Km do veículo</span>
                    <span className="font-semibold text-slate-800 tabular-nums">{formatKm(selectedChecklist.odometerKm)}</span>
                  </div>
                )}
                {(selectedChecklist.syncWarning || (selectedChecklist.notices?.length ?? 0) > 0) && (
                  // Km corrigido pelo motorista no app e avisos do envio (veículo mudou de contrato etc.).
                  <div className="col-span-full rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    {selectedChecklist.syncWarning && <p>{selectedChecklist.syncWarning}</p>}
                    {selectedChecklist.notices?.filter((n) => n.kind === 'KM_INSPECAO').map((n, i) => (
                      <p key={i}>{n.userName ?? 'Motorista'} corrigiu no app em {new Date(n.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}: {n.reason}</p>
                    ))}
                  </div>
                )}
                {selectedChecklist.vehicle?.fleet && (
                  <div>
                    <span className="text-xs text-slate-500 block">Frota / contrato</span>
                    <span className="font-semibold text-slate-800">{selectedChecklist.vehicle.fleet.name}</span>
                    {selectedChecklist.vehicle.fleet.unit && (
                      <span className="text-xs text-slate-500 block">{selectedChecklist.vehicle.fleet.unit.name}</span>
                    )}
                  </div>
                )}
                <div>
                  <span className="text-xs text-slate-500 block">Condutor / Inspetor</span>
                  <span className="font-semibold text-slate-800">{selectedChecklist.driver?.name || '—'}</span>
                  {selectedChecklist.driver?.role && (
                    <span className="text-xs text-slate-500 block">{selectedChecklist.driver.role}</span>
                  )}
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Situação</span>
                  <div className="mt-1">{getStatusBadge(selectedChecklist.status)}</div>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Não conformidades</span>
                  <span className="font-semibold text-slate-800">
                    {selectedChecklist.answers
                      ? (() => {
                          // Itens "não se aplica" ficam fora da conta.
                          const applicable = selectedChecklist.answers.filter((a) => !a.notApplicable);
                          const na = selectedChecklist.answers.length - applicable.length;
                          return `${applicable.filter((a) => !a.isCompliant).length} de ${applicable.length} itens${na ? ` (${na} N/A)` : ''}`;
                        })()
                      : `${selectedChecklist.ncCount ?? 0} item(ns)`}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Concluída em</span>
                  <span className="font-semibold text-slate-800">
                    {selectedChecklist.completedAt ? format(new Date(selectedChecklist.completedAt), "dd/MM/yyyy HH:mm") : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Recebida pelo servidor</span>
                  <span className="font-semibold text-slate-800">
                    {selectedChecklist.syncedAt ? format(new Date(selectedChecklist.syncedAt), "dd/MM/yyyy HH:mm") : '—'}
                  </span>
                  {selectedChecklist.clientId && (
                    <span className="text-[11px] text-slate-500 block font-mono" title={selectedChecklist.clientId}>
                      app {selectedChecklist.clientId.slice(0, 8)}
                    </span>
                  )}
                </div>
                {selectedChecklist.deviceInfo && (
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-xs text-slate-500 block">Enviada do aparelho</span>
                    <span className="text-xs text-slate-700 break-words">{selectedChecklist.deviceInfo}</span>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-800 mb-2">Itens inspecionados</h4>
                {detailLoading ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Carregando itens da inspeção...</p>
                ) : detailError ? (
                  <p className="text-sm text-rose-700 py-4 text-center">{detailError}</p>
                ) : !selectedChecklist.answers || selectedChecklist.answers.length === 0 ? (
                  <p className="text-xs text-slate-500 italic p-4 bg-slate-50/50 rounded text-center">
                    Nenhuma resposta registrada nesta execução.
                  </p>
                ) : (
                  <div className="divide-y border rounded-lg overflow-hidden">
                    {selectedChecklist.answers.map((ans) => (
                      <div key={ans.id} className="p-3 flex items-start justify-between gap-4 text-sm bg-white">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-slate-800">
                            {ans.item?.text || 'Item de inspeção'}
                            {ans.item?.isCritical && <span className="ml-2 text-[11px] font-semibold text-rose-600">crítico</span>}
                          </p>
                          <AnswerValue answer={ans} />
                          {ans.observations && (
                            <p className="mt-1 text-xs text-slate-600 flex items-start gap-1.5">
                              <MessageSquare className="h-3.5 w-3.5 mt-0.5 text-slate-500 shrink-0" />
                              {ans.observations}
                            </p>
                          )}
                          {ans.nonConformity && (
                            <span className="inline-block mt-1.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded font-medium">
                              Abriu NC {NC_SEVERITY[ans.nonConformity.severity]?.label.toLowerCase() ?? ''} · {NC_STATUS[ans.nonConformity.status]?.label ?? ans.nonConformity.status}
                            </span>
                          )}
                          {ans.recurrentNcId && !ans.nonConformity && (
                            <span className="inline-block mt-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-medium">
                              Reincidência: somada a uma NC que já estava em tratativa
                            </span>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            title={ans.notApplicable ? 'Não se aplica: o item não existe neste veículo' : undefined}
                            className={`inline-flex px-2 py-1 rounded text-xs font-semibold ${
                              ans.notApplicable ? 'bg-slate-100 text-slate-600' : ans.isCompliant ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {ans.notApplicable ? 'N/A' : ans.isCompliant ? 'Conforme' : 'Não conforme'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-800 mb-2">Assinatura</h4>
                {selectedChecklist.signatureUrl ? (
                  <div className="rounded-lg border bg-white p-3 text-center">
                    <img src={selectedChecklist.signatureUrl} alt={`Assinatura de ${selectedChecklist.signedName ?? 'colaborador'}`} className="mx-auto h-24 w-auto max-w-full object-contain" />
                    <div className="mx-auto mt-1 w-64 max-w-full border-t border-slate-300 pt-1 text-sm font-medium text-slate-800">
                      {selectedChecklist.signedName || selectedChecklist.driver?.name}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">Sem assinatura (inspeção feita numa versão do aplicativo anterior à assinatura).</p>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-sm font-semibold text-slate-800">Conferência do responsável</h4>
                {!!selectedChecklist.signatures?.length && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {selectedChecklist.signatures.map((sg) => (
                      <div key={sg.id ?? sg.userName} className="rounded-lg border bg-white p-3 text-center">
                        {sg.imageUrl && <img src={sg.imageUrl} alt={`Assinatura de ${sg.userName}`} className="mx-auto h-20 w-auto max-w-full object-contain" />}
                        <div className="mx-auto mt-1 w-56 max-w-full border-t border-slate-300 pt-1 text-sm font-medium text-slate-800">{sg.userName}</div>
                        <p className="text-xs text-slate-500">{sg.roleLabel ?? sg.role} · {format(new Date(sg.signedAt), "dd/MM/yyyy 'às' HH:mm")}</p>
                        {sg.intact === false
                          ? <p className="mt-1 text-xs font-semibold text-rose-700">O checklist mudou depois desta assinatura.</p>
                          : sg.contentHash && <p className="mt-1 font-mono text-[10px] text-slate-400" title="Código do conteúdo assinado (SHA-256)">código {sg.contentHash.slice(0, 16)}…</p>}
                      </div>
                    ))}
                  </div>
                )}
                {!selectedChecklist.signatures?.length && <p className="text-xs text-amber-700">Aguardando a assinatura de um responsável (Supervisor, TST, gestor ou administrador).</p>}
                {canSign && selectedChecklist.status !== 'IN_PROGRESS' && !signedByMe(selectedChecklist) && !detailLoading && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    {mySignature === undefined ? <p className="text-xs text-slate-500">Carregando a sua assinatura…</p>
                      : mySignature ? (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <img src={mySignature} alt="Sua assinatura" className="h-12 w-auto max-w-[10rem] rounded border bg-white object-contain p-1" />
                            <p className="text-xs text-slate-600">Ao assinar, você confirma que conferiu este checklist. Ficam registrados seu nome, perfil, data, hora e o código do conteúdo.</p>
                          </div>
                          <Button size="sm" onClick={() => void handleSign()} disabled={signing}>{signing ? 'Assinando…' : `Assinar como ${SIGNER_LABEL[me?.role ?? ''] ?? 'responsável'}`}</Button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-slate-700">Cadastre a sua assinatura (uma vez só) para assinar a conferência:</p>
                          <SignaturePad current={null} compact onSaved={setMySignature} />
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AnswerValue({ answer }: { answer: ChecklistAnswer }) {
  const parts: string[] = [];
  if (answer.numberValue !== null && answer.numberValue !== undefined) parts.push(answer.numberValue.toLocaleString('pt-BR'));
  if (answer.textValue) parts.push(answer.textValue);
  const photos = answerPhotoList(answer);
  if (parts.length === 0 && !photos.length) return null;
  return (
    <div className="mt-1 text-sm text-slate-700">
      {parts.join(' · ')}
      {photos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {photos.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" className="block w-fit" title="Abrir foto em tamanho real">
              <img
                src={photoAtWidth(url, 320)}
                alt={`Foto ${i + 1} do item ${answer.item?.text ?? ''}`}
                loading="lazy"
                className="h-24 w-32 rounded-md border border-slate-200 object-cover"
              />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** Linha curta da conferência na lista: quem assinou ou "aguardando". */
function SignatureLine({ c }: { c: Checklist }) {
  if (c.status === 'IN_PROGRESS') return null;
  const first = c.signatures?.[0];
  return first
    ? <p className="mt-1 text-[11px] text-emerald-700" title={`Assinado por ${first.userName} em ${format(new Date(first.signedAt), 'dd/MM/yyyy HH:mm')}`}>Assinado · {first.userName.split(' ')[0]}{(c.signatures?.length ?? 0) > 1 ? ' +1' : ''}</p>
    : <p className="mt-1 text-[11px] font-medium text-amber-700">Aguardando assinatura</p>;
}
