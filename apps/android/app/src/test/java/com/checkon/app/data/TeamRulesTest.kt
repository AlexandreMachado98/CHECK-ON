package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.ZoneId

class TeamRulesTest {
    @Test fun `situacoes viram etiqueta e cor`() {
        assertEquals("Em rota" to TeamRules.Tone.Info, TeamRules.stateLabelOf("EM_ROTA"))
        assertEquals("Não começou" to TeamRules.Tone.Danger, TeamRules.stateLabelOf("NAO_INICIOU"))
        assertEquals("Folga" to TeamRules.Tone.Muted, TeamRules.stateLabelOf("FOLGA"))
    }

    @Test fun `linhas do motorista com escala, checklist, rota e aviso de outro veiculo`() {
        val row = TeamDriver(
            driver = TeamPerson("d1", "Ana"),
            state = "EM_ROTA",
            assignment = TeamAssignment(vehicle = "AAA1A11", shift = "07:00–16:00", destination = "Obra"),
            checklist = TeamChecklist("07:05", "BBB2B22"),
            route = TeamRoute(open = true, text = "Para Obra", vehicle = "BBB2B22", startedAt = "07:30"),
        )
        assertEquals(
            listOf(
                "Escala: 07:00–16:00 · AAA1A11 · para Obra",
                "Checklist às 07:05 · BBB2B22",
                "Para Obra · BBB2B22 · saiu às 07:30",
                "Atenção: saiu com BBB2B22 (escalado AAA1A11)",
            ),
            TeamRules.lines(row),
        )
        assertEquals(listOf("Sem checklist hoje"), TeamRules.lines(TeamDriver(TeamPerson("d2", "Bruno"), "NAO_INICIOU")))
        assertEquals(emptyList<String>(), TeamRules.lines(TeamDriver(TeamPerson("d3", "Carla"), "FOLGA")))
    }

    @Test fun `textos auxiliares`() {
        assertEquals("1 avaria relatada", TeamRules.plural(1, "avaria relatada", "avarias relatadas"))
        assertEquals("07/12", TeamRules.dayBr("2026-12-07"))
        assertEquals("—", TeamRules.clock(0))
        assertEquals("10:05", TeamRules.clock(java.time.Instant.parse("2026-12-07T13:05:00Z").toEpochMilli(), ZoneId.of("America/Sao_Paulo")))
    }
}
