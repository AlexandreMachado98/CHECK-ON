package com.checkon.app.data

/** O que a tela inicial mostra sobre a escala de hoje. */
object WorkStatusRules {
    val REASONS = listOf("COBRIR_FALTA" to "Cobrir falta (desfalque)", "TROCA_FOLGA" to "Troca de folga", "HORA_EXTRA" to "Hora extra")

    sealed interface Card {
        /** De folga hoje: pode avisar que foi chamado para trabalhar. */
        data object DayOff : Card
        /** Ausência marcada hoje (férias, atestado...): mostra a sigla e o nome no lugar da folga. */
        data class Absence(val code: String, val label: String?, val until: String? = null) : Card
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
            status.status == "FOLGA" && status.absence != null -> Card.Absence(status.absence.code, status.absence.label, status.absence.until)
            status.status == "FOLGA" -> Card.DayOff
            else -> null
        }
    }

    /** Até quando vai a ausência: "Só hoje. Volta amanhã na escala." ou "Até sáb, 03/01." (nulo sem a data). */
    fun absenceUntilText(until: String?, today: String): String? {
        val end = until?.let { runCatching { java.time.LocalDate.parse(it) }.getOrNull() } ?: return null
        val now = runCatching { java.time.LocalDate.parse(today) }.getOrNull() ?: return null
        if (!end.isAfter(now)) return "Só hoje."
        val weekday = end.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.forLanguageTag("pt-BR")).trimEnd('.')
        return "Até $weekday, %02d/%02d.".format(end.dayOfMonth, end.monthValue)
    }

    fun roleLabel(role: String): String = when (role) {
        "GESTOR" -> "Gestor"
        "SUPERVISOR" -> "Supervisor"
        "TST" -> "Técnico de segurança"
        "ADMIN_EMPRESA" -> "Administrador"
        else -> role
    }

    /**
     * A linha "Amanhã" da tela inicial ("M · 07:00–15:00 · ABC1D23 · Norte", "FO · Folga semanal"). Nula sem escala
     * lançada para amanhã ou quando a situação guardada no celular é de outro dia (aberto sem internet no dia seguinte).
     */
    fun tomorrowText(status: WorkStatus?, today: String): String? {
        val t = status?.tomorrow ?: return null
        val expected = runCatching { java.time.LocalDate.parse(today).plusDays(1).toString() }.getOrNull()
        if (t.day != expected) return null
        val front = (t.workFrontName ?: t.destinationName)?.takeIf { t.working && it.isNotBlank() }
        return listOfNotNull(WeekChangeRules.describe(t), front).joinToString(" · ")
    }
}
