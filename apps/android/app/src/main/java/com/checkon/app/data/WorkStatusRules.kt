package com.checkon.app.data

/** O que a tela inicial mostra sobre a escala de hoje. */
object WorkStatusRules {
    val REASONS = listOf("COBRIR_FALTA" to "Cobrir falta (desfalque)", "TROCA_FOLGA" to "Troca de folga", "HORA_EXTRA" to "Hora extra")

    sealed interface Card {
        /** De folga hoje: pode avisar que foi chamado para trabalhar. */
        data object DayOff : Card
        /** Ausência marcada hoje (férias, atestado...): mostra a sigla e o nome no lugar da folga. */
        data class Absence(val code: String, val label: String?) : Card
        data class Pending(val info: ExtraShiftInfo) : Card
        data class Confirmed(val info: ExtraShiftInfo) : Card
        data class Rejected(val info: ExtraShiftInfo) : Card
    }

    /**
     * Cartão da escala de hoje. Nada quando está escalado (o cartão da escala já aparece), quando a empresa não usa
     * escala para ele ou quando os dados são de outro dia (celular sem internet desde ontem).
     */
    fun cardFor(status: WorkStatus?, today: String): Card? {
        if (status == null || status.day != today) return null
        val extra = status.extraShift
        return when {
            extra?.status == "PENDENTE" -> Card.Pending(extra)
            extra?.status == "CONFIRMADO" -> Card.Confirmed(extra)
            extra?.status == "RECUSADO" -> Card.Rejected(extra)
            status.status == "FOLGA" && status.absence != null -> Card.Absence(status.absence.code, status.absence.label)
            status.status == "FOLGA" -> Card.DayOff
            else -> null
        }
    }

    fun roleLabel(role: String): String = when (role) {
        "GESTOR" -> "Gestor"
        "SUPERVISOR" -> "Supervisor"
        "TST" -> "Técnico de segurança"
        "ADMIN_EMPRESA" -> "Administrador"
        else -> role
    }
}
