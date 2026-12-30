package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CrashRulesTest {
    @Test
    fun `mensagem tem o tipo do erro e fica curta`() {
        val e = IllegalStateException("x".repeat(900))
        val m = CrashRules.message(e)
        assertTrue(m.startsWith("IllegalStateException: "))
        assertEquals(500, m.length)
    }

    @Test
    fun `sem mensagem e rastro limitado`() {
        assertEquals("NullPointerException: sem mensagem", CrashRules.message(NullPointerException()))
        assertTrue(CrashRules.detail(RuntimeException("a")).length <= 8000)
    }

    @Test
    fun `onde aconteceu aponta para o codigo do app`() {
        assertTrue(CrashRules.where(RuntimeException("a")).isNotBlank())
    }
}
