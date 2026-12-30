package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScheduleAlertRulesTest {
    @Test
    fun `alerta da lei e vermelho e os de organizacao sao amarelos`() {
        assertTrue(ScheduleAlertRules.isSevere(listOf(ScheduleAlert("INTERJORNADA", "ERRO", "x"))))
        assertFalse(ScheduleAlertRules.isSevere(listOf(ScheduleAlert("FORA_DA_ESCALA", "ALERTA", "x"))))
    }

    @Test
    fun `titulos e contagem`() {
        assertEquals("Fora da escala cadastrada", ScheduleAlertRules.title("FORA_DA_ESCALA"))
        assertEquals("Muitos domingos sem folga", ScheduleAlertRules.title("DOMINGO_7_SEMANAS"))
        assertEquals("Atenção na escala", ScheduleAlertRules.title("OUTRO"))
        assertEquals("1 alerta", ScheduleAlertRules.count(1))
        assertEquals("3 alertas", ScheduleAlertRules.count(3))
    }
}
