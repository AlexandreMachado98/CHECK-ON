package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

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
        assertFalse(AdminRules.expirationEditable("ELETROMECANICA"))
        assertEquals("2027-01", AdminRules.nextMonth("2026-12"))
    }

    @Test
    fun `edicao apaga so os campos opcionais vazios`() {
        val full = JsonObject(mapOf("name" to JsonPrimitive("Ana"), "phone" to JsonNull, "unitIds" to JsonNull))
        assertEquals("{\"name\":\"Ana\",\"phone\":null}", AdminRules.patchBody(full, setOf("phone")))
    }

    @Test
    fun `situacao da eletromecanica`() {
        assertEquals("Sem laudo registrado", AdminRules.emLabel("SEM_REGISTRO"))
        assertTrue(AdminRules.emLabel("VENCIDA").contains("vencida"))
        assertTrue(AdminRules.expirationEditable("TREINAMENTO"))
    }
}
