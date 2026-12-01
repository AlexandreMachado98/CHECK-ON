package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class RouteMessageTest {
    private val zone = ZoneId.of("UTC")
    private val vehicle = Vehicle(id = "v1", plate = "SMF8E45", prefix = "SM45")
    private val front = WorkFront(id = "f1", name = "Frente Norte", unitId = "u1")

    private fun ida(at: String = "2026-12-01T08:12:00Z") =
        RouteRules.startIda(vehicle, "Tarumã", 164488, Instant.parse(at), workFront = front, origin = "garagem", clientId = "c1", tripId = "t1")

    @Test fun `saudacao muda com o horario`() {
        assertEquals("Bom dia!", RouteMessage.greeting(0))
        assertEquals("Bom dia!", RouteMessage.greeting(11))
        assertEquals("Boa tarde!", RouteMessage.greeting(12))
        assertEquals("Boa tarde!", RouteMessage.greeting(17))
        assertEquals("Boa noite!", RouteMessage.greeting(18))
        assertEquals("Boa noite!", RouteMessage.greeting(23))
    }

    @Test fun `inicio da ida segue o modelo do grupo`() {
        val text = RouteMessage.build(ida(), RouteMessage.Event.INICIO, "Sebastião Silva", zone = zone)
        assertEquals(
            "Bom dia!\nInício turno: (garagem)\nFaz: Frente Norte - Tarumã\nHr inicial 08:12\nKm inicial 164488\nPlaca: SMF8E45\nMotorista: Sebastião",
            text,
        )
    }

    @Test fun `fim da volta traz o local de chegada, km final e km percorrido`() {
        val i = RouteRules.finish(ida(), 164500, Instant.parse("2026-12-01T09:00:00Z"))
        val volta = RouteRules.startVolta(i, "Tarumã", 164500, Instant.parse("2026-12-01T09:30:00Z"), clientId = "c2")
        val done = RouteRules.finish(volta, 164513, Instant.parse("2026-12-01T10:03:00Z"), arrival = "garagem")
        val text = RouteMessage.build(done, RouteMessage.Event.FIM, "Sebastião", ida = i, zone = zone)
        assertEquals(
            "Bom dia!\nFinal turno: (garagem)\nFaz: Frente Norte - Tarumã\nHr final 10:03\nKm final 164513\nPlaca: SMF8E45\nMotorista: Sebastião\nKm percorrido: 13",
            text,
        )
    }

    @Test fun `chegada da ida e a noite`() {
        val done = RouteRules.finish(ida(), 164513, Instant.parse("2026-12-01T19:05:00Z"))
        val text = RouteMessage.build(done, RouteMessage.Event.FIM, "Ana", zone = zone)
        assertTrue(text.startsWith("Boa noite!\nFinal turno: (Tarumã)"))
        assertTrue(text.endsWith("Km percorrido: 25"))
    }

    @Test fun `sem frente e sem local, omite o Faz e avisa que o local nao foi informado`() {
        val leg = RouteRules.startIda(vehicle, "", 10, Instant.parse("2026-12-01T13:00:00Z"), clientId = "c9", tripId = "t9")
        val text = RouteMessage.build(leg, RouteMessage.Event.INICIO, "Ana", zone = zone)
        assertTrue(text.startsWith("Boa tarde!\nInício turno: (não informado)\nHr inicial 13:00"))
        assertTrue(!text.contains("Faz:"))
    }

    @Test fun `evento vem do estado do trecho`() {
        assertEquals(RouteMessage.Event.INICIO, RouteMessage.eventOf(ida()))
        assertEquals(RouteMessage.Event.FIM, RouteMessage.eventOf(RouteRules.finish(ida(), 164500, Instant.parse("2026-12-01T09:00:00Z"))))
    }
}
