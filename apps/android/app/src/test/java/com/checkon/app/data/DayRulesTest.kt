package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class DayRulesTest {
    @Test
    fun `comeca pelo checklist`() {
        val d = DayRules.day(checklistToday = false, routeToday = false, routeOpen = false)
        assertEquals(0, d.done)
        assertEquals(DayRules.Step.CHECKLIST, d.next)
        assertEquals("Começar o checklist", DayRules.action(d))
    }

    @Test
    fun `depois do checklist vem a rota`() {
        val d = DayRules.day(checklistToday = true, routeToday = false, routeOpen = false)
        assertEquals(1, d.done)
        assertEquals("Iniciar a rota", DayRules.action(d))
    }

    @Test
    fun `rota em andamento continua`() {
        val d = DayRules.day(checklistToday = true, routeToday = true, routeOpen = true)
        assertEquals(2, d.done)
        assertEquals("Continuar a rota", DayRules.action(d))
    }

    @Test
    fun `rota encerrada fecha o dia`() {
        val d = DayRules.day(checklistToday = true, routeToday = true, routeOpen = false)
        assertEquals(3, d.done)
        assertNull(d.next)
    }

    @Test
    fun `instante cai no dia do celular`() {
        val zone = ZoneId.of("America/Sao_Paulo")
        assertTrue(DayRules.isOn("2026-12-09T10:00:00Z", LocalDate.of(2026, 12, 9), zone))
        assertFalse(DayRules.isOn("2026-12-09T02:00:00Z", LocalDate.of(2026, 12, 9), zone))
        assertFalse(DayRules.isOn(null, LocalDate.of(2026, 12, 9), zone))
    }
}
