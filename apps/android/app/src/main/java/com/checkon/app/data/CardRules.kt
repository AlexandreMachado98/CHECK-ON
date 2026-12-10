package com.checkon.app.data

/**
 * Checklist em cartões (um item por vez): arrastar para a direita = conforme, para a esquerda = problema. Os botões
 * grandes continuam valendo (luva, acessibilidade). Aqui ficam as regras, sem tela, para os testes.
 */
object CardRules {
    /** Quanto do cartão precisa ser arrastado (fração da largura) para valer como resposta. */
    const val SWIPE_THRESHOLD = 0.3f

    enum class Swipe { CONFORME, PROBLEMA }

    /** Resposta de um arrasto de [offset] px num cartão de [width] px; nulo se não passou do limite. */
    fun swipeOf(offset: Float, width: Float): Swipe? = when {
        width <= 0f -> null
        offset >= width * SWIPE_THRESHOLD -> Swipe.CONFORME
        offset <= -width * SWIPE_THRESHOLD -> Swipe.PROBLEMA
        else -> null
    }

    /** Só itens conforme/não conforme podem ser arrastados; texto, número e foto pedem para preencher. */
    fun canSwipe(item: TemplateItem): Boolean = item.type == "PASS_FAIL"

    /** Primeiro cartão a mostrar: o primeiro item ainda sem resposta (ou o fim, se todos respondidos). */
    fun firstIndex(items: List<TemplateItem>, answers: Map<String, Answer>): Int =
        items.indexOfFirst { !Rules.isAnswered(it, answers[it.id]) }.let { if (it < 0) items.size else it }

    /**
     * Depois de responder, passa sozinho para o próximo cartão? Sim quando não falta nada no item: conforme (sem foto
     * obrigatória pendente) ou N/A em item não crítico. Problema fica no cartão para a foto e a descrição.
     */
    fun advancesAfter(item: TemplateItem, answer: Answer?): Boolean {
        if (answer == null) return false
        if (Rules.isNotApplicable(answer)) return !item.isCritical
        if (item.type != "PASS_FAIL" || answer.isCompliant != true) return false
        return item.photoRequirement != "ALWAYS" || Rules.hasPhoto(answer)
    }

    /** Seção de cada item (para mostrar no topo do cartão). */
    fun sectionOf(template: Template): Map<String, String> =
        template.categories.flatMap { c -> c.items.map { it.id to c.name } }.toMap()
}
