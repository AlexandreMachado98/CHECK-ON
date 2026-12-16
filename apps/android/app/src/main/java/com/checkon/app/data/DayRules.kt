package com.checkon.app.data

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Os três passos do dia na tela inicial: checklist, rota e fim do turno. */
object DayRules {
    enum class Step(val label: String) { CHECKLIST("Checklist"), ROTA("Rota"), FIM("Fim do turno") }

    /**
     * Título do cartão "Seu dia" sem turno da escala: tudo feito; "Sem escala hoje" só quando a escala foi lançada no
     * app; sem escala lançada, nada de escala: só o dia (ex.: "Quarta, 16/12").
     */
    fun title(allDone: Boolean, scheduleVisible: Boolean, today: LocalDate): String = when {
        allDone -> "Tudo feito"
        scheduleVisible -> "Sem escala hoje"
        else -> {
            val weekday = today.dayOfWeek.getDisplayName(java.time.format.TextStyle.FULL, java.util.Locale.forLanguageTag("pt-BR"))
                .substringBefore("-").replaceFirstChar { it.uppercase() }
            "$weekday, %02d/%02d".format(today.dayOfMonth, today.monthValue)
        }
    }

    /** [done]: passos já feitos (0 a 3). [next]: o próximo (nulo quando o dia acabou). [routeOpen]: rota em andamento. */
    data class Day(val done: Int, val next: Step?, val routeOpen: Boolean)

    /** Instante ISO cai no dia [today] (no fuso do celular)? */
    fun isOn(iso: String?, today: LocalDate, zone: ZoneId = ZoneId.systemDefault()): Boolean =
        iso != null && runCatching { Instant.parse(iso).atZone(zone).toLocalDate() == today }.getOrDefault(false)

    fun day(checklistToday: Boolean, routeToday: Boolean, routeOpen: Boolean): Day {
        val routeDone = routeToday && !routeOpen
        val done = (if (checklistToday) 1 else 0) + (if (routeToday) 1 else 0) + (if (routeDone) 1 else 0)
        val next = when {
            !checklistToday -> Step.CHECKLIST
            routeOpen || !routeToday -> Step.ROTA
            else -> null
        }
        return Day(done, next, routeOpen)
    }

    /** Texto do botão principal para o próximo passo. */
    fun action(day: Day): String = when (day.next) {
        Step.CHECKLIST -> "Começar o checklist"
        Step.ROTA -> if (day.routeOpen) "Continuar a rota" else "Iniciar a rota"
        else -> "Dia concluído"
    }
}
