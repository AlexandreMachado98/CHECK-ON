package com.checkon.app.data

import java.time.LocalDate

/** Um dia que mudou desde a última consulta: como estava e como ficou (textos prontos para a tela). */
data class DayChange(val day: String, val before: String, val after: String)

/**
 * "Sua escala mudou": o celular guarda como cada dia estava na última vez que a pessoa viu a escala e, na consulta
 * seguinte, mostra o que o gestor mudou (turno, folga, ausência, veículo). Só dias de hoje em diante (o passado não
 * interessa) e só dias já vistos antes (a primeira consulta de uma semana não acusa mudança).
 */
object WeekChangeRules {
    /** Quanto tempo o celular guarda um dia já visto (depois, some para o arquivo não crescer). */
    private const val KEEP_DAYS = 45L

    /** O dia em texto: é o que se compara e o que aparece no aviso ("M · 07:00–15:00 · ABC-1D23", "FO · Folga"). */
    fun describe(d: WeekDay): String {
        val code = d.code?.takeIf { it.isNotBlank() }
        if (!d.working) {
            val what = d.codeLabel?.takeIf { it.isNotBlank() } ?: if (d.absence) "Ausência" else "Folga"
            return listOfNotNull(code, what).distinct().joinToString(" · ")
        }
        val time = if (d.shiftStart != null && d.shiftEnd != null) "${d.shiftStart}–${d.shiftEnd}" else "Trabalho"
        return listOfNotNull(code, time, d.vehicleLabel?.takeIf { it.isNotBlank() }).joinToString(" · ")
    }

    /** Os dias desta semana que mudaram desde a última consulta. Semana não lançada no app: nada. */
    fun changes(seen: Map<String, String>, week: WeekSchedule): List<DayChange> {
        if (week.hidden) return emptyList()
        return week.days
            .filter { it.day >= week.today }
            .mapNotNull { d ->
                val before = seen[d.day] ?: return@mapNotNull null
                val after = describe(d)
                if (before == after) null else DayChange(d.day, before, after)
            }
    }

    /**
     * O que fica guardado depois desta consulta: os dias ainda não vistos entram como estão; os que mudaram continuam
     * como a pessoa viu por último, para o aviso continuar até ela tocar em "Entendi" ([acknowledge]).
     */
    fun remember(seen: Map<String, String>, week: WeekSchedule): Map<String, String> {
        if (week.hidden) return seen
        return prune(week.days.filter { it.day !in seen }.associate { it.day to describe(it) } + seen, week.today)
    }

    /** "Entendi": a semana como está agora passa a ser a vista. */
    fun acknowledge(seen: Map<String, String>, week: WeekSchedule): Map<String, String> {
        if (week.hidden) return seen
        return prune(seen + week.days.associate { it.day to describe(it) }, week.today)
    }

    private fun prune(seen: Map<String, String>, today: String): Map<String, String> {
        val oldest = runCatching { LocalDate.parse(today).minusDays(KEEP_DAYS).toString() }.getOrDefault("")
        return seen.filterKeys { it >= oldest }
    }
}
