package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CardRulesTest {
    private val pf = TemplateItem(id = "a", text = "Pneus")
    private val critical = TemplateItem(id = "b", text = "Freio", isCritical = true)
    private val photo = TemplateItem(id = "c", text = "Painel", photoRequirement = "ALWAYS")
    private val text = TemplateItem(id = "d", text = "Obs", type = "TEXT")

    @Test
    fun `arrasto so vale depois do limite`() {
        assertEquals(CardRules.Swipe.CONFORME, CardRules.swipeOf(120f, 300f))
        assertEquals(CardRules.Swipe.PROBLEMA, CardRules.swipeOf(-120f, 300f))
        assertNull(CardRules.swipeOf(60f, 300f))
        assertNull(CardRules.swipeOf(100f, 0f))
    }

    @Test
    fun `so conforme e nao conforme podem ser arrastados`() {
        assertTrue(CardRules.canSwipe(pf))
        assertFalse(CardRules.canSwipe(text))
    }

    @Test
    fun `comeca no primeiro item sem resposta`() {
        val items = listOf(pf, critical, text)
        assertEquals(1, CardRules.firstIndex(items, mapOf("a" to Answer("a", isCompliant = true))))
        val all = mapOf("a" to Answer("a", isCompliant = true), "b" to Answer("b", isCompliant = false), "d" to Answer("d", textValue = "ok"))
        assertEquals(3, CardRules.firstIndex(items, all))
    }

    @Test
    fun `avanca sozinho so quando nao falta nada`() {
        assertTrue(CardRules.advancesAfter(pf, Answer("a", isCompliant = true)))
        assertFalse(CardRules.advancesAfter(pf, Answer("a", isCompliant = false)))
        assertTrue(CardRules.advancesAfter(pf, Answer("a", notApplicable = true)))
        assertFalse(CardRules.advancesAfter(critical, Answer("b", notApplicable = true)))
        assertFalse(CardRules.advancesAfter(photo, Answer("c", isCompliant = true)))
        assertTrue(CardRules.advancesAfter(photo, Answer("c", isCompliant = true, localPhoto = "/x.jpg")))
        assertFalse(CardRules.advancesAfter(text, Answer("d", textValue = "ok")))
    }
}
