package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WeekChangeRulesTest {
    private fun work(day: String, code: String = "M", start: String = "07:00", end: String = "15:00", vehicle: String? = null) =
        WeekDay(day = day, working = true, shiftStart = start, shiftEnd = end, vehicleLabel = vehicle, code = code, codeLabel = "Manhã")

    private fun off(day: String, code: String = "FO", label: String = "Folga semanal", absence: Boolean = false) =
        WeekDay(day = day, working = false, code = code, codeLabel = label, absence = absence)

    private fun week(vararg days: WeekDay, today: String = "2027-02-03", hidden: Boolean = false) =
        WeekSchedule(today = today, from = days.first().day, to = days.last().day, hidden = hidden, days = days.toList())

    @Test
    fun descreveODiaComoAparece() {
        assertEquals("M · 07:00–15:00 · ABC-1D23", WeekChangeRules.describe(work("2027-02-03", vehicle = "ABC-1D23")))
        assertEquals("FO · Folga semanal", WeekChangeRules.describe(off("2027-02-04")))
        assertEquals("FER · Férias", WeekChangeRules.describe(off("2027-02-05", "FER", "Férias", absence = true)))
        // Sem sigla (mês antigo): o texto padrão.
        assertEquals("Folga", WeekChangeRules.describe(WeekDay(day = "2027-02-06", working = false)))
    }

    @Test
    fun primeiraConsultaNaoAcusaMudanca() {
        val w = week(work("2027-02-03"), off("2027-02-04"))
        assertTrue(WeekChangeRules.changes(emptyMap(), w).isEmpty())
    }

    @Test
    fun mostraComoEraEComoFicou() {
        val before = week(work("2027-02-03"), off("2027-02-04"), work("2027-02-05"))
        val seen = WeekChangeRules.remember(emptyMap(), before)
        val after = week(work("2027-02-03"), work("2027-02-04", code = "N1", start = "19:00", end = "03:00"), off("2027-02-05", "FER", "Férias", absence = true))
        assertEquals(
            listOf(
                DayChange("2027-02-04", "FO · Folga semanal", "N1 · 19:00–03:00"),
                DayChange("2027-02-05", "M · 07:00–15:00", "FER · Férias"),
            ),
            WeekChangeRules.changes(seen, after),
        )
    }

    @Test
    fun avisoFicaAteEntendi() {
        val seen = WeekChangeRules.remember(emptyMap(), week(off("2027-02-04")))
        val changed = week(work("2027-02-04"))
        // Nova consulta sem "Entendi": o dia continua como a pessoa viu, e o aviso volta.
        val again = WeekChangeRules.remember(seen, changed)
        assertEquals(1, WeekChangeRules.changes(again, changed).size)
        // "Entendi": some.
        assertTrue(WeekChangeRules.changes(WeekChangeRules.acknowledge(again, changed), changed).isEmpty())
    }

    @Test
    fun ignoraPassadoESemanaNaoLancada() {
        val seen = mapOf("2027-02-01" to "FO · Folga semanal", "2027-02-03" to "FO · Folga semanal")
        // Dia 01 já passou: não avisa; dia 03 (hoje) avisa.
        assertEquals(listOf("2027-02-03"), WeekChangeRules.changes(seen, week(work("2027-02-01"), work("2027-02-03"))).map { it.day })
        // Semana não lançada no app: nada muda e nada é guardado.
        val hidden = week(WeekDay(day = "2027-02-03", working = false), hidden = true)
        assertTrue(WeekChangeRules.changes(seen, hidden).isEmpty())
        assertEquals(seen, WeekChangeRules.remember(seen, hidden))
    }

    @Test
    fun esqueceDiasMuitoAntigos() {
        val seen = mapOf("2026-11-01" to "FO · Folga semanal")
        val kept = WeekChangeRules.remember(seen, week(work("2027-02-03")))
        assertEquals(setOf("2027-02-03"), kept.keys)
    }
}
