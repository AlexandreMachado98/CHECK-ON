package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Test

class CoverRulesTest {
    private fun c(scheduled: Boolean = false, errors: List<String> = emptyList(), alerts: List<String> = emptyList()) =
        CoverCandidate(id = "1", name = "Ana", scheduled = if (scheduled) CoverScheduled(start = "07:00", end = "16:00") else null, legal = CoverLegal(errors, alerts))

    @Test
    fun `classifica quem pode cobrir`() {
        assertEquals(CoverRules.Kind.FREE, CoverRules.kind(c()))
        assertEquals(CoverRules.Kind.ALERT, CoverRules.kind(c(alerts = listOf("x"))))
        assertEquals(CoverRules.Kind.ILLEGAL, CoverRules.kind(c(errors = listOf("x"), alerts = listOf("y"))))
        assertEquals(CoverRules.Kind.SCHEDULED, CoverRules.kind(c(scheduled = true)))
    }

    @Test
    fun `mes do dia`() {
        assertEquals("2026-12", CoverRules.monthOf("2026-12-16"))
    }
}
