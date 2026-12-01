package com.checkon.app.data

import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * Texto para o motorista copiar e colar no grupo do WhatsApp a cada início ou fim de trecho:
 *
 *     Boa tarde!
 *     Final de turno: Garagem
 *     Frente de trabalho: Preparo de Solo (Três Lagoas)
 *     Destino: Fazenda Canoas
 *     Hora final: 10:03
 *     Km final: 164.513
 *     Km percorrido: 24 km
 *     Placa: SMF8E45
 *     Motorista: Sebastião
 */
object RouteMessage {
    enum class Event { INICIO, FIM }

    private val ptBr: Locale = Locale.forLanguageTag("pt-BR")
    private val CONNECTIVES = setOf("de", "da", "do", "das", "dos", "e")

    /** Até 11h59 "Bom dia!", das 12h "Boa tarde!" e das 18h em diante "Boa noite!". */
    fun greeting(hour: Int): String = when {
        hour >= 18 -> "Boa noite!"
        hour >= 12 -> "Boa tarde!"
        else -> "Bom dia!"
    }

    /** O evento a contar do estado do trecho: com chegada informada é o fim; senão, o início. */
    fun eventOf(leg: RouteLeg): Event = if (leg.endedAt != null && leg.endKm != null) Event.FIM else Event.INICIO

    /**
     * Nome próprio com iniciais maiúsculas, para o texto não sair "garagem" ou "SEBASTIÃO SILVA".
     * Conectivos (de, da, do...) ficam em minúsculas; siglas curtas (BR, SP) e códigos com número (SM45) não mudam.
     */
    fun properName(text: String): String =
        text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.mapIndexed { index, word ->
            val lower = word.lowercase(ptBr)
            when {
                index > 0 && lower in CONNECTIVES -> lower
                word.any { it.isDigit() } -> word.uppercase(ptBr)
                word.length <= 3 && word == word.uppercase(ptBr) && word.any { it.isLetter() } && word.length > 1 -> word
                else -> lower.replaceFirstChar { it.titlecase(ptBr) }
            }
        }.joinToString(" ")

    /** 164513 vira "164.513". */
    fun kmText(km: Int): String = "%,d".format(ptBr, km)

    /**
     * Monta o texto do [event] do [leg]. [ida] é a ida da mesma viagem (a volta usa o destino dela).
     * A hora é a do celular, no fuso [zone]. Linhas sem informação ficam de fora.
     */
    fun build(leg: RouteLeg, event: Event, driverName: String, ida: RouteLeg? = null, zone: ZoneId = ZoneId.systemDefault()): String {
        val start = event == Event.INICIO
        val moment = Instant.parse(if (event == Event.FIM) leg.endedAt ?: leg.startedAt else leg.startedAt).atZone(zone)
        val place = (if (start) leg.originName else leg.destinationName)?.takeIf { it.isNotBlank() }?.let { properName(it) } ?: "Não informado"
        val front = leg.workFrontName?.takeIf { it.isNotBlank() }
        val destination = (if (leg.kind == RouteRules.IDA) leg.destinationName else ida?.destinationName ?: leg.originName)
            ?.takeIf { it.isNotBlank() }?.let { properName(it) }
        val plate = leg.vehicleLabel.substringBefore(" · ").trim().uppercase(ptBr)
        // Só o primeiro nome, como o pessoal assina no grupo.
        val driver = properName(driverName).substringBefore(' ')
        val km = if (start) leg.startKm else leg.endKm ?: leg.startKm

        return buildList {
            add(greeting(moment.hour))
            add("${if (start) "Início" else "Final"} de turno: $place")
            if (front != null) add("Frente de trabalho: $front")
            if (destination != null) add(if (leg.kind == RouteRules.IDA) "Destino: $destination" else "Retorno de: $destination")
            add("${if (start) "Hora inicial" else "Hora final"}: ${"%02d:%02d".format(moment.hour, moment.minute)}")
            add("${if (start) "Km inicial" else "Km final"}: ${kmText(km)}")
            if (!start) add("Km percorrido: ${kmText(km - leg.startKm)} km")
            add("Placa: $plate")
            if (driver.isNotEmpty()) add("Motorista: $driver")
        }.joinToString("\n")
    }
}
