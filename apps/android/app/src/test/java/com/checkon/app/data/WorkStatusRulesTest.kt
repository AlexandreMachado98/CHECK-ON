package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkStatusRulesTest {
    private val info = ExtraShiftInfo(status = "PENDENTE", reason = "Cobrir falta", authorizerName = "Gestor")

    @Test
    fun `folga hoje mostra o aviso de trabalho fora da escala`() {
        assertEquals(WorkStatusRules.Card.DayOff, WorkStatusRules.cardFor(WorkStatus("2026-12-08", "FOLGA"), "2026-12-08"))
    }

    @Test
    fun `escalado ou sem escala nao mostra nada`() {
        assertNull(WorkStatusRules.cardFor(WorkStatus("2026-12-08", "ESCALADO"), "2026-12-08"))
        assertNull(WorkStatusRules.cardFor(WorkStatus("2026-12-08", "SEM_ESCALA"), "2026-12-08"))
        assertNull(WorkStatusRules.cardFor(null, "2026-12-08"))
    }

    @Test
    fun `dados de outro dia nao valem`() {
        assertNull(WorkStatusRules.cardFor(WorkStatus("2026-12-07", "FOLGA"), "2026-12-08"))
    }

    @Test
    fun `aviso enviado mostra a situacao dele`() {
        val pending = WorkStatusRules.cardFor(WorkStatus("2026-12-08", "FOLGA", info), "2026-12-08")
        assertTrue(pending is WorkStatusRules.Card.Pending)
        val confirmed = WorkStatusRules.cardFor(WorkStatus("2026-12-08", "ESCALADO", info.copy(status = "CONFIRMADO")), "2026-12-08")
        assertTrue(confirmed is WorkStatusRules.Card.Confirmed)
    }
}
