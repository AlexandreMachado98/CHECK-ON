// Shared domain types for the web app

/** Contrato. Cada frota pertence a um; gestores e supervisores veem só as deles. */
export interface Unit {
  id: string;
  name: string;
  /** Cliente do contrato (opcional). */
  client?: string | null;
  isActive: boolean;
  _count?: { fleets: number; employees: number; users: number };
}

/** Frente de trabalho: cadastrada pelo gestor dentro de um contrato; o motorista a escolhe ao iniciar a rota. */
export interface WorkFront {
  id: string;
  name: string;
  isActive: boolean;
  unitId: string;
  unit: Pick<Unit, 'id' | 'name' | 'isActive'>;
}

/** Vínculo com um contrato, como a API devolve em colaboradores, usuários e modelos. */
export interface UnitLink {
  unit: Pick<Unit, 'id' | 'name'> & { client?: string | null };
}

export interface Fleet {
  id: string;
  name: string;
  description?: string;
  isActive: boolean;
  vehicles?: Vehicle[];
  _count?: { vehicles: number };
  /** Contrato da frota. */
  unitId?: string;
  unit?: Pick<Unit, 'id' | 'name'> & { client?: string | null };
}

export interface Vehicle {
  id: string;
  plate: string;
  /** Validade dos documentos (data). */
  crlvExpiresAt?: string | null;
  insuranceExpiresAt?: string | null;
  tachographExpiresAt?: string | null;
  prefix?: string;
  brand: string;
  model: string;
  year: number;
  isActive: boolean;
  /** Status operacional calculado pelas NCs ativas. */
  status?: VehicleStatus;
  mileage?: number;
  fleetId: string;
  fleet?: Pick<Fleet, 'id' | 'name'> & Partial<Fleet>;
  /** NCs ativas (abertas ou em tratativa) do veículo. */
  _count?: { ncs: number };
  /** Situação das NCs/manual, sem a eletromecânica (o `status` já é a situação mostrada). */
  operationalStatus?: VehicleStatus;
  /** Inspeção eletromecânica (API antiga não manda). */
  electromechanical?: EmStatus;
}

export type EmState = 'SEM_REGISTRO' | 'EM_DIA' | 'VENCE_EM_BREVE' | 'VENCIDA' | 'LIBERADA';
export interface EmStatus {
  state: EmState;
  expiresAt: string | null;
  daysLeft: number | null;
  releasedUntil: string | null;
}

export type VehicleStatus = 'LIBERADO' | 'ATENCAO' | 'BLOQUEADO';

export interface Role {
  id: string;
  name: string;
  /** Nome em português para exibir (ex.: "Administrador da empresa"). */
  label: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  role?: Role;
  roleId: string;
  /** Colaborador vinculado ao login (o motorista precisa dele para registrar checklist no app). */
  employeeId?: string | null;
  employee?: { id: string; name: string; matricula?: string | null } | null;
  mustChangePassword?: boolean;
  lockedUntil?: string | null;
  /** Contratos que o gestor ou supervisor enxerga. */
  units?: UnitLink[];
}

export interface Tenant {
  id: string;
  name: string;
  code?: string | null;
  cnpj: string | null;
  plan: string;
  isActive: boolean;
  createdAt: string;
  /** Empresa dona da plataforma (a do super admin): não pode ser desativada. */
  isPlatform?: boolean;
  _count: { users: number; vehicles: number; employees: number };
}

export interface Employee {
  id: string;
  name: string;
  /** CNH: só dígitos, categoria e validade ("2027-03-10T00:00:00.000Z"). */
  cnhNumber?: string | null;
  cnhCategory?: string | null;
  cnhExpiresAt?: string | null;
  matricula?: string;
  jobTitle?: string;
  role?: string;
  admissionDate?: string | null;
  departmentName?: string | null;
  supervisorId?: string | null;
  supervisor?: Pick<Employee, 'id' | 'name' | 'jobTitle'> | null;
  tenant?: { name: string };
  avatar?: string | null;
  phone?: string | null;
  badgeToken?: string | null;
  companyIntegrationDate?: string | null;
  companyIntegrationExpiresAt?: string | null;
  clientIntegrationDate?: string | null;
  clientIntegrationExpiresAt?: string | null;
  trainings?: EmployeeTraining[];
  isActive: boolean;
  userId?: string;
  /** Login do colaborador (aplicativo / portal), se a empresa criou. */
  user?: EmployeeAccess | null;
  /** Contratos em que o colaborador trabalha (o motorista vê os veículos deles no app). */
  units?: UnitLink[];
}

export interface EmployeeTraining {
  id?: string;
  name: string;
  completedAt: string;
  expiresAt?: string | null;
  /** Validade indeterminada (sem vencimento). */
  noExpiry?: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  tenantId?: string;
  tenantName?: string;
  /** Nome do perfil, como a API devolve no login (ex.: "SUPER_ADMIN", "GESTOR"). */
  role?: string;
  /** Super admin dentro do painel de uma empresa ("Acessar empresa"). */
  impersonating?: boolean;
  /** Código da empresa (login por matrícula). */
  tenantCode?: string | null;
  /** Emoji de perfil (no lugar da foto). */
  avatar?: string | null;
  /** Senha provisória: precisa trocar antes de usar o portal. */
  mustChangePassword?: boolean;
}

/** Login gerado para um colaborador, mostrado uma única vez para a empresa entregar à pessoa. */
export interface AccessCredentials {
  companyCode: string | null;
  matricula: string | null;
  email: string | null;
  /** null para o motorista: no aplicativo ele entra só com código da empresa + matrícula. */
  temporaryPassword: string | null;
}

export interface EmployeeAccess {
  id: string;
  email: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  role: { name: string };
}

export interface AdminAccessLog {
  id: string;
  createdAt: string;
  ip: string | null;
  adminUser: { name: string; email: string };
  tenant: { id: string; name: string };
}

// ─── Checklist Builder ────────────────────────────────────────────────────────

export type ItemType = 'PASS_FAIL' | 'TEXT' | 'NUMBER' | 'PHOTO';

export interface TemplateItem {
  id: string;
  text: string;
  type: ItemType;
  isRequired: boolean;
  /** Não conforme em item crítico gera NC crítica e bloqueia o veículo. */
  isCritical: boolean;
  /** Quando a resposta precisa vir com foto. Não se aplica a itens do tipo PHOTO. */
  photoRequirement: PhotoRequirement;
  order: number;
  categoryId: string;
}

export type PhotoRequirement = 'NONE' | 'ON_NON_COMPLIANCE' | 'ALWAYS';

export interface TemplateCategory {
  id: string;
  name: string;
  order: number;
  templateId: string;
  items: TemplateItem[];
}

export interface Template {
  id: string;
  name: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  categories: TemplateCategory[];
  _count?: { categories: number };
  /** Vale em todos os contratos. Falso: só nos contratos de `units`. */
  allUnits?: boolean;
  units?: UnitLink[];
  /** Pede o km do veículo no checklist do app (obrigatório quando ligado). */
  askOdometer?: boolean;
  /** Versão do formulário do cliente (ex.: "Rev. 05") e data da revisão (AAAA-MM-DD). */
  formVersion?: string | null;
  formUpdatedAt?: string | null;
  /** Falso quando o modelo também vale para contratos que quem está logado não vê (só o admin altera). */
  canEdit?: boolean;
}

export interface ChecklistAnswer {
  id: string;
  itemId: string;
  isCompliant: boolean;
  /** "Não se aplica": o item não existe neste veículo. */
  notApplicable?: boolean;
  textValue?: string | null;
  numberValue?: number | null;
  photoUrl?: string | null;
  /** Até 3 fotos do item (a primeira é a mesma de photoUrl). */
  photoUrls?: string[];
  observations?: string | null;
  /** NC ativa à qual esta resposta foi agrupada (reincidência). */
  recurrentNcId?: string | null;
  /** Cópia da pergunta no momento da resposta (editar o modelo não muda o histórico). */
  itemText?: string | null;
  itemType?: string | null;
  itemIsCritical?: boolean | null;
  categoryName?: string | null;
  item?: TemplateItem;
  nonConformity?: NC | null;
}

export interface Checklist {
  id: string;
  status: string;
  /** Versão do formulário do cliente quando o checklist foi enviado (ex.: "Rev. 05 · 10/12/2026"). */
  formVersion?: string | null;
  startedAt: string;
  completedAt?: string;
  syncedAt?: string | null;
  clientId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  vehicleId: string;
  driverId: string;
  templateId: string;
  vehicle?: Vehicle;
  driver?: Employee;
  template?: Template;
  answers?: ChecklistAnswer[];
  /** Na lista paginada: quantidade de itens não conformes (as respostas vêm só nos detalhes). */
  ncCount?: number;
  templateName?: string | null;
  /** Versão do modelo usada nesta inspeção. */
  templateVersion?: number | null;
  /** Assinatura do colaborador ao concluir (imagem) e o nome de quem assinou. Inspeções antigas não têm. */
  signatureUrl?: string | null;
  signedName?: string | null;
  /** Conferência do responsável (Supervisor ou TST). Na lista vêm só nome, perfil e data; no detalhe, completas. */
  signatures?: ChecklistSignature[];
  /** Km do veículo (hodômetro) informado na inspeção. */
  odometerKm?: number | null;
  /** Aviso gravado no envio (veículo mudou de contrato, km com salto absurdo...). */
  syncWarning?: string | null;
  /** Correções do motorista no app (km) e avisos do envio, mais recentes primeiro. */
  notices?: { kind: string; userName: string | null; reason: string; createdAt: string }[];
  /** Aparelho que enviou a inspeção (auditoria do login sem senha do aplicativo). */
  deviceInfo?: string | null;
}

/** Resposta das listas paginadas da API (?page=). */
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type NCStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type NCSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface NC {
  id: string;
  status: NCStatus;
  severity: NCSeverity;
  notes?: string | null;
  occurrences: number;
  lastOccurrenceAt?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  /** Vazio na avaria relatada pelo motorista no app. */
  answerId?: string | null;
  vehicleId?: string | null;
  itemId?: string | null;
  /** CHECKLIST (inspeção) ou RELATO (avaria relatada no app). */
  source?: 'CHECKLIST' | 'RELATO';
  /** Avaria relatada no app: tipo, descrição, quem relatou e as fotos. */
  report?: { category: string; text: string | null; driverName: string | null; photos: { photoUrl: string }[] } | null;
  vehicle?: Vehicle | null;
  item?: TemplateItem | null;
  answer?: ChecklistAnswer & {
    checklist?: Checklist;
    item?: TemplateItem;
  };
  _count?: { recurrences: number };
  /** Só no detalhe (GET /ncs/:id): histórico da tratativa e reincidências. */
  actions?: NcAction[];
  recurrences?: Array<{ id: string; photoUrl?: string | null; observations?: string | null; createdAt: string; checklist?: { completedAt?: string | null; driver?: { name: string } | null } | null }>;
}

/** Registro da tratativa de uma NC. */
export interface NcAction {
  id: string;
  userName: string;
  fromStatus?: NCStatus | null;
  toStatus?: NCStatus | null;
  text?: string | null;
  photoUrls: string[];
  createdAt: string;
}

export interface DashboardSummary {
  activeVehicles: number;
  activeFleets: number;
  activeEmployees: number;
  activeUsers: number;
  vehicleStatus: Record<VehicleStatus, number>;
  ncs: { active: number; critical: number; recurrent: number };
  inspections: { today: number; last7Days: number };
  /** Implantação: modelo ativo, alguém com acesso ao app e alguma inspeção já feita. */
  setup?: { hasTemplate: boolean; hasAppAccess: boolean; hasInspection: boolean; hasMaintenancePlan?: boolean; hasPassengerQr?: boolean; hasElectromechanical?: boolean; breathEnabled?: boolean; hasBreathDevice?: boolean };
}

/** Extrai a mensagem de erro devolvida pela API NestJS. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  const message = data?.message;
  if (Array.isArray(message)) return message.join(' ');
  if (message) return message;
  // Erro gerado no próprio painel (ex.: resposta inesperada da API): a mensagem já está em português.
  if (error instanceof Error && !(error as { isAxiosError?: boolean }).isAxiosError) return error.message || fallback;
  return fallback;
}

/** Fotos do item do checklist (até 3): photoUrls, ou só photoUrl nos checklists antigos. */
export function answerPhotoList(answer: { photoUrl?: string | null; photoUrls?: string[] | null }): string[] {
  const list = answer.photoUrls?.length ? answer.photoUrls : answer.photoUrl ? [answer.photoUrl] : [];
  return [...new Set(list.filter(Boolean))];
}

/** Assinatura eletrônica de conferência do checklist (Supervisor ou TST). intact = o conteúdo não mudou depois. */
export interface ChecklistSignature {
  id?: string;
  userId?: string;
  userName: string;
  role: string;
  roleLabel?: string;
  /** AVANCADA (assinatura eletrônica com senha e selo) ou IMAGEM (desenhada, versão anterior). */
  method?: 'AVANCADA' | 'IMAGEM' | string;
  methodLabel?: string;
  /** Código de verificação público (página /assinatura/<código>). */
  code?: string | null;
  email?: string | null;
  imageUrl?: string | null;
  signedAt: string;
  contentHash?: string;
  intact?: boolean;
  /** Selo da plataforma: VALIDO, CHAVE_ANTERIOR ou INVALIDO (registro alterado). */
  seal?: 'VALIDO' | 'CHAVE_ANTERIOR' | 'INVALIDO' | null;
  /** Excluída: continua no histórico (quem excluiu, quando e o motivo), sem contar como assinada. */
  revokedAt?: string | null;
  revokedByName?: string | null;
  revokedReason?: string | null;
}
