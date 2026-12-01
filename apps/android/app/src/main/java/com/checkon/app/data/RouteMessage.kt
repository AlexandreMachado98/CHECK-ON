package com.checkon.app.data

import java.time.Instant
import java.time.ZoneId

/**
 * Texto para o motorista copiar e colar no grupo do WhatsApp a cada início ou fim de trecho:
 *
 *     Bom dia!
 *     Final turno: (garagem)
 *     Faz: Frente Norte - Tarumã
 *     Hr final 10:03
 *     Km final 164513
 *     Placa: SMF8E45
 *     Motorista: Sebastião
 *     Km percorrido: 24
 */
object RouteMessage {
    enum class Event { INICIO, FIM }

    /** Até 11h59 "Bom dia!", das 12h "Boa tarde!" e das 18h em diante "Boa noite!". */
    fun greeting(hour: Int): String = when {
        hour >= 18 -> "Boa noite!"
        hour >= 12 -> "Boa tarde!"
        else -> "Bom dia!"
    }

    /** O evento a contar do estado do trecho: com chegada informada é o fim; senão, o início. */
    fun eventOf(leg: RouteLeg): Event = if (leg.endedAt != null && leg.endKm != null) Event.FIM else Event.INICIO

    /**
     * Monta o texto do [event] do [leg]. [ida] é a ida da mesma viagem (a volta usa o destino dela no "Faz").
     * A hora é a do celular, no fuso [zone]; o nome é só o primeiro, como o pessoal escreve no grupo.
     */
    fun build(leg: RouteLeg, event: Event, driverName: String, ida: RouteLeg? = null, zone: ZoneId = ZoneId.systemDefault()): String {
        val moment = Instant.parse(if (event == Event.FIM) leg.endedAt ?: leg.startedAt else leg.startedAt).atZone(zone)
        val place = (if (event == Event.INICIO) leg.originName else leg.destinationName)
            ?.takeIf { it.isNotBlank() } ?: "não informado"
        val work = listOfNotNull(
            leg.workFrontName?.takeIf { it.isNotBlank() },
            (if (leg.kind == RouteRules.IDA) leg.destinationName else ida?.destinationName ?: leg.originName)?.takeIf { it.isNotBlank() },
        ).distinct().joinToString(" - ")
        val plate = leg.vehicleLabel.substringBefore(" · ").trim()
        val driver = driverName.trim().substringBefore(' ')
        val start = event == Event.INICIO

        return buildList {
            add(greeting(moment.hour))
            add("${if (start) "Início" else "Final"} turno: ($place)")
            if (work.isNotEmpty()) add("Faz: $work")
            add("Hr ${if (start) "inicial" else "final"} ${"%02d:%02d".format(moment.hour, moment.minute)}")
            add("Km ${if (start) "inicial" else "final"} ${if (start) leg.startKm else leg.endKm}")
            add("Placa: $plate")
            add("Motorista: $driver")
            if (!start) add("Km percorrido: ${(leg.endKm ?: leg.startKm) - leg.startKm}")
        }.joinToString("\n")
    }
}
