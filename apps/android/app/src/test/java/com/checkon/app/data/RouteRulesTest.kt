package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class RouteRulesTest {
    private val now = Instant.parse("2026-12-01T12:00:00Z")
    private val vehicle = Vehicle(id = "v1", plate = "ABC1D23", prefix = "P-1")

    private fun ida(id: String = "c1", trip: String = "t1", endKm: Int? = null) =
        RouteRules.startIda(vehicle, "  Pátio   Sul ", 1000, now, clientId = id, tripId = trip).let {
            if (endKm == null) it else RouteRules.finish(it, endKm, now)
        }

    private fun volta(of: RouteLeg, id: String = "c2", endKm: Int? = null) =
        RouteRules.startVolta(of, " Pátio Sul", of.endKm ?: of.startKm, now, clientId = id).let {
            if (endKm == null) it else RouteRules.finish(it, endKm, now)
        }

    @Test fun `sem trechos ou com a volta concluida a pessoa esta livre`() {
        assertEquals(RouteRules.State.Idle, RouteRules.state(emptyList(), now))
        val done = ida(endKm = 1042).let { listOf(it, volta(it, endKm = 1090)) }
        assertEquals(RouteRules.State.Idle, RouteRules.state(done, now))
    }

    @Test fun `trecho aberto esta em andamento e ida concluida espera a volta`() {
        val open = ida()
        assertEquals(RouteRules.State.InProgress(open), RouteRules.state(listOf(open), now))
        val closed = ida(endKm = 1042)
        assertEquals(RouteRules.State.AwaitingReturn(closed), RouteRules.state(listOf(closed), now))
        val returning = volta(closed)
        assertEquals(RouteRules.State.InProgress(returning), RouteRules.state(listOf(closed, returning), now))
    }

    @Test fun `ida e volta sao da mesma viagem e do mesmo veiculo, com o nome do lugar limpo`() {
        val i = ida(endKm = 1042)
        val v = volta(i)
        assertEquals("Pátio Sul", i.destinationName)
        assertEquals("Pátio Sul", v.originName)
        assertEquals(i.tripId, v.tripId)
        assertEquals(i.vehicleId, v.vehicleId)
        assertEquals(1042, v.startKm)
        assertEquals("Para Pátio Sul", RouteRules.label(i))
        assertEquals("De Pátio Sul", RouteRules.label(v))
    }

    @Test fun `nome do lugar vazio nao serve`() {
        assertNull(RouteRules.cleanPlace("   "))
        assertEquals("Informe o nome do destino.", RouteRules.placeProblem("  ", "o nome do destino"))
        assertNull(RouteRules.placeProblem("Porto", "o nome do destino"))
        assertEquals(RouteRules.MAX_PLACE, RouteRules.cleanPlace("x".repeat(500))!!.length)
    }

    @Test fun `km de chegada nao pode ser menor que o de saida`() {
        assertEquals("Informe o km de chegada.", RouteRules.endKmProblem(1000, null))
        assertTrue(RouteRules.endKmProblem(1000, 999)!!.startsWith("O km de chegada não pode ser menor que o km inicial"))
        assertNull(RouteRules.endKmProblem(1000, 1000)) // 0 km rodado e valido
        assertNull(RouteRules.endKmProblem(1000, 1042))
    }

    @Test fun `km rodados so existem com o trecho encerrado`() {
        assertNull(RouteRules.km(ida()))
        assertEquals(42, RouteRules.km(ida(endKm = 1042)))
    }

    @Test fun `grava no lugar do mesmo trecho ou no fim`() {
        val a = ida("a")
        val b = ida("b")
        val closedA = RouteRules.finish(a, 1050, now)
        assertEquals(listOf(closedA, b), RouteRules.upsert(listOf(a, b), closedA))
        assertEquals(listOf(a, b), RouteRules.upsert(listOf(a), b))
    }

    @Test fun `so envia o que o servidor ainda nao tem e nao recusou`() {
        val pendente = ida("p")
        val enviado = ida("e").copy(synced = true)
        val recusado = ida("r").copy(error = "Veículo inativo")
        assertEquals(listOf("p"), RouteRules.pending(listOf(pendente, enviado, recusado)).map { it.clientId })
    }

    @Test fun `resultado do envio marca como enviado, recusado ou deixa pendente`() {
        val a = ida("a")
        val b = ida("b")
        val c = ida("c")
        val sent = listOf(a, b, c).map(RouteRules::payload)
        val results = listOf(
            RouteSyncResult("CREATED", "a"),
            RouteSyncResult("REJECTED", "b", "Veículo não encontrado ou inativo."),
            RouteSyncResult("RETRY", "c", "Erro temporário no servidor."),
        )
        val out = RouteRules.applyResults(listOf(a, b, c), sent, results)
        assertTrue(out[0].synced)
        assertFalse(out[1].synced)
        assertEquals("Veículo não encontrado ou inativo.", out[1].error)
        assertFalse(out[2].synced)
        assertNull(out[2].error)
    }

    @Test fun `trecho que mudou durante o envio continua pendente`() {
        val open = ida("a")
        val sent = listOf(RouteRules.payload(open))
        val closedMeanwhile = RouteRules.finish(open, 1042, now) // a chegada foi informada enquanto enviava
        val out = RouteRules.applyResults(listOf(closedMeanwhile), sent, listOf(RouteSyncResult("CREATED", "a")))
        assertFalse(out[0].synced)
        assertEquals(1042, out[0].endKm)
        // No envio seguinte, o servidor responde UPDATED e agora bate.
        val out2 = RouteRules.applyResults(out, listOf(RouteRules.payload(closedMeanwhile)), listOf(RouteSyncResult("UPDATED", "a")))
        assertTrue(out2[0].synced)
    }

    @Test fun `duplicado conta como enviado`() {
        val a = ida("a", endKm = 1042)
        val out = RouteRules.applyResults(listOf(a), listOf(RouteRules.payload(a)), listOf(RouteSyncResult("DUPLICATE", "a")))
        assertTrue(out[0].synced)
    }

    @Test fun `limpeza guarda os nao enviados, os recusados e so os ultimos enviados`() {
        val synced = (1..25).map { ida("s$it").copy(synced = true) }
        val pending = ida("p")
        val rejected = ida("r").copy(synced = false, error = "x")
        val kept = RouteRules.prune(synced + rejected + pending).map { it.clientId }
        assertTrue("p" in kept && "r" in kept)
        assertEquals((6..25).map { "s$it" }, kept.filter { it.startsWith("s") })
    }

    @Test fun `resumo da ultima viagem so existe quando terminou com a volta`() {
        val i = ida(endKm = 1042)
        assertNull(RouteRules.lastTripSummary(listOf(i)))
        val v = volta(i, endKm = 1090)
        assertEquals("Ida 42 km + volta 48 km = 90 km", RouteRules.lastTripSummary(listOf(i, v)))
        assertNull(RouteRules.lastTripSummary(listOf(i, volta(i))))
    }

    @Test fun `recusar marca so o trecho certo`() {
        val a = ida("a")
        val b = ida("b")
        val out = RouteRules.reject(listOf(a, b), "b", "Dado inválido")
        assertNull(out[0].error)
        assertEquals("Dado inválido", out[1].error)
    }

    private val contratoA = Fleet("f1", "Frota A", unitId = "u1")
    private val frentes = listOf(WorkFront("w2", "Porto", "u1"), WorkFront("w1", "coleta Norte", "u1"), WorkFront("w3", "Mina", "u2"))

    @Test fun `frentes de trabalho do veiculo sao as do contrato dele, em ordem de nome`() {
        val v = Vehicle(id = "v1", plate = "ABC1D23", fleet = contratoA)
        assertEquals(listOf("w1", "w2"), RouteRules.frontsFor(v, frentes).map { it.id })
        assertTrue(RouteRules.frontsFor(Vehicle(id = "v2", plate = "X"), frentes).isEmpty()) // servidor antigo: sem contrato
    }

    @Test fun `a frente e obrigatoria so quando o contrato do veiculo tem frentes`() {
        val v = Vehicle(id = "v1", plate = "ABC1D23", fleet = contratoA)
        val available = RouteRules.frontsFor(v, frentes)
        assertEquals("Escolha a frente de trabalho.", RouteRules.frontProblem(available, null))
        assertNull(RouteRules.frontProblem(available, available.first()))
        assertNull(RouteRules.frontProblem(emptyList(), null))
    }

    @Test fun `a ida guarda a frente escolhida e a volta repete a da ida`() {
        val v = Vehicle(id = "v1", plate = "ABC1D23", fleet = contratoA)
        val front = frentes[1]
        val i = RouteRules.finish(RouteRules.startIda(v, "Porto", 1000, now, workFront = front, clientId = "c1", tripId = "t1"), 1042, now)
        assertEquals("w1", i.workFrontId)
        assertEquals("coleta Norte", i.workFrontName)
        val back = RouteRules.startVolta(i, "Porto", 1042, now, clientId = "c2")
        assertEquals("w1", back.workFrontId)
        assertEquals("w1", RouteRules.payload(back).workFrontId)
        // Sem frente (contrato sem frentes): segue como antes.
        assertNull(RouteRules.startIda(v, "Porto", 1000, now).workFrontId)
    }

    @Test fun `meu dia - a chegada registrada em outro celular vale no celular atual`() {
        val aberto = ida().copy(synced = true)
        val fechadoNoOutro = RouteRules.finish(aberto, 1042, now).copy(synced = false)
        val merged = RouteRules.mergeFromServer(listOf(aberto), listOf(fechadoNoOutro))
        assertEquals(1, merged.size)
        assertEquals(1042, merged[0].endKm)
        assertTrue(merged[0].synced)
        assertEquals(RouteRules.State.AwaitingReturn::class, RouteRules.state(merged, now)::class)
    }

    @Test fun `meu dia - celular novo recebe a viagem e o que este celular nao enviou continua`() {
        val doServidor = ida(endKm = 1042)
        val pendente = volta(doServidor, id = "c2").copy(synced = false)
        val merged = RouteRules.mergeFromServer(listOf(pendente), listOf(doServidor))
        assertEquals(listOf("c1", "c2"), merged.map { it.clientId })
        assertFalse(merged[1].synced)
        // Celular sem nada: recebe a ida encerrada e fica esperando a volta.
        assertEquals(RouteRules.State.AwaitingReturn::class, RouteRules.state(RouteRules.mergeFromServer(emptyList(), listOf(doServidor)), now)::class)
    }

    @Test fun `meu dia - destino recusado no celular nao e sobrescrito`() {
        val recusado = ida().copy(error = "Veículo inativo")
        val merged = RouteRules.mergeFromServer(listOf(recusado), listOf(ida().copy(synced = true)))
        assertEquals("Veículo inativo", merged.single().error)
    }

    @Test fun `troca de veiculo na ida encerra no anterior e segue no novo, na mesma viagem`() {
        val novo = Vehicle(id = "v2", plate = "SMF8D61", prefix = "SM61", mileage = 98000)
        val aberto = ida()
        val (fechado, seguinte) = RouteRules.swapVehicle(aberto, 1030, " Posto  Shell ", novo, 98100, now, clientId = "c9")
        assertEquals(1030, fechado.endKm)
        assertEquals("Pátio Sul", fechado.destinationName)
        assertEquals(aberto.tripId, seguinte.tripId)
        assertEquals(RouteRules.IDA, seguinte.kind)
        assertEquals("v2", seguinte.vehicleId)
        assertEquals("Posto Shell", seguinte.originName)
        assertEquals("Pátio Sul", seguinte.destinationName)
        assertEquals(98100, seguinte.startKm)
        val legs = listOf(fechado, seguinte)
        assertEquals(RouteRules.State.InProgress(seguinte), RouteRules.state(legs, now))
        assertEquals(fechado.clientId, RouteRules.swappedFrom(seguinte, legs)?.clientId)
        assertNull(RouteRules.swappedFrom(fechado, legs))
    }

    @Test fun `troca na volta guarda o local e a volta continua no veiculo novo`() {
        val i = ida(endKm = 1042)
        val v = volta(i)
        val novo = Vehicle(id = "v2", plate = "SMF8D61")
        val (fechado, seguinte) = RouteRules.swapVehicle(v, 1060, "Posto", novo, 500, now, clientId = "c9")
        assertEquals("Posto", fechado.destinationName)
        assertEquals(RouteRules.VOLTA, seguinte.kind)
        assertNull(seguinte.destinationName)
        // Concluída a volta no veículo novo, o resumo soma os dois trechos da volta.
        val legs = listOf(i, fechado, RouteRules.finish(seguinte, 520, now, arrival = "Garagem"))
        assertEquals("Ida 42 km + volta 38 km = 80 km", RouteRules.lastTripSummary(legs))
    }

    @Test fun `problemas da troca de veiculo`() {
        val aberto = ida()
        val novo = Vehicle(id = "v2", plate = "SMF8D61")
        assertEquals("Escolha o veículo novo.", RouteRules.swapProblem(aberto, null, "Posto", 1010, 10))
        assertEquals("Escolha um veículo diferente do atual.", RouteRules.swapProblem(aberto, vehicle, "Posto", 1010, 10))
        assertEquals("Informe o local da troca.", RouteRules.swapProblem(aberto, novo, "  ", 1010, 10))
        assertTrue(RouteRules.swapProblem(aberto, novo, "Posto", 900, 10) != null)
        assertNull(RouteRules.swapProblem(aberto, novo, "Posto", 1010, 10))
    }

    @Test fun `descartar a viagem esconde ida e volta, manda apagar no servidor e depois tira do celular`() {
        val i = ida("a", endKm = 1042).copy(synced = true)
        val v = volta(i, "b").copy(error = "recusado")
        val other = ida("x", trip = "t2").copy(synced = true)
        val out = RouteRules.discardTrip(listOf(other, i, v), "t1")
        assertEquals(listOf("x"), RouteRules.visible(out).map { it.clientId })
        assertEquals(listOf("a", "b"), RouteRules.pending(out).map { it.clientId })
        assertEquals(true, RouteRules.payload(out[1]).discarded)
        assertNull(RouteRules.payload(other).discarded) // não vai no envio normal
        val sent = RouteRules.pending(out).map(RouteRules::payload)
        val after = RouteRules.applyResults(out, sent, listOf(RouteSyncResult("DELETED", "a"), RouteSyncResult("DELETED", "b")))
        assertEquals(listOf("x"), after.map { it.clientId })
    }

    @Test fun `rota esquecida descarta so o trecho em aberto e manda apagar no servidor`() {
        val i = ida("a", endKm = 1042).copy(synced = true)
        val v = volta(i, "b").copy(synced = true)
        val out = RouteRules.discardOpenLeg(listOf(i, v), "b")
        assertEquals(listOf("a"), RouteRules.visible(out).map { it.clientId })
        assertEquals(listOf("b"), RouteRules.pending(out).map { it.clientId })
        assertEquals(true, RouteRules.payload(out[1]).discarded)
        // Trecho concluído não é descartado por aqui.
        assertEquals(listOf("a", "b"), RouteRules.visible(RouteRules.discardOpenLeg(listOf(i, v.copy(endKm = 1080)), "a")).map { it.clientId })
    }

    @Test fun `descarte recusado pelo servidor volta para a tela com o motivo`() {
        val out = RouteRules.discardTrip(listOf(ida("a")), "t1")
        val after = RouteRules.applyResults(out, out.map(RouteRules::payload), listOf(RouteSyncResult("REJECTED", "a", "Prazo")))
        assertEquals("Prazo", RouteRules.visible(after).single().error)
    }

    @Test fun `corrigir muda o lugar e os km do destino e a frente da viagem inteira`() {
        val i = ida("a", endKm = 1042).copy(synced = true)
        val v = volta(i, "b").copy(synced = true)
        val front = WorkFront(id = "f2", name = "Frente Norte", unitId = "u1")
        val out = RouteRules.applyEdit(listOf(i, v), "a", " Pátio  Norte ", 1005, 1050, front)
        assertEquals("Pátio Norte", out[0].destinationName)
        assertEquals(1005, out[0].startKm)
        assertEquals(1050, out[0].endKm)
        assertEquals(listOf("f2", "f2"), out.map { it.workFrontId })
        assertTrue(out.all { it.edited && !it.synced })
        assertEquals(true, RouteRules.payload(out[1]).edited)
        // Volta em andamento: o lugar corrigido é o ponto de partida e o km de chegada continua vazio.
        val v2 = RouteRules.applyEdit(listOf(i, v), "b", "Obra", 1042, 2000, null)[1]
        assertEquals("Obra", v2.originName)
        assertNull(v2.endKm)
        assertEquals(i.workFrontId, v2.workFrontId)
    }

    @Test fun `problemas da correcao e prazo para o motorista mudar`() {
        val open = ida("a")
        val closed = ida("b", endKm = 1042)
        assertEquals("Informe o nome do destino.", RouteRules.editProblem(open, " ", 1000, null))
        assertEquals("Informe o km de saída.", RouteRules.editProblem(open, "Pátio", null, null))
        assertEquals("Informe o km de chegada.", RouteRules.editProblem(closed, "Pátio", 1000, null))
        assertTrue(RouteRules.editProblem(closed, "Pátio", 1000, 900) != null)
        assertNull(RouteRules.editProblem(closed, "Pátio", 1000, 1042))
        assertTrue(RouteRules.canChange(open, now.plusSeconds(47 * 3600)))
        assertFalse(RouteRules.canChange(open, now.plusSeconds(49 * 3600)))
    }

    @Test fun `escala so vale no dia dela e vira o texto da tela inicial`() {
        val a = TodayAssignment(day = "2026-12-07", vehicleId = "v1", vehicleLabel = "ABC1D23 · P-1", workFrontName = "Norte", destinationName = "Obra Sul")
        assertEquals(a, RouteRules.assignmentFor(a, java.time.LocalDate.parse("2026-12-07")))
        assertNull(RouteRules.assignmentFor(a, java.time.LocalDate.parse("2026-12-08")))
        assertNull(RouteRules.assignmentFor(null, java.time.LocalDate.parse("2026-12-07")))
        assertEquals("ABC1D23 · P-1 · Norte · para Obra Sul", RouteRules.assignmentText(a))
        assertEquals("Sem veículo definido", RouteRules.assignmentText(TodayAssignment(day = "2026-12-07")))
        assertEquals("07:00–16:00 · ABC1D23 · P-1 · Norte · para Obra Sul", RouteRules.assignmentText(a.copy(shiftStart = "07:00", shiftEnd = "16:00")))
    }

    @Test fun `rota esquecida - trecho aberto de outro dia e ida sem volta deixam de prender`() {
        val later = now.plusSeconds(17 * 3600)
        val open = ida()
        assertTrue(RouteRules.isStale(open, later))
        assertFalse(RouteRules.isStale(open, now))
        // Trecho aberto continua em andamento (precisa encerrar ou descartar); ida antiga sem volta não espera mais.
        assertEquals(RouteRules.State.InProgress(open), RouteRules.state(listOf(open), later))
        assertEquals(RouteRules.State.Idle, RouteRules.state(listOf(ida(endKm = 1042)), later))
    }

    @Test fun `mesmo destino da ida que espera a volta`() {
        val i = ida(endKm = 1042)
        assertTrue(RouteRules.sameDestination(i, " pátio  sul"))
        assertFalse(RouteRules.sameDestination(i, "Pátio Norte"))
    }

    @Test fun `corrigir a placa troca o veiculo da viagem que estava no veiculo errado`() {
        val i = ida(endKm = 1042)
        val v = volta(i)
        val right = Vehicle(id = "v2", plate = "XYZ9A87")
        val edited = RouteRules.applyEdit(listOf(i, v), i.clientId, "Pátio Sul", 1000, 1042, null, right)
        assertTrue(edited.all { it.vehicleId == "v2" && it.edited && !it.synced })
        assertEquals("v2", RouteRules.payload(edited[1]).vehicleId)
        // Sem troca de placa, a volta não é reenviada.
        val same = RouteRules.applyEdit(listOf(i, v.copy(synced = true)), i.clientId, "Pátio Sul", 1000, 1042, null, null)
        assertTrue(same[1].synced)
    }

    @Test fun `meu dia - viagem apagada no portal sai do celular`() {
        val sent = ida().copy(synced = true)
        val notSent = ida(id = "c9", trip = "t9")
        val merged = RouteRules.mergeFromServer(listOf(sent, notSent), emptyList(), now)
        assertEquals(listOf("c9"), merged.map { it.clientId })
        // Sem a hora (chamada antiga), nada some.
        assertEquals(2, RouteRules.mergeFromServer(listOf(sent, notSent), emptyList()).size)
    }

    @Test fun `trecho com mais de 2000 km e numero digitado errado`() {
        assertTrue(RouteRules.endKmProblem(10_000, 12_500)!!.contains("Mais de"))
        assertNull(RouteRules.endKmProblem(10_000, 10_400))
    }

    @Test fun `rota aberta antiga que veio do servidor aparece mesmo com viagem mais nova concluida`() {
        val old = ida(id = "old", trip = "t0").copy(startedAt = now.minusSeconds(3 * 24 * 3600).toString())
        val done = ida(id = "c1", trip = "t1", endKm = 1042).let { listOf(it, volta(it, endKm = 1090)) }
        assertEquals(RouteRules.State.InProgress(old), RouteRules.state(listOf(old) + done, now))
    }
}
