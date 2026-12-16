package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AdminRulesTest {
    @Test
    fun `data opcional vazia vira nulo e invalida falha`() {
        assertNull(AdminRules.day("  ").getOrNull())
        assertEquals("2026-12-16", AdminRules.day("2026-12-16").getOrNull())
        assertTrue(AdminRules.day("2026-02-30").isFailure)
        assertTrue(AdminRules.day("16/12/2026").isFailure)
    }

    @Test
    fun `placa antiga e mercosul sem traco`() {
        assertEquals("ABC1234", AdminRules.plate("abc-1234"))
        assertEquals("ABC1D23", AdminRules.plate("ABC1D23"))
        assertNull(AdminRules.plate("AB12345"))
    }

    @Test
    fun `horario e justificativa`() {
        assertTrue(AdminRules.time("07:00"))
        assertFalse(AdminRules.time("24:00"))
        assertFalse(AdminRules.riskNoteOk("ok"))
        assertTrue(AdminRules.riskNoteOk("falta de motorista no mes"))
    }

    @Test
    fun `vencimentos editaveis e proximo mes`() {
        assertTrue(AdminRules.expirationEditable("CNH"))
        assertFalse(AdminRules.expirationEditable("TREINAMENTO"))
        assertEquals("2027-01", AdminRules.nextMonth("2026-12"))
    }
}
