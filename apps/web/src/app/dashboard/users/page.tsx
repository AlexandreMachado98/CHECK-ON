'use client';

import { ErrorState } from '@/components/page-states';
import { useEffect, useState } from 'react';
import { matchesSearch } from '@/lib/search';
import api, { ensureList } from '@/lib/api';
import { apiErrorMessage, type AccessCredentials, type Employee, type User, type Role, type Unit } from '@/lib/types';
import { UnitBadges, UnitMultiPicker, UnitScopeHint, defaultUnitIds, unitIdsOf, useUnits } from '@/components/unit-picker';
import { CredentialsDialog, resetAccessPassword } from '@/components/employee-access';
import { roleLabel } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ShieldCheck, Plus, Search, Edit2, ShieldOff, CheckCircle2, Activity, Key, RotateCcw } from 'lucide-react';
import { confirmAction } from '@/components/feedback';

interface UserFormData {
  name: string;
  email: string;
  password?: string;
  roleId: string;
  /** 'none' = sem colaborador vinculado. */
  employeeId: string;
  /** Contratos do gestor ou supervisor. */
  unitIds: string[];
}

/** Perfis que só veem os contratos marcados no login. */
const UNIT_SCOPED_ROLES = ['GESTOR', 'SUPERVISOR', 'TST'];

const NO_EMPLOYEE = 'none';
const EMPTY_FORM: UserFormData = { name: '', email: '', password: '', roleId: '', employeeId: NO_EMPLOYEE, unitIds: [] };

/** Envia null para desfazer o vínculo e omite o campo quando não há colaborador no cadastro novo. */
function employeeIdPayload(value: string) {
  return value === NO_EMPLOYEE ? null : value;
}

function UserForm({ initial = EMPTY_FORM, roles, employees, units = [], unitsError, onSubmit, onCancel, submitting, mode, error }: { initial?: Partial<UserFormData>; roles: Role[]; employees: Employee[]; units?: Unit[]; unitsError?: string; onSubmit: (data: UserFormData) => Promise<void>; onCancel: () => void; submitting: boolean; mode: 'create' | 'edit'; error?: string; }) {
  const [form, setForm] = useState<UserFormData>({ ...EMPTY_FORM, ...initial });
  // Gestor e supervisor: escolher os contratos que o login enxerga.
  const roleName = roles.find((role) => role.id === form.roleId)?.name ?? '';
  const pickUnits = units.length > 0 && UNIT_SCOPED_ROLES.includes(roleName);

  // Login novo, ou perfil trocado para supervisor/TST/gestor: já marca os contratos do colaborador vinculado
  // (ou o único contrato da empresa). Ajuste na própria renderização (sem efeito): só enquanto nenhum foi marcado.
  if (pickUnits && form.unitIds.length === 0) {
    const employee = employees.find((item) => item.id === form.employeeId);
    const suggested = defaultUnitIds(units, employee?.units);
    if (suggested.length) setForm((prev) => ({ ...prev, unitIds: suggested }));
  }

  function set(field: keyof UserFormData) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm(prev => ({ ...prev, [field]: e.target.value }));
  }

  // Sem e-mail, entra com o código da empresa + a matrícula do colaborador vinculado.
  const linkedEmployee = employees.find((item) => item.id === form.employeeId);
  const hasLogin = !!(form.email ?? '').trim() || !!linkedEmployee?.matricula;
  // Editar (trocar perfil, contratos, senha) não pede e-mail: o login já existe.
  const canSubmit = form.name && (mode === 'edit' || hasLogin) && form.roleId && (mode === 'edit' ? !form.password || form.password.length >= 8 : !!form.password && form.password.length >= 8)
    && (!pickUnits || form.unitIds.length > 0);

  return (
    <form onSubmit={async (e) => { e.preventDefault(); await onSubmit(form); }} className="space-y-4 pt-2">
      <div className="space-y-2">
        <Label htmlFor="u-name">Nome completo *</Label>
        <Input id="u-name" value={form.name} onChange={set('name')} required />
      </div>

      <div className="space-y-2">
        <Label htmlFor="u-email">E-mail (opcional)</Label>
        <Input id="u-email" type="email" value={form.email ?? ''} onChange={set('email')} disabled={mode === 'edit'} autoCapitalize="none" />
        {mode === 'create' && <p className="text-xs text-slate-500">Sem e-mail, a pessoa entra no portal e no app com o código da empresa + a matrícula do colaborador vinculado abaixo, e a senha.</p>}
        {mode === 'create' && !hasLogin && <p className="text-xs text-amber-700">Informe o e-mail ou vincule um colaborador com matrícula.</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="u-password">
          {mode === 'edit' ? 'Nova senha provisória (deixe em branco para manter; mín. 8)' : 'Senha provisória * (mín. 8; a pessoa troca no 1º acesso)'}
        </Label>
        <Input
          id="u-password"
          type="password"
          value={form.password}
          onChange={set('password')}
          required={mode === 'create'}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="u-role">Perfil de acesso *</Label>
        <Select items={roles.map(r => ({ value: r.id, label: r.label }))} value={form.roleId} onValueChange={(val) => setForm(prev => ({ ...prev, roleId: (val as string) || '' }))} required>
          <SelectTrigger id="u-role">
            <SelectValue placeholder="Selecione o nível de permissão" />
          </SelectTrigger>
          <SelectContent>
            {roles.map(r => (
              <SelectItem key={r.id} value={r.id}>{r.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="u-employee">Colaborador vinculado</Label>
        <Select
          items={[{ value: NO_EMPLOYEE, label: 'Nenhum' }, ...employees.map(e => ({ value: e.id, label: e.matricula ? `${e.name} (${e.matricula})` : e.name }))]}
          value={form.employeeId}
          onValueChange={(val) => setForm(prev => ({ ...prev, employeeId: (val as string) || NO_EMPLOYEE }))}
        >
          <SelectTrigger id="u-employee">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_EMPLOYEE}>Nenhum</SelectItem>
            {employees.map(e => (
              <SelectItem key={e.id} value={e.id}>{e.matricula ? `${e.name} (${e.matricula})` : e.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-slate-500">Obrigatório para motoristas e supervisores registrarem checklists no aplicativo.</p>
      </div>

      {pickUnits && (
        <UnitMultiPicker
          idPrefix="user-unit"
          units={units}
          value={form.unitIds}
          onChange={(unitIds) => setForm((prev) => ({ ...prev, unitIds }))}
          help="Este login só vê frotas, veículos, inspeções, NCs e colaboradores dos contratos marcados."
        />
      )}
      {!pickUnits && <UnitScopeHint roleName={roleName} />}
      {UNIT_SCOPED_ROLES.includes(roleName) && unitsError && <p className="text-xs text-rose-700">{unitsError}</p>}

      {roles.length === 0 && <p className="text-xs text-amber-700">Não foi possível carregar os perfis. Feche e abra de novo.</p>}
      {error && <p className="text-sm text-rose-700">{error}</p>}

      <DialogFooter className="mt-6">
        <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
        <Button type="submit" disabled={submitting || !canSubmit}>
          {submitting ? 'Processando...' : mode === 'create' ? 'Conceder acesso' : 'Salvar alterações'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const { active: units, error: unitsError } = useUnits();
  // Contratos vão para a API sempre que a empresa tem alguma (a escolha aparece para gestor e supervisor).
  const chooseUnit = units.length > 0;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [issued, setIssued] = useState<{ name: string; credentials: AccessCredentials } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createSub, setCreateSub] = useState(false);

  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [editSub, setEditSub] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    fetchUsers();
    fetchRoles();
    fetchEmployees();
  }, []);

  async function fetchEmployees() {
    try {
      const res = await api.get<Employee[]>('/employees');
      setEmployees(ensureList<Employee>(res.data, 'colaboradores').filter(e => e.isActive));
    } catch (error) {
      console.error('Falha ao buscar colaboradores', error);
    }
  }

  async function fetchUsers() {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.get<User[]>('/users');
      setUsers(ensureList<User>(res.data, 'usuários'));
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar os usuários.'));
    } finally {
      setLoading(false);
    }
  }

  async function fetchRoles() {
    try {
      // Só os perfis que quem está logado pode atribuir (gestor não cria administrador).
      const res = await api.get<Role[]>('/roles');
      setRoles(ensureList<Role>(res.data, 'perfis'));
    } catch (error) {
      console.error('Falha ao buscar perfis', error);
      setRoles([]);
    }
  }

  async function handleCreate(data: UserFormData) {
    try {
      setCreateSub(true);
      setFormError('');
      const { employeeId, unitIds, ...rest } = data;
      const linked = employeeIdPayload(employeeId);
      // Contratos só quando a empresa tem mais de uma (com um só, a API usa ele).
      const withUnits = chooseUnit ? { ...rest, unitIds } : rest;
      await api.post('/users', linked ? { ...withUnits, employeeId: linked } : withUnits);
      setCreateOpen(false);
      fetchUsers();
    } catch (error) {
      setFormError(apiErrorMessage(error, 'Não foi possível criar o usuário.'));
    } finally {
      setCreateSub(false);
    }
  }

  async function handleEdit(data: UserFormData) {
    if (!editTarget) return;
    try {
      setEditSub(true);
      setFormError('');
      const payload: Partial<UserFormData> = { name: data.name };
      if (data.roleId !== editTarget.roleId) payload.roleId = data.roleId;
      const linked = employeeIdPayload(data.employeeId);
      if (linked !== (editTarget.employeeId ?? null)) (payload as Record<string, unknown>).employeeId = linked;
      if (data.password) payload.password = data.password;
      if (chooseUnit) payload.unitIds = data.unitIds;
      await api.patch(`/users/${editTarget.id}`, payload);
      setEditTarget(null);
      fetchUsers();
    } catch (error) {
      setFormError(apiErrorMessage(error, 'Não foi possível atualizar o usuário.'));
    } finally {
      setEditSub(false);
    }
  }

  async function handleToggle(user: User) {
    const question = user.isActive
      ? `Bloquear o acesso de ${user.name}? A pessoa sai do painel e do aplicativo na hora.`
      : `Desbloquear o acesso de ${user.name}?`;
    if (!(await confirmAction({ message: question, title: user.isActive ? 'Bloquear acesso' : 'Desbloquear acesso', confirmLabel: user.isActive ? 'Bloquear' : 'Desbloquear', danger: user.isActive }))) return;
    try {
      setActionError('');
      await api.patch(`/users/${user.id}`, { isActive: !user.isActive });
      fetchUsers();
    } catch (error) {
      setActionError(apiErrorMessage(error, 'Não foi possível alterar o acesso deste usuário.'));
    }
  }

  const [roleFilter, setRoleFilter] = useState('');
  const roleCounts = [...users.reduce((m, u) => { const k = u.role?.name ?? ''; return m.set(k, (m.get(k) ?? 0) + 1); }, new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]);
  const blockedCount = users.filter((u) => !u.isActive).length;
  const filteredUsers = users.filter(u =>
    (!roleFilter || (roleFilter === '__bloqueados' ? !u.isActive : (u.role?.name ?? '') === roleFilter))
    && matchesSearch(search, u.name, u.email, u.employee?.name, u.employee?.matricula)
  );

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Usuários e acessos</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Quem entra no painel (gestores e administradores) e no aplicativo (supervisores, técnicos e motoristas).
          </p>
        </div>

        <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (open) setFormError(''); }}>
          {/* O próprio Trigger vira o botão (antes era um botão dentro de outro). */}
          <DialogTrigger render={<Button className="shrink-0 shadow-sm" size="default" />}>
              <Plus className="mr-2 h-4 w-4" />
              Conceder acesso
            </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Novo usuário</DialogTitle>
              <DialogDescription>
                Gestores e administradores usam o painel; supervisores e motoristas usam o aplicativo.
              </DialogDescription>
            </DialogHeader>
            <UserForm
              mode="create"
              roles={roles}
              employees={employees}
              units={units}
              unitsError={unitsError}
              submitting={createSub}
              error={formError}
              onSubmit={handleCreate}
              onCancel={() => setCreateOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </div>

      {actionError && (
        <div className="mb-4 flex items-start justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <p>{actionError}</p>
          <button type="button" className="shrink-0 hover:underline" onClick={() => setActionError('')}>Fechar</button>
        </div>
      )}

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-slate-700">Contas do sistema</CardTitle>
          <div className="flex w-full gap-2 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <Input 
                type="text" 
                aria-label="Pesquisar por nome, e-mail ou matrícula" 
                placeholder="Nome, e-mail ou matrícula"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-sm bg-slate-50" 
              />
            </div>
          </div>
        </CardHeader>
        {!loading && !loadError && users.length > 0 && (roleCounts.length > 1 || blockedCount > 0) && (
          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-2 text-xs">
            <button type="button" onClick={() => setRoleFilter('')} className={`rounded-md border px-2 py-1 ${!roleFilter ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>Todos ({users.length})</button>
            {roleCounts.map(([name, n]) => (
              <button key={name} type="button" onClick={() => setRoleFilter(roleFilter === name ? '' : name)} className={`rounded-md border px-2 py-1 ${roleFilter === name ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                {users.find((u) => (u.role?.name ?? '') === name)?.role?.label ?? roleLabel(name)} ({n})
              </button>
            ))}
            {blockedCount > 0 && <button type="button" onClick={() => setRoleFilter(roleFilter === '__bloqueados' ? '' : '__bloqueados')} className={`rounded-md border px-2 py-1 ${roleFilter === '__bloqueados' ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>Bloqueados ({blockedCount})</button>}
          </div>
        )}
        <CardContent className="p-0">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center">
              <Activity className="h-6 w-6 animate-pulse text-slate-300 mb-2" />
              Buscando usuários autorizados...
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={fetchUsers} />
          ) : users.length === 0 ? (
            <div className="py-20 px-6 text-center flex flex-col items-center bg-slate-50/30">
              <div className="h-16 w-16 bg-white rounded-full flex items-center justify-center mb-4 border border-slate-200 shadow-sm">
                <ShieldCheck className="h-8 w-8 text-slate-500" />
              </div>
              <h3 className="text-lg font-medium text-slate-900 mb-1">Nenhum acesso configurado</h3>
              <p className="text-sm text-slate-500 max-w-sm mb-5">
                Não existem contas de acesso adicionais. Você pode convidar gestores e auditores.
              </p>
              <Button onClick={() => setCreateOpen(true)} className="shadow-sm">
                <Plus className="mr-2 h-4 w-4" /> Cadastrar acesso
              </Button>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              {search ? <>Nenhum usuário encontrado para a busca &quot;{search}&quot;.</> : 'Nenhum usuário com esse filtro.'}
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow>
                  <TableHead className="w-[30%]">Usuário</TableHead>
                  <TableHead className="w-[25%] hidden sm:table-cell">E-mail</TableHead>
                  <TableHead className="w-[20%] hidden xl:table-cell">Perfil</TableHead>
                  <TableHead className="w-[15%]">Status</TableHead>
                  <TableHead className="text-right w-[10%]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map((u) => (
                  <TableRow key={u.id} className="hover:bg-slate-50/50 transition-colors">
                    <TableCell className="font-medium text-slate-900 whitespace-normal">
                      {u.name}
                      {/* Até tela grande: o perfil embaixo do nome (a coluna fica escondida). */}
                      <span className="block text-xs font-normal text-slate-500 xl:hidden">{u.role?.label ?? roleLabel(u.role?.name)}</span>
                    </TableCell>
                    <TableCell className="text-slate-600 hidden sm:table-cell max-w-[18rem] whitespace-normal break-words">
                      {u.email || <span className="text-slate-500">Sem e-mail{u.employee?.matricula ? ' · entra pela matrícula' : ''}</span>}
                      {u.employee && <span className="block text-xs text-slate-500">{u.employee.name.trim().toLowerCase() === u.name.trim().toLowerCase() ? '' : `Colaborador: ${u.employee.name}`}{u.employee.name.trim().toLowerCase() !== u.name.trim().toLowerCase() && u.employee.matricula ? ' · ' : ''}{u.employee.matricula ? `Matrícula ${u.employee.matricula}` : ''}</span>}
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <div className="inline-flex items-center text-sm font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                        <Key className="h-3 w-3 mr-1.5 text-slate-500" />
                        {u.role?.label ?? roleLabel(u.role?.name)}
                      </div>
                      {chooseUnit && UNIT_SCOPED_ROLES.includes(u.role?.name ?? '') && (
                        <div className="mt-1"><UnitBadges links={u.units} emptyText="Sem contrato: não vê nada" /></div>
                      )}
                    </TableCell>
                    <TableCell>
                      {u.isActive ? (
                        <Badge className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200 font-medium">
                          <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" />
                          {u.mustChangePassword ? 'Aguardando 1º acesso' : 'Permitido'}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 hover:bg-slate-200 border-slate-200 font-medium">
                          <ShieldOff className="mr-1 h-3 w-3 text-slate-500" />
                          Bloqueado
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 hover:text-primary" aria-label={`Editar ${u.name}`} title="Editar" onClick={() => { setFormError(''); setEditTarget(u); }}>
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        {u.role?.name !== 'MOTORISTA' && <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-slate-500 hover:text-primary"
                          title="Gerar nova senha provisória"
                          aria-label={`Gerar nova senha provisória para ${u.name}`}
                          onClick={async () => {
                            const credentials = await resetAccessPassword(u.id, u.name);
                            if (credentials) { setIssued({ name: u.name, credentials }); fetchUsers(); }
                          }}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>}
                        <Button
                          variant="ghost"
                          size="icon"
                          className={`h-8 w-8 ${u.isActive ? 'text-slate-500 hover:text-rose-600 hover:bg-rose-50' : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'}`}
                          onClick={() => handleToggle(u)}
                          title={u.isActive ? "Bloquear acesso" : "Desbloquear acesso"}
                          aria-label={`${u.isActive ? 'Bloquear' : 'Desbloquear'} o acesso de ${u.name}`}
                        >
                          {u.isActive ? <ShieldOff className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <CredentialsDialog name={issued?.name ?? ''} credentials={issued?.credentials ?? null} onClose={() => setIssued(null)} />

      {editTarget && (
        <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Editar acesso</DialogTitle>
              <DialogDescription>
                Atualize as permissões ou redefina a senha de <strong>{editTarget.name}</strong>.
              </DialogDescription>
            </DialogHeader>
            <UserForm
              mode="edit"
              roles={roles}
              employees={employees}
              units={units}
              unitsError={unitsError}
              initial={{ name: editTarget.name, email: editTarget.email ?? '', roleId: editTarget.roleId, employeeId: editTarget.employeeId ?? NO_EMPLOYEE, unitIds: unitIdsOf(editTarget.units) }}
              submitting={editSub}
              error={formError}
              onSubmit={handleEdit}
              onCancel={() => setEditTarget(null)}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
