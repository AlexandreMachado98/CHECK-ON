package com.checkon.app.data

import java.time.Instant
import java.time.ZoneId

/** Textos da equipe do dia (regras puras, testadas no JVM). */
object TeamRules {
    enum class Tone { Danger, Warning, Info, Success, Muted }

    /** Etiqueta e cor de cada situação. */
    fun stateLabelOf(state: String): Pair<String, Tone> = when (state) {
        "EM_ROTA" -> "Em rota" to Tone.Info
        "ROTA_CONCLUIDA" -> "Concluiu" to Tone.Success
        "CHECKLIST_FEITO" -> "Só checklist" to Tone.Warning
        "FOLGA" -> "Folga" to Tone.Muted
        else -> "Não começou" to Tone.Danger
    }

    /** Etiqueta da linha: ausente pela escala mostra a sigla e o motivo ("FER · Férias") no lugar de "Folga". */
    fun labelOf(row: TeamDriver): Pair<String, Tone> =
        row.absence?.takeIf { row.state == "FOLGA" }?.let { a -> listOfNotNull(a.code, a.label).joinToString(" · ") to Tone.Warning }
            ?: stateLabelOf(row.state)

    /** Filtro dos cartões do topo: AUSENTE (férias, atestado...) e FOLGA (só a folga de verdade) se separam. */
    fun matches(row: TeamDriver, filter: String?): Boolean = when (filter) {
        null -> true
        "AUSENTE" -> row.absence != null
        "FOLGA" -> row.state == "FOLGA" && row.absence == null
        else -> row.state == filter
    }

    /** Linhas do motorista: escala, checklist e rota de hoje. */
    fun lines(row: TeamDriver): List<String> = listOfNotNull(
        row.assignment?.let { a ->
            "Escala: " + listOfNotNull(a.shift, a.vehicle, a.destination?.let { "para $it" }).joinToString(" · ").ifEmpty { "sem veículo definido" }
        },
        row.checklist?.let { "Checklist às ${it.at} · ${it.vehicle}" } ?: if (row.state != "FOLGA") "Sem checklist hoje" else null,
        row.route?.let { r ->
            if (r.open) "${r.text} · ${r.vehicle} · saiu às ${r.startedAt}"
            else "${r.text} · ${r.vehicle} · ${r.startedAt}–${r.endedAt ?: ""}"
        },
        // Saiu com outro veículo, diferente do escalado.
        row.route?.vehicle?.takeIf { v -> row.assignment?.vehicle != null && row.assignment.vehicle != v }?.let { "Atenção: saiu com $it (escalado ${row.assignment!!.vehicle})" },
    )

    fun plural(count: Int, singular: String, plural: String): String = "$count ${if (count == 1) singular else plural}"

    fun dayBr(iso: String): String = iso.take(10).split("-").let { if (it.size == 3) "${it[2]}/${it[1]}" else iso }

    fun clock(millis: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        if (millis <= 0) "—" else Instant.ofEpochMilli(millis).atZone(zone).toLocalTime().let { "%02d:%02d".format(it.hour, it.minute) }
}
