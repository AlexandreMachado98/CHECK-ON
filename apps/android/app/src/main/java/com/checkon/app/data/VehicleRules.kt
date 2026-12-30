package com.checkon.app.data

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** Situação do veículo que o motorista vê antes de sair (rota, abastecimento, checklist). Regras puras. */
object VehicleRules {
    enum class Level { Danger, Warning, Ok }

    data class Line(val level: Level, val title: String, val text: String)

    fun blocked(vehicle: Vehicle): Boolean = vehicle.status == "BLOQUEADO"

    /** Avisa documento a partir de tantos dias antes de vencer. */
    const val DOC_WARN_DAYS = 30

    /** Documento vencido (Danger) ou vencendo em até 30 dias (Warning); null: em dia, sem data ou data inválida. */
    fun documentLine(name: String, iso: String?, today: LocalDate): Line? {
        val day = iso?.takeIf { it.length >= 10 }?.let { runCatching { LocalDate.parse(it.substring(0, 10)) }.getOrNull() } ?: return null
        val days = ChronoUnit.DAYS.between(today, day).toInt()
        val date = Rules.dayBr(day.toString())
        return when {
            days < 0 -> Line(Level.Danger, "$name vencido", "Venceu em $date. Avise o seu gestor.")
            days == 0 -> Line(Level.Warning, "$name vence hoje", "Validade: $date.")
            days <= DOC_WARN_DAYS -> Line(Level.Warning, "$name vence em ${Rules.plural(days, "dia", "dias")}", "Validade: $date.")
            else -> null
        }
    }

    /** CRLV, seguro e tacógrafo do veículo vencidos ou perto de vencer. */
    fun documentLines(vehicle: Vehicle, today: LocalDate = LocalDate.now()): List<Line> = listOfNotNull(
        documentLine("CRLV", vehicle.crlvExpiresAt, today),
        documentLine("Seguro", vehicle.insuranceExpiresAt, today),
        documentLine("Tacógrafo", vehicle.tachographExpiresAt, today),
    )

    /** CNH do motorista vencida ou perto de vencer (aviso na tela inicial e no celular). */
    fun cnhLine(driver: DriverInfo?, today: LocalDate = LocalDate.now()): Line? =
        documentLine("Sua CNH${driver?.cnhCategory?.let { " ($it)" } ?: ""}", driver?.cnhExpiresAt, today)
            ?.let { if (it.level == Level.Danger) it.copy(title = it.title.replace("vencido", "vencida"), text = it.text.replace("Avise o seu gestor.", "Não dirija com a CNH vencida: renove e avise o seu gestor.")) else it }

    /** Aviso no celular da CNH: um por vencimento e situação (vence em breve, depois vencida). */
    fun cnhAlert(driver: DriverInfo?, today: LocalDate = LocalDate.now()): LocalAlert? {
        val line = cnhLine(driver, today) ?: return null
        val state = if (line.level == Level.Danger) "vencida" else "vence"
        return LocalAlert("cnh:${driver?.cnhExpiresAt?.take(10)}:$state", line.title, line.text)
    }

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
    fun situation(vehicle: Vehicle, openNcs: List<OpenNc>, today: LocalDate = LocalDate.now()): List<Line> {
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
        lines += documentLines(vehicle, today)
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
