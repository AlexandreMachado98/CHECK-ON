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

    @Test fun `inicio da ida sai em texto profissional`() {
        val text = RouteMessage.build(ida(), RouteMessage.Event.INICIO, "Sebastião Silva", zone = zone)
        assertEquals(
            "Bom dia!\n\nInício de turno\nLocal: Garagem\nFrente de trabalho: Frente Norte\nDestino: Tarumã\nHorário de início: 08:12\nKm inicial: 164.488\nPlaca: SMF8E45\nMotorista: Sebastião Silva",
            text,
        )
    }

    @Test fun `fim da volta traz local de chegada, km final e km percorrido`() {
        val i = RouteRules.finish(ida(), 164500, Instant.parse("2026-12-01T09:00:00Z"))
        val volta = RouteRules.startVolta(i, "Tarumã", 164500, Instant.parse("2026-12-01T09:30:00Z"), clientId = "c2")
        val done = RouteRules.finish(volta, 164513, Instant.parse("2026-12-01T10:03:00Z"), arrival = "garagem")
        val text = RouteMessage.build(done, RouteMessage.Event.FIM, "SEBASTIÃO SILVA", ida = i, zone = zone)
        assertEquals(
            "Bom dia!\n\nFinal de turno\nLocal: Garagem\nFrente de trabalho: Frente Norte\nRetorno de: Tarumã\nHorário de término: 10:03\nKm final: 164.513\nKm percorrido: 13 km\nPlaca: SMF8E45\nMotorista: Sebastião Silva",
            text,
        )
    }

    @Test fun `frente de trabalho e destino saem em linhas separadas`() {
        val v = Vehicle(id = "v1", plate = "SMF8E45", prefix = "SM45")
        val leg = RouteRules.startIda(
            v, "fazenda canoas", 164513, Instant.parse("2026-12-01T11:43:00Z"),
            workFront = WorkFront(id = "f2", name = "Preparo de Solo (Três Lagoas)", unitId = "u1"), origin = "garagem", clientId = "c5", tripId = "t5",
        )
        assertEquals(
            "Bom dia!\n\nInício de turno\nLocal: Garagem\nFrente de trabalho: Preparo de Solo (Três Lagoas)\nDestino: Fazenda Canoas\nHorário de início: 11:43\nKm inicial: 164.513\nPlaca: SMF8E45\nMotorista: Alexandre Machado",
            RouteMessage.build(leg, RouteMessage.Event.INICIO, "Alexandre Machado", zone = zone),
        )
    }

    @Test fun `chegada da ida a noite`() {
        val done = RouteRules.finish(ida(), 164513, Instant.parse("2026-12-01T19:05:00Z"))
        val text = RouteMessage.build(done, RouteMessage.Event.FIM, "Ana", zone = zone)
        assertTrue(text.startsWith("Boa noite!\n\nFinal de turno\nLocal: Tarumã"))
        assertTrue(text.contains("Km percorrido: 25 km"))
        assertTrue(text.endsWith("Placa: SMF8E45\nMotorista: Ana"))
    }

    @Test fun `sem frente e sem local, omite as linhas vazias e avisa que o local nao foi informado`() {
        val leg = RouteRules.startIda(vehicle, "", 10, Instant.parse("2026-12-01T13:00:00Z"), clientId = "c9", tripId = "t9")
        val text = RouteMessage.build(leg, RouteMessage.Event.INICIO, "Ana", zone = zone)
        assertTrue(text.startsWith("Boa tarde!\n\nInício de turno\nLocal: Não informado\nHorário de início: 13:00"))
        assertTrue(!text.contains("Frente de trabalho"))
        assertTrue(!text.contains("Destino"))
    }

    @Test fun `nomes digitados em minusculas ou em caixa alta saem com iniciais maiusculas`() {
        assertEquals("Garagem", RouteMessage.properName("  garagem "))
        assertEquals("Sebastião Silva", RouteMessage.properName("SEBASTIÃO SILVA"))
        assertEquals("Pátio de Manobras", RouteMessage.properName("pátio DE manobras"))
        assertEquals("Av. BR 116", RouteMessage.properName("av. BR 116"))
        assertEquals("Base SM45", RouteMessage.properName("base sm45"))
    }

    @Test fun `km sai com ponto de milhar`() {
        assertEquals("164.513", RouteMessage.kmText(164513))
        assertEquals("24", RouteMessage.kmText(24))
    }

    @Test fun `evento vem do estado do trecho`() {
        assertEquals(RouteMessage.Event.INICIO, RouteMessage.eventOf(ida()))
        assertEquals(RouteMessage.Event.FIM, RouteMessage.eventOf(RouteRules.finish(ida(), 164500, Instant.parse("2026-12-01T09:00:00Z"))))
    }
}
