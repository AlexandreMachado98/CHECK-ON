package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class NotifyRulesTest {
    private val zone = ZoneId.of("America/Sao_Paulo")
    private val vehicle = Vehicle(id = "v1", plate = "ABC1D23", prefix = "P-1")
    private fun leg(id: String, started: String, vehicleId: String = "v1", ended: Boolean = false) =
        RouteRules.startIda(vehicle, "Pátio Sul", 1000, Instant.parse(started), clientId = id, tripId = "t-$id")
            .copy(vehicleId = vehicleId)
            .let { if (ended) RouteRules.finish(it, 1040, Instant.parse(started)) else it }

    @Test fun `rota aberta ha mais de 12 horas vira aviso, uma vez por destino`() {
        val open = leg("a", "2026-12-04T06:00:00Z")
        assertNull(NotifyRules.forgottenRoute(listOf(open), Instant.parse("2026-12-04T17:00:00Z")))
        val alert = NotifyRules.forgottenRoute(listOf(open), Instant.parse("2026-12-04T19:30:00Z"))!!
        assertEquals("rota:a", alert.key)
        assertEquals("Rota aberta há 13 horas", alert.title)
        assertNull(NotifyRules.forgottenRoute(listOf(leg("b", "2026-12-04T06:00:00Z", ended = true)), Instant.parse("2026-12-04T20:00:00Z")))
        assertNull(NotifyRules.forgottenRoute(listOf(open.copy(discarded = true)), Instant.parse("2026-12-04T20:00:00Z")))
    }

    @Test fun `veiculo em uso hoje sem checklist avisa depois de 30 minutos, um aviso por veiculo por dia`() {
        val now = Instant.parse("2026-12-04T13:00:00Z") // 10h em São Paulo
        val legs = listOf(leg("a", "2026-12-04T12:00:00Z"), leg("b", "2026-12-04T12:10:00Z"), leg("c", "2026-12-04T12:50:00Z", vehicleId = "v2"))
        val alerts = NotifyRules.missingChecklists(legs, inspectedToday = emptySet(), now = now, zone = zone)
        assertEquals(listOf("checklist:v1:2026-12-04"), alerts.map { it.key }) // v2 saiu há só 10 min
        assertTrue(NotifyRules.missingChecklists(legs, setOf("v1"), now, zone).isEmpty())
        // Rota de ontem não conta.
        assertTrue(NotifyRules.missingChecklists(listOf(leg("d", "2026-12-03T12:00:00Z")), emptySet(), now, zone).isEmpty())
    }

    @Test fun `aviso de NC do servidor e controle do que ja foi mostrado`() {
        val opened = NotifyRules.fromServer(AlertItem("n1:OPENED", "OPENED", "n1", "ABC1D23", "Farol", "CRITICAL", "2026-12-04T12:00:00Z"))
        assertEquals("NC crítica no ABC1D23", opened.title)
        val resolved = NotifyRules.fromServer(AlertItem("n1:RESOLVED", "RESOLVED", "n1", "ABC1D23", "Farol", "MEDIUM", "2026-12-04T12:00:00Z"))
        assertEquals("NC resolvida no ABC1D23", resolved.title)
        assertEquals(listOf(resolved), NotifyRules.fresh(listOf(opened, resolved, resolved), setOf(opened.key)))
        val kept = NotifyRules.remember((1..250).map { "k$it" }, listOf("novo"))
        assertEquals(NotifyRules.KEEP_KEYS, kept.size)
        assertEquals("novo", kept.last())
    }
}
