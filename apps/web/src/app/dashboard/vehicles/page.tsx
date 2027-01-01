'use client';

import { ErrorState } from '@/components/page-states';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { matchesSearch } from '@/lib/search';
import { canManage } from '@/lib/roles';
import { MileageDialog } from './mileage-dialog';
import { getStoredUser } from '@/lib/session';
import api from '@/lib/api';
import { apiErrorMessage, type EmState, type Vehicle, type VehicleStatus } from '@/lib/types';
import { VEHICLE_STATUS, VehicleStatusBadge } from '@/lib/status';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { KpiStrip, PageHeader, ROW_EDGE, Segmented } from '@/components/ops';
import { Activity, AlertOctagon, Lock, Search, Truck, LockOpen, QrCode, Printer, FileUp, Download, Pencil, Trash2 } from 'lucide-react';
import { VehicleQrDialog, openLabelsWindow } from '@/components/vehicle-qr';
import { PassengerLabelsPrint, passengerUrl, type PassengerLabel } from '@/components/passenger-qr';
import { formatKm } from '@/lib/utils';
import { VehicleImportDialog } from '@/components/vehicle-import';
import { confirmAction, notify } from '@/components/feedback';
import { useStoredUser } from '@/lib/use-stored-user';
import { downloadSheet } from '@/lib/excel-kit';
import { EM_STATE, emExportRows, emShortText, localIsoToday } from '@/lib/electromechanical';
import { ElectromechanicalDialog } from '@/components/electromechanical-dialog';
import { VehicleEditDialog } from '@/components/vehicle-edit';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';


// useSearchParams (filtro ?em= vindo do painel) precisa de Suspense na página pré-renderizada.
export default function VehiclesPage() {
  return (
    <Suspense fallback={null}>
      <VehiclesContent />
    </Suspense>
  );
}

function VehiclesContent() {
  const manager = canManage(useStoredUser()?.role);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrVehicle, setQrVehicle] = useState<Vehicle | null>(null);
  // QR único do veículo: o endereço da página pública (o código é criado na primeira vez).
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  // Adesivos com o QR Code único de cada veículo (página pública do veículo).
  const [passengerBatch, setPassengerBatch] = useState<{ labels: PassengerLabel[]; win: Window } | null>(null);
  const [passengerLoading, setPassengerLoading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const urlSearch = useSearchParams().get('busca');
  // ?busca= vem dos links de outras telas (ex.: Vencimentos): abre já filtrado na placa.
  const [search, setSearch] = useState(urlSearch ?? '');
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | 'ALL'>('ALL');
  // Filtro da eletromecânica; o aviso do painel abre com ?em=VENCIDA (ou VENCE_EM_BREVE).
  const emFromUrl = useSearchParams().get('em');
  const [emChoice, setEmFilter] = useState<EmState | 'ALL' | null>(null);
  const emFilter: EmState | 'ALL' = emChoice ?? (emFromUrl && emFromUrl in EM_STATE ? (emFromUrl as EmState) : 'ALL');
  const [emVehicleId, setEmVehicleId] = useState<string | null>(null);
  const [editVehicle, setEditVehicle] = useState<Vehicle | null>(null);
  const [mileageVehicle, setMileageVehicle] = useState<Vehicle | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    fetchVehicles();
  }, []);

  async function fetchVehicles() {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.get<Vehicle[]>('/vehicles');
      setVehicles(res.data);
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar os veículos.'));
    } finally {
      setLoading(false);
    }
  }

  async function changeStatus(vehicle: Vehicle, status: VehicleStatus) {
    const verb = status === 'BLOQUEADO' ? 'bloquear' : 'liberar';
    const detail = status === 'BLOQUEADO'
      ? ' O veículo aparece como bloqueado no portal e no aplicativo até alguém da gestão liberar.'
      : status === 'ATENCAO' ? (vehicle._count?.ncs ?? 0) === 1 ? ' Ele tem 1 NC ativa, então fica em "Atenção" até ela ser resolvida.' : ` Ele tem ${vehicle._count?.ncs ?? 0} NCs ativas, então fica em "Atenção" até elas serem resolvidas.` : '';
    if (!(await confirmAction({ message: `Deseja ${verb} o veículo ${vehicle.plate}?${detail}`, title: status === 'BLOQUEADO' ? 'Bloquear veículo' : 'Liberar veículo', confirmLabel: status === 'BLOQUEADO' ? 'Bloquear' : 'Liberar', danger: status === 'BLOQUEADO' }))) return;
    try {
      setSavingId(vehicle.id);
      setRowError(null);
      await api.patch(`/vehicles/${vehicle.id}`, { status });
      await fetchVehicles();
    } catch (error) {
      setRowError({ id: vehicle.id, message: apiErrorMessage(error, `Não foi possível ${verb} o veículo.`) });
    } finally {
      setSavingId(null);
    }
  }

  const counts = useMemo(() => {
    const base: Record<VehicleStatus, number> = { LIBERADO: 0, ATENCAO: 0, BLOQUEADO: 0 };
    vehicles.filter(v => v.isActive).forEach(v => { base[(v.status ?? 'LIBERADO') as VehicleStatus]++; });
    return base;
  }, [vehicles]);

  const activeTotal = counts.LIBERADO + counts.ATENCAO + counts.BLOQUEADO;
  const blockedByEm = vehicles.filter((v) => v.isActive && v.status === 'BLOQUEADO' && v.electromechanical?.state === 'VENCIDA').length;
  const emAlert = vehicles.filter((v) => v.isActive && (v.electromechanical?.state === 'VENCIDA' || v.electromechanical?.state === 'VENCE_EM_BREVE')).length;
  const filtered = vehicles.filter(v => {
    // Placa sem hífen no cadastro: "abc-1234" também encontra "ABC1234".
    const found = matchesSearch(search, v.plate, v.prefix, v.brand, v.model, v.fleet?.name) || matchesSearch(search.replace(/[^a-zA-Z0-9]/g, ''), v.plate);
    const emOk = emFilter === 'ALL' || (v.electromechanical?.state ?? 'SEM_REGISTRO') === emFilter;
    return found && emOk && (statusFilter === 'ALL' || (v.status ?? 'LIBERADO') === statusFilter);
  });

  /** Exclui o veículo de vez. Com histórico, a API recusa e explica (o caminho é inativar). */
  async function removeVehicle(v: Vehicle) {
    const ok = await confirmAction({
      title: 'Excluir veículo',
      message: `Excluir ${v.plate} de vez? Só é possível se ele não tiver inspeções, rotas, abastecimentos ou outro histórico. Não tem como desfazer.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/vehicles/${v.id}`);
      notify(`Veículo ${v.plate} excluído.`, 'success');
      void fetchVehicles();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir o veículo.'));
    }
  }

  /** Abre o QR do veículo: busca (ou cria) o código da página pública. */
  async function openQr(v: Vehicle) {
    setQrVehicle(v);
    setQrUrl(null);
    try {
      const res = await api.post<PassengerLabel[]>('/driving-feedback/passenger-qr', { vehicleIds: [v.id] });
      setQrUrl(res.data[0] ? passengerUrl(res.data[0].passengerToken) : null);
    } catch (err) {
      setQrVehicle(null);
      notify(apiErrorMessage(err, 'Não foi possível gerar o QR Code.'));
    }
  }

  /** Adesivos com o QR Code dos veículos (cria os códigos que faltam). A janela abre no clique. */
  async function printPassengerQr(ids: string[]) {
    if (!ids.length) return;
    // A janela abre antes do await: depois dele o navegador bloquearia.
    const win = openLabelsWindow();
    if (!win) { notify('O navegador bloqueou a janela de impressão. Permita janelas deste site e tente de novo.'); return; }
    setPassengerLoading(true);
    try {
      const res = await api.post<PassengerLabel[]>('/driving-feedback/passenger-qr', { vehicleIds: ids });
      setPassengerBatch({ labels: res.data, win });
    } catch (err) {
      win.close();
      notify(apiErrorMessage(err, 'Não foi possível gerar os QR Codes do passageiro.'));
    } finally {
      setPassengerLoading(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Veículos"
        subtitle={`${counts.LIBERADO + counts.ATENCAO + counts.BLOQUEADO} ativos · situação calculada pelas não conformidades e pela inspeção eletromecânica`}
        actions={<>
          {manager && (
            <Button
              variant="outline"
              disabled={loading || passengerLoading || !filtered.some((v) => v.isActive)}
              title="Adesivos com o QR Code de cada veículo (motorista, rota, checklist, avaliação e sugestões), 4 por folha A4"
              onClick={() => printPassengerQr(filtered.filter((v) => v.isActive).map((v) => v.id))}
            >
              <Printer className="h-4 w-4 mr-2" />Imprimir QR Codes ({filtered.filter((v) => v.isActive).length})
            </Button>
          )}
          {manager && (
            <Button
              variant="outline"
              disabled={loading || filtered.length === 0}
              title="Planilha (.csv) com a validade do laudo eletromecânico dos veículos da lista, dos que vencem primeiro para os que vencem depois"
              onClick={() => void downloadSheet('Laudos eletromecânicos', `laudos-eletromecanicos-${localIsoToday()}.xlsx`, emExportRows(filtered))}
            >
              <Download className="h-4 w-4 mr-2" />Exportar laudos ({filtered.length})
            </Button>
          )}
          {manager && (
            <Button variant="outline" onClick={() => setImportOpen(true)} title="Cadastrar vários veículos de uma vez a partir de uma planilha">
              <FileUp className="h-4 w-4 mr-2" />Importar planilha
            </Button>
          )}
          {manager && <Link href="/dashboard/fleets">
            <Button variant="outline"><Truck className="h-4 w-4 mr-2" />Cadastrar em frotas</Button>
          </Link>}
        </>}
      />

      {/* Faixa de indicadores: cada número filtra a lista. "—" enquanto carrega (um 0 pareceria frota toda liberada). */}
      <KpiStrip items={[
        { key: 'lib', label: 'Liberados', value: loading || loadError ? '—' : counts.LIBERADO, sub: !loading && !loadError ? `de ${activeTotal}` : undefined, tone: 'ok', ratio: activeTotal ? counts.LIBERADO / activeTotal : 0, active: statusFilter === 'LIBERADO', onClick: () => setStatusFilter(statusFilter === 'LIBERADO' ? 'ALL' : 'LIBERADO'), title: VEHICLE_STATUS.LIBERADO.description },
        { key: 'ate', label: 'Atenção', value: loading || loadError ? '—' : counts.ATENCAO, sub: 'NC ativa não crítica', tone: 'warn', ratio: activeTotal ? counts.ATENCAO / activeTotal : 0, active: statusFilter === 'ATENCAO', onClick: () => setStatusFilter(statusFilter === 'ATENCAO' ? 'ALL' : 'ATENCAO'), title: VEHICLE_STATUS.ATENCAO.description },
        { key: 'blo', label: 'Bloqueados', value: loading || loadError ? '—' : counts.BLOQUEADO, sub: counts.BLOQUEADO ? [blockedByEm ? `${blockedByEm} eletromecânica` : '', counts.BLOQUEADO - blockedByEm ? `${counts.BLOQUEADO - blockedByEm} NC ou manual` : ''].filter(Boolean).join(' · ') : 'nenhum', tone: 'bad', ratio: activeTotal ? counts.BLOQUEADO / activeTotal : 0, active: statusFilter === 'BLOQUEADO', onClick: () => setStatusFilter(statusFilter === 'BLOQUEADO' ? 'ALL' : 'BLOQUEADO'), title: VEHICLE_STATUS.BLOQUEADO.description },
        { key: 'em', label: 'Eletromecânica', value: loading || loadError ? '—' : emAlert, sub: 'vencendo ou vencida', tone: emAlert ? 'warn' : 'neutral', ratio: activeTotal ? emAlert / activeTotal : 0, active: emFilter === 'VENCIDA', onClick: () => setEmFilter(emFilter === 'VENCIDA' ? 'ALL' : 'VENCIDA'), title: 'Clique para ver só os vencidos' },
      ]} />

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Segmented label="Situação" value={statusFilter} onChange={setStatusFilter} options={[
            { value: 'ALL', label: 'Todos', count: activeTotal },
            { value: 'LIBERADO', label: 'Liberados', count: counts.LIBERADO },
            { value: 'ATENCAO', label: 'Atenção', count: counts.ATENCAO },
            { value: 'BLOQUEADO', label: 'Bloqueados', count: counts.BLOQUEADO },
          ]} />
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Select value={emFilter} onValueChange={(val) => setEmFilter((val as EmState | 'ALL') || 'ALL')}>
            <SelectTrigger aria-label="Filtrar pela inspeção eletromecânica" className="h-9 text-sm bg-slate-50 sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Eletromecânica: todas</SelectItem>
              <SelectItem value="VENCIDA">Eletromecânica vencida</SelectItem>
              <SelectItem value="VENCE_EM_BREVE">Vence em até 15 dias</SelectItem>
              <SelectItem value="LIBERADA">Liberados provisoriamente</SelectItem>
              <SelectItem value="EM_DIA">Eletromecânica em dia</SelectItem>
              <SelectItem value="SEM_REGISTRO">Sem eletromecânica registrada</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <Input
              aria-label="Buscar placa, modelo ou frota"
              placeholder="Placa, modelo ou frota"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 h-9 text-sm bg-slate-50"
            />
          </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center">
              <Activity className="h-6 w-6 animate-pulse text-slate-300 mb-2" />
              Carregando veículos...
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={fetchVehicles} />
          ) : vehicles.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              <p className="mb-3">Nenhum veículo cadastrado ainda.</p>
              <Link href="/dashboard/fleets"><Button size="sm">Cadastrar o primeiro veículo</Button></Link>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              <p className="mb-3">Nenhum veículo para os filtros escolhidos.</p>
              <Button variant="outline" size="sm" onClick={() => { setSearch(''); setStatusFilter('ALL'); setEmFilter('ALL'); }}>Limpar filtros</Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/50">
                  <TableRow>
                    <TableHead>Placa</TableHead>
                    <TableHead className="hidden md:table-cell">Veículo</TableHead>
                    <TableHead className="hidden lg:table-cell">Frota</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-center hidden sm:table-cell">NCs ativas</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map(v => {
                    const status = (v.status ?? 'LIBERADO') as VehicleStatus;
                    const activeNcs = v._count?.ncs ?? 0;
                    return (
                      <TableRow key={v.id} className={`${v.isActive ? '' : 'opacity-60'} ${ROW_EDGE[status === 'BLOQUEADO' ? 'bad' : status === 'ATENCAO' ? 'warn' : 'ok']}`}>
                        <TableCell className="pl-4">
                          <span className="plate text-[13.5px] text-slate-900">{v.plate}</span>
                          {v.prefix && <span className="block text-xs text-slate-500">Prefixo {v.prefix}</span>}
                        </TableCell>
                        <TableCell className="text-sm text-slate-700 hidden md:table-cell">
                          {[v.brand, v.model].filter(Boolean).join(' ') || '—'}{v.year ? ` (${v.year})` : ''}
                          {manager ? (
                            <button type="button" onClick={() => setMileageVehicle(v)} title="Corrigir o km" className="block text-xs tabular-nums text-slate-500 underline decoration-dotted underline-offset-2 hover:text-slate-800">{v.mileage ? formatKm(v.mileage) : 'Sem km'} · corrigir</button>
                          ) : !!v.mileage && <span className="block text-xs tabular-nums text-slate-500">{formatKm(v.mileage)}</span>}
                          {!v.isActive && <span className="block text-xs text-slate-500">Inativo</span>}
                        </TableCell>
                        <TableCell className="text-sm text-slate-700 hidden lg:table-cell">{v.fleet?.name ?? '—'}</TableCell>
                        <TableCell className="whitespace-normal">
                          <VehicleStatusBadge status={status} />
                          {/* Motivo do bloqueio quando não é a eletromecânica (essa já aparece no selo abaixo). */}
                          {status === 'BLOQUEADO' && v.electromechanical?.state !== 'VENCIDA' && (
                            <span className="mt-1 block text-[11px] font-medium text-rose-700">{activeNcs > 0 ? 'Motivo: não conformidade ativa' : 'Motivo: bloqueio manual da gestão'}</span>
                          )}
                          {v.electromechanical && (
                            <button
                              type="button"
                              onClick={() => setEmVehicleId(v.id)}
                              className={`mt-1 block max-w-[14rem] rounded border px-1.5 py-0.5 text-left text-[11px] font-medium leading-tight hover:underline ${EM_STATE[v.electromechanical.state].badge}`}
                              aria-label={`Inspeção eletromecânica de ${v.plate}: ${emShortText(v.electromechanical)}`}
                            >
                              {emShortText(v.electromechanical)}
                            </button>
                          )}
                        </TableCell>
                        <TableCell className="text-center hidden sm:table-cell">
                          {activeNcs > 0 ? (
                            <Link href="/dashboard/ncs" className="inline-flex items-center gap-1 font-semibold text-rose-700 hover:underline">
                              <AlertOctagon className="h-3.5 w-3.5" />{activeNcs}
                            </Link>
                          ) : <span className="text-slate-500">0</span>}
                        </TableCell>
                        <TableCell className="text-right">
                          {/* No celular só os ícones, lado a lado (a linha não cresce); a partir do tablet, ícone e texto. */}
                          <div className="inline-flex justify-end gap-1.5 sm:flex-wrap sm:gap-2">
                          {manager && (
                            <Button size="sm" variant="outline" className="h-9 w-9 p-0 text-xs sm:h-8 sm:w-auto sm:px-3" onClick={() => setEditVehicle(v)} aria-label={`Editar ${v.plate}`} title="Editar">
                              <Pencil className="h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Editar</span>
                            </Button>
                          )}
                          {manager && (
                            <Button size="sm" variant="outline" className="h-9 w-9 p-0 text-rose-700 hover:bg-rose-50 hover:text-rose-800 sm:h-8 sm:w-8" onClick={() => removeVehicle(v)} aria-label={`Excluir ${v.plate}`} title="Excluir">
                              <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </Button>
                          )}
                          {v.isActive && manager && (
                            <Button size="sm" variant="outline" className="h-9 w-9 p-0 text-xs sm:h-8 sm:w-auto sm:px-3" onClick={() => openQr(v)} aria-label={`QR Code de ${v.plate}`} title="QR Code">
                              <QrCode className="h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">QR Code</span>
                            </Button>
                          )}
                          {status === 'BLOQUEADO' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 w-9 p-0 text-xs sm:h-8 sm:w-[6.5rem] sm:px-3"
                              disabled={savingId === v.id}
                              aria-label={`Liberar ${v.plate}`}
                              title="Liberar"
                              // Bloqueado pela eletromecânica: liberar é a liberação provisória (com justificativa).
                              onClick={() => (v.electromechanical?.state === 'VENCIDA' ? setEmVehicleId(v.id) : changeStatus(v, activeNcs > 0 ? 'ATENCAO' : 'LIBERADO'))}
                            >
                              <LockOpen className="h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Liberar</span>
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-9 w-9 p-0 text-xs text-rose-700 sm:h-8 sm:w-[6.5rem] sm:px-3" disabled={savingId === v.id} onClick={() => changeStatus(v, 'BLOQUEADO')} aria-label={`Bloquear ${v.plate}`} title="Bloquear">
                              <Lock className="h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Bloquear</span>
                            </Button>
                          )}
                          </div>
                          {rowError?.id === v.id && (
                            <p className="mt-1 max-w-xs text-left text-xs text-rose-700 sm:ml-auto" role="alert">{rowError.message}</p>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <VehicleQrDialog
        vehicle={qrVehicle}
        url={qrUrl}
        onClose={() => setQrVehicle(null)}
        onPrint={() => qrVehicle && printPassengerQr([qrVehicle.id])}
        printing={passengerLoading}
      />
      <VehicleImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={fetchVehicles} exampleFleet={vehicles.find((v) => v.fleet?.name)?.fleet?.name} />
      {passengerBatch && <PassengerLabelsPrint labels={passengerBatch.labels} company={getStoredUser()?.tenantName || ''} win={passengerBatch.win} onDone={() => setPassengerBatch(null)} />}
      {editVehicle && <VehicleEditDialog vehicle={editVehicle} onClose={() => setEditVehicle(null)} onSaved={fetchVehicles} />}
      {mileageVehicle && <MileageDialog vehicle={mileageVehicle} onClose={() => setMileageVehicle(null)} onSaved={() => { setMileageVehicle(null); void fetchVehicles(); }} />}
      {emVehicleId && <ElectromechanicalDialog vehicleId={emVehicleId} manager={manager} onClose={() => setEmVehicleId(null)} onChanged={fetchVehicles} />}
    </>
  );
}
