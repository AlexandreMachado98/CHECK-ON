package com.checkon.app.data

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Os passos do dia na tela inicial: bafômetro (quando a empresa usa), checklist, rota e fim do turno. */
object DayRules {
    enum class Step(val label: String, val short: String = label) { BAFOMETRO("Bafômetro"), CHECKLIST("Checklist"), ROTA("Rota"), FIM("Fim do turno", "Fim") }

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

    /** [steps]: os passos do dia. [finished]: os já feitos. [next]: o próximo (nulo quando o dia acabou). [routeOpen]: rota em andamento. */
    data class Day(val steps: List<Step>, val finished: Set<Step>, val next: Step?, val routeOpen: Boolean) {
        val done: Int get() = finished.size
    }

    /** Instante ISO cai no dia [today] (no fuso do celular)? */
    fun isOn(iso: String?, today: LocalDate, zone: ZoneId = ZoneId.systemDefault()): Boolean =
        iso != null && runCatching { Instant.parse(iso).atZone(zone).toLocalDate() == today }.getOrDefault(false)

    /** [breathOk]: liberado pelo bafômetro; nulo quando a empresa não usa. Com a rota do dia encerrada, o teste não é mais pedido. */
    fun day(checklistToday: Boolean, routeToday: Boolean, routeOpen: Boolean, breathOk: Boolean? = null): Day {
        val routeDone = routeToday && !routeOpen
        val steps = Step.entries.filter { it != Step.BAFOMETRO || breathOk != null }
        val finished = buildSet {
            if (breathOk == true) add(Step.BAFOMETRO)
            if (checklistToday) add(Step.CHECKLIST)
            if (routeToday) add(Step.ROTA)
            if (routeDone) add(Step.FIM)
        }
        val next = when {
            breathOk == false && !routeDone -> Step.BAFOMETRO
            !checklistToday -> Step.CHECKLIST
            routeOpen || !routeToday -> Step.ROTA
            else -> null
        }
        return Day(steps, finished, next, routeOpen)
    }

    /** Texto do botão principal para o próximo passo. */
    fun action(day: Day): String = when (day.next) {
        Step.BAFOMETRO -> "Fazer o bafômetro"
        Step.CHECKLIST -> "Começar o checklist"
        Step.ROTA -> if (day.routeOpen) "Continuar a rota" else "Iniciar a rota"
        else -> "Dia concluído"
    }
}
