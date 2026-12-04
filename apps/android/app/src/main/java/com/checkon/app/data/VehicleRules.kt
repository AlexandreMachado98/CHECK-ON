package com.checkon.app.data

import java.time.Instant
import java.time.ZoneId

/** Situação do veículo que o motorista vê antes de sair (rota, abastecimento, checklist). Regras puras. */
object VehicleRules {
    enum class Level { Danger, Warning, Ok }

    data class Line(val level: Level, val title: String, val text: String)

    fun blocked(vehicle: Vehicle): Boolean = vehicle.status == "BLOQUEADO"

    /** "Troca de óleo vencida há 400 km", "Troca de óleo em 700 km (aos 60.000 km)" e o prazo em dias, quando houver. */
    fun maintenanceText(item: MaintenanceItem): String {
        val days = item.remainingDays
        return if (item.state == "VENCIDA") {
            when {
                item.remainingKm <= 0 -> "${item.planName} vencida há ${Rules.formatKm(-item.remainingKm)} (era aos ${Rules.formatKm(item.dueKm)})."
                days != null && days < 0 -> "${item.planName} vencida pelo prazo há ${Rules.plural(-days, "dia", "dias")}."
                else -> "${item.planName} vencida pelo prazo."
            }
        } else {
            val byDays = if (days != null && days <= 15) " ou em ${Rules.plural(days.coerceAtLeast(0), "dia", "dias")}" else ""
            "${item.planName} em ${Rules.formatKm(item.remainingKm)} (aos ${Rules.formatKm(item.dueKm)})$byDays."
        }
    }

    /**
     * O que o motorista precisa saber do veículo: bloqueio, laudo eletromecânico, NCs abertas e manutenção vencida ou
     * próxima. Vazio: veículo liberado e sem pendência.
     */
    fun situation(vehicle: Vehicle, openNcs: List<OpenNc>): List<Line> {
        val lines = mutableListOf<Line>()
        val ncs = openNcs.filter { it.vehicleId == vehicle.id }
        val critical = ncs.count { it.severity == "CRITICAL" }
        val em = Rules.emNotice(vehicle.electromechanical)
        if (blocked(vehicle)) {
            val reason = when {
                critical > 0 -> "Tem ${Rules.plural(critical, "problema crítico", "problemas críticos")} em aberto."
                em?.level == Rules.EmLevel.Danger -> "O laudo eletromecânico venceu."
                else -> "Bloqueado pelo gestor."
            }
            lines += Line(Level.Danger, "Veículo bloqueado", "$reason Não deve circular até ser liberado pelo gestor.")
        }
        em?.let { if (!(blocked(vehicle) && it.level == Rules.EmLevel.Danger)) lines += Line(if (it.level == Rules.EmLevel.Danger) Level.Danger else Level.Warning, it.title, it.text) }
        if (ncs.isNotEmpty()) {
            val names = ncs.take(3).mapNotNull { it.item?.text }.joinToString("; ")
            val more = if (ncs.size > 3) " e mais ${ncs.size - 3}" else ""
            lines += Line(if (critical > 0) Level.Danger else Level.Warning, "${Rules.plural(ncs.size, "NC aberta", "NCs abertas")}", "$names$more.")
        }
        vehicle.maintenance?.items.orEmpty().forEach { item ->
            lines += Line(if (item.state == "VENCIDA") Level.Danger else Level.Warning, if (item.state == "VENCIDA") "Manutenção vencida" else "Manutenção próxima", maintenanceText(item))
        }
        return lines
    }

    /**
     * Aviso no celular da manutenção vencida ou próxima dos veículos em uso (rota em andamento ou feita hoje). Um aviso
     * por plano e vencimento: quando a manutenção é feita, o vencimento muda e um aviso novo pode vir no próximo ciclo.
     */
    fun maintenanceAlerts(vehicles: List<Vehicle>, legs: List<RouteLeg>, now: Instant, zone: ZoneId): List<LocalAlert> {
        val today = now.atZone(zone).toLocalDate()
        val inUse = legs
            .filter { !it.discarded }
            .filter { leg ->
                leg.endKm == null || runCatching { Instant.parse(leg.startedAt).atZone(zone).toLocalDate() == today }.getOrDefault(false)
            }
            .map { it.vehicleId }
            .toSet()
        return vehicles.filter { it.id in inUse }.flatMap { vehicle ->
            vehicle.maintenance?.items.orEmpty().map { item ->
                LocalAlert(
                    key = "manut:${vehicle.id}:${item.planName}:${item.dueKm}:${item.state}",
                    title = if (item.state == "VENCIDA") "Manutenção vencida no ${vehicle.label}" else "Manutenção próxima no ${vehicle.label}",
                    text = maintenanceText(item) + " Avise o seu gestor.",
                )
            }
        }
    }
}
