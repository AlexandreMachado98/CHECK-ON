package com.checkon.app.data

import kotlinx.serialization.Serializable

/** Formatos da API do CHECK-ON (rotas de login do app e do celular). */

@Serializable
data class SessionUser(
    val id: String,
    val name: String,
    val tenantId: String,
    val tenantName: String = "",
    val tenantCode: String? = null,
    val role: String = "",
    /** Senha provisória (perfis de gestão): o app pede a senha definitiva antes de abrir. */
    val mustChangePassword: Boolean = false,
)

@Serializable
data class Session(val accessToken: String, val refreshToken: String, val user: SessionUser)

@Serializable
data class TokenResponse(
    @kotlinx.serialization.SerialName("access_token") val accessToken: String,
    @kotlinx.serialization.SerialName("refresh_token") val refreshToken: String,
    val user: SessionUser,
)

@Serializable
data class TemplateItem(
    val id: String,
    val text: String,
    val type: String = "PASS_FAIL", // PASS_FAIL, TEXT, NUMBER, PHOTO
    val isRequired: Boolean = true,
    val isCritical: Boolean = false,
    val photoRequirement: String = "NONE", // NONE, ON_NON_COMPLIANCE, ALWAYS
    val order: Int = 0,
)

@Serializable
data class TemplateCategory(val id: String, val name: String, val order: Int = 0, val items: List<TemplateItem> = emptyList())

@Serializable
data class Template(
    val id: String,
    val name: String,
    val description: String? = null,
    val version: Int = 1,
    val categories: List<TemplateCategory> = emptyList(),
    /** Vale em todos os contratos. Falso: só nos veículos dos contratos em [units]. */
    val allUnits: Boolean = true,
    val units: List<TemplateUnit> = emptyList(),
    /** Pede o km do veículo (obrigatório para concluir). Servidor antigo não informa: não pede. */
    val askOdometer: Boolean = false,
    /** Versão do formulário do cliente (ex.: "Rev. 05") e data da revisão (AAAA-MM-DD). */
    val formVersion: String? = null,
    val formUpdatedAt: String? = null,
) {
    val allItems: List<TemplateItem> get() = categories.flatMap { it.items }
}

@Serializable
data class TemplateUnit(val unitId: String)

@Serializable
data class Fleet(val id: String, val name: String, val unitId: String? = null, val unit: FleetUnit? = null)

/** Contrato da frota (só o nome; o filtro usa Fleet.unitId). */
@Serializable
data class FleetUnit(val name: String)

/** Laudo eletromecânico do veículo, como a API devolve (datas AAAA-MM-DD). */
@Serializable
data class EmStatus(
    val state: String = "SEM_REGISTRO", // SEM_REGISTRO, EM_DIA, VENCE_EM_BREVE, VENCIDA, LIBERADA
    val expiresAt: String? = null,
    val daysLeft: Int? = null,
    val releasedUntil: String? = null,
)

/** Texto da versão do checklist: "Versão do checklist: Rev. 05 · 10/12/2026", ou nulo (função pura). */
fun formVersionText(version: String?, updatedAt: String?): String? {
    val day = updatedAt?.take(10)?.split("-")?.takeIf { it.size == 3 }?.reversed()?.joinToString("/")
    val parts = listOfNotNull(version?.trim()?.ifBlank { null }, day)
    return if (parts.isEmpty()) null else "Versão do checklist: " + parts.joinToString(" · ")
}

@Serializable
data class Vehicle(
    val id: String,
    val plate: String,
    val prefix: String? = null,
    val brand: String? = null,
    val model: String? = null,
    val year: Int? = null,
    val status: String = "LIBERADO", // LIBERADO, ATENCAO, BLOQUEADO
    val qrCode: String? = null,
    val fleet: Fleet? = null,
    /** Última inspeção concluída do veículo (de qualquer motorista), quando o servidor informa. */
    val lastInspection: LastInspection? = null,
    /** Maior km registrado nas inspeções (0: nenhum ainda). */
    val mileage: Int = 0,
    /** Laudo da inspeção eletromecânica (validade e liberação provisória); null: servidor antigo. */
    val electromechanical: EmStatus? = null,
    /** Manutenção vencida ou próxima (planos do portal). Nulo: sem plano ou API antiga. */
    val maintenance: VehicleMaintenance? = null,
    /** Validade do CRLV, do seguro e do tacógrafo (ISO; o dia vem nos 10 primeiros caracteres). */
    val crlvExpiresAt: String? = null,
    val insuranceExpiresAt: String? = null,
    val tachographExpiresAt: String? = null,
) {
    val label: String get() = if (prefix.isNullOrBlank()) plate else "$plate · $prefix"
    val description: String get() = listOfNotNull(brand, model, year?.toString()).joinToString(" ")
}

@Serializable
data class NcItem(val text: String, val isCritical: Boolean = false)

@Serializable
data class OpenNc(
    val id: String,
    val vehicleId: String,
    val itemId: String,
    val status: String,
    val severity: String,
    val notes: String? = null,
    val occurrences: Int = 1,
    val createdAt: String? = null,
    val item: NcItem? = null,
)

@Serializable
data class Bootstrap(
    /** Escala de hoje de quem está logado (veículo, frente e destino previstos). Nula: sem escala ou API antiga. */
    val assignment: TodayAssignment? = null,
    /** CNH de quem está logado (aviso de vencimento). Nulo: sem colaborador vinculado ou API antiga. */
    val driver: DriverInfo? = null,
    /** Escalado, de folga ou sem escala hoje, e o aviso de trabalho fora da escala. Nulo: sem colaborador ou API antiga. */
    val workStatus: WorkStatus? = null,
    /** A escala do mês foi lançada no app pelo gestor (com a função Escala ligada). API antiga: mostra como antes. */
    val scheduleVisible: Boolean = true,
    val templates: List<Template> = emptyList(),
    val vehicles: List<Vehicle> = emptyList(),
    val openNcs: List<OpenNc> = emptyList(),
    /** Frentes de trabalho ativas dos contratos da pessoa (escolhe uma ao iniciar a rota). */
    val workFronts: List<WorkFront> = emptyList(),
    /** Bafômetro do início do turno. Nulo: a empresa não usa, login sem colaborador ou API antiga. */
    val breath: BreathConfig? = null,
    /** Quando o celular baixou estes dados (preenchido no app, em milissegundos). */
    val downloadedAt: Long = 0,
)

/** Regras do bafômetro, aparelhos ativos e os testes recentes de quem está logado. */
@Serializable
data class BreathConfig(
    val limitMgL: Double = 0.0,
    val validHours: Int = 12,
    /** Sem teste, não inicia a rota (desligado: só avisa). */
    val blockRoute: Boolean = false,
    val devices: List<BreathDevice> = emptyList(),
    val tests: List<BreathMoment> = emptyList(),
)

@Serializable
data class BreathDevice(val id: String, val label: String, val calibrationExpired: Boolean = false)

/** Um teste na conta da situação do motorista. [status]: APROVADO, ACIMA ou NAO_REALIZADO. [decision]: LIBERADO ou AFASTADO. */
@Serializable
data class BreathMoment(
    val clientId: String,
    val status: String,
    val resultMgL: Double? = null,
    val testedAt: String,
    val decision: String? = null,
    val decidedAt: String? = null,
)

/** Frente de trabalho cadastrada pelo gestor num contrato; o motorista escolhe uma ao iniciar a rota. */
@Serializable
data class WorkFront(val id: String, val name: String, val unitId: String)

/** Resposta de um item, como o app guarda até enviar. */
@Serializable
data class Answer(
    val itemId: String,
    val isCompliant: Boolean? = null,
    /** "Não se aplica": o item não existe neste veículo (não abre NC). */
    val notApplicable: Boolean? = null,
    val textValue: String? = null,
    val numberValue: Double? = null,
    val observations: String? = null,
    /** Foto ainda no celular (caminho do arquivo). Não vai para a API. */
    val localPhoto: String? = null,
    /** Endereço da foto depois de enviada (POST /checklists/photos). */
    val photoUrl: String? = null,
    /** Fotos 2 e 3 ainda no celular (caminhos). Não vão para a API. */
    val extraLocalPhotos: List<String>? = null,
    /** Endereços das fotos 2 e 3 já enviadas, na ordem de [extraLocalPhotos]. Vão para a API dentro de [photoUrls]. */
    val extraPhotoUrls: List<String>? = null,
    /** Todas as fotos enviadas do item (até 3): é o que a API lê. Preenchido só na hora do envio. */
    val photoUrls: List<String>? = null,
)

/** Inspeção em andamento: salva a cada resposta. */
@Serializable
data class Draft(
    val clientId: String,
    val vehicleId: String,
    val vehicleLabel: String,
    val templateId: String,
    val templateName: String,
    val templateVersion: Int,
    val startedAt: String,
    val answers: Map<String, Answer> = emptyMap(),
    /**
     * Assinatura desenhada com o dedo: cada traço é uma lista x0, y0, x1, y1... de 0 a 1
     * (proporção da área de assinatura). Fica no rascunho até concluir.
     */
    val signature: List<List<Float>> = emptyList(),
    /** Km do veículo digitado. */
    val odometerKm: Int? = null,
)

/** Corpo do POST /checklists/sync (cada item). */
@Serializable
data class SubmitPayload(
    val clientId: String,
    val templateId: String,
    val templateVersion: Int,
    val vehicleId: String,
    val startedAt: String,
    val completedAt: String,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val answers: List<Answer>,
    /** Imagem da assinatura ainda no celular (caminho). Não vai para a API. */
    val signatureLocal: String? = null,
    /** Endereço da assinatura depois de enviada (POST /checklists/photos, como as fotos). */
    val signatureUrl: String? = null,
    /** Nome de quem assinou. */
    val signedName: String? = null,
    /** Km do veículo (hodômetro), quando o modelo pede. */
    val odometerKm: Int? = null,
)

/** Inspeção na fila de envio do celular. */
@Serializable
data class QueuedInspection(
    val clientId: String,
    val payload: SubmitPayload,
    val vehicleLabel: String,
    val templateName: String,
    /** PENDING: aguardando envio. REJECTED: o servidor recusou e a pessoa precisa ver o motivo. */
    val state: String = "PENDING",
    val message: String? = null,
    val attempts: Int = 0,
)

@Serializable
data class SyncResult(
    val status: String, // CREATED, DUPLICATE, REJECTED, RETRY
    val clientId: String,
    val message: String? = null,
    /** Resultado no servidor (CREATED): situação do veículo e NCs abertas ou somadas a uma já aberta. */
    val vehicleStatus: String? = null,
    val ncsOpened: Int = 0,
    val ncsRecurrent: Int = 0,
)

/** Inspeção já aceita pelo servidor, guardada no celular para o motorista consultar ("Enviadas"). */
@Serializable
data class SentInspection(
    val clientId: String,
    val vehicleLabel: String,
    val templateName: String,
    val completedAt: String,
    /** Quando o servidor aceitou (milissegundos). */
    val sentAt: Long,
    val vehicleStatus: String? = null,
    val ncsOpened: Int = 0,
    val ncsRecurrent: Int = 0,
    /** Veículo inspecionado (vazio no histórico gravado antes da 1.4.5). */
    val vehicleId: String? = null,
)

@Serializable
data class SyncResponse(val results: List<SyncResult>)

@Serializable
data class SyncRequest(val checklists: List<SubmitPayload>)

@Serializable
data class PhotoResponse(val photoUrl: String)

/** Última inspeção de um veículo: quando foi concluída e por quem. */
@Serializable
data class LastInspection(val completedAt: String, val driverName: String? = null)

/**
 * Trecho de uma rota (ida ou volta) como o app guarda. A ida e a volta da mesma viagem têm o mesmo [tripId].
 * [synced]: o servidor já tem o trecho neste estado. [error]: o servidor recusou (o motivo para o motorista ler).
 */
@Serializable
data class RouteLeg(
    val clientId: String,
    val tripId: String,
    val vehicleId: String,
    val vehicleLabel: String,
    /** Frente de trabalho escolhida ao iniciar a rota (a volta repete a da ida); vazia se o contrato não tem frentes. */
    val workFrontId: String? = null,
    val workFrontName: String? = null,
    /** IDA ou VOLTA. */
    val kind: String,
    /** Ponto de partida (volta). */
    val originName: String? = null,
    /** Destino (ida). */
    val destinationName: String? = null,
    val startKm: Int,
    /** Momento da saída (ISO, UTC). */
    val startedAt: String,
    /** Vazios enquanto o trecho está em andamento. */
    val endKm: Int? = null,
    val endedAt: String? = null,
    val synced: Boolean = false,
    val error: String? = null,
    /** O motorista corrigiu o destino (lugar, frente ou km): o envio pede ao servidor para regravar. */
    val edited: Boolean = false,
    /** A viagem foi descartada: some da tela e, ao enviar, o servidor apaga o destino. Depois sai do celular. */
    val discarded: Boolean = false,
)

/** Trecho como a API recebe em /routes/sync. */
@Serializable
data class RouteLegPayload(
    val clientId: String,
    val tripId: String,
    val vehicleId: String,
    val workFrontId: String? = null,
    val kind: String,
    val originName: String? = null,
    val destinationName: String? = null,
    val startKm: Int,
    val endKm: Int? = null,
    val startedAt: String,
    val endedAt: String? = null,
    /** Só vão quando verdadeiros (os nulos não são enviados). */
    val edited: Boolean? = null,
    val discarded: Boolean? = null,
)

@Serializable
data class RouteSyncRequest(val legs: List<RouteLegPayload>)

/** CREATED, UPDATED, DUPLICATE (o servidor já tem), DELETED (descarte feito), REJECTED (dado inválido) ou RETRY (falha temporária). */
@Serializable
data class RouteSyncResult(val status: String, val clientId: String, val message: String? = null)

@Serializable
data class RouteSyncResponse(val results: List<RouteSyncResult> = emptyList())

/** Inspeção concluída hoje pelo motorista, como a API devolve em "meu dia" (de qualquer celular). */
@Serializable
data class MyDayInspection(
    val clientId: String,
    val vehicleLabel: String,
    val templateName: String,
    val completedAt: String,
    val vehicleStatus: String? = null,
    val ncsOpened: Int = 0,
)

/** "Meu dia" (GET /routes/my-day): destinos recentes e inspeções de hoje do motorista, para retomar em outro celular. */
@Serializable
data class MyDay(val legs: List<RouteLeg> = emptyList(), val inspections: List<MyDayInspection> = emptyList())

/**
 * Respostas da última inspeção concluída neste celular (sem fotos). Servem para começar já preenchido o checklist
 * de outro veículo na troca de veículo da rota.
 */
@Serializable
data class LastAnswers(
    val templateId: String,
    val vehicleId: String,
    val vehicleLabel: String,
    val completedAt: String,
    val answers: List<Answer> = emptyList(),
)

/** Inspeção do histórico do motorista (GET /mobile/my-inspections): de qualquer celular em que ele entrou. */
@Serializable
data class MyInspectionSummary(
    val id: String,
    val completedAt: String,
    val vehicleLabel: String,
    val templateName: String,
    val items: Int = 0,
    val nonCompliant: Int = 0,
    val ncsOpened: Int = 0,
    val odometerKm: Int? = null,
    val deviceInfo: String? = null,
)

@Serializable
data class MyInspectionPage(val items: List<MyInspectionSummary> = emptyList(), val nextCursor: String? = null)

/** Item respondido. [result]: CONFORME, NAO_CONFORME ou NA. [ncStatus]: situação da NC aberta pelo item, se houver. */
@Serializable
data class MyInspectionItem(
    val category: String,
    val text: String,
    val result: String,
    val value: String? = null,
    val observations: String? = null,
    val ncStatus: String? = null,
)

@Serializable
data class MyInspectionDetail(
    val id: String,
    val startedAt: String,
    val completedAt: String,
    val vehicleLabel: String,
    val templateName: String,
    val odometerKm: Int? = null,
    val deviceInfo: String? = null,
    /** O motorista ainda pode corrigir (ou informar) o km desta inspeção: até 48 h depois. */
    val kmEditable: Boolean = false,
    /** Último km do veículo, para avisar um km fora do esperado. */
    val vehicleMileage: Int = 0,
    val items: List<MyInspectionItem> = emptyList(),
)

@Serializable
data class InspectionKmPayload(val odometerKm: Int, val note: String? = null)


/**
 * Relato de avaria, abastecimento ou teste de bafômetro feito no app, guardado no celular até ser enviado (funciona sem internet).
 * [kind]: AVARIA, ABASTECIMENTO ou BAFOMETRO (sem veículo; [description] é a observação). As fotos ficam na área privada do app até subirem ([uploaded]: foto local -> endereço).
 */
@Serializable
data class FieldReport(
    val clientId: String,
    val kind: String,
    val vehicleId: String,
    val vehicleLabel: String,
    /** Quando foi feito (ISO, UTC). */
    val createdAt: String,
    // Avaria
    val category: String? = null,
    val description: String? = null,
    val canRun: Boolean? = null,
    // Abastecimento
    val odometerKm: Int? = null,
    val liters: Double? = null,
    val totalCost: Double? = null,
    val fuelType: String? = null,
    val station: String? = null,
    val fullTank: Boolean = true,
    // Bafômetro (a assinatura também está em localPhotos, para subir e ser limpa como as fotos)
    val breathResult: Double? = null,
    val breathReason: String? = null,
    val breathDeviceId: String? = null,
    val breathTestNumber: String? = null,
    val signatureLocal: String? = null,
    val localPhotos: List<String> = emptyList(),
    val uploaded: Map<String, String> = emptyMap(),
    /** Motivo da recusa do servidor (dado inválido): não reenvia; a pessoa lê e descarta. */
    val error: String? = null,
)

@Serializable
data class BreathTestPayload(
    val clientId: String,
    val resultMgL: Double? = null,
    val deviceId: String? = null,
    val testNumber: String? = null,
    val reason: String? = null,
    val note: String? = null,
    val photoKey: String? = null,
    val signatureKey: String,
    val testedAt: String,
)

@Serializable
data class BreathPhotoResponse(val photoKey: String)

/** Resposta do registro do bafômetro. [result]: CREATED ou DUPLICATE. */
@Serializable
data class BreathTestResult(val result: String, val clientId: String, val status: String)

@Serializable
data class DamageReportPayload(
    val clientId: String,
    val vehicleId: String,
    val category: String,
    val description: String,
    val canRun: Boolean,
    val photoUrls: List<String>,
    val reportedAt: String,
)

@Serializable
data class FuelRecordPayload(
    val clientId: String,
    val vehicleId: String,
    val odometerKm: Int,
    val liters: Double,
    val totalCost: Double? = null,
    val fuelType: String? = null,
    val station: String? = null,
    val fullTank: Boolean = true,
    val photoUrl: String? = null,
    val filledAt: String,
)

/** CREATED ou DUPLICATE (o servidor já tinha). */
@Serializable
data class FieldReportResult(val status: String, val clientId: String)

/** Aviso de NC (aberta ou resolvida) num veículo que o motorista usa, como a API devolve em /mobile/alerts. */
@Serializable
data class AlertItem(val id: String, val kind: String, val ncId: String, val vehicleLabel: String, val text: String, val severity: String, val at: String)

@Serializable
data class AlertsResponse(val serverTime: String, val items: List<AlertItem> = emptyList())

/** Plano de manutenção vencido ou próximo num veículo, como a API manda no pacote do app. */
@Serializable
data class MaintenanceItem(val planName: String, val state: String, val remainingKm: Int, val dueKm: Int, val remainingDays: Int? = null)

/** Situação de manutenção do veículo: a pior entre os planos (VENCIDA, PROXIMA, SEM_KM, EM_DIA ou SEM_PLANO). */
@Serializable
data class VehicleMaintenance(val state: String = "SEM_PLANO", val items: List<MaintenanceItem> = emptyList())

/** CNH do motorista logado, como vem no pacote do app ("2027-03-10"). */
@Serializable
data class DriverInfo(val cnhCategory: String? = null, val cnhExpiresAt: String? = null, val avatar: String? = null)

/**
 * Situação de hoje na escala: ESCALADO, FOLGA (tem escala no mês, mas não hoje) ou SEM_ESCALA. [extraShift]: aviso de
 * trabalho fora da escala (PENDENTE, CONFIRMADO ou RECUSADO). [authorizers]: quem pode liberar (gestor, supervisor).
 */
@Serializable
data class WorkStatus(
    val day: String,
    val status: String,
    val extraShift: ExtraShiftInfo? = null,
    val authorizers: List<Authorizer> = emptyList(),
    /** Já marcado em "Quem liberou?" (o supervisor responsável, ou o único da lista). */
    val suggestedAuthorizerId: String? = null,
    /** Ausência marcada hoje pelo gestor (férias, atestado...): a sigla da empresa e o nome. */
    val absence: TodayAbsence? = null,
    /** Amanhã na escala (como na Minha semana); nulo se o mês de amanhã não foi lançado no app. */
    val tomorrow: WeekDay? = null,
)

@Serializable
data class TodayAbsence(
    val code: String,
    val label: String? = null,
    /** Último dia seguido da ausência (AAAA-MM-DD), sem passar de um mês ainda não lançado. */
    val until: String? = null,
)

@Serializable
data class ExtraShiftInfo(
    val status: String,
    val reason: String,
    val authorizerName: String,
    val workFrontName: String? = null,
    val decisionNote: String? = null,
)

@Serializable
data class Authorizer(val id: String, val name: String, val role: String)

/** Aviso "fui chamado para trabalhar hoje". [reason]: COBRIR_FALTA, TROCA_FOLGA ou HORA_EXTRA. */
@Serializable
data class ExtraShiftPayload(val authorizerId: String, val reason: String, val workFrontId: String? = null, val note: String? = null)

@Serializable
data class ExtraShiftResult(val id: String, val status: String)

/** Minha semana (segunda a domingo), como a API manda em /mobile/my-week. */
@Serializable
data class WeekSchedule(
    val today: String,
    val from: String,
    val to: String,
    /** Nenhum mês desta semana foi lançado no app pelo gestor: não mostra dia de trabalho nem folga. */
    val hidden: Boolean = false,
    val days: List<WeekDay> = emptyList(),
    /** Horas de trabalho na semana (sem o intervalo) e o limite da lei para a semana. */
    val hours: Double = 0.0,
    val limit: Int = 44,
    /** Escala cadastrada do colaborador (ex.: "4X2", "12X36"); nulo sem escala cadastrada. */
    val scale: String? = null,
    /** Dias que o gestor mudou desde a última consulta neste celular (calculado no app; a API não manda). */
    @kotlinx.serialization.Transient
    val changes: List<DayChange> = emptyList(),
)

@Serializable
data class WeekDay(
    val day: String,
    val working: Boolean,
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
    val vehicleLabel: String? = null,
    val workFrontName: String? = null,
    val destinationName: String? = null,
    val notes: String? = null,
    /** Sigla do dia como na escala do portal (F, T1, FE..., com a sigla escolhida pela empresa); nula fora dos meses lançados. */
    val code: String? = null,
    /** Descrição da sigla na legenda da empresa (ex.: Folga, Manhã, Férias). */
    val codeLabel: String? = null,
    /** Dia de ausência marcada pelo gestor (férias, atestado...), não folga da escala. */
    val absence: Boolean = false,
)

/** Escala do dia do motorista, como a API manda no pacote do app. [day]: "2026-12-07" (fuso da empresa). */
@Serializable
data class TodayAssignment(
    val day: String,
    val vehicleId: String? = null,
    val vehicleLabel: String? = null,
    val workFrontId: String? = null,
    val workFrontName: String? = null,
    val destinationName: String? = null,
    val notes: String? = null,
    /** Turno previsto ("07:00" e "16:00"). */
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
)

/** Equipe do dia para o supervisor no app, como a API manda em /mobile/team. */
@Serializable
data class TeamDay(
    val day: String,
    /** MINHA_EQUIPE (motoristas com ele de supervisor) ou CONTRATOS (todos os motoristas dos contratos dele). */
    val scope: String = "CONTRATOS",
    val summary: TeamSummary = TeamSummary(),
    val drivers: List<TeamDriver> = emptyList(),
    val ncs: List<TeamNc> = emptyList(),
    /** Quando o celular baixou (milissegundos), para mostrar "atualizado às". */
    val downloadedAt: Long = 0,
)

@Serializable
data class TeamSummary(
    val drivers: Int = 0,
    val inRoute: Int = 0,
    val done: Int = 0,
    val checklistOnly: Int = 0,
    val notStarted: Int = 0,
    val off: Int = 0,
    /** Dos de folga, quantos estão ausentes pela escala (férias, atestado...). */
    val absent: Int = 0,
    val openNcs: Int = 0,
    val damageToday: Int = 0,
)

@Serializable
data class TeamPerson(val id: String, val name: String, val matricula: String? = null, val avatar: String? = null, val phone: String? = null)

@Serializable
data class TeamAssignment(val vehicle: String? = null, val shift: String? = null, val destination: String? = null)

@Serializable
data class TeamChecklist(val at: String, val vehicle: String)

@Serializable
data class TeamRoute(val open: Boolean, val text: String, val vehicle: String, val startedAt: String, val endedAt: String? = null)

/** state: EM_ROTA, ROTA_CONCLUIDA, CHECKLIST_FEITO, NAO_INICIOU ou FOLGA. */
@Serializable
data class TeamDriver(
    val driver: TeamPerson,
    val state: String,
    val assignment: TeamAssignment? = null,
    val checklist: TeamChecklist? = null,
    val route: TeamRoute? = null,
    /** Ausente pela escala hoje (férias, atestado...): sigla e nome da legenda. Vem com state FOLGA. */
    val absence: TeamAbsence? = null,
)

@Serializable
data class TeamAbsence(val code: String, val label: String? = null)

@Serializable
data class TeamNc(val id: String, val severity: String, val status: String, val vehicle: String, val text: String, val since: String)
