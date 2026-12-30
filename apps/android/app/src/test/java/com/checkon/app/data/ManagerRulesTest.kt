package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ManagerRulesTest {
    @Test
    fun `TST, supervisor, gestor e administrador veem a aba Gestão`() {
        listOf("TST", "SUPERVISOR", "GESTOR", "ADMIN_EMPRESA").forEach { assertTrue(it, ManagerRules.isManager(it)) }
        assertFalse(ManagerRules.isManager("MOTORISTA"))
        assertFalse(ManagerRules.isManager(null))
    }

    @Test
    fun `porcentagem do placar não passa de 100 e some sem esperado`() {
        assertEquals(70, ManagerRules.percent(7, 10))
        assertEquals(100, ManagerRules.percent(12, 10))
        assertNull(ManagerRules.percent(3, 0))
    }

    @Test
    fun `texto do vencimento`() {
        val item = { days: Int -> PanelExpiration("CNH", PanelSubject("EMPLOYEE", "Ana"), "2026-12-20", days, "VENCE_EM_BREVE") }
        assertEquals("venceu há 2 dias", ManagerRules.expirationLine(item(-2)))
        assertEquals("vence hoje", ManagerRules.expirationLine(item(0)))
        assertEquals("vence em 1 dia", ManagerRules.expirationLine(item(1)))
    }

    @Test
    fun `painel da API é lido mesmo com campos a mais ou a menos`() {
        val json = """{"day":"2026-12-14","checklists":{"done":2,"expected":3,"yesterday":1},"inRoute":1,"ncs":{"total":1,"bySeverity":{"CRITICAL":1}},"novo":true}"""
        val panel = Api.parse(ManagerPanel.serializer(), json)
        assertEquals(2, panel.checklists.done)
        assertEquals(1, panel.ncs.bySeverity["CRITICAL"])
    }

    @Test
    fun `código do erro da API é lido`() {
        assertEquals("PASSWORD_REQUIRED", Api.codeFrom("""{"statusCode":401,"message":"x","code":"PASSWORD_REQUIRED"}"""))
        assertNull(Api.codeFrom("<html>"))
    }

    @Test
    fun `telefone para WhatsApp e para mostrar`() {
        assertEquals("5567999998888", ManagerRules.whatsAppNumber("(67) 99999-8888"))
        assertEquals("556733334444", ManagerRules.whatsAppNumber("6733334444"))
        assertEquals("5567999998888", ManagerRules.whatsAppNumber("5567999998888"))
        assertNull(ManagerRules.whatsAppNumber("12345"))
        assertNull(ManagerRules.whatsAppNumber(null))
        assertEquals("(67) 99999-8888", ManagerRules.formatPhone("67999998888"))
        assertEquals("(67) 3333-4444", ManagerRules.formatPhone("556733334444"))
    }

    @Test
    fun `regras da senha definitiva`() {
        assertEquals("Informe a senha provisória que você recebeu.", PasswordRules.problem("", "12345678", "12345678"))
        assertEquals("A nova senha precisa ter pelo menos 8 caracteres.", PasswordRules.problem("prov", "123", "123"))
        assertEquals("As duas senhas novas não são iguais.", PasswordRules.problem("prov", "12345678", "12345679"))
        assertEquals("A nova senha precisa ser diferente da provisória.", PasswordRules.problem("12345678", "12345678", "12345678"))
        assertNull(PasswordRules.problem("prov", "12345678", "12345678"))
    }

    @Test
    fun `regras da tratativa iguais às da API`() {
        assertEquals("Escreva o que foi feito, mude a situação ou anexe uma foto.", ManagerRules.actionProblem("", null, 0, "LOW"))
        assertEquals("Para resolver, descreva o que foi feito.", ManagerRules.actionProblem(" ", "RESOLVED", 1, "LOW"))
        assertEquals("NC crítica: anexe a foto da correção para resolver.", ManagerRules.actionProblem("Troquei o pneu", "RESOLVED", 0, "CRITICAL"))
        assertNull(ManagerRules.actionProblem("Troquei o pneu", "RESOLVED", 1, "CRITICAL"))
        assertNull(ManagerRules.actionProblem("Em análise", null, 0, "HIGH"))
    }

    @Test
    fun `NC da gestão é lida da API`() {
        val json = """{"id":"n1","title":"Pneu","severity":"CRITICAL","status":"OPEN","since":"2026-12-04","vehicle":{"id":"v1","label":"ABC","status":"BLOQUEADO"},"photos":[{"photoUrl":"https://x/fotos/a.jpg"}],"actions":[{"id":"a1","by":"Ana","toStatus":"IN_PROGRESS","photos":[]}]}"""
        val nc = Api.parse(ManagerNcDetail.serializer(), json)
        assertEquals("BLOQUEADO", nc.vehicle?.status)
        assertEquals(1, nc.photos.size)
        assertEquals("Em tratativa", ManagerRules.ncStatusLabel(nc.actions[0].toStatus!!))
    }

    @Test
    fun `escala no app - siglas, horário e semana`() {
        assertEquals("F", ScheduleRules.code(ScheduleCell("2027-03-01")))
        assertEquals("T", ScheduleRules.code(ScheduleCell("2027-03-01", off = false, start = "07:00", end = "16:00")))
        assertEquals("T", ScheduleRules.code(ScheduleCell("2027-03-01", off = false, start = "19:00", end = "07:00")))
        // Sigla da empresa vinda da API (turno renomeado, folga renomeada, ausência).
        assertEquals("M", ScheduleRules.code(ScheduleCell("2027-03-01", off = false, start = "07:00", end = "15:00", code = "M")))
        assertEquals("FG", ScheduleRules.code(ScheduleCell("2027-03-01", code = "FG")))
        assertEquals("FE", ScheduleRules.code(ScheduleCell("2027-03-01", code = "FE", absence = true)))
        assertEquals("F", ScheduleRules.code(ScheduleCell("2027-03-01", code = "")))
        assertEquals("07–16", ScheduleRules.presetLabel("07:00" to "16:00"))
        assertTrue(ScheduleRules.validTime("23:59"))
        assertFalse(ScheduleRules.validTime("24:00"))
        assertFalse(ScheduleRules.validTime("7:00"))
        assertEquals("2027-03-08", ScheduleRules.shiftWeek("2027-03-01", 1))
        assertEquals("2027-02-22", ScheduleRules.shiftWeek("2027-03-01", -1))
    }

    @Test
    fun `painel traz motoristas em atividade e km de hoje`() {
        val panel = Api.parse(ManagerPanel.serializer(), """{"today":{"activeDrivers":7,"kmDriven":1240,"trips":15,"openTrips":3}}""")
        assertEquals(7, panel.today.activeDrivers)
        assertEquals("1.240 km", ManagerRules.formatKm(panel.today.kmDriven))
    }

    @Test
    fun `avisos do gestor viram avisos do celular sem misturar com os do motorista`() {
        val response = Api.parse(ManagerAlerts.serializer(), """{"serverTime":"2026-12-15T10:00:00Z","items":[{"id":"nc:n1","title":"NC crítica no ABC","text":"Freio","at":"x"}]}""")
        val alert = ManagerRules.toLocalAlert(response.items[0])
        assertEquals("g:nc:n1", alert.key)
        assertEquals("NC crítica no ABC", alert.title)
    }

    @Test
    fun `frota e movimento do dia são lidos da API`() {
        val fleet = Api.parse(FleetList.serializer(), """{"items":[{"id":"v1","label":"ABC","status":"BLOQUEADO","mileage":1000,"ncs":{"total":2,"critical":1},"inUseBy":{"driver":"Ana","since":"08:00","day":"2026-12-15"}}]}""")
        assertEquals(1, fleet.items[0].ncs.critical)
        assertEquals("Ana", fleet.items[0].inUseBy?.driver)
        val day = Api.parse(DayMovement.serializer(), """{"day":"2026-12-15","kmDriven":320,"trips":[{"id":"t1","driverId":"e1","driver":"Ana","vehicle":"ABC","text":"Para Usina","open":true,"startedAt":"07:10"}],"inspections":[]}""")
        assertTrue(day.trips[0].open)
        assertEquals(320, day.kmDriven)
    }

    @Test
    fun `dinheiro e litros no formato brasileiro`() {
        assertEquals("R$ 1.234,50", ManagerRules.money(1234.5))
        assertEquals("R$ 6,16", ManagerRules.money(6.16))
        assertEquals("—", ManagerRules.money(null))
        assertEquals("45,5 L", ManagerRules.liters(45.5))
    }

    @Test
    fun `inspeção e abastecimentos são lidos da API`() {
        val c = Api.parse(ManagerInspection.serializer(), """{"id":"c1","vehicle":{"id":"v1","label":"ABC"},"problems":1,"answers":[{"id":"a1","item":"Freio","status":"NAO_CONFORME","photoUrl":"https://x/f.jpg"}]}""")
        assertEquals("NAO_CONFORME", c.answers[0].status)
        val f = Api.parse(ManagerFuel.serializer(), """{"totals":{"count":1,"liters":45.5,"totalCost":280.4},"records":[{"id":"r1","day":"2026-12-04","vehicle":"ABC","driver":"Ana","liters":45.5,"pricePerLiter":62.0,"priceWarning":true}]}""")
        assertTrue(f.records[0].priceWarning)
    }

    @Test
    fun `estrelas, avaliações, desempenho e ficha do veículo`() {
        assertEquals("★★★☆☆", ManagerRules.stars(3))
        assertEquals("Em análise", ManagerRules.ratingStatusLabel("EM_ANALISE"))
        val r = Api.parse(PassengerRatings.serializer(), """{"average":4.5,"count":2,"alerts":1,"items":[{"id":"a1","day":"2026-12-10","rating":2,"alert":true,"status":"NOVA","vehicle":"ABC","tags":["Freadas bruscas"]}]}""")
        assertTrue(r.items[0].alert)
        val p = Api.parse(TeamPerformance.serializer(), """{"days":7,"totals":{"kmDriven":300},"drivers":[{"driver":{"id":"e1","name":"Ana"},"kmDriven":300,"ratingAverage":4.5}]}""")
        assertEquals(300, p.drivers[0].kmDriven) // média de estrelas fica só no portal (campo ignorado)
        val v = Api.parse(VehicleDetail.serializer(), """{"id":"v1","label":"ABC","status":"LIBERADO","ncs":[{"id":"n1","title":"Freio","severity":"CRITICAL","status":"OPEN"}]}""")
        assertEquals("CRITICAL", v.ncs[0].severity)
    }

    @Test
    fun `sugestões, manutenção e quem fecha rota`() {
        assertEquals(listOf("PRIORIZAR", "ARQUIVAR"), ManagerRules.suggestionActions("RECEBIDA").map { it.first })
        assertEquals(listOf("REABRIR"), ManagerRules.suggestionActions("RESOLVIDA").map { it.first })
        assertEquals("Vencida", ManagerRules.maintenanceLabel("VENCIDA"))
        assertTrue(ManagerRules.isPanelManager("GESTOR"))
        assertFalse(ManagerRules.isPanelManager("TST"))
        val s = Api.parse(SuggestionList.serializer(), """{"counts":{"RECEBIDA":1},"items":[{"id":"s1","protocol":"SG-1","category":"Conforto","text":"Mais bancos","status":"RECEBIDA"}]}""")
        assertEquals("SG-1", s.items[0].protocol)
    }

    @Test
    fun `colaboradores e km por veículo são lidos da API`() {
        val p = Api.parse(PeopleList.serializer(), """{"items":[{"id":"e1","name":"Ana","cnh":{"category":"D","expiresAt":"2026-12-01","state":"VENCIDA"},"access":{"role":"Motorista","active":true}}]}""")
        assertEquals("VENCIDA", p.items[0].cnh.state)
        val k = Api.parse(VehicleKmReport.serializer(), """{"days":30,"totalKm":615,"items":[{"id":"v1","label":"ABC","kmDriven":615,"trips":33,"drivers":["Ana"],"liters":45.5,"fuelCost":280.4}]}""")
        assertEquals(615, k.items[0].kmDriven)
    }
}
