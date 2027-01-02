'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eraser, History, Repeat, Sparkles, Tags, UserCog, UserPlus, ChevronDown, ChevronLeft, ChevronRight, Printer, Scale, Search, MoreHorizontal, FileSpreadsheet } from 'lucide-react';
import api from '@/lib/api';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import { confirmAction, notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScheduleSheet, shiftCodes, type WorkScale } from './sheet';
import { LegendDialog, ShiftDialog, VehicleDialog } from './grid-edits';
import { FrontDialog } from './front';
import { CoverDialog, ExtraShiftsPanel } from './extra-shifts';
import { ReliefDialog } from './relief';
import { AutoDialog } from './auto';
import { ClearDialog, RestoreDialog } from './clear-restore';
import { PublicationBar } from './publication';
import { WorkDaysDialog } from './work-days';
import { localIsoToday } from '@/lib/electromechanical';
import { KIND_LABEL, customColor, isCustomCode, shownCode, type DayMark, type LegendItem } from '@/lib/schedule-legend';
import { useStoredUser } from '@/lib/use-stored-user';
import { IssueList, legalRiskOf, useLegalRisk, type LegalIssue, type LegalRule } from './legal';
import { ErrorBanner } from '@/components/page-states';

interface Cell { code?: string | null; vehicle: string | null; vehicleId: string | null; front: string | null; workFrontId: string | null; destination: string | null; notes: string | null; start: string | null; end: string | null; breakStart?: string | null; breakEnd?: string | null; risk: string | null }
interface MonthData { month: string; days: string[]; rows: { driver: { id: string; name: string; matricula: string | null; workScale?: string | null; isRelief?: boolean }; days: Record<string, Cell>; marks?: Record<string, DayMark>; issues: LegalIssue[] }[]; rules: LegalRule[]; vehicles: Options['vehicles']; fronts: Options['fronts']; units: { id: string; name: string }[]; scales: WorkScale[]; monthLimit: number; legend?: LegendItem[] }
/** Dia de um colaborador na grade. [prefill]: vindo de "Cobrir falta" (o dia ainda não foi gravado). */
/** Jornada mais usada nos dias do mês (a escala automática começa com ela). */
function usualShift(cells: Cell[]): { start: string; end: string } | null {
  const count = new Map<string, number>();
  for (const c of cells) if (c.start && c.end) count.set(`${c.start}-${c.end}`, (count.get(`${c.start}-${c.end}`) ?? 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!best) return null;
  const [start, end] = best.split('-');
  return { start, end };
}

interface CellEdit { driver: { id: string; name: string }; day: string; cell: Cell | null; prefill?: boolean; marks?: Record<string, DayMark> }
interface Options { vehicles: { id: string; label: string; unitId: string }[]; fronts: { id: string; name: string; unitId: string }[]; legend?: LegendItem[] }

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
};
const monthTitle = (month: string) => {
  const text = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Escala do mês: grade de motoristas por dia (o veículo de cada dia) e, por motorista, "Definir no mês" para aplicar
 * veículo, frente e destino aos dias da semana escolhidos. Clicar num dia abre a escala daquele dia.
 */
export function MonthView({ initialMonth }: { initialMonth: string }) {
  const [month, setMonth] = useState(initialMonth);
  const company = useStoredUser()?.tenantName;
  const [data, setData] = useState<MonthData | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  // Grade limpa: só quem tem escala no mês. O gestor inclui um colaborador de cada vez (fica guardado neste navegador
  // até ele ganhar dias na escala).
  const [addedStore, setAddedStore] = useState<Record<string, string[]>>({});
  const [adding, setAdding] = useState(false);
  // Edição pela grade: FROTA PLACA, TURNO e legenda. A coluna FROTA PLACA pode ficar escondida (guardado no navegador).
  type LinePeople = { id: string; name: string; scheduled: boolean }[];
  const [plateEdit, setPlateEdit] = useState<LinePeople | null>(null);
  const [periodEdit, setPeriodEdit] = useState<LinePeople | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [hidePlate, setHidePlate] = useState(() => {
    try { return localStorage.getItem('escala.semPlaca') === '1'; } catch { return false; }
  });
  const toggleHidePlate = () => setHidePlate((h) => {
    try { localStorage.setItem('escala.semPlaca', h ? '0' : '1'); } catch {}
    return !h;
  });
  const linePeople = (rows: { driver: { id: string; name: string; isRelief?: boolean }; days: Record<string, unknown> }[]): LinePeople =>
    rows.filter((r) => !r.driver.isRelief).map((r) => ({ id: r.driver.id, name: r.driver.name, scheduled: Object.keys(r.days).length > 0 }));
  const added = useMemo(() => new Set(addedStore[month] ?? readAdded(month)), [addedStore, month]);
  const saveAdded = (next: Set<string>) => {
    setAddedStore((all) => ({ ...all, [month]: [...next] }));
    try { localStorage.setItem(`escala.incluidos.${month}`, JSON.stringify([...next])); } catch {}
  };
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  // Dias de trabalho no calendário (padrão) ou a mesma escala por dia da semana.
  const [byWeekday, setByWeekday] = useState(false);
  // Um dia de um motorista, editado direto na grade.
  const [cellEdit, setCellEdit] = useState<CellEdit | null>(null);
  const [covering, setCovering] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [reliefOpen, setReliefOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const legal = useLegalRisk();

  /** Segue o ciclo de cada motorista do mês anterior (5x1, 1x1, semana...) nos dias ainda vazios deste mês. */
  /** Baixa a escala do mês em planilha (.xlsx), com as siglas e as cores da grade. */
  async function downloadSheet() {
    if (!data) return;
    try {
      const { downloadScheduleXlsx } = await import('@/lib/schedule-excel');
      await downloadScheduleXlsx(data, company);
    } catch (err) {
      console.error(err);
      notify('Não foi possível gerar a planilha. Tente de novo.', 'error');
    }
  }

  async function continuePrevious() {
    const prev = monthTitle(shiftMonth(month, -1)).toLowerCase();
    const ok = await confirmAction({
      title: 'Continuar a escala do mês anterior',
      message: `Cada motorista segue o ciclo que tinha em ${prev}, sem quebrar a contagem (ex.: o 5x1 continua de onde parou). Só os dias vazios de ${monthTitle(month).toLowerCase()} são preenchidos; o que já está na escala não muda. Quem ficaria fora da lei fica de fora, para ajustar à mão.`,
      confirmLabel: 'Continuar',
    });
    if (!ok) return;
    setContinuing(true);
    try {
      type Result = { drivers: number; days: number; blocked: { id: string; name: string; issues: LegalIssue[] }[]; rules: LegalRule[]; offScale?: { id: string; name: string; scale: string }[] };
      const r = (await api.post<Result>('/assignments/continue', { month })).data;
      let days = r.days;
      let drivers = r.drivers;
      let left = r.blocked;
      if (left.length) {
        // Quem sairia da lei: mostra os riscos e as leis; continua só se o gestor assumir, com justificativa.
        const names = left.map((b) => b.name).join(', ');
        const issues = left.flatMap((b) => b.issues.map((i) => ({ ...i, message: `${b.name} — ${i.message}` })));
        const note = await legal.ask({ code: 'LEGAL_RISK', message: 'Continuar o ciclo do mês anterior deixa estes motoristas fora da lei.', issues, rules: r.rules }, names);
        if (note) {
          const again = (await api.post<Result>('/assignments/continue', { month, driverIds: left.map((b) => b.id), acceptRisk: true, riskNote: note })).data;
          days += again.days;
          drivers += again.drivers;
          left = again.blocked;
        }
      }
      if (!days && !left.length) notify(`Nada a continuar: ninguém tinha escala em ${prev} ou os dias já estão preenchidos.`);
      else notify(`${days} ${days === 1 ? 'dia preenchido' : 'dias preenchidos'} para ${drivers} ${drivers === 1 ? 'motorista' : 'motoristas'}.${left.length ? ` Ficaram de fora: ${left.map((b) => b.name).join(', ')}.` : ''}`, left.length ? 'info' : 'success');
      // Quem no mês anterior trabalhou fora da escala cadastrada não é copiado (a bagunça não passa adiante).
      if (r.offScale?.length) notify(`Não continuados porque o mês anterior não seguiu a escala cadastrada: ${r.offScale.map((o) => `${o.name} (${o.scale.replace('X', 'x')})`).join(', ')}. Use a Escala automática para eles.`, 'info');
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível continuar a escala.'));
    } finally {
      setContinuing(false);
      // Mesmo com erro no meio (ex.: no segundo envio), parte pode ter sido gravada: a grade sempre recarrega.
      void load();
    }
  }
  // Escolha da escala (5X2, 12X36...) dos motoristas de um bloco da grade.
  const [scaleEdit, setScaleEdit] = useState<{ drivers: { id: string; name: string; workScale?: string | null }[]; current: string } | null>(null);
  const [routeEdit, setRouteEdit] = useState<{ drivers: { id: string; name: string; scheduled: boolean }[]; route: string } | null>(null);
  const [openIssues, setOpenIssues] = useState<string | null>(null);
  const [showLaws, setShowLaws] = useState(false);
  const [laws, setLaws] = useState<{ rules: LegalRule[]; notes: { title: string; text: string }[] } | null>(null);
  const toggleLaws = () => {
    if (!laws) api.get('/assignments/rules').then((res) => setLaws(res.data)).catch(() => notify('Não foi possível carregar as leis.'));
    setShowLaws((v) => !v);
  };

  const load = useCallback(() => {
    return api
      .get<MonthData>('/assignments/month', { params: { month } })
      .then((res) => {
        setData(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a escala do mês.')));
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => matchesSearch(search, r.driver.name, r.driver.matricula)), [data, search]);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
            <p className="w-40 text-center text-sm font-semibold text-slate-900">{monthTitle(month)}</p>
            <Button variant="outline" size="icon" aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight className="h-4 w-4" /></Button>
          </div>
          <Button size="sm" onClick={() => setAdding(true)} disabled={!data}>
            <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />Incluir colaborador
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCovering(true)} disabled={!data}>
            <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />Cobrir falta
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAutoOpen(true)} disabled={!data}>
            <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Escala automática
          </Button>
          {/* Ações de uso ocasional num menu, para a barra não virar duas linhas de botões. */}
          <div className="relative">
            <Button variant="outline" size="sm" onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} aria-haspopup="menu" disabled={!data && !moreOpen}>
              <MoreHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />Mais ações<ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            {moreOpen && (
              <>
                <div className="fixed inset-0 z-30" aria-hidden="true" onClick={() => setMoreOpen(false)} />
                <div role="menu" className="absolute left-0 top-9 z-40 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                  {[
                    { label: 'Legenda e siglas (férias, atestado…)', icon: Tags, run: () => setLegendOpen(true), off: !data },
                    { label: 'Imprimir a escala do mês', icon: Printer, run: () => window.open(`/imprimir/escala?month=${month}`, '_blank') },
                    { label: 'Baixar planilha (Excel)', icon: FileSpreadsheet, run: downloadSheet, off: !data },
                    { label: continuing ? 'Continuando…' : 'Continuar do mês anterior', icon: Repeat, run: continuePrevious, off: !data || continuing },
                    { label: 'Folguistas', icon: UserCog, run: () => setReliefOpen(true), off: !data },
                    { label: 'Restaurar escala (cópias)', icon: History, run: () => setRestoreOpen(true), off: !data },
                    { label: 'Limpar escala', icon: Eraser, run: () => setClearOpen(true), off: !data, danger: true },
                  ].map((a) => (
                    <button key={a.label} type="button" role="menuitem" disabled={a.off} onClick={() => { setMoreOpen(false); void a.run(); }}
                      className={`flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm disabled:opacity-50 ${a.danger ? 'border-t border-slate-100 text-rose-700 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}>
                      <a.icon className="h-4 w-4 shrink-0" aria-hidden="true" />{a.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="relative w-full sm:ml-auto sm:w-60">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <Input className="pl-8" placeholder="Buscar motorista ou matrícula" aria-label="Motorista ou matrícula" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">Clique num dia para definir o turno, o veículo e o destino (ou folga). Clique no nome para ajustar os dias de trabalho do mês (trabalho ou folga, dia a dia ou pelo ciclo da escala); na coluna ESCALA, para escolher a escala.</p>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={!hidePlate} onChange={toggleHidePlate} />Mostrar frota e placa
          </label>
        </div>
      </div>

      <PublicationBar month={month} monthLabel={monthTitle(month).toLowerCase()} />
      {data && <ExtraShiftsPanel options={data} onChanged={() => void load()} />}

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <Card>
        <CardContent className="p-2 sm:p-3">
          {!data ? (
            <p className="p-4 text-sm text-slate-500">{error ? 'A escala aparece aqui assim que carregar.' : 'Carregando…'}</p>
          ) : !rows.length ? (
            <p className="p-4 text-sm text-slate-500">{search.trim() ? 'Nenhum motorista com essa busca.' : 'Nenhum motorista cadastrado. Cadastre os motoristas em Colaboradores.'}</p>
          ) : !rows.some((r) => Object.keys(r.days).length > 0 || Object.keys(r.marks ?? {}).length > 0 || added.has(r.driver.id)) ? (
            // A grade só mostra quem tem dias no mês (ou foi incluído): sem ninguém, no lugar da planilha vazia, o que fazer.
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-base font-semibold text-slate-900">{search.trim() ? 'Ninguém com essa busca tem escala no mês.' : `Ninguém tem escala em ${monthTitle(month).toLowerCase()} ainda.`}</p>
              <p className="max-w-lg text-sm text-slate-600">
                {data.rows.length.toLocaleString('pt-BR')} {data.rows.length === 1 ? 'motorista pode' : 'motoristas podem'} entrar na escala. A escala automática preenche o mês seguindo a escala de cada um (5x2, 12x36…) e confere a lei antes de gravar.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" onClick={() => setAutoOpen(true)}><Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Escala automática</Button>
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}><UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />Incluir colaborador</Button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <ScheduleSheet
                data={{ ...data, rows }}
                company={company}
                include={added}
                hidePlate={hidePlate}
                onPlate={(rows) => setPlateEdit(linePeople(rows))}
                onPeriod={(rows) => setPeriodEdit(linePeople(rows))}
                onEditLegend={() => setLegendOpen(true)}
                onDriver={(row) => setEditing(row.driver)}
                onRoute={(rows, route) => setRouteEdit({ drivers: rows.filter((r) => !r.driver.isRelief).map((r) => ({ ...r.driver, scheduled: Object.keys(r.days).length > 0 })), route })}
                onScale={(rows, current) => setScaleEdit({ drivers: rows.map((r) => r.driver), current })}
                onCell={(row, day, cell) => setCellEdit({ driver: row.driver, day, cell, marks: row.marks })}
                driverExtra={(row) => {
                  // Incluído sem dias ainda: dá para tirar da grade (não apaga nada).
                  if (!Object.keys(row.days).length && added.has(row.driver.id)) {
                    return (
                      <button type="button" onClick={() => { const next = new Set(added); next.delete(row.driver.id); saveAdded(next); }} className="mb-1 rounded-full bg-[#ffffff]/20 px-2 py-0.5 text-[10px] font-semibold normal-case text-[#ffffff] hover:bg-[#ffffff]/30">
                        tirar da grade
                      </button>
                    );
                  }
                  if (!row.issues.length) return null;
                  const errors = row.issues.filter((i) => i.severity === 'ERRO').length;
                  const alerts = row.issues.length - errors;
                  return (
                    <button type="button" onClick={() => setOpenIssues(openIssues === row.driver.id ? null : row.driver.id)} className={`mb-1 rounded-full px-2 py-0.5 text-[10px] font-semibold normal-case ${errors ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>
                      {errors ? `${errors} fora da lei` : ''}{errors && alerts ? ' · ' : ''}{alerts ? `${alerts} atenção` : ''}
                    </button>
                  );
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {openIssues && data && (() => {
        const row = data.rows.find((r) => r.driver.id === openIssues);
        return row ? (
          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-sm font-semibold text-slate-900">Conferência legal: {row.driver.name} em {monthTitle(month).toLowerCase()}</p>
              <IssueList issues={row.issues} rules={data.rules} />
            </CardContent>
          </Card>
        ) : null;
      })()}

      <Card>
        <CardContent className="p-0">
          <button type="button" onClick={toggleLaws} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-800">
            <Scale className="h-4 w-4 text-brand-700" aria-hidden="true" />Leis que a escala segue
            <ChevronDown className={`ml-auto h-4 w-4 transition ${showLaws ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {showLaws && laws && (
            <div className="space-y-3 border-t px-4 py-3 text-sm">
              {laws.rules.filter((r) => r.code !== 'SEM_HORARIO').map((r) => (
                <div key={r.code}>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-slate-700">{r.rule}</p>
                  <p className="text-xs text-slate-500"><strong>Lei:</strong> {r.law}. <strong>Penalidades:</strong> {r.penalty}</p>
                </div>
              ))}
              {laws.notes.map((n) => (
                <div key={n.title}>
                  <p className="font-semibold text-slate-900">{n.title}</p>
                  <p className="text-slate-700">{n.text}</p>
                </div>
              ))}
              <p className="text-xs text-slate-500">Resumo informativo da legislação vigente (EC 141/2026, CLT com a Lei 13.103/2015 e a ADI 5322, Lei 605/1949 e Código de Trânsito). Confirme com o jurídico e com o acordo coletivo da categoria.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {plateEdit && data && (
        <VehicleDialog people={plateEdit} vehicles={data.vehicles} days={data.days} month={month} onClose={() => setPlateEdit(null)} onSaved={() => { setPlateEdit(null); void load(); }} />
      )}
      {periodEdit && data && (
        <ShiftDialog people={periodEdit} days={data.days} month={month} onClose={() => setPeriodEdit(null)} onSaved={() => { setPeriodEdit(null); void load(); }} />
      )}
      {legendOpen && data && (
        <LegendDialog legend={data.legend ?? []} monthCodes={[...new Set(shiftCodes(data.rows, data.days).values())]} onClose={() => setLegendOpen(false)} onSaved={() => { setLegendOpen(false); void load(); }} />
      )}
      {adding && data && (
        <AddPersonDialog
          people={data.rows.filter((r) => !Object.keys(r.days).length && !added.has(r.driver.id)).map((r) => r.driver)}
          monthLabel={monthTitle(month).toLowerCase()}
          onClose={() => setAdding(false)}
          onPick={(driver) => {
            const next = new Set(added);
            next.add(driver.id);
            saveAdded(next);
            setAdding(false);
            // Já abre "Definir no mês" para montar a escala dele.
            setEditing(driver);
          }}
        />
      )}
      {editing && data && (() => {
        const row = data.rows.find((r) => r.driver.id === editing.id);
        const done = () => { setEditing(null); setByWeekday(false); void load(); };
        const close = () => { setEditing(null); setByWeekday(false); };
        return byWeekday || !row
          ? <BulkDialog driver={editing} month={month} days={data.days} options={data} onClose={close} onSaved={done} />
          : <WorkDaysDialog row={row} month={month} monthLabel={monthTitle(month).toLowerCase()} days={data.days} scales={data.scales ?? []} options={data} onClose={close} onSaved={done} onRemoved={() => { const next = new Set(added); next.delete(editing.id); saveAdded(next); done(); }} onWeekdays={() => setByWeekday(true)} />;
      })()}
      {legal.dialog}
      {autoOpen && data && (
        <AutoDialog
          month={month}
          monthLabel={monthTitle(month).toLowerCase()}
          scales={data.scales}
          fronts={data.fronts}
          units={data.units}
          people={data.rows.map((r) => ({ ...r.driver, scheduled: Object.keys(r.days).length > 0, shift: usualShift(Object.values(r.days)) }))}
          onClose={() => setAutoOpen(false)}
          onSaved={() => { setAutoOpen(false); void load(); }}
        />
      )}
      {clearOpen && data && <ClearDialog month={month} monthLabel={monthTitle(month).toLowerCase()} fronts={data.fronts} onClose={() => setClearOpen(false)} onSaved={() => { setClearOpen(false); void load(); }} />}
      {restoreOpen && <RestoreDialog month={month} monthLabel={monthTitle(month).toLowerCase()} onClose={() => setRestoreOpen(false)} onSaved={() => { setRestoreOpen(false); void load(); }} />}
      {reliefOpen && <ReliefDialog month={month} monthLabel={monthTitle(month).toLowerCase()} onClose={() => setReliefOpen(false)} onSaved={() => { setReliefOpen(false); void load(); }} />}
      {routeEdit && data && (
        <FrontDialog edit={routeEdit} fronts={data.fronts} units={data.units} days={data.days} month={month} onClose={() => setRouteEdit(null)} onSaved={() => { setRouteEdit(null); void load(); }} />
      )}
      {scaleEdit && data && (
        <ScaleDialog edit={scaleEdit} scales={data.scales} month={month} onClose={() => setScaleEdit(null)} onSaved={() => { setScaleEdit(null); void load(); }} />
      )}
      {covering && data && (
        <CoverDialog
          options={data}
          initialDay={data.days.includes(localIsoToday()) ? localIsoToday() : data.days[0]}
          onClose={() => setCovering(false)}
          onPick={(driver, day, p) => {
            setCovering(false);
            setCellEdit({ driver, day, prefill: true, cell: { vehicle: null, vehicleId: p.vehicleId || null, front: null, workFrontId: p.workFrontId || null, destination: null, notes: null, start: p.start || null, end: p.end || null, risk: null } });
          }}
        />
      )}
      {cellEdit && data && (
        <DayDialog edit={cellEdit} options={data} onClose={() => setCellEdit(null)} onSaved={() => { setCellEdit(null); void load(); }} />
      )}
    </div>
  );
}

const dayTitle = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Dias seguidos com a mesma ausência em volta do dia (o período de férias, por exemplo), dentro do mês. */
function markRun(marks: Record<string, DayMark> | undefined, day: string): { from: string; to: string } | null {
  const code = marks?.[day]?.code;
  if (!code) return null;
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  let from = day;
  let to = day;
  while (marks?.[shift(from, -1)]?.code === code) from = shift(from, -1);
  while (marks?.[shift(to, 1)]?.code === code) to = shift(to, 1);
  return { from, to };
}
const shortDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Um dia de um colaborador, editado direto na grade. Aba Trabalho: turno, veículo, frente, destino, observação e a
 * sigla de trabalho da empresa (treinamento...), ou folga; a conferência legal vale aqui também. Aba Ausência:
 * marca uma sigla de ausência da legenda (férias, atestado...) no dia ou num período, ou tira a marca.
 */
/** Opção "Nova sigla de trabalho…" da sigla do dia. */
const NEW_CODE = '__nova__';

function DayDialog({ edit, options, onClose, onSaved }: { edit: CellEdit; options: Options; onClose: () => void; onSaved: () => void }) {
  const c = edit.cell;
  const legend = options.legend ?? [];
  const absenceCodes = legend.filter((i) => isCustomCode(i.code) && i.kind === 'AUSENCIA');
  const workCodes = legend.filter((i) => isCustomCode(i.code) && i.kind === 'TRABALHO');
  const mark = c ? undefined : edit.marks?.[edit.day];
  const markItem = mark ? legend.find((i) => i.code === mark.code) : undefined;
  const run = markRun(edit.marks, edit.day);
  const [tab, setTab] = useState<'work' | 'absence'>(mark ? 'absence' : 'work');
  const [start, setStart] = useState(c?.start ?? '07:00');
  const [end, setEnd] = useState(c?.end ?? '16:00');
  const [breakStart, setBreakStart] = useState(c?.breakStart ?? '');
  const [breakEnd, setBreakEnd] = useState(c?.breakEnd ?? '');
  // Veículo ou frente desativados depois de escalados não aparecem nas listas: o dia abre sem eles (senão a lista
  // mostraria "sem veículo" e o salvar falharia com "não encontrado").
  const [vehicleId, setVehicleId] = useState(options.vehicles.some((v) => v.id === c?.vehicleId) ? c!.vehicleId! : '');
  const [workFrontId, setWorkFrontId] = useState(options.fronts.some((f) => f.id === c?.workFrontId) ? c!.workFrontId! : '');
  const gone = [c?.vehicleId && !options.vehicles.some((v) => v.id === c.vehicleId) ? `o veículo ${c.vehicle ?? ''}`.trim() : null, c?.workFrontId && !options.fronts.some((f) => f.id === c.workFrontId) ? `a frente ${c.front ?? ''}`.trim() : null].filter(Boolean);
  const [destinationName, setDestinationName] = useState(c?.destination ?? '');
  const [notes, setNotes] = useState(c?.notes ?? '');
  const [code, setCode] = useState(c?.code ?? '');
  // Sigla nova de trabalho criada aqui mesmo (entra na legenda da empresa ao salvar o dia).
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [absence, setAbsence] = useState(mark?.code ?? absenceCodes[0]?.code ?? '');
  const [absenceTo, setAbsenceTo] = useState(edit.day);
  const [absenceNotes, setAbsenceNotes] = useState(mark?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);

  async function put(body: Record<string, unknown>, okText: string) {
    setSaving(true);
    setError('');
    try {
      // Dia com ausência marcada: trabalhar ou folgar tira a marca do dia antes.
      if (mark) await api.put('/assignments/mark', { driverId: edit.driver.id, from: edit.day, to: edit.day, code: null });
      try {
        await api.put('/assignments', body);
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, edit.driver.name);
        if (!note) return;
        await api.put('/assignments', { ...body, acceptRisk: true, riskNote: note });
      }
      notify(okText, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a escala do dia.'));
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    let dayCode = code;
    if (code === NEW_CODE) {
      const fresh = newCode.trim().toUpperCase();
      if (!fresh || !newLabel.trim()) return setError('Escreva a sigla nova e a descrição dela (ex.: TR, Treinamento).');
      if (legend.some((i) => i.code === fresh || i.alias === fresh)) return setError(`A sigla ${fresh} já existe na legenda: escolha na lista.`);
      try {
        await api.put('/assignments/legend', { items: [...legend.map((i) => ({ code: i.code, label: i.label, kind: i.kind ?? undefined, color: i.color ?? undefined, alias: i.alias ?? undefined })), { code: fresh, label: newLabel.trim(), kind: 'TRABALHO', color: 'roxo' }] });
      } catch (err) {
        return setError(apiErrorMessage(err, 'Não foi possível criar a sigla.'));
      }
      dayCode = fresh;
    }
    await put(
      { day: edit.day, driverId: edit.driver.id, shiftStart: start || null, shiftEnd: end || null, breakStart: breakStart || null, breakEnd: breakEnd || null, vehicleId: vehicleId || null, workFrontId: workFrontId || null, destinationName: destinationName.trim() || null, notes: notes.trim() || null, code: dayCode || null },
      'Dia salvo na escala.',
    );
  }
  // Folga: sem nada no dia (a API apaga a escala do dia).
  const dayOff = () => put({ day: edit.day, driverId: edit.driver.id }, 'Dia marcado como folga.');

  async function saveMark(body: { from: string; to: string; code: string | null }, okText: string) {
    setSaving(true);
    setError('');
    const payload = { driverId: edit.driver.id, ...body, notes: body.code ? absenceNotes.trim() || null : null };
    try {
      try {
        await api.put('/assignments/mark', payload);
      } catch (err) {
        // Há trabalho no período: confirma antes de trocar pela ausência.
        const data = (err as { response?: { status?: number; data?: { code?: string; message?: string } } }).response;
        if (data?.status !== 409 || data.data?.code !== 'HAS_WORK') throw err;
        const ok = await confirmAction({ title: 'Trocar trabalho pela ausência', message: data.data.message ?? 'Há dias de trabalho no período.', confirmLabel: 'Marcar mesmo assim' });
        if (!ok) return;
        await api.put('/assignments/mark', { ...payload, replaceWork: true });
      }
      notify(okText, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível marcar a ausência.'));
    } finally {
      setSaving(false);
    }
  }
  const absenceItem = absenceCodes.find((i) => i.code === absence);
  const markDays = absenceTo >= edit.day ? Math.round((Date.parse(absenceTo) - Date.parse(edit.day)) / 86_400_000) + 1 : 0;

  const tabs = (
    <div role="tablist" aria-label="Tipo do dia" className="inline-flex overflow-hidden rounded-lg border border-slate-200 text-sm font-semibold">
      {([['work', 'Trabalho ou folga'], ['absence', 'Ausência']] as const).map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} disabled={key === 'absence' && !!edit.prefill}
          className={`px-3 py-1.5 disabled:opacity-50 ${tab === key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{label}</button>
      ))}
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{edit.driver.name}</DialogTitle>
          <DialogDescription>{dayTitle(edit.day)}{edit.prefill ? ' · cobrindo falta ou reforço (pode ser de outra frente)' : mark ? ` · ${markItem?.label ?? mark.code}` : c ? '' : ' · hoje está de folga'}</DialogDescription>
        </DialogHeader>
        {tabs}
        {mark && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700">
            <span className="rounded px-1.5 py-0.5 font-bold" style={{ backgroundColor: customColor(markItem).bg, color: customColor(markItem).fg }}>{mark.code}</span>
            {markItem?.label ?? 'Sigla fora da legenda'}{run && run.from !== run.to ? ` de ${shortDay(run.from)} a ${shortDay(run.to)}` : ''}{mark.notes ? ` · ${mark.notes}` : ''}{mark.by ? ` · marcado por ${mark.by}` : ''}
          </p>
        )}
        {tab === 'work' ? (
          <>
            {mark && <p className="text-xs text-amber-800">Salvar o trabalho ou deixar de folga tira a marca {mark.code} deste dia.</p>}
            {c?.risk && <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">Gravado fora da lei com risco assumido — {c.risk}</p>}
            {gone.length > 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Este dia tinha {gone.join(' e ')}, que foi desativado. Escolha outro e salve.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="day-start" className="text-xs">Início do turno</Label>
                <Input id="day-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-end" className="text-xs">Fim do turno</Label>
                <Input id="day-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-break-start" className="text-xs">Almoço: início</Label>
                <Input id="day-break-start" type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-break-end" className="text-xs">Almoço: fim</Label>
                <Input id="day-break-end" type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-vehicle" className="text-xs">Veículo</Label>
                <select id="day-vehicle" className={selectClass} value={vehicleId} onChange={(e) => {
                  const next = options.vehicles.find((v) => v.id === e.target.value);
                  const keep = !next || options.fronts.find((f) => f.id === workFrontId)?.unitId === next.unitId;
                  setVehicleId(e.target.value);
                  if (!keep) setWorkFrontId('');
                }}>
                  <option value="">Sem veículo</option>
                  {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-front" className="text-xs">Frente de trabalho</Label>
                <select id="day-front" className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)} disabled={!fronts.length}>
                  <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
                  {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-destination" className="text-xs">Destino</Label>
                <Input id="day-destination" maxLength={120} value={destinationName} onChange={(e) => setDestinationName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="day-notes" className="text-xs">Observação</Label>
                <Input id="day-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="day-code" className="text-xs">Sigla do dia</Label>
                <select id="day-code" className={selectClass} value={code} onChange={(e) => setCode(e.target.value)}>
                  <option value="">{shownCode(legend, 'T')}: trabalho normal (sigla do turno pelo horário)</option>
                  {workCodes.map((i) => <option key={i.code} value={i.code}>{i.code}: {i.label}</option>)}
                  {code && code !== NEW_CODE && !workCodes.some((i) => i.code === code) && <option value={code}>{code} (fora da legenda)</option>}
                  <option value={NEW_CODE}>Nova sigla de trabalho…</option>
                </select>
                {code === NEW_CODE && (
                  <div className="flex gap-2">
                    <Input aria-label="Sigla nova" placeholder="Sigla" className="w-24 shrink-0 font-semibold uppercase" maxLength={8} value={newCode} onChange={(e) => setNewCode(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))} />
                    <Input aria-label="Descrição da sigla nova" placeholder="Descrição (ex.: Treinamento)" maxLength={120} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
                  </div>
                )}
                <p className="text-xs text-slate-500">A sigla aparece na grade, na impressão e no app do colaborador. Para trocar F, T e as siglas dos turnos, use <strong>Editar legenda e siglas</strong>.</p>
              </div>
            </div>
            {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
            <DialogFooter className="sm:justify-between">
              <Button type="button" variant="ghost" className="text-slate-700" disabled={saving || (!c && !mark) || edit.prefill} onClick={dayOff}>Deixar de folga</Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
                <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar o dia'}</Button>
              </div>
            </DialogFooter>
          </>
        ) : !absenceCodes.length ? (
          <>
            <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">
              A empresa ainda não tem siglas de ausência. Crie em <strong>Mais ações → Legenda e siglas</strong> (ex.: FE férias, AT atestado) e volte aqui.
            </p>
            {mark && (
              <DialogFooter>
                <Button type="button" variant="outline" disabled={saving} onClick={() => saveMark({ from: edit.day, to: edit.day, code: null }, 'Marca tirada do dia.')}>Tirar a marca deste dia</Button>
              </DialogFooter>
            )}
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-slate-700">Sigla</span>
                <div role="radiogroup" aria-label="Sigla de ausência" className="flex flex-wrap gap-2">
                  {absenceCodes.map((i) => (
                    <button key={i.code} type="button" role="radio" aria-checked={absence === i.code} onClick={() => setAbsence(i.code)}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm ${absence === i.code ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:bg-slate-50'}`}>
                      <span className="rounded px-1.5 py-0.5 text-xs font-bold" style={{ backgroundColor: customColor(i).bg, color: customColor(i).fg }}>{i.code}</span>{i.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="abs-from" className="text-xs">De</Label>
                <Input id="abs-from" type="date" value={edit.day} disabled />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="abs-to" className="text-xs">Até</Label>
                <Input id="abs-to" type="date" value={absenceTo} min={edit.day} onChange={(e) => setAbsenceTo(e.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="abs-notes" className="text-xs">Observação (opcional)</Label>
                <Input id="abs-notes" maxLength={300} value={absenceNotes} onChange={(e) => setAbsenceNotes(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              {absenceItem ? `${KIND_LABEL.AUSENCIA}: ` : ''}{markDays > 0 ? `${markDays} ${markDays === 1 ? 'dia' : 'dias'}` : 'Escolha uma data final igual ou depois do dia'}. Nesses dias o colaborador fica sem trabalho, e a escala automática e o “continuar do mês anterior” não o escalam.
            </p>
            {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
            <DialogFooter className="sm:justify-between">
              <div className="flex flex-col gap-1 sm:flex-row">
                {mark && <Button type="button" variant="ghost" className="text-slate-700" disabled={saving} onClick={() => saveMark({ from: edit.day, to: edit.day, code: null }, 'Marca tirada do dia.')}>Tirar deste dia</Button>}
                {mark && run && run.from !== run.to && (
                  <Button type="button" variant="ghost" className="text-slate-700" disabled={saving} onClick={() => saveMark({ from: run.from, to: run.to, code: null }, `Marca tirada de ${shortDay(run.from)} a ${shortDay(run.to)}.`)}>Tirar de {shortDay(run.from)} a {shortDay(run.to)}</Button>
                )}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
                <Button type="button" disabled={saving || !absence || markDays < 1} onClick={() => saveMark({ from: edit.day, to: absenceTo, code: absence }, `${absence} marcado em ${markDays} ${markDays === 1 ? 'dia' : 'dias'}.`)}>{saving ? 'Salvando…' : 'Marcar ausência'}</Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

/** Definir no mês: veículo, frente, destino e observação nos dias da semana escolhidos, num intervalo do mês. */
function BulkDialog({ driver, month, days, options, onClose, onSaved }: { driver: { id: string; name: string }; month: string; days: string[]; options: Options; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState(days[0] ?? `${month}-01`);
  const [to, setTo] = useState(days[days.length - 1] ?? `${month}-28`);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [vehicleId, setVehicleId] = useState('');
  const [workFrontId, setWorkFrontId] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [notes, setNotes] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const [breakStart, setBreakStart] = useState('');
  const [breakEnd, setBreakEnd] = useState('');
  const legal = useLegalRisk();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);

  async function submit(clear: boolean) {
    setSaving(true);
    setError('');
    const body = {
      driverId: driver.id,
      from,
      to,
      weekdays,
      ...(clear
        ? { clear: true }
        : { shiftStart: start || null, shiftEnd: end || null, breakStart: breakStart || null, breakEnd: breakEnd || null, vehicleId: vehicleId || null, workFrontId: workFrontId || null, destinationName: destinationName.trim() || null, notes: notes.trim() || null, overwrite }),
    };
    try {
      let res;
      try {
        res = await api.post<{ saved: number; kept: number; removed: number }>('/assignments/bulk', body);
      } catch (err) {
        // Fora da lei: mostra os riscos e só grava se o usuário assumir, com justificativa.
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, driver.name);
        if (!note) return;
        res = await api.post<{ saved: number; kept: number; removed: number }>('/assignments/bulk', { ...body, acceptRisk: true, riskNote: note });
      }
      const r = res.data;
      notify(
        clear
          ? `${r.removed} ${r.removed === 1 ? 'dia apagado' : 'dias apagados'} da escala de ${driver.name}.`
          : `${r.saved} ${r.saved === 1 ? 'dia escalado' : 'dias escalados'} para ${driver.name}${r.kept ? ` (${r.kept} já tinham escala e foram mantidos)` : ''}.`,
        'success',
      );
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a escala.'));
    } finally {
      setSaving(false);
    }
  }


  // Tira o colaborador da escala do mês inteiro (todos os dias da semana), com confirmação.
  async function clearMonth() {
    const ok = await confirmAction({ title: `Tirar ${driver.name} da escala do mês?`, message: 'Todos os dias dele neste mês saem da escala. Os outros meses não mudam.', confirmLabel: 'Tirar do mês', danger: true });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      const r = (await api.post<{ removed: number }>('/assignments/bulk', { driverId: driver.id, from: days[0], to: days[days.length - 1], weekdays: [0, 1, 2, 3, 4, 5, 6], clear: true })).data;
      notify(`${driver.name} saiu da escala do mês (${r.removed} ${r.removed === 1 ? 'dia' : 'dias'}).`, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível tirar da escala.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Escala de {driver.name} no mês</DialogTitle>
          <DialogDescription>Aplica a mesma escala aos dias da semana escolhidos. Depois, ajuste os dias diferentes (folgas, trocas) clicando no dia.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-from" className="text-xs">De</Label>
            <Input id="bulk-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-to" className="text-xs">Até</Label>
            <Input id="bulk-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-700">Dias da semana</p>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((label, wd) => {
              const on = weekdays.includes(wd);
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setWeekdays((all) => (on ? all.filter((d) => d !== wd) : [...all, wd].sort()))}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-start" className="text-xs">Início do turno</Label>
            <Input id="bulk-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-end" className="text-xs">Fim do turno</Label>
            <Input id="bulk-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-break-start" className="text-xs">Almoço: início</Label>
            <Input id="bulk-break-start" type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-break-end" className="text-xs">Almoço: fim</Label>
            <Input id="bulk-break-end" type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} />
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">Almoço vazio: o sistema desconta o mínimo da lei (1 h acima de 6 h de turno). Confere a jornada, o descanso entre jornadas (11 h), as folgas (2 por semana a partir de 16/12/2026) e as horas da semana antes de gravar.</p>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-vehicle" className="text-xs">Veículo</Label>
            <select id="bulk-vehicle" className={selectClass} value={vehicleId} onChange={(e) => { setVehicleId(e.target.value); setWorkFrontId(''); }}>
              <option value="">Sem veículo</option>
              {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-front" className="text-xs">Frente de trabalho</Label>
            <select id="bulk-front" className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)} disabled={!fronts.length}>
              <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
              {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-destination" className="text-xs">Destino</Label>
            <Input id="bulk-destination" maxLength={120} value={destinationName} onChange={(e) => setDestinationName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-notes" className="text-xs">Observação</Label>
            <Input id="bulk-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          <span>Substituir os dias que já têm escala <span className="block text-xs text-slate-500">Desmarcado: só preenche os dias vazios e mantém os ajustes já feitos.</span></span>
        </label>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-rose-700 hover:bg-rose-50 hover:text-rose-800" disabled={saving} onClick={clearMonth}>
            Tirar do mês
          </Button>
          <Button type="button" variant="ghost" className="text-rose-700 hover:bg-rose-50 hover:text-rose-800" disabled={saving || !weekdays.length} onClick={() => submit(true)}>
            Apagar a escala desses dias
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="button" disabled={saving || !weekdays.length} onClick={() => submit(false)}>{saving ? 'Salvando…' : 'Aplicar'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

/**
 * Escala de trabalho dos motoristas de um bloco (5X2, 12X36...). Ela define o agrupamento da grade e a jornada usada
 * nos dias sem horário. As escalas que deixam de valer com a EC 141/2026 aparecem marcadas.
 */
function ScaleDialog({ edit, scales, month, onClose, onSaved }: { edit: { drivers: { id: string; name: string; workScale?: string | null }[]; current: string }; scales: WorkScale[]; month: string; onClose: () => void; onSaved: () => void }) {
  const [scale, setScale] = useState(scales.some((x) => x.code === edit.current) ? edit.current : '5X2');
  const [picked, setPicked] = useState<string[]>(edit.drivers.map((d) => d.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const chosen = scales.find((x) => x.code === scale);
  const monthEnd = `${month}-31`;
  const expired = chosen?.until && chosen.until < monthEnd;

  async function save(code: string | null) {
    if (!picked.length) return setError('Escolha pelo menos um motorista.');
    setSaving(true);
    setError('');
    try {
      await api.put('/assignments/scale', { driverIds: picked, scale: code });
      notify(code ? `Escala ${code} definida para ${picked.length} ${picked.length === 1 ? 'motorista' : 'motoristas'}.` : 'Escala volta a ser reconhecida pelos dias do mês.', 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a escala.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Escala de trabalho</DialogTitle>
          <DialogDescription>Define o bloco da grade e a jornada usada nos dias sem horário. A conferência da lei continua valendo dia a dia.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="scale-code" className="text-xs">Escala</Label>
          <select id="scale-code" className={selectClass} value={scale} onChange={(e) => setScale(e.target.value)}>
            {scales.map((x) => (
              <option key={x.code} value={x.code}>{x.label}{x.until ? ' (até 15/12/2026)' : ''}{x.agreement ? ' · acordo coletivo' : ''}</option>
            ))}
          </select>
          {chosen && (
            <p className={`rounded-lg p-2 text-xs ${expired ? 'border border-rose-200 bg-rose-50 text-rose-800' : chosen.agreement ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-700'}`}>
              {chosen.note} Jornada padrão: {String(chosen.daily).replace('.', ',')} h por dia.
            </p>
          )}
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-slate-700">Motoristas</legend>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2">
            {edit.drivers.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm text-slate-800">
                <input type="checkbox" checked={picked.includes(d.id)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, d.id] : all.filter((x) => x !== d.id)))} />
                {d.name}{d.workScale && <span className="text-xs text-slate-500">· hoje {d.workScale}</span>}
              </label>
            ))}
          </div>
        </fieldset>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-slate-700" disabled={saving} onClick={() => save(null)}>Reconhecer pelos dias</Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => save(scale)} disabled={saving}>{saving ? 'Salvando…' : 'Salvar escala'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Colaboradores incluídos na grade pelo gestor (por mês, neste navegador) até ganharem dias na escala. */
function readAdded(month: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(`escala.incluidos.${month}`) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Incluir na escala um colaborador de cada vez: escolhe quem e já monta os dias dele. */
function AddPersonDialog({ people, monthLabel, onClose, onPick }: { people: { id: string; name: string; matricula: string | null }[]; monthLabel: string; onClose: () => void; onPick: (driver: { id: string; name: string; matricula: string | null }) => void }) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) => matchesSearch(q, p.name, p.matricula));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Incluir colaborador na escala</DialogTitle>
          <DialogDescription>Quem ainda não tem escala em {monthLabel}. Ao escolher, abre &ldquo;Definir no mês&rdquo; para montar os dias dele.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Buscar colaborador ou matrícula" placeholder="Colaborador ou matrícula" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
          {!shown.length ? (
            <li className="px-4 py-6 text-center text-sm text-slate-500">{people.length ? 'Ninguém encontrado.' : 'Todos os colaboradores já estão na escala do mês.'}</li>
          ) : shown.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                <span className="font-medium text-slate-900">{p.name}</span>
                {p.matricula && <span className="text-xs text-slate-500">{p.matricula}</span>}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
