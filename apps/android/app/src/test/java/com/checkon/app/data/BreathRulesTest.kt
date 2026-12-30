package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class BreathRulesTest {
    private fun at(time: String): Instant = Instant.parse("2026-12-29T${time}:00Z")
    private fun moment(id: String, status: String, time: String, decision: String? = null, decidedAt: String? = null) =
        BreathMoment(id, status, testedAt = at(time).toString(), decision = decision, decidedAt = decidedAt?.let { at(it).toString() })

    private val device = BreathDevice("d1", "Marca X · 123")

    @Test
    fun `tolerancia zero reprova qualquer valor acima de zero`() {
        assertEquals(BreathRules.APROVADO, BreathRules.status(0.0, 0.0))
        assertEquals(BreathRules.ACIMA, BreathRules.status(0.01, 0.0))
        assertEquals(BreathRules.APROVADO, BreathRules.status(0.04, 0.04))
    }

    @Test
    fun `sem teste ou vencido fica pendente`() {
        val ok = listOf(moment("a", BreathRules.APROVADO, "06:00"))
        assertEquals(BreathRules.State.PENDENTE, BreathRules.state(emptyList(), at("07:00"), 12))
        assertEquals(BreathRules.State.OK, BreathRules.state(ok, at("18:00"), 12))
        assertEquals(BreathRules.State.PENDENTE, BreathRules.state(ok, at("18:01"), 12))
    }

    @Test
    fun `acima do limite trava ate teste aprovado ou liberacao`() {
        val over = moment("a", BreathRules.ACIMA, "06:00")
        assertEquals(BreathRules.State.BLOQUEADO, BreathRules.state(listOf(over), at("07:00"), 12))
        assertEquals(BreathRules.State.OK, BreathRules.state(listOf(over, moment("b", BreathRules.APROVADO, "06:20")), at("07:00"), 12))
        assertEquals(BreathRules.State.OK, BreathRules.state(listOf(over.copy(decision = BreathRules.LIBERADO, decidedAt = at("06:30").toString())), at("07:00"), 12))
        // Relógio do celular adiantado: a decisão no próprio teste vale do mesmo jeito.
        assertEquals(BreathRules.State.OK, BreathRules.state(listOf(over.copy(decision = BreathRules.LIBERADO, decidedAt = at("05:58").toString())), at("07:00"), 12))
        val away = over.copy(decision = BreathRules.AFASTADO, decidedAt = at("06:10").toString())
        assertEquals(BreathRules.State.BLOQUEADO, BreathRules.state(listOf(away, moment("b", BreathRules.APROVADO, "06:30")), at("07:00"), 12))
    }

    @Test
    fun `rota segue a regra da empresa`() {
        val config = BreathConfig()
        assertEquals(BreathRules.Gate.FREE, BreathRules.gate(null, emptyList(), at("07:00")))
        assertEquals(BreathRules.Gate.WARN, BreathRules.gate(config, emptyList(), at("07:00")))
        assertEquals(BreathRules.Gate.BLOCK, BreathRules.gate(config.copy(blockRoute = true), emptyList(), at("07:00")))
        assertEquals(BreathRules.Gate.BLOCK, BreathRules.gate(config, listOf(moment("a", BreathRules.ACIMA, "06:00")), at("07:00")))
    }

    @Test
    fun `correcao do servidor vale mais que o registro do celular`() {
        val local = listOf(moment("a", BreathRules.ACIMA, "06:00"))
        val config = BreathConfig(tests = listOf(moment("a", BreathRules.APROVADO, "06:00")))
        assertEquals(1, BreathRules.merge(config.tests, local).size)
        assertEquals(BreathRules.Gate.FREE, BreathRules.gate(config, local, at("07:00")))
    }

    @Test
    fun `novo teste so depois de quinze minutos`() {
        val over = listOf(moment("a", BreathRules.ACIMA, "06:00"))
        assertEquals(at("06:15"), BreathRules.retestAt(over, at("06:14")))
        assertNull(BreathRules.retestAt(over, at("06:15")))
        assertNull(BreathRules.retestAt(listOf(moment("a", BreathRules.APROVADO, "06:00")), at("06:01")))
    }

    @Test
    fun `campos obrigatorios`() {
        assertNotNull(BreathRules.testProblem(null, 0.0, "p", true))
        assertNotNull(BreathRules.testProblem(device, null, "p", true))
        assertNotNull(BreathRules.testProblem(device, 9.0, "p", true))
        assertNotNull(BreathRules.testProblem(device, 0.1234, "p", true))
        assertNotNull(BreathRules.testProblem(device, 0.0, null, true))
        assertNotNull(BreathRules.testProblem(device, 0.0, "p", false))
        assertNull(BreathRules.testProblem(device, 0.12, "p", true))
        assertNotNull(BreathRules.missedProblem("OUTRO", " ", true))
        assertNull(BreathRules.missedProblem("RECUSA", "", true))
    }

    @Test
    fun `envio separa a foto da assinatura e nao manda campos vazios`() {
        val item = BreathRules.test(device, 0.0, "  12 ", "foto.jpg", "assinatura.png", at("06:00"), "c1")
            .copy(uploaded = mapOf("foto.jpg" to "k/foto", "assinatura.png" to "k/assinatura"))
        val payload = BreathRules.payload(item)
        assertEquals("k/foto", payload.photoKey)
        assertEquals("k/assinatura", payload.signatureKey)
        assertEquals("12", payload.testNumber)
        assertEquals("Bafômetro", FieldRules.title(item))
        val missed = BreathRules.payload(BreathRules.missed("RECUSA", "", "assinatura.png", at("06:00"), "c2").copy(uploaded = mapOf("assinatura.png" to "k/assinatura")))
        assertNull(missed.photoKey)
        val text = AppJson.encodeToString(BreathTestPayload.serializer(), missed)
        assertTrue(text, !text.contains("resultMgL") && !text.contains("photoKey") && !text.contains("deviceId"))
    }

    @Test
    fun `registros antigos saem do celular`() {
        val old = BreathMoment("a", BreathRules.APROVADO, testedAt = "2026-12-27T05:00:00Z")
        assertEquals(1, BreathRules.prune(listOf(old, moment("b", BreathRules.APROVADO, "06:00")), at("07:00")).size)
    }

    @Test
    fun `checklist trava sem bafometro em dia e libera depois do teste aprovado`() {
        assertNull(BreathRules.checklistLock(null, emptyList(), at("07:00")))
        val config = BreathConfig()
        assertEquals(BreathRules.State.PENDENTE, BreathRules.checklistLock(config, emptyList(), at("07:00")))
        // Feito no celular, ainda sem internet: já libera.
        assertNull(BreathRules.checklistLock(config, listOf(moment("a", BreathRules.APROVADO, "06:50")), at("07:00")))
        assertEquals(BreathRules.State.BLOQUEADO, BreathRules.checklistLock(config, listOf(moment("b", BreathRules.ACIMA, "06:50")), at("07:00")))
        // Liberado pelo gestor depois de um resultado acima do limite.
        val released = BreathConfig(tests = listOf(moment("c", BreathRules.ACIMA, "06:00", BreathRules.LIBERADO, "06:30")))
        assertNull(BreathRules.checklistLock(released, emptyList(), at("07:00")))
        // Vencido: pede o teste de novo.
        assertEquals(BreathRules.State.PENDENTE, BreathRules.checklistLock(BreathConfig(tests = listOf(moment("d", BreathRules.APROVADO, "06:00"))), emptyList(), at("18:01")))
    }
}
