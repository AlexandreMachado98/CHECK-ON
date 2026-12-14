package com.checkon.app.data

import kotlinx.serialization.Serializable

/** Indicadores da aba Gestão (GET /mobile/gestao/painel): o Painel do dia do portal no celular. */
@Serializable
data class ManagerPanel(
    val day: String = "",
    val updatedAt: String = "",
    val checklists: PanelChecklists = PanelChecklists(),
    val inRoute: Int = 0,
    val notStarted: PanelNotStarted = PanelNotStarted(),
    val fleet: PanelFleet = PanelFleet(),
    val ncs: PanelNcs = PanelNcs(),
    val alerts: PanelAlerts = PanelAlerts(),
    val expirations: PanelExpirations = PanelExpirations(),
    val week: PanelWeek = PanelWeek(),
    /** Quando o celular baixou (preenchido no app). */
    val downloadedAt: Long = 0,
)

@Serializable
data class PanelChecklists(val done: Int = 0, val expected: Int = 0, val yesterday: Int = 0)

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
data class PanelExpiration(val label: String, val subject: PanelSubject, val expiresAt: String, val daysLeft: Int, val state: String)

@Serializable
data class PanelSubject(val type: String, val name: String)

@Serializable
data class PanelWeek(val kmDriven: Int = 0, val trips: Int = 0, val checklists: Int = 0, val fuelLiters: Double = 0.0, val fuelCost: Double? = null)

/** Textos da aba Gestão (sem Android: testável na JVM). */
object ManagerRules {
    val MANAGER_ROLES = setOf("ADMIN_EMPRESA", "GESTOR", "SUPERVISOR", "TST")

    fun isManager(role: String?): Boolean = role in MANAGER_ROLES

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

    fun formatKm(km: Int): String = "%,d km".format(km).replace(',', '.')
}
