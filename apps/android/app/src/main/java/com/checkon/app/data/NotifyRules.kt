package com.checkon.app.data

import java.time.Duration
import java.time.Instant
import java.time.ZoneId

/** Aviso que o celular mostra ao motorista. [key] não repete: o mesmo aviso não aparece duas vezes. */
data class LocalAlert(val key: String, val title: String, val text: String)

/** Quando avisar o motorista (regras puras, testadas no JVM). Tudo funciona sem internet, menos as NCs. */
object NotifyRules {
    /** Rota aberta há mais que isto: provavelmente esqueceu de encerrar. */
    val FORGOTTEN_ROUTE: Duration = Duration.ofHours(12)

    /** Tempo depois de sair com o veículo para lembrar do checklist do dia. */
    val CHECKLIST_GRACE: Duration = Duration.ofMinutes(30)

    /** Quantos avisos já mostrados o celular lembra (para não repetir). */
    const val KEEP_KEYS = 200

    private fun at(iso: String): Instant? = runCatching { Instant.parse(iso) }.getOrNull()

    /** Destino em andamento há mais de 12 h. */
    fun forgottenRoute(legs: List<RouteLeg>, now: Instant): LocalAlert? {
        val open = legs.lastOrNull { it.endKm == null && !it.discarded } ?: return null
        val started = at(open.startedAt) ?: return null
        val hours = Duration.between(started, now).toHours()
        if (Duration.between(started, now) < FORGOTTEN_ROUTE) return null
        return LocalAlert(
            key = "rota:${open.clientId}",
            title = "Rota aberta há $hours horas",
            text = "${RouteRules.label(open)} · ${open.vehicleLabel}. Se já chegou, encerre a rota com o km do painel.",
        )
    }

    /**
     * Saiu com o veículo hoje (há mais de 30 min) e o veículo ainda não tem checklist hoje (do servidor, da fila ou do
     * histórico deste celular). Um aviso por veículo por dia.
     */
    fun missingChecklists(legs: List<RouteLeg>, inspectedToday: Set<String>, now: Instant, zone: ZoneId): List<LocalAlert> {
        val today = now.atZone(zone).toLocalDate()
        return legs
            .filter { !it.discarded }
            .filter { leg ->
                val started = at(leg.startedAt) ?: return@filter false
                started.atZone(zone).toLocalDate() == today && Duration.between(started, now) >= CHECKLIST_GRACE
            }
            .distinctBy { it.vehicleId }
            .filter { it.vehicleId !in inspectedToday }
            .map { leg ->
                LocalAlert(
                    key = "checklist:${leg.vehicleId}:$today",
                    title = "Checklist do ${leg.vehicleLabel} pendente",
                    text = "Você está rodando com o ${leg.vehicleLabel} e ainda não fez o checklist de hoje.",
                )
            }
    }

    /** NC aberta ou resolvida num veículo que o motorista usa (vem da API). */
    fun fromServer(item: AlertItem): LocalAlert = when (item.kind) {
        "RESOLVED" -> LocalAlert("nc:${item.id}", "NC resolvida no ${item.vehicleLabel}", item.text)
        else -> LocalAlert(
            "nc:${item.id}",
            if (item.severity == "CRITICAL") "NC crítica no ${item.vehicleLabel}" else "NC aberta no ${item.vehicleLabel}",
            item.text,
        )
    }

    /** Só os avisos ainda não mostrados. */
    fun fresh(alerts: List<LocalAlert>, shown: Set<String>): List<LocalAlert> = alerts.filter { it.key !in shown }.distinctBy { it.key }

    /** Lembra os últimos [KEEP_KEYS] avisos mostrados (os mais novos ficam). */
    fun remember(shown: List<String>, added: List<String>): List<String> = (shown + added).distinct().takeLast(KEEP_KEYS)
}
