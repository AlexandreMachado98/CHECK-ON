package com.checkon.app.data

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.net.URLEncoder

// ---- Acesso ----
@Serializable
data class AccessRole(val id: String, val name: String, val label: String)

@Serializable
data class AccessPayload(val employeeId: String, val roleId: String, val email: String? = null)

@Serializable
data class AccessCredentials(val companyCode: String = "", val matricula: String? = null, val email: String? = null, val temporaryPassword: String? = null)

@Serializable
data class AccessResult(val credentials: AccessCredentials = AccessCredentials())

// ---- Cadastros ----
@Serializable
data class NamedOption(val id: String, val name: String, val unit: String? = null)

@Serializable
data class ScaleOption(val code: String, val label: String, val automatic: Boolean = false)

@Serializable
data class AdminOptions(
    val units: List<NamedOption> = emptyList(),
    val fleets: List<NamedOption> = emptyList(),
    val fronts: List<NamedOption> = emptyList(),
    val jobFunctions: List<String> = emptyList(),
    val scales: List<ScaleOption> = emptyList(),
)

@Serializable
data class EmployeeForm(
    val id: String? = null,
    val name: String = "",
    val matricula: String? = null,
    val jobTitle: String? = null,
    val phone: String? = null,
    val admissionDate: String? = null,
    val cnhNumber: String? = null,
    val cnhCategory: String? = null,
    val cnhExpiresAt: String? = null,
    val isActive: Boolean = true,
    val unitIds: List<String> = emptyList(),
    val workScale: String? = null,
    val isRelief: Boolean = false,
)

/** Escala de trabalho do cadastro (nulo: sem escala) e folguista. */
@Serializable
data class EmployeeScalePayload(val scale: String? = null, val relief: Boolean)

/** Perfil e bloqueio de um acesso que já existe. */
@Serializable
data class AccessUpdatePayload(val roleId: String? = null, val isActive: Boolean? = null)

// ---- Inspeção eletromecânica (laudo) ----
@Serializable
data class EmState(val state: String = "SEM_REGISTRO", val expiresAt: String? = null, val daysLeft: Int? = null, val releasedUntil: String? = null)

@Serializable
data class EmInspection(val id: String, val performedAt: String = "", val expiresAt: String = "", val provider: String? = null, val reportNumber: String? = null)

@Serializable
data class EmRelease(val id: String, val until: String = "", val reason: String = "")

@Serializable
data class EmVehicle(val em: EmState = EmState(), val releaseMaxDays: Int = 30, val inspections: List<EmInspection> = emptyList(), val releases: List<EmRelease> = emptyList())

@Serializable
data class EmInspectionPayload(val vehicleId: String, val performedAt: String, val expiresAt: String, val provider: String? = null, val reportNumber: String? = null)

@Serializable
data class EmReleasePayload(val until: String, val reason: String)

/** Corpo do cadastro/edição: na edição, os campos opcionais vazios apagam o valor salvo; [isActive] só na edição. */
@Serializable
data class EmployeePayload(
    val name: String,
    val matricula: String? = null,
    val jobTitle: String? = null,
    val phone: String? = null,
    val admissionDate: String? = null,
    val cnhNumber: String? = null,
    val cnhCategory: String? = null,
    val cnhExpiresAt: String? = null,
    val unitIds: List<String>? = null,
    val isActive: Boolean? = null,
)

@Serializable
data class CreatedId(val id: String = "")

@Serializable
data class AdminVehicle(
    val id: String,
    val plate: String,
    val prefix: String? = null,
    val brand: String? = null,
    val model: String? = null,
    val year: Int? = null,
    val fleetId: String = "",
    val fleet: String = "",
    val isActive: Boolean = true,
    val status: String = "",
    val mileage: Int = 0,
    val crlvExpiresAt: String? = null,
    val insuranceExpiresAt: String? = null,
    val tachographExpiresAt: String? = null,
)

@Serializable
data class AdminVehicleList(val items: List<AdminVehicle> = emptyList())

@Serializable
data class VehiclePayload(
    val plate: String,
    val fleetId: String,
    val prefix: String? = null,
    val brand: String? = null,
    val model: String? = null,
    val year: Int? = null,
    val crlvExpiresAt: String? = null,
    val insuranceExpiresAt: String? = null,
    val tachographExpiresAt: String? = null,
    val isActive: Boolean? = null,
)

@Serializable
data class ExpirationPayload(val type: String, val id: String, val kind: String, val expiresAt: String, val refId: String? = null)

// ---- Escala automática ----
@Serializable
data class PlanPerson(
    val id: String,
    val name: String,
    val matricula: String? = null,
    val relief: Boolean = false,
    val frontId: String? = null,
    val scale: String = "5X2",
    val registeredScale: String? = null,
    val start: String = "07:00",
    val end: String = "16:00",
)

@Serializable
data class PlanTeam(val month: String = "", val people: List<PlanPerson> = emptyList())

@Serializable
data class PlanMemberPayload(val driverId: String, val workFrontId: String, val scale: String, val start: String, val end: String)

@Serializable
data class PlanPayload(
    val month: String,
    val workFrontIds: List<String>,
    val members: List<PlanMemberPayload>,
    val reliefIds: List<String> = emptyList(),
    val from: String? = null,
    val keepManual: Boolean = false,
    val confirm: Boolean = false,
    val acceptRisk: Boolean = false,
    val riskNote: String? = null,
)

@Serializable
data class PlanRow(val id: String, val name: String, val relief: Boolean = false, val front: String? = null, val scale: String? = null, val workDays: Int = 0, val sundaysOff: Int = 0)

@Serializable
data class PlanGap(val day: String, val missing: Int = 1, val front: String = "", val letter: String = "")

@Serializable
data class PlanSummary(
    val saved: Boolean = false,
    val written: Int = 0,
    val from: String = "",
    val to: String = "",
    val rows: List<PlanRow> = emptyList(),
    val gapCount: Int = 0,
    val gaps: List<PlanGap> = emptyList(),
    val extraReliefNeeded: Int? = 0,
    val issues: List<String> = emptyList(),
)

@Serializable
data class ClearPayload(val month: String, val from: String? = null, val workFrontId: String? = null)

@Serializable
data class ClearResult(val removed: Int = 0)

@Serializable
data class RestoreResult(val restored: Int = 0)

@Serializable
data class ScheduleVersion(
    val id: String,
    val reason: String = "",
    val label: String = "",
    val rowCount: Int = 0,
    val createdByName: String? = null,
    val createdAt: String = "",
    val restoredAt: String? = null,
)

@Serializable
data class FrontMovePayload(val driverIds: List<String>, val month: String, val workFrontId: String, val from: String? = null)

@Serializable
data class FrontMoveResult(val front: String = "", val days: Int = 0)

// ---- Manutenção, rotas e NCs ----
@Serializable
data class AdminPlan(
    val id: String,
    val name: String,
    val intervalKm: Int = 0,
    val intervalDays: Int? = null,
    val warnBeforeKm: Int = 0,
    val fleetId: String? = null,
    val fleet: String? = null,
    val canEdit: Boolean = true,
)

@Serializable
data class AdminPlanList(val items: List<AdminPlan> = emptyList())

@Serializable
data class PlanFormPayload(val name: String, val intervalKm: Int, val intervalDays: Int?, val warnBeforeKm: Int, val fleetId: String?)

@Serializable
data class MergePayload(val tripIds: List<String>, val dryRun: Boolean)

@Serializable
data class MergeLeg(val label: String = "", val startKm: Int = 0, val endKm: Int? = null, val kmDriven: Int? = null)

@Serializable
data class MergePreview(val removed: Int = 0, val legs: List<MergeLeg> = emptyList())

@Serializable
data class NcUpdatePayload(val status: String? = null, val severity: String? = null, val notes: String? = null)

/** Regras dos formulários do gestor (funções puras, testáveis). */
object AdminRules {
    private val DAY = Regex("""^\d{4}-\d{2}-\d{2}$""")
    private val TIME = Regex("""^([01]\d|2[0-3]):[0-5]\d$""")
    private val PLATE = Regex("""^[A-Z]{3}\d[A-Z0-9]\d{2}$""")

    /** Data opcional: vazio vira nulo; senão precisa ser AAAA-MM-DD válida. */
    fun day(text: String): Result<String?> {
        val t = text.trim()
        if (t.isEmpty()) return Result.success(null)
        if (!DAY.matches(t) || runCatching { java.time.LocalDate.parse(t) }.isFailure) return Result.failure(IllegalArgumentException("Data inválida (use AAAA-MM-DD)."))
        return Result.success(t)
    }

    fun time(text: String) = TIME.matches(text.trim())

    /** Placa no padrão antigo (ABC1234) ou Mercosul (ABC1D23), sem traço e em maiúsculas. */
    fun plate(text: String): String? = text.uppercase().filter { it.isLetterOrDigit() }.takeIf { PLATE.matches(it) }

    /** Tipos de vencimento que o app corrige direto da lista (os demais ficam no portal). */
    fun expirationEditable(kind: String) = kind in setOf("CNH", "INTEGRACAO_EMPRESA", "INTEGRACAO_CLIENTE", "CRLV", "SEGURO", "TACOGRAFO", "TREINAMENTO")

    /** Situação da eletromecânica em palavras. */
    fun emLabel(state: String) = when (state) {
        "EM_DIA" -> "Eletromecânica em dia"
        "VENCE_EM_BREVE" -> "Eletromecânica vence em breve"
        "VENCIDA" -> "Eletromecânica vencida (veículo bloqueado)"
        "LIBERADA" -> "Liberado provisoriamente"
        else -> "Sem laudo registrado"
    }

    /**
     * Corpo da edição (PATCH): os campos de [clearable] vazios vão como nulo, para apagar o valor salvo; os demais
     * campos nulos não vão (ficam como estão).
     */
    fun patchBody(full: JsonObject, clearable: Set<String>): String =
        JsonObject(full.filter { (k, v) -> v !is JsonNull || k in clearable }).toString()

    /** Mês seguinte a AAAA-MM. */
    fun nextMonth(month: String): String = java.time.YearMonth.parse(month).plusMonths(1).toString()

    /** Justificativa para gravar escala fora da lei: pelo menos 10 letras (como a API pede). */
    fun riskNoteOk(note: String) = note.count { it.isLetter() } >= 10
}

/** Chamadas de administração do gestor pelo app (mobile/gestao/...). */
class ManagerAdminApi(private val api: Api) {
    /** Codifica com os nulos (a edição decide quais vão, em [AdminRules.patchBody]). */
    private val withNulls = Json { ignoreUnknownKeys = true; explicitNulls = true; encodeDefaults = true }
    private suspend fun <B> patch(path: String, ser: KSerializer<B>, body: B, clearable: Set<String>) {
        api.gestao("PATCH", path, AdminRules.patchBody(withNulls.encodeToJsonElement(ser, body).jsonObject, clearable))
    }

    private suspend fun <T> get(path: String, out: KSerializer<T>): T = Api.parse(out, api.gestao("GET", path))
    private suspend fun <B, T> send(method: String, path: String, inSer: KSerializer<B>, body: B, out: KSerializer<T>): T =
        Api.parse(out, api.gestao(method, path, AppJson.encodeToString(inSer, body)))
    private suspend fun <B> send(method: String, path: String, inSer: KSerializer<B>, body: B) {
        api.gestao(method, path, AppJson.encodeToString(inSer, body))
    }
    private fun enc(v: String) = URLEncoder.encode(v, "UTF-8")

    suspend fun accessRoles() = get("acesso/perfis", ListSerializer(AccessRole.serializer()))
    suspend fun createAccess(p: AccessPayload) = send("POST", "acesso", AccessPayload.serializer(), p, AccessResult.serializer())
    suspend fun resetPassword(userId: String) = Api.parse(AccessResult.serializer(), api.gestao("POST", "acesso/$userId/senha"))

    suspend fun options() = get("cadastro/opcoes", AdminOptions.serializer())
    suspend fun employee(id: String) = get("cadastro/colaboradores/$id", EmployeeForm.serializer())
    suspend fun createEmployee(p: EmployeePayload) = send("POST", "cadastro/colaboradores", EmployeePayload.serializer(), p, CreatedId.serializer())
    suspend fun updateEmployee(id: String, p: EmployeePayload) =
        patch("cadastro/colaboradores/$id", EmployeePayload.serializer(), p, setOf("phone", "admissionDate", "cnhNumber", "cnhCategory", "cnhExpiresAt"))
    suspend fun setEmployeeScale(id: String, p: EmployeeScalePayload) = send("PUT", "cadastro/colaboradores/$id/escala", EmployeeScalePayload.serializer(), p)
    suspend fun updateAccess(userId: String, p: AccessUpdatePayload) = send("PATCH", "acesso/$userId", AccessUpdatePayload.serializer(), p)
    suspend fun emVehicle(vehicleId: String) = get("eletromecanica/$vehicleId", EmVehicle.serializer())
    suspend fun emInspection(p: EmInspectionPayload) = send("POST", "eletromecanica", EmInspectionPayload.serializer(), p)
    suspend fun emRelease(vehicleId: String, p: EmReleasePayload) = send("POST", "eletromecanica/$vehicleId/liberar", EmReleasePayload.serializer(), p)
    suspend fun emEndRelease(vehicleId: String) { api.gestao("DELETE", "eletromecanica/$vehicleId/liberar") }
    suspend fun vehicles() = get("cadastro/veiculos", AdminVehicleList.serializer())
    suspend fun createVehicle(p: VehiclePayload) = send("POST", "cadastro/veiculos", VehiclePayload.serializer(), p, CreatedId.serializer())
    suspend fun updateVehicle(id: String, p: VehiclePayload) =
        patch("cadastro/veiculos/$id", VehiclePayload.serializer(), p, setOf("year", "crlvExpiresAt", "insuranceExpiresAt", "tachographExpiresAt"))
    suspend fun setExpiration(p: ExpirationPayload) = send("PUT", "vencimentos", ExpirationPayload.serializer(), p)

    suspend fun planTeam(month: String, fronts: List<String>) = get("escala/equipe?month=$month&frentes=${enc(fronts.joinToString(","))}", PlanTeam.serializer())
    suspend fun plan(p: PlanPayload) = send("POST", "escala/gerar", PlanPayload.serializer(), p, PlanSummary.serializer())
    suspend fun clear(p: ClearPayload) = send("POST", "escala/limpar", ClearPayload.serializer(), p, ClearResult.serializer())
    suspend fun versions(month: String) = get("escala/versoes?month=$month", ListSerializer(ScheduleVersion.serializer()))
    suspend fun restore(id: String) = Api.parse(RestoreResult.serializer(), api.gestao("POST", "escala/versoes/$id/restaurar"))
    suspend fun moveFront(p: FrontMovePayload) = send("PUT", "escala/frente", FrontMovePayload.serializer(), p, FrontMoveResult.serializer())

    suspend fun plans() = get("manutencao/planos", AdminPlanList.serializer())
    suspend fun createPlan(p: PlanFormPayload) = send("POST", "manutencao/planos", PlanFormPayload.serializer(), p)
    suspend fun updatePlan(id: String, p: PlanFormPayload) = patch("manutencao/planos/$id", PlanFormPayload.serializer(), p, setOf("intervalDays", "fleetId"))
    suspend fun removePlan(id: String) { api.gestao("DELETE", "manutencao/planos/$id") }

    suspend fun mergeTrips(ids: List<String>, dryRun: Boolean) = send("POST", "rotas/unificar", MergePayload.serializer(), MergePayload(ids, dryRun), MergePreview.serializer())
    suspend fun removeTrip(tripId: String) { api.gestao("DELETE", "rotas/viagens/$tripId") }
    suspend fun updateNc(id: String, p: NcUpdatePayload) = send("PATCH", "ncs/$id", NcUpdatePayload.serializer(), p)
    suspend fun removeInspection(id: String) { api.gestao("DELETE", "inspecoes/$id") }
    suspend fun removeRating(id: String) { api.gestao("DELETE", "avaliacoes/$id") }
    suspend fun removeSuggestion(id: String) { api.gestao("DELETE", "sugestoes/$id") }
}
