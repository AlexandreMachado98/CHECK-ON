package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class KmFixRulesTest {
    @Test
    fun `trecho - chegada menor que a saida e motivo curto sao recusados`() {
        assertEquals("O km de chegada não pode ser menor que o de saída.", KmFixRules.legProblem(200, 100, "motivo ok"))
        assertEquals("Escreva o motivo (pelo menos 5 letras).", KmFixRules.legProblem(100, 200, "abc"))
        assertEquals("Informe o km de chegada.", KmFixRules.legProblem(100, null, "motivo ok"))
        assertNull(KmFixRules.legProblem(100, 100, "sem rodar"))
    }

    @Test
    fun `veiculo - km e motivo obrigatorios`() {
        assertEquals("Informe o km do painel.", KmFixRules.mileageProblem(null, "motivo ok"))
        assertNull(KmFixRules.mileageProblem(12000, "zero a mais"))
    }

    @Test
    fun `hora invalida vira vazio`() {
        assertEquals("", KmFixRules.clock("nada"))
        assertEquals("", KmFixRules.clock(null))
    }
}
