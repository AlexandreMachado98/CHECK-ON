package com.checkon.app.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.checkon.app.data.BreathRules
import com.checkon.app.data.DayRules
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Bafômetro na tela inicial (primeiro passo do dia) e o aviso na tela da rota. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class BreathStepTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun `primeiro passo abre o bafometro`() {
        var opened = 0
        rule.setContent {
            CheckOnTheme {
                DayCard(DayRules.day(false, false, false, breathOk = false), null, enabled = true, onChecklist = {}, onRoute = {}, onBreath = { opened++ })
            }
        }
        rule.onNodeWithText("1 · Bafômetro").assertIsDisplayed()
        rule.onNodeWithText("4 · Fim").assertIsDisplayed()
        rule.onNodeWithText("Fazer o bafômetro").performClick()
        assertEquals(1, opened)
    }

    @Test
    fun `aviso de bloqueio nao mostra o motivo`() {
        rule.setContent { CheckOnTheme { BreathNotice(BreathRules.Gate.BLOCK, pending = false, onOpen = {}) } }
        rule.onNodeWithText("Não inicie a rota agora").assertIsDisplayed()
        rule.onNodeWithText("Fale com o seu gestor. Os detalhes estão na tela Bafômetro.").assertIsDisplayed()
    }

    @Test
    fun `liberado nao mostra nada`() {
        rule.setContent { CheckOnTheme { BreathNotice(BreathRules.Gate.FREE, pending = false, onOpen = {}) } }
        rule.onNodeWithText("Abrir o bafômetro").assertDoesNotExist()
    }
}
