package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class VehicleRulesTest {
    private val zone = ZoneId.of("America/Sao_Paulo")
    private val oilDue = MaintenanceItem("Troca de óleo", "VENCIDA", remainingKm = -400, dueKm = 50_000)
    private val tiresSoon = MaintenanceItem("Rodízio de pneus", "PROXIMA", remainingKm = 700, dueKm = 60_000)
    private fun vehicle(status: String = "LIBERADO", maintenance: VehicleMaintenance? = null) =
        Vehicle(id = "v1", plate = "ABC1D23", status = status, maintenance = maintenance)

    @Test fun `texto da manutencao vencida e proxima`() {
        assertEquals("Troca de óleo vencida há 400 km (era aos 50.000 km).", VehicleRules.maintenanceText(oilDue))
        assertEquals("Rodízio de pneus em 700 km (aos 60.000 km).", VehicleRules.maintenanceText(tiresSoon))
        assertEquals(
            "Rodízio de pneus em 700 km (aos 60.000 km) ou em 5 dias.",
            VehicleRules.maintenanceText(tiresSoon.copy(remainingDays = 5)),
        )
        assertEquals("Troca de óleo vencida pelo prazo há 3 dias.", VehicleRules.maintenanceText(oilDue.copy(remainingKm = 200, remainingDays = -3)))
    }

    @Test fun `situacao junta bloqueio, NCs e manutencao e liberado sem pendencia fica vazio`() {
        assertTrue(VehicleRules.situation(vehicle(), emptyList()).isEmpty())
        val nc = OpenNc(id = "n1", vehicleId = "v1", itemId = "i1", status = "OPEN", severity = "CRITICAL", item = NcItem("Freio"))
        val lines = VehicleRules.situation(vehicle("BLOQUEADO", VehicleMaintenance("VENCIDA", listOf(oilDue))), listOf(nc, nc.copy(id = "n2", vehicleId = "outro")))
        assertEquals(listOf("Veículo bloqueado", "1 NC aberta", "Manutenção vencida"), lines.map { it.title })
        assertTrue(lines[0].text.startsWith("Tem 1 problema crítico em aberto."))
        assertEquals("Freio.", lines[1].text)
        assertEquals(VehicleRules.Level.Danger, lines[2].level)
    }

    @Test fun `aviso de manutencao so para veiculo em uso hoje ou com rota aberta`() {
        val v = vehicle(maintenance = VehicleMaintenance("VENCIDA", listOf(oilDue)))
        val other = v.copy(id = "v2", plate = "XYZ9Z99")
        val now = Instant.parse("2026-12-05T15:00:00Z")
        val leg = RouteRules.startIda(v, "Pátio", 1000, Instant.parse("2026-12-05T11:00:00Z"), clientId = "a", tripId = "t")
        val alerts = VehicleRules.maintenanceAlerts(listOf(v, other), listOf(leg), now, zone)
        assertEquals(listOf("manut:v1:Troca de óleo:50000:VENCIDA"), alerts.map { it.key })
        assertEquals("Manutenção vencida no ABC1D23", alerts[0].title)
        // Rota de ontem já encerrada: veículo não está em uso.
        val old = RouteRules.finish(RouteRules.startIda(v, "Pátio", 1000, Instant.parse("2026-12-04T11:00:00Z"), clientId = "b", tripId = "t2"), 1010, Instant.parse("2026-12-04T12:00:00Z"))
        assertTrue(VehicleRules.maintenanceAlerts(listOf(v), listOf(old), now, zone).isEmpty())
    }
}
