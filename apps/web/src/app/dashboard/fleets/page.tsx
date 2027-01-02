'use client';

import { useEffect, useState } from 'react';
import { canManage, seesAllUnits } from '@/lib/roles';
import api from '@/lib/api';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage, type Fleet, type Vehicle } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { VehicleStatusBadge } from '@/lib/status';
import { FolderOpen, Plus, Search, Edit2, Archive, Activity, Truck, FileUp } from 'lucide-react';
import { UnitBadges, UnitSelect, useUnits } from '@/components/unit-picker';
import { notify, confirmAction } from '@/components/feedback';
import { FleetImportDialog } from '@/components/fleet-import';
import { useStoredUser } from '@/lib/use-stored-user';
import { ErrorState } from '@/components/page-states';

export default function FleetsPage() {
  // Supervisor consulta as frotas, mas não cadastra nem altera.
  const role = useStoredUser()?.role;
  const manager = canManage(role);
  // Administrador: a importação também cria os contratos que ainda não existem.
  const admin = seesAllUnits(role);
  const [importOpen, setImportOpen] = useState(false);
  const [fleets, setFleets] = useState<Fleet[]>([]);
  // Contratos: cada frota pertence a um (com um contrato só, ele já vem escolhido).
  const { active: units, reload: reloadUnits } = useUnits();
  const chooseUnit = units.length > 0;
  const [unitId, setUnitId] = useState('');
  // Um contrato só: já vem escolhido (ajuste na própria renderização, quando os contratos chegam).
  if (units.length === 1 && !unitId) setUnitId(units[0].id);
  const [editUnitId, setEditUnitId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  
  // Form state for Fleet
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  // Edit Fleet state
  const [editTarget, setEditTarget] = useState<Fleet | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Add Vehicle directly to Fleet state
  const [addVehicleFleet, setAddVehicleFleet] = useState<Fleet | null>(null);
  const [vehicleForm, setVehicleForm] = useState({
    plate: '',
    prefix: '',
    brand: '',
    model: '',
    year: new Date().getFullYear(),
  });
  const [vehicleSubmitting, setVehicleSubmitting] = useState(false);

  // View Fleet Vehicles Modal
  const [viewVehiclesFleet, setViewVehiclesFleet] = useState<Fleet | null>(null);

  useEffect(() => {
    fetchFleets();
  }, []);

  async function fetchFleets() {
    try {
      setLoading(true);
      setLoadError('');
      const response = await api.get('/fleets');
      setFleets(response.data);
    } catch (error) {
      // Sem isso a tela dizia "Nenhuma frota cadastrada", como se as frotas tivessem sumido.
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar as frotas.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/fleets', { name, description, unitId: chooseUnit ? unitId : undefined });
      setIsDialogOpen(false);
      setName('');
      setDescription('');
      setUnitId(units.length === 1 ? units[0].id : '');
      fetchFleets();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível cadastrar a frota.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setEditSubmitting(true);
    try {
      await api.patch(`/fleets/${editTarget.id}`, {
        name: editName,
        description: editDesc,
        unitId: chooseUnit && editUnitId && editUnitId !== editTarget.unitId ? editUnitId : undefined,
      });
      setEditTarget(null);
      fetchFleets();
    } catch (error) {
      notify(apiErrorMessage(error, 'Erro ao atualizar dados da frota.'));
    } finally {
      setEditSubmitting(false);
    }
  }

  function startEdit(fleet: Fleet) {
    setEditTarget(fleet);
    setEditName(fleet.name);
    setEditDesc(fleet.description || '');
    setEditUnitId(fleet.unitId ?? '');
  }

  async function handleToggleStatus(fleet: Fleet) {
    const question = fleet.isActive
      ? `Inativar a frota "${fleet.name}"? Os veículos dela deixam de aparecer no aplicativo dos motoristas até a frota ser reativada.`
      : `Reativar a frota "${fleet.name}"? Os veículos ativos dela voltam a aparecer no aplicativo.`;
    if (!(await confirmAction({ message: question, title: fleet.isActive ? 'Inativar frota' : 'Reativar frota', confirmLabel: fleet.isActive ? 'Inativar' : 'Reativar', danger: fleet.isActive }))) return;
    try {
      await api.patch(`/fleets/${fleet.id}`, { isActive: !fleet.isActive });
      fetchFleets();
    } catch (error) {
      notify(apiErrorMessage(error, 'Erro ao alterar situação da frota.'));
    }
  }

  // Handle registering a vehicle directly into this fleet
  async function handleAddVehicleToFleet(e: React.FormEvent) {
    e.preventDefault();
    if (!addVehicleFleet) return;
    setVehicleSubmitting(true);
    try {
      await api.post('/vehicles', {
        plate: vehicleForm.plate.trim().toUpperCase(),
        prefix: vehicleForm.prefix.trim() || undefined,
        brand: vehicleForm.brand.trim() || undefined,
        model: vehicleForm.model.trim() || undefined,
        year: Number(vehicleForm.year) || undefined,
        fleetId: addVehicleFleet.id,
      });
      notify(`Veículo ${vehicleForm.plate.toUpperCase()} cadastrado na frota "${addVehicleFleet.name}".`, 'success');
      setAddVehicleFleet(null);
      setVehicleForm({
        plate: '',
        prefix: '',
        brand: '',
        model: '',
        year: new Date().getFullYear(),
      });
      fetchFleets();
    } catch (error) {
      notify(apiErrorMessage(error, 'Erro ao cadastrar veículo na frota. Verifique se a placa já existe.'));
    } finally {
      setVehicleSubmitting(false);
    }
  }

  const filteredFleets = fleets.filter(f => matchesSearch(search, f.name, f.description));
  // Veículo novo só entra em frota ativa.
  const activeFleets = fleets.filter(f => f.isActive);

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[26px]">Frotas</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Gerencie os agrupamentos da sua operação e cadastre os veículos vinculados a cada frota.
          </p>
        </div>

        {manager && <div className="flex flex-wrap gap-2 sm:justify-end">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)} title="Cadastrar várias frotas de uma vez a partir de uma planilha">
            <FileUp className="mr-2 h-4 w-4 text-slate-500" aria-hidden="true" />
            Importar planilha
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsDialogOpen(true)}
          >
            <FolderOpen className="mr-2 h-4 w-4 text-slate-500" />
            Nova frota
          </Button>

          <Button
            size="sm"
            onClick={() => {
              if (activeFleets.length === 0) {
                notify('Cadastre (ou reative) uma frota primeiro para associar seu veículo.', 'info');
                setIsDialogOpen(true);
              } else {
                setAddVehicleFleet(activeFleets[0]);
              }
            }}
          >
            <Truck className="mr-2 h-4 w-4" />
            Cadastrar veículo
          </Button>
        </div>}

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nova frota</DialogTitle>
              <DialogDescription>
                Crie um novo grupo para organizar seus veículos (ex: Base Norte, Vans de Entrega, Carretas).
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="name">Nome da frota *</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              {chooseUnit && (
                <div className="space-y-1">
                  <UnitSelect id="fleet-unit" units={units} value={unitId} onChange={setUnitId} />
                  <p className="text-xs text-slate-500">Para criar outro contrato, use o menu Contratos.</p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="desc">Descrição / Observações</Label>
                <Input
                  id="desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <DialogFooter className="mt-4">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={submitting || !name || (chooseUnit && !unitId)}>
                  {submitting ? 'Salvando...' : 'Salvar frota'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-slate-700">Relação de frotas{!loading && <span className="ml-1.5 font-normal tabular-nums text-slate-400">{filteredFleets.length}</span>}</CardTitle>
          {/* Antes a busca sumia no celular (hidden sm:block). */}
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <Input 
              type="text" 
              aria-label="Buscar frota"
              placeholder="Nome ou descrição da frota"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 text-sm" 
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500 flex flex-col items-center">
              <Activity className="h-6 w-6 animate-pulse text-slate-300 mb-2" />
              Carregando dados da frota...
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => void fetchFleets()} />
          ) : fleets.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center">
              <div className="h-16 w-16 bg-slate-50 rounded-full flex items-center justify-center mb-4 border border-slate-100">
                <FolderOpen className="h-8 w-8 text-slate-500" />
              </div>
              <h3 className="text-lg font-medium text-slate-900 mb-1">Nenhuma frota cadastrada</h3>
              <p className="text-sm text-slate-500 max-w-sm mb-4">
                Organize seus veículos criando grupos. Cadastre sua primeira frota para continuar.
              </p>
              <Button variant="outline" onClick={() => setIsDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> Cadastrar frota
              </Button>
            </div>
          ) : filteredFleets.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Nenhuma frota encontrada para a busca &quot;{search}&quot;.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow>
                  <TableHead className="w-[28%]">Nome do grupo</TableHead>
                  <TableHead className="w-[20%]">Veículos<span className="hidden sm:inline"> Vinculados</span></TableHead>
                  {chooseUnit && <TableHead className="hidden md:table-cell">Contrato</TableHead>}
                  <TableHead className="hidden xl:table-cell">Descrição</TableHead>
                  <TableHead className="w-[12%] hidden sm:table-cell">Situação</TableHead>
                  <TableHead className="text-right w-[20%]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredFleets.map(fleet => {
                  const vCount = fleet.vehicles?.length ?? fleet._count?.vehicles ?? 0;
                  return (
                    <TableRow key={fleet.id} className="hover:bg-slate-50/50 transition-colors">
                      <TableCell className="font-medium text-slate-900 whitespace-normal">
                        <div className="flex items-center">
                          <FolderOpen className="h-4 w-4 text-slate-500 mr-2 shrink-0" />
                          {fleet.name}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 sm:gap-2">
                          <Badge 
                            variant="outline" 
                            className="font-medium bg-blue-50/50 text-blue-700 border-blue-200 cursor-pointer hover:bg-blue-100 transition-colors"
                            onClick={() => setViewVehiclesFleet(fleet)}
                            title="Clique para ver os veículos desta frota"
                          >
                            <Truck className="h-3 w-3 mr-1" />
                            {vCount} {vCount === 1 ? 'veículo' : 'veículos'}
                          </Badge>
                          {manager && fleet.isActive && <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-primary hover:bg-primary/10 px-2 font-medium"
                            onClick={() => setAddVehicleFleet(fleet)}
                            title={`Cadastrar veículo diretamente em ${fleet.name}`}
                          >
                            <Plus className="h-3 w-3 xl:mr-1" />
                            <span className="hidden xl:inline">Novo veículo</span>
                            <span className="sr-only xl:hidden">Novo veículo</span>
                          </Button>}
                        </div>
                      </TableCell>
                      {chooseUnit && (
                        <TableCell className="hidden md:table-cell">
                          <UnitBadges links={fleet.unit ? [{ unit: fleet.unit }] : []} />
                        </TableCell>
                      )}
                      <TableCell className="text-slate-500 hidden xl:table-cell">
                        {fleet.description || <span className="text-slate-300">—</span>}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge 
                          variant="secondary" 
                          className={`font-medium ${
                            fleet.isActive 
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200' 
                              : 'bg-slate-100 text-slate-500 hover:bg-slate-200 border-slate-200'
                          }`}
                        >
                          <span className={`mr-1.5 h-1.5 w-1.5 rounded-full inline-block ${fleet.isActive ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                          {fleet.isActive ? 'Em operação' : 'Inativa'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {manager && <div className="flex justify-end gap-0.5 sm:gap-1.5">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-8 w-8 text-slate-500 hover:text-primary"
                            onClick={() => startEdit(fleet)}
                            title="Editar frota"
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className={`h-8 w-8 ${fleet.isActive ? 'text-slate-500 hover:text-amber-600 hover:bg-amber-50' : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'}`}
                            onClick={() => handleToggleStatus(fleet)}
                            title={fleet.isActive ? "Arquivar/Inativar" : "Reativar"}
                          >
                            <Archive className="h-4 w-4" />
                          </Button>
                        </div>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Dialog: Cadastrar veículo Dentro da Frota */}
      <Dialog open={!!addVehicleFleet} onOpenChange={(open) => !open && setAddVehicleFleet(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              Cadastrar veículo na Frota
            </DialogTitle>
            <DialogDescription>
              Adicionando novo veículo ao grupo <strong>{addVehicleFleet?.name}</strong>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddVehicleToFleet} className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="v-fleet">Frota de destino *</Label>
              <select
                id="v-fleet"
                className="w-full h-10 px-3 rounded-md border border-slate-200 bg-slate-50 text-slate-800 text-sm focus:bg-white"
                value={addVehicleFleet?.id || ''}
                onChange={(e) => {
                  const found = fleets.find(f => f.id === e.target.value);
                  if (found) setAddVehicleFleet(found);
                }}
              >
                {activeFleets.map(f => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="v-plate">Placa do veículo *</Label>
                <Input
                  id="v-plate"
                  value={vehicleForm.plate}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, plate: e.target.value.toUpperCase() })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="v-prefix">Prefixo / Código</Label>
                <Input
                  id="v-prefix"
                  value={vehicleForm.prefix}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, prefix: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="v-brand">Marca</Label>
                <Input
                  id="v-brand"
                  value={vehicleForm.brand}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, brand: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="v-model">Modelo</Label>
                <Input
                  id="v-model"
                  value={vehicleForm.model}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, model: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="v-year">Ano de fabricação</Label>
              <Input
                id="v-year"
                type="number"
                value={vehicleForm.year}
                onChange={(e) => setVehicleForm({ ...vehicleForm, year: Number(e.target.value) })}
              />
            </div>

            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => setAddVehicleFleet(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={vehicleSubmitting || !vehicleForm.plate.trim()}>
                {vehicleSubmitting ? 'Cadastrando...' : 'Cadastrar veículo na Frota'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Ver Veículos da frota */}
      <Dialog open={!!viewVehiclesFleet} onOpenChange={(open) => !open && setViewVehiclesFleet(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              Veículos da frota: {viewVehiclesFleet?.name}
            </DialogTitle>
            <DialogDescription>
              Lista de veículos atualmente vinculados a este grupo operacional.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {!viewVehiclesFleet?.vehicles || viewVehiclesFleet.vehicles.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-sm">
                <p>Nenhum veículo cadastrado nesta frota ainda.</p>
                <Button 
                  size="sm" 
                  className="mt-3"
                  onClick={() => {
                    const currentFleet = viewVehiclesFleet;
                    setViewVehiclesFleet(null);
                    setAddVehicleFleet(currentFleet);
                  }}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Cadastrar primeiro veículo
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                {viewVehiclesFleet.vehicles.map((v: Vehicle) => (
                  <div key={v.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                        {v.plate}
                        {v.prefix && (
                          <Badge variant="outline" className="text-xs font-normal">
                            Prefixo: {v.prefix}
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {v.brand || ''} {v.model || ''} {v.year ? `(${v.year})` : ''}
                      </div>
                    </div>
                    {v.isActive ? (
                      <VehicleStatusBadge status={v.status} />
                    ) : (
                      <Badge className="bg-slate-100 text-slate-500">Inativo</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="default"
              onClick={() => {
                const currentFleet = viewVehiclesFleet;
                setViewVehiclesFleet(null);
                setAddVehicleFleet(currentFleet);
              }}
            >
              <Plus className="h-4 w-4 mr-1" />
              Adicionar mais veículos
            </Button>
            <Button type="button" variant="outline" onClick={() => setViewVehiclesFleet(null)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Fleet Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar grupo de frota</DialogTitle>
            <DialogDescription>
              Atualize o nome, o contrato e as observações desta frota.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Nome da frota *</Label>
              <Input
                id="edit-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            {chooseUnit && (
              <div className="space-y-1">
                <UnitSelect id="edit-fleet-unit" units={units} value={editUnitId} onChange={setEditUnitId} />
                <p className="text-xs text-slate-500">Mudar o contrato move os veículos, inspeções e NCs desta frota junto.</p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="edit-desc">Descrição / Observações</Label>
              <Input
                id="edit-desc"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={editSubmitting || !editName.trim()}>
                {editSubmitting ? 'Salvando...' : 'Salvar alterações'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <FleetImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => { fetchFleets(); reloadUnits(); }}
        unitNames={units.map((u) => u.name)}
        canCreateUnits={admin}
      />
    </>
  );
}

