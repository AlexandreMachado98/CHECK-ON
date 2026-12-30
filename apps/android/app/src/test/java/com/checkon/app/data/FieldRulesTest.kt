package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class FieldRulesTest {
    private val now = Instant.parse("2026-12-04T12:00:00Z")
    private val vehicle = Vehicle(id = "v1", plate = "ABC1D23", prefix = "P-1")

    @Test fun `numero com virgula ou ponto vira decimal`() {
        assertEquals(45.5, FieldRules.parseDecimal("45,5")!!, 0.0001)
        assertEquals(45.5, FieldRules.parseDecimal("45.5")!!, 0.0001)
        assertEquals(1234.56, FieldRules.parseDecimal("1.234,56")!!, 0.0001)
        assertNull(FieldRules.parseDecimal(""))
        assertNull(FieldRules.parseDecimal("abc"))
    }

    @Test fun `avaria precisa de veiculo, tipo, descricao e se pode rodar`() {
        assertEquals("Escolha o veículo.", FieldRules.damageProblem(null, "PNEU", "Furou", true))
        assertEquals("Escolha o tipo do problema.", FieldRules.damageProblem(vehicle, null, "Furou", true))
        assertEquals("Descreva o problema.", FieldRules.damageProblem(vehicle, "PNEU", " a ", true))
        assertEquals("Responda se o veículo pode continuar rodando.", FieldRules.damageProblem(vehicle, "PNEU", "Furou", null))
        assertNull(FieldRules.damageProblem(vehicle, "PNEU", "Furou", false))
    }

    @Test fun `abastecimento confere km, litros e valor`() {
        assertEquals("Informe o km do painel.", FieldRules.fuelProblem(vehicle, null, 40.0, null, ""))
        assertEquals("Informe os litros abastecidos.", FieldRules.fuelProblem(vehicle, 1000, null, null, ""))
        assertTrue(FieldRules.fuelProblem(vehicle, 1000, 40.0, null, "abc")!!.startsWith("Valor inválido"))
        assertNull(FieldRules.fuelProblem(vehicle, 1000, 40.0, 250.0, "250"))
    }

    @Test fun `envio usa so as fotos ja subidas e o texto limpo`() {
        val item = FieldRules.damage(vehicle, "PNEU", "  Pneu   furado ", false, listOf("/a.jpg", "/b.jpg"), now, clientId = "c1")
        assertEquals(listOf("/a.jpg", "/b.jpg"), FieldRules.photosToUpload(item))
        val half = item.copy(uploaded = mapOf("/a.jpg" to "https://x/a.jpg"))
        assertEquals(listOf("/b.jpg"), FieldRules.photosToUpload(half))
        val payload = FieldRules.damagePayload(half)
        assertEquals("Pneu furado", payload.description)
        assertEquals(listOf("https://x/a.jpg"), payload.photoUrls)
        assertEquals(false, payload.canRun)
        assertEquals(now.toString(), payload.reportedAt)
    }

    @Test fun `abastecimento vira o envio com a foto do cupom e o posto limpo`() {
        val item = FieldRules.fuel(vehicle, 12500, 45.5, 280.4, "DIESEL_S10", "  Posto  Central ", false, "/c.jpg", now, clientId = "c2")
            .let { it.copy(uploaded = mapOf("/c.jpg" to "https://x/c.jpg")) }
        val payload = FieldRules.fuelPayload(item)
        assertEquals(12500, payload.odometerKm)
        assertEquals("Posto Central", payload.station)
        assertEquals("https://x/c.jpg", payload.photoUrl)
        assertEquals(false, payload.fullTank)
        assertEquals(listOf("c2"), FieldRules.pending(listOf(item, item.copy(clientId = "c3", error = "x"))).map { it.clientId })
    }

    @Test fun `preco por litro fora do normal avisa`() {
        org.junit.Assert.assertFalse(FieldRules.oddPricePerLiter(280.40, 45.5))
        org.junit.Assert.assertTrue(FieldRules.oddPricePerLiter(2804.0, 45.5))
        org.junit.Assert.assertTrue(FieldRules.oddPricePerLiter(28.04, 45.5))
    }
}
