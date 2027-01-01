package com.checkon.app.data

import kotlinx.serialization.Serializable

/** Indicadores da aba Gestão (GET /mobile/gestao/painel): o Painel do dia do portal no celular. */
@Serializable
data class ManagerPanel(
    val day: String = "",
    val updatedAt: String = "",
    val checklists: PanelChecklists = PanelChecklists(),
    val inRoute: Int = 0,
    val today: PanelToday = PanelToday(),
    val notStarted: PanelNotStarted = PanelNotStarted(),
    val fleet: PanelFleet = PanelFleet(),
    val ncs: PanelNcs = PanelNcs(),
    val alerts: PanelAlerts = PanelAlerts(),
    val expirations: PanelExpirations = PanelExpirations(),
    val week: PanelWeek = PanelWeek(),
    /** Ausentes hoje pela escala (férias, atestado...): sigla e nome da legenda da empresa. */
    val absences: List<PanelAbsence> = emptyList(),
    /** Quando o celular baixou (preenchido no app). */
    val downloadedAt: Long = 0,
)

@Serializable
data class PanelAbsence(
    val driverId: String = "",
    val name: String = "",
    val code: String = "",
    val label: String? = null,
    /** Último dia seguido da ausência (AAAA-MM-DD); igual a hoje quando volta amanhã. */
    val until: String? = null,
)

@Serializable
data class PanelChecklists(val done: Int = 0, val expected: Int = 0, val yesterday: Int = 0)

/** Hoje: motoristas em atividade (checklist ou rota), km rodados e trechos (abertos e no total). */
@Serializable
data class PanelToday(val activeDrivers: Int = 0, val kmDriven: Int = 0, val trips: Int = 0, val openTrips: Int = 0)

@Serializable
data class PanelNotStarted(val count: Int = 0, val late: Int = 0, val usesSchedule: Boolean = false)

@Serializable
data class PanelFleet(val total: Int = 0, val released: Int = 0, val attention: Int = 0, val blocked: Int = 0, val list: List<PanelVehicle> = emptyList())

@Serializable
data class PanelVehicle(val id: String, val plate: String, val status: String, val reason: String? = null)

@Serializable
data class PanelNcs(val total: Int = 0, val bySeverity: Map<String, Int> = emptyMap())

@Serializable
data class PanelAlerts(
    val forgottenRoutes: List<PanelForgottenRoute> = emptyList(),
    val submissionIssues: List<PanelIssue> = emptyList(),
    val pendingExtraShifts: Int = 0,
)

@Serializable
data class PanelForgottenRoute(val id: String, val startedAt: String, val driver: String, val plate: String, val place: String)

@Serializable
data class PanelIssue(
    val id: String,
    val kind: String,
    val userName: String? = null,
    val vehicleLabel: String? = null,
    val reason: String? = null,
    val createdAt: String = "",
)

@Serializable
data class PanelExpirations(val counts: PanelExpirationCounts = PanelExpirationCounts(), val items: List<PanelExpiration> = emptyList())

@Serializable
data class PanelExpirationCounts(val expired: Int = 0, val soon: Int = 0)

@Serializable
data class PanelExpiration(val label: String, val subject: PanelSubject, val expiresAt: String, val daysLeft: Int, val state: String, val kind: String = "", val refId: String? = null)

@Serializable
data class PanelSubject(val type: String, val name: String, val id: String = "")

@Serializable
data class PanelWeek(val kmDriven: Int = 0, val trips: Int = 0, val checklists: Int = 0, val fuelLiters: Double = 0.0, val fuelCost: Double? = null)

/** Ficha do motorista (GET /mobile/team/driver/{id}). */
@Serializable
data class TeamDriverDetail(
    val day: String = "",
    val driver: TeamDriverInfo,
    val week: List<TeamWeekDay> = emptyList(),
    val legs: List<TeamDriverLeg> = emptyList(),
    val inspections: List<TeamDriverInspection> = emptyList(),
)

@Serializable
data class TeamDriverInfo(
    val id: String,
    val name: String,
    val matricula: String? = null,
    val avatar: String? = null,
    val phone: String? = null,
    val jobTitle: String? = null,
    val workScale: String? = null,
    val cnhExpiresAt: String? = null,
)

@Serializable
data class TeamWeekDay(
    val day: String,
    val weekday: String,
    val off: Boolean,
    val shift: String? = null,
    val vehicle: String? = null,
    val front: String? = null,
    val destination: String? = null,
    /** Folga com ausência marcada na escala (férias, atestado...): sigla e nome da legenda. */
    val absence: TeamAbsence? = null,
)

@Serializable
data class TeamDriverLeg(
    val id: String,
    val open: Boolean,
    val text: String,
    val vehicle: String,
    val startedAt: String,
    val startedDay: String = "",
    val endedAt: String? = null,
    val startKm: Int,
    val endKm: Int? = null,
    val kmDriven: Int? = null,
)

@Serializable
data class TeamDriverInspection(val id: String, val day: String? = null, val at: String? = null, val vehicle: String, val template: String? = null, val problems: Int = 0)

/** NC na lista da gestão (GET /mobile/gestao/ncs). */
@Serializable
data class ManagerNc(
    val id: String,
    val title: String,
    val severity: String,
    val status: String,
    val source: String = "CHECKLIST",
    val occurrences: Int = 1,
    val since: String = "",
    val vehicle: ManagerNcVehicle? = null,
)

@Serializable
data class ManagerNcVehicle(val id: String, val label: String, val status: String)

@Serializable
data class ManagerNcList(val items: List<ManagerNc> = emptyList())

@Serializable
data class PhotoRef(val photoUrl: String)

/** NC com o relato, as fotos e a tratativa (GET /mobile/gestao/ncs/{id}). */
@Serializable
data class ManagerNcDetail(
    val id: String,
    val title: String,
    val severity: String,
    val status: String,
    val source: String = "CHECKLIST",
    val occurrences: Int = 1,
    val since: String = "",
    val vehicle: ManagerNcVehicle? = null,
    val description: String? = null,
    val reportedBy: String? = null,
    val photos: List<PhotoRef> = emptyList(),
    val actions: List<ManagerNcAction> = emptyList(),
)

@Serializable
data class ManagerNcAction(
    val id: String,
    val by: String,
    val at: String = "",
    val day: String = "",
    val fromStatus: String? = null,
    val toStatus: String? = null,
    val text: String? = null,
    val photos: List<PhotoRef> = emptyList(),
)

@Serializable
data class NcActionPayload(val text: String? = null, val status: String? = null, val photoUrls: List<String> = emptyList())

@Serializable
data class VehicleStatusPayload(val status: String)

@Serializable
data class VehicleStatusResult(val id: String, val status: String)

/** Aviso de trabalho fora da escala esperando o gestor (GET /mobile/gestao/extra-shifts). */
@Serializable
data class PendingExtraShift(
    val id: String,
    val day: String,
    val driver: TeamPerson,
    val workFront: WorkFrontRef? = null,
    val reasonLabel: String? = null,
    val authorizerName: String? = null,
    val note: String? = null,
)

@Serializable
data class WorkFrontRef(val id: String, val name: String)

@Serializable
data class ExtraShiftDecision(val acceptRisk: Boolean? = null, val riskNote: String? = null, val note: String? = null)

/** Semana da equipe para editar pelo app (GET /mobile/gestao/escala). */
@Serializable
data class ScheduleWeek(
    val scope: String = "CONTRATOS",
    val days: List<ScheduleWeekDay> = emptyList(),
    val drivers: List<ScheduleRow> = emptyList(),
    val vehicles: List<ScheduleVehicle> = emptyList(),
    val fronts: List<ScheduleFront> = emptyList(),
    /** Siglas de ausência da legenda da empresa (férias, atestado...), para marcar o dia pelo app. */
    val absences: List<ScheduleAbsence> = emptyList(),
)

@Serializable
data class ScheduleAbsence(val code: String, val label: String)

/** Marca (ou tira, com [code] nulo) uma ausência nos dias do colaborador: PUT /mobile/gestao/escala/marca. */
@Serializable
data class ScheduleMark(val driverId: String, val from: String, val to: String, val code: String? = null, val replaceWork: Boolean? = null)

@Serializable
data class ScheduleWeekDay(val day: String, val weekday: String)

@Serializable
data class ScheduleRow(val driver: TeamPerson, val days: List<ScheduleCell> = emptyList(), val alerts: List<ScheduleAlert> = emptyList())

/** Alerta da semana de um motorista (lei, ritmo fora da escala, domingos seguidos sem folga). */
@Serializable
data class ScheduleAlert(val code: String = "", val severity: String = "ALERTA", val message: String = "")

@Serializable
data class ScheduleCell(
    val day: String,
    val off: Boolean = true,
    val start: String? = null,
    val end: String? = null,
    val vehicleId: String? = null,
    val vehicle: String? = null,
    val workFrontId: String? = null,
    val front: String? = null,
    val destination: String? = null,
    val risk: Boolean = false,
    /** Sigla do dia como na escala do portal (T1, FG, FE...); nula em dia montado no app e ainda não salvo. */
    val code: String? = null,
    /** Descrição da sigla na legenda da empresa (ex.: Manhã, Folga, Férias). */
    val codeLabel: String? = null,
    /** Ausência marcada pelo gestor (férias, atestado...), não folga da escala. */
    val absence: Boolean = false,
)

@Serializable
data class ScheduleVehicle(val id: String, val label: String, val unitId: String)

@Serializable
data class ScheduleFront(val id: String, val name: String, val unitId: String)

/** Gravar um dia (PUT /mobile/gestao/escala). Sem turno, veículo, frente nem destino, vira folga. */
@Serializable
data class ScheduleSave(
    val driverId: String,
    val day: String,
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
    val vehicleId: String? = null,
    val workFrontId: String? = null,
    val destinationName: String? = null,
    val acceptRisk: Boolean? = null,
    val riskNote: String? = null,
)

/** Regras da escala no app. */
object ScheduleRules {
    /** Os mesmos turnos prontos do portal. */
    val PRESETS = listOf("D" to ("07:00" to "16:00"), "N" to ("22:00" to "06:00"), "D12" to ("07:00" to "19:00"), "N12" to ("19:00" to "07:00"))

    private val TIME = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")

    fun validTime(value: String): Boolean = TIME.matches(value)

    /** Sigla da célula, igual ao portal: T para dia de trabalho, F para folga. */
    /** Sigla do dia: a da escala da empresa quando a API manda; senão F (folga) ou T (trabalho). */
    fun code(cell: ScheduleCell): String = cell.code?.takeIf { it.isNotBlank() } ?: if (cell.off) "F" else "T"

    /** Rótulo do turno pronto pelo horário (ex.: 07–16). */
    fun presetLabel(times: Pair<String, String>): String = "${times.first.take(2)}–${times.second.take(2)}"

    /** Primeiro dia de 7 dias antes ou depois (AAAA-MM-DD). */
    fun shiftWeek(day: String, weeks: Int): String = java.time.LocalDate.parse(day).plusDays(7L * weeks).toString()
}

/** Avisos do gestor (GET /mobile/gestao/alerts): NC grave, trabalho fora da escala e rota esquecida. */
@Serializable
data class ManagerAlerts(val serverTime: String, val items: List<ManagerAlertItem> = emptyList())

@Serializable
data class ManagerAlertItem(val id: String, val title: String, val text: String)

/** Frota para o gestor (GET /mobile/gestao/frota). */
@Serializable
data class FleetList(val items: List<FleetVehicle> = emptyList())

@Serializable
data class FleetVehicle(
    val id: String,
    val label: String,
    val model: String? = null,
    val fleet: String? = null,
    val status: String,
    val mileage: Int = 0,
    val ncs: FleetNcs = FleetNcs(),
    val inUseBy: FleetInUse? = null,
    val lastInspection: FleetInspection? = null,
)

@Serializable
data class FleetNcs(val total: Int = 0, val critical: Int = 0)

@Serializable
data class FleetInUse(val driver: String, val since: String, val day: String = "")

@Serializable
data class FleetInspection(val day: String, val driver: String? = null)

/** Movimento de hoje (GET /mobile/gestao/dia): trechos de rota e inspeções. */
@Serializable
data class DayMovement(
    val day: String = "",
    val kmDriven: Int = 0,
    val trips: List<DayTrip> = emptyList(),
    val inspections: List<DayInspection> = emptyList(),
)

@Serializable
data class DayTrip(
    val id: String,
    val driverId: String,
    val driver: String,
    val vehicle: String,
    val text: String,
    val open: Boolean,
    val startedAt: String,
    val startedDay: String = "",
    val endedAt: String? = null,
    val kmDriven: Int? = null,
)

@Serializable
data class DayInspection(
    val id: String,
    val driverId: String? = null,
    val driver: String,
    val vehicle: String,
    val at: String? = null,
    val template: String? = null,
    val problems: Int = 0,
)

/** Linha do histórico de inspeções (GET /mobile/gestao/inspecoes?dias=&problemas=). */
@Serializable
data class InspectionRow(
    val id: String,
    val day: String? = null,
    val at: String? = null,
    val template: String? = null,
    val vehicle: String,
    val driver: String,
    val problems: Int = 0,
)

/** Inspeção completa para o gestor (GET /mobile/gestao/inspecoes/{id}). */
@Serializable
data class ManagerInspection(
    val id: String,
    val day: String? = null,
    val at: String? = null,
    val template: String? = null,
    /** Versão do formulário do cliente quando a inspeção foi feita (ex.: "Rev. 05 · 10/12/2026"). */
    val formVersion: String? = null,
    val vehicle: ManagerRef,
    val driver: ManagerPersonRef? = null,
    val odometerKm: Int? = null,
    val signedName: String? = null,
    val warning: String? = null,
    val problems: Int = 0,
    val answers: List<ManagerAnswer> = emptyList(),
)

@Serializable
data class ManagerRef(val id: String, val label: String)

@Serializable
data class ManagerPersonRef(val id: String, val name: String)

@Serializable
data class ManagerAnswer(
    val id: String,
    val item: String,
    val category: String? = null,
    val critical: Boolean = false,
    /** CONFORME, NAO_CONFORME ou NA. */
    val status: String,
    val value: String? = null,
    val observations: String? = null,
    val photoUrl: String? = null,
    /** Até 3 fotos do item (a primeira é a mesma de [photoUrl]). */
    val photoUrls: List<String> = emptyList(),
)

/** Abastecimentos dos últimos 30 dias (GET /mobile/gestao/abastecimentos). */
@Serializable
data class ManagerFuel(
    val totals: ManagerFuelTotals = ManagerFuelTotals(),
    val vehicles: List<ManagerFuelVehicle> = emptyList(),
    val records: List<ManagerFuelRecord> = emptyList(),
)

@Serializable
data class ManagerFuelTotals(val count: Int = 0, val liters: Double = 0.0, val totalCost: Double = 0.0)

@Serializable
data class ManagerFuelVehicle(val label: String, val count: Int = 0, val liters: Double = 0.0, val totalCost: Double = 0.0, val kmPerLiter: Double? = null)

@Serializable
data class ManagerFuelRecord(
    val id: String,
    val day: String,
    val vehicle: String,
    val driver: String,
    val odometerKm: Int = 0,
    val liters: Double = 0.0,
    val totalCost: Double? = null,
    val pricePerLiter: Double? = null,
    val priceWarning: Boolean = false,
    val kmPerLiter: Double? = null,
    val fullTank: Boolean = true,
    val station: String? = null,
)

/** Vencimentos dos próximos 60 dias (GET /mobile/gestao/vencimentos). */
@Serializable
data class ManagerExpirations(val counts: PanelExpirationCounts = PanelExpirationCounts(), val items: List<PanelExpiration> = emptyList())

/** Ficha do veículo (GET /mobile/gestao/veiculos/{id}). */
@Serializable
data class VehicleDetail(
    val id: String,
    val label: String,
    val model: String? = null,
    val fleet: String? = null,
    val status: String,
    val mileage: Int = 0,
    val ncs: List<VehicleNc> = emptyList(),
    val inspections: List<VehicleInspection> = emptyList(),
    val fuel: List<VehicleFuel> = emptyList(),
    val trips: List<VehicleTrip> = emptyList(),
)

@Serializable
data class VehicleNc(val id: String, val title: String, val severity: String, val status: String, val since: String = "")

@Serializable
data class VehicleInspection(val id: String, val day: String? = null, val driver: String? = null, val template: String? = null, val problems: Int = 0)

@Serializable
data class VehicleFuel(val id: String, val day: String, val liters: Double = 0.0, val totalCost: Double? = null, val odometerKm: Int = 0, val driver: String? = null)

@Serializable
data class VehicleTrip(val id: String, val day: String, val driver: String, val text: String, val open: Boolean, val kmDriven: Int? = null)

/** Desempenho da equipe (GET /mobile/gestao/desempenho?dias=7|30). */
@Serializable
data class TeamPerformance(val days: Int = 7, val totals: PerformanceTotals = PerformanceTotals(), val drivers: List<DriverPerformance> = emptyList())

@Serializable
data class PerformanceTotals(val kmDriven: Int = 0, val trips: Int = 0, val inspections: Int = 0)

@Serializable
data class DriverPerformance(
    val driver: TeamPerson,
    val kmDriven: Int = 0,
    val trips: Int = 0,
    val inspections: Int = 0,
    val inspectionsWithProblems: Int = 0,
    val ratings: Int = 0,
)

/** Avaliações dos passageiros dos últimos 30 dias (GET /mobile/gestao/avaliacoes). */
@Serializable
/** A média de estrelas não vem para o app: fica só no portal, para o gestor. */
data class PassengerRatings(val count: Int = 0, val alerts: Int = 0, val items: List<PassengerRating> = emptyList())

@Serializable
data class PassengerRating(
    val id: String,
    val day: String,
    val rating: Int,
    val tags: List<String> = emptyList(),
    val comment: String? = null,
    val alert: Boolean = false,
    /** NOVA, EM_ANALISE ou TRATADA. */
    val status: String = "NOVA",
    val treatment: String? = null,
    val treatedBy: String? = null,
    val driver: ManagerPersonRef? = null,
    val vehicle: String,
)

@Serializable
data class RatingTreatment(val status: String, val treatment: String? = null)

/** Manutenção (GET /mobile/gestao/manutencao). */
@Serializable
data class MaintenanceOverview(val summary: Map<String, Int> = emptyMap(), val vehicles: List<MaintenanceVehicle> = emptyList())

@Serializable
data class MaintenanceVehicle(val id: String, val label: String, val mileage: Int = 0, val state: String, val plans: List<MaintenancePlanState> = emptyList())

@Serializable
data class MaintenancePlanState(val id: String? = null, val name: String, val state: String, val remainingKm: Int = 0, val dueKm: Int = 0, val remainingDays: Int? = null)

/** Sugestões dos passageiros (GET /mobile/gestao/sugestoes). */
@Serializable
data class SuggestionList(val counts: Map<String, Int> = emptyMap(), val items: List<PassengerSuggestion> = emptyList())

@Serializable
data class PassengerSuggestion(
    val id: String,
    val protocol: String,
    val category: String,
    val text: String,
    /** RECEBIDA, PRIORIZADA, EM_ANDAMENTO, RESOLVIDA ou ARQUIVADA. */
    val status: String,
    val priority: String? = null,
    val dueDate: String? = null,
    val response: String? = null,
    val rating: Int? = null,
    val day: String = "",
    val vehicle: String? = null,
    val unit: String? = null,
)

@Serializable
data class SuggestionAction(val action: String, val priority: String? = null, val dueDate: String? = null, val response: String? = null)

@Serializable
data class CloseLegPayload(val endKm: Int, val endedAt: String, val note: String)

/** Colaboradores (GET /mobile/gestao/colaboradores). */
@Serializable
data class PeopleList(val items: List<Person> = emptyList())

@Serializable
data class Person(
    val id: String,
    val name: String,
    val matricula: String? = null,
    val avatar: String? = null,
    val phone: String? = null,
    val jobTitle: String? = null,
    val workScale: String? = null,
    val relief: Boolean = false,
    val cnh: PersonCnh = PersonCnh(),
    val access: PersonAccess? = null,
)

@Serializable
data class PersonCnh(val category: String? = null, val expiresAt: String? = null, val state: String = "SEM_DATA")

@Serializable
data class PersonAccess(val role: String, val active: Boolean = true, val userId: String? = null)

/** Km por veículo (GET /mobile/gestao/km-veiculos?dias=7|30|90). */
@Serializable
data class VehicleKmReport(val days: Int = 30, val totalKm: Int = 0, val items: List<VehicleKm> = emptyList())

@Serializable
data class VehicleKm(
    val id: String,
    val label: String,
    val mileage: Int = 0,
    val kmDriven: Int = 0,
    val trips: Int = 0,
    val drivers: List<String> = emptyList(),
    val liters: Double = 0.0,
    val fuelCost: Double = 0.0,
    val kmPerLiter: Double? = null,
)

/** Textos da aba Gestão (sem Android: testável na JVM). */
object ManagerRules {
    val MANAGER_ROLES = setOf("ADMIN_EMPRESA", "GESTOR", "SUPERVISOR", "TST")

    fun isManager(role: String?): Boolean = role in MANAGER_ROLES

    /** Gestor e administrador: respondem sugestões e fecham rota esquecida (como no portal). */
    fun isPanelManager(role: String?): Boolean = role == "GESTOR" || role == "ADMIN_EMPRESA"

    fun maintenanceLabel(state: String): String = when (state) {
        "VENCIDA" -> "Vencida"
        "PROXIMA" -> "Próxima"
        "SEM_KM" -> "Sem km"
        "EM_DIA" -> "Em dia"
        else -> state
    }

    fun suggestionStatusLabel(status: String): String = when (status) {
        "RECEBIDA" -> "Recebida"
        "PRIORIZADA" -> "Priorizada"
        "EM_ANDAMENTO" -> "Em andamento"
        "RESOLVIDA" -> "Resolvida"
        "ARQUIVADA" -> "Arquivada"
        else -> status
    }

    /** Ações possíveis na sugestão em cada situação (a mesma ordem do portal). */
    fun suggestionActions(status: String): List<Pair<String, String>> = when (status) {
        "RECEBIDA" -> listOf("PRIORIZAR" to "Priorizar", "ARQUIVAR" to "Arquivar")
        "PRIORIZADA" -> listOf("INICIAR" to "Iniciar", "RESOLVER" to "Resolver", "ARQUIVAR" to "Arquivar")
        "EM_ANDAMENTO" -> listOf("RESOLVER" to "Resolver", "ARQUIVAR" to "Arquivar")
        "RESOLVIDA", "ARQUIVADA" -> listOf("REABRIR" to "Reabrir")
        else -> emptyList()
    }

    /** Aviso do gestor no formato dos avisos do celular (a chave "g:" não se mistura com as do motorista). */
    fun toLocalAlert(item: ManagerAlertItem): LocalAlert = LocalAlert("g:${item.id}", item.title, item.text)

    /** "Checklists 7/10" e a porcentagem (null quando ninguém era esperado). */
    fun percent(done: Int, expected: Int): Int? = if (expected <= 0) null else (done * 100 / expected).coerceAtMost(100)

    fun issueLabel(kind: String): String = when (kind) {
        "CHECKLIST" -> "Checklist com problema no envio"
        "ROTA" -> "Rota com problema no envio"
        "KM_INSPECAO" -> "Km de inspeção corrigido"
        "ROTA_EDITADA" -> "Rota editada pelo motorista"
        "ROTA_DESCARTADA" -> "Rota descartada"
        else -> "Aviso"
    }

    fun severityLabel(severity: String): String = when (severity) {
        "CRITICAL" -> "Crítica"
        "HIGH" -> "Alta"
        "MEDIUM" -> "Média"
        "LOW" -> "Baixa"
        else -> severity
    }

    fun expirationLine(item: PanelExpiration): String = when {
        item.daysLeft < 0 -> "venceu há ${-item.daysLeft} dia${if (item.daysLeft == -1) "" else "s"}"
        item.daysLeft == 0 -> "vence hoje"
        else -> "vence em ${item.daysLeft} dia${if (item.daysLeft == 1) "" else "s"}"
    }

    fun ncStatusLabel(status: String): String = when (status) {
        "OPEN" -> "Aberta"
        "IN_PROGRESS" -> "Em tratativa"
        "RESOLVED" -> "Resolvida"
        "CLOSED" -> "Fechada"
        else -> status
    }

    fun vehicleStatusLabel(status: String): String = when (status) {
        "LIBERADO" -> "Liberado"
        "BLOQUEADO" -> "Bloqueado"
        "ATENCAO" -> "Atenção"
        else -> status
    }

    /**
     * O que falta para registrar a tratativa (as mesmas regras da API): resolver pede o que foi feito, e NC crítica
     * resolvida pede foto da correção. Null quando pode enviar.
     */
    fun actionProblem(text: String, status: String?, photos: Int, severity: String): String? = when {
        text.isBlank() && status == null && photos == 0 -> "Escreva o que foi feito, mude a situação ou anexe uma foto."
        status == "RESOLVED" && text.isBlank() -> "Para resolver, descreva o que foi feito."
        status == "RESOLVED" && severity == "CRITICAL" && photos == 0 -> "NC crítica: anexe a foto da correção para resolver."
        else -> null
    }

    /** "★★★★☆" para a nota de 1 a 5. */
    fun stars(rating: Int): String = "★".repeat(rating.coerceIn(0, 5)) + "☆".repeat(5 - rating.coerceIn(0, 5))

    fun ratingStatusLabel(status: String): String = when (status) {
        "NOVA" -> "Nova"
        "EM_ANALISE" -> "Em análise"
        "TRATADA" -> "Tratada"
        else -> status
    }

    /** "R$ 1.234,50" (ou "—" sem valor). */
    fun money(value: Double?): String = value?.let { "R$ " + "%,.2f".format(java.util.Locale.US, it).replace(",", "#").replace(".", ",").replace("#", ".") } ?: "—"

    /** "45,5 L". */
    fun liters(value: Double): String = "%.1f L".format(java.util.Locale.US, value).replace(".", ",")

    fun formatKm(km: Int): String = "%,d km".format(km).replace(',', '.')

    /** Número para o WhatsApp (wa.me): com DDD vira 55 + DDD + número; já com 55 fica como está. Null se inválido. */
    fun whatsAppNumber(phone: String?): String? {
        val digits = phone.orEmpty().filter { it.isDigit() }
        return when (digits.length) {
            10, 11 -> "55$digits"
            12, 13 -> digits.takeIf { it.startsWith("55") }
            else -> null
        }
    }

    /** Telefone para mostrar: (67) 99999-9999. */
    fun formatPhone(phone: String?): String? {
        val d = phone.orEmpty().filter { it.isDigit() }.let { if (it.length >= 12 && it.startsWith("55")) it.drop(2) else it }
        return when (d.length) {
            11 -> "(${d.take(2)}) ${d.substring(2, 7)}-${d.takeLast(4)}"
            10 -> "(${d.take(2)}) ${d.substring(2, 6)}-${d.takeLast(4)}"
            else -> phone?.takeIf { it.isNotBlank() }
        }
    }
}

/** Regras da troca da senha provisória no app (as mesmas da API). */
object PasswordRules {
    fun problem(current: String, next: String, confirm: String): String? = when {
        current.isEmpty() -> "Informe a senha provisória que você recebeu."
        next.length < 8 -> "A nova senha precisa ter pelo menos 8 caracteres."
        next != confirm -> "As duas senhas novas não são iguais."
        next == current -> "A nova senha precisa ser diferente da provisória."
        else -> null
    }
}

/** Histórico de rotas (GET /mobile/gestao/rotas?dias=&situacao=). */
@Serializable
data class RouteHistory(
    val days: Int = 7,
    val truncated: Boolean = false,
    val totalKm: Int = 0,
    val legs: Int = 0,
    val open: Int = 0,
    val drivers: List<RouteDriverKm> = emptyList(),
    val rows: List<RouteHistoryRow> = emptyList(),
)

@Serializable
data class RouteDriverKm(val name: String, val km: Int = 0, val legs: Int = 0)

@Serializable
data class RouteHistoryRow(
    val id: String,
    val tripId: String,
    val day: String,
    val startedAt: String,
    val endedAt: String? = null,
    val startKm: Int = 0,
    val endKm: Int? = null,
    val kmDriven: Int? = null,
    val status: String = "DONE",
    val route: String = "",
    val originName: String? = null,
    val destinationName: String? = null,
    val vehicle: String = "",
    val driver: String = "",
    val workFront: String? = null,
    val checklist: Boolean = false,
    val edited: String? = null,
)

@Serializable
data class FixLegKmPayload(val startKm: Int, val endKm: Int, val note: String)

@Serializable
data class FixMileagePayload(val km: Int, val note: String)

/** Regras das correções de km feitas pelo gestor no app (as mesmas da API). */
object KmFixRules {
    /** Mensagem do problema ou null quando dá para enviar. */
    fun legProblem(startKm: Int?, endKm: Int?, note: String): String? = when {
        startKm == null -> "Informe o km de saída."
        endKm == null -> "Informe o km de chegada."
        endKm < startKm -> "O km de chegada não pode ser menor que o de saída."
        note.trim().length < 5 -> "Escreva o motivo (pelo menos 5 letras)."
        else -> null
    }

    fun mileageProblem(km: Int?, note: String): String? = when {
        km == null -> "Informe o km do painel."
        note.trim().length < 5 -> "Escreva o motivo (pelo menos 5 letras)."
        else -> null
    }

    /** Hora local "HH:mm" de um horário ISO da API (vazio se não der para ler). */
    fun clock(iso: String?): String = iso?.let {
        runCatching { java.time.Instant.parse(it).atZone(java.time.ZoneId.systemDefault()).toLocalTime().toString().take(5) }.getOrNull()
    } ?: ""
}


/** Regras dos alertas da escala no app. */
object ScheduleAlertRules {
    /** Título curto do alerta para a lista. */
    fun title(code: String): String = when (code) {
        "FORA_DA_ESCALA" -> "Fora da escala cadastrada"
        "DOMINGO_7_SEMANAS" -> "Muitos domingos sem folga"
        "SEM_FOLGA_7_DIAS" -> "7 dias seguidos sem folga"
        "INTERJORNADA" -> "Descanso menor que 11 h"
        "DSR_35H" -> "Folga com menos de 35 h"
        "JORNADA_EXCEDIDA" -> "Jornada acima do limite"
        "FOLGAS_SEMANAIS" -> "Menos de 2 folgas na semana"
        "INTERVALO_CURTO" -> "Almoço curto"
        else -> "Atenção na escala"
    }

    /** Lei quebrada (vermelho) ou só atenção (amarelo). */
    fun isSevere(alerts: List<ScheduleAlert>): Boolean = alerts.any { it.severity == "ERRO" }

    /** "2 alertas" / "1 alerta". */
    fun count(n: Int): String = if (n == 1) "1 alerta" else "$n alertas"
}


/** Escala do mês no app dos colaboradores (GET/PUT /mobile/gestao/escala/publicacao). */
@Serializable
data class SchedulePublication(
    val month: String,
    val enabled: Boolean = true,
    val published: Boolean = false,
    val publishedAt: String? = null,
    val publishedByName: String? = null,
)

@Serializable
data class SchedulePublicationPayload(val month: String, val published: Boolean)

/** Quem pode cobrir um dia (GET /mobile/gestao/cobrir). */
@Serializable
data class CoverList(val candidates: List<CoverCandidate> = emptyList())

@Serializable
data class CoverCandidate(
    val id: String,
    val name: String,
    val matricula: String? = null,
    val jobTitle: String? = null,
    val usualFront: String? = null,
    val scheduled: CoverScheduled? = null,
    val legal: CoverLegal? = null,
)

@Serializable
data class CoverScheduled(val front: String? = null, val vehicle: String? = null, val destination: String? = null, val start: String? = null, val end: String? = null)

@Serializable
data class CoverLegal(val errors: List<String> = emptyList(), val alerts: List<String> = emptyList())

/** Regras de quem pode cobrir: livre, com alerta, fora da lei ou já escalado. */
object CoverRules {
    enum class Kind { FREE, ALERT, ILLEGAL, SCHEDULED }

    fun kind(c: CoverCandidate): Kind = when {
        c.scheduled != null -> Kind.SCHEDULED
        c.legal?.errors?.isNotEmpty() == true -> Kind.ILLEGAL
        c.legal?.alerts?.isNotEmpty() == true -> Kind.ALERT
        else -> Kind.FREE
    }

    fun label(k: Kind): String = when (k) {
        Kind.FREE -> "De folga, dentro da lei"
        Kind.ALERT -> "De folga, com alerta"
        Kind.ILLEGAL -> "Fora da lei se escalar"
        Kind.SCHEDULED -> "Já escalado no dia"
    }

    /** Mês "2026-12" de um dia "2026-12-16". */
    fun monthOf(day: String): String = day.take(7)
}

/** Registrar manutenção feita (POST /mobile/gestao/manutencao/registro). */
@Serializable
data class MaintenanceRecordPayload(
    val vehicleId: String,
    val planId: String? = null,
    val title: String? = null,
    val performedAt: String,
    val km: Int,
    val workshop: String? = null,
)

/** Corrigir um trecho de rota inteiro (PUT /mobile/gestao/rotas/{id}). */
@Serializable
data class LegEditPayload(
    val startKm: Int,
    val endKm: Int? = null,
    val startedAt: String,
    val endedAt: String? = null,
    val originName: String? = null,
    val destinationName: String? = null,
    val note: String,
)
