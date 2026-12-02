package com.checkon.app.data

import java.time.Instant

/**
 * Rota: trechos de ida e volta com o km de saída e de chegada. Regras puras (sem Android), no mesmo
 * espírito das da API (apps/api/src/route/route-rules.ts). Quem decide é a API; aqui o app avisa o
 * motorista antes de gravar, mesmo sem internet.
 */
object RouteRules {
    const val IDA = "IDA"
    const val VOLTA = "VOLTA"
    const val MAX_PLACE = 120

    /** Trechos já enviados que ficam no celular, além dos que ainda não foram. */
    const val KEEP_SYNCED = 20

    /** Em que ponto da rota o motorista está. */
    sealed interface State {
        /** Nenhum trecho em andamento (ou a rota anterior terminou com a volta). */
        data object Idle : State

        /** Trecho aberto: a ida ou a volta em andamento. */
        data class InProgress(val leg: RouteLeg) : State

        /** A ida terminou e a volta ainda não começou. */
        data class AwaitingReturn(val ida: RouteLeg) : State
    }

    /** O trecho mais recente decide o estado ([legs] em ordem cronológica). */
    fun state(legs: List<RouteLeg>): State {
        val last = legs.lastOrNull() ?: return State.Idle
        return when {
            last.endKm == null -> State.InProgress(last)
            last.kind == IDA -> State.AwaitingReturn(last)
            else -> State.Idle
        }
    }

    /** Nome do destino ou do ponto de partida: sem espaços sobrando; vazio vira null. */
    fun cleanPlace(text: String): String? = text.replace(Regex("\\s+"), " ").trim().take(MAX_PLACE).ifEmpty { null }

    /** Mensagem se o nome do lugar não pode ser vazio. [what]: "o nome do destino" ou "o ponto de partida". */
    fun placeProblem(text: String, what: String): String? = if (cleanPlace(text) == null) "Informe $what." else null

    /** Mensagem se o km de chegada não serve; null se está certo. */
    fun endKmProblem(startKm: Int, endKm: Int?): String? = when {
        endKm == null -> "Informe o km de chegada."
        endKm < startKm -> "O km de chegada não pode ser menor que o km inicial (${Rules.formatKm(startKm)})."
        else -> null
    }

    /** Frentes de trabalho que o motorista pode escolher para este veículo: as do contrato dele, em ordem de nome. */
    fun frontsFor(vehicle: Vehicle, fronts: List<WorkFront>): List<WorkFront> =
        fronts.filter { it.unitId == vehicle.fleet?.unitId }.sortedBy { it.name.lowercase() }

    /** Mensagem se a frente é obrigatória (o contrato do veículo tem frentes) e não foi escolhida. */
    fun frontProblem(available: List<WorkFront>, chosen: WorkFront?): String? =
        if (available.isNotEmpty() && chosen == null) "Escolha a frente de trabalho." else null

    fun startIda(vehicle: Vehicle, destination: String, startKm: Int, now: Instant, workFront: WorkFront? = null, origin: String = "", clientId: String = newId(), tripId: String = newId()) = RouteLeg(
        clientId = clientId,
        tripId = tripId,
        vehicleId = vehicle.id,
        vehicleLabel = vehicle.label,
        workFrontId = workFront?.id,
        workFrontName = workFront?.name,
        kind = IDA,
        originName = cleanPlace(origin),
        destinationName = cleanPlace(destination),
        startKm = startKm,
        startedAt = now.toString(),
    )

    /** A volta é da mesma viagem e do mesmo veículo da ida. */
    fun startVolta(ida: RouteLeg, origin: String, startKm: Int, now: Instant, clientId: String = newId()) = RouteLeg(
        clientId = clientId,
        tripId = ida.tripId,
        vehicleId = ida.vehicleId,
        vehicleLabel = ida.vehicleLabel,
        workFrontId = ida.workFrontId,
        workFrontName = ida.workFrontName,
        kind = VOLTA,
        originName = cleanPlace(origin),
        startKm = startKm,
        startedAt = now.toString(),
    )

    /** Fecha o trecho. Na volta, [arrival] é o local de chegada (ex.: garagem), que vai no texto do WhatsApp. */
    fun finish(leg: RouteLeg, endKm: Int, now: Instant, arrival: String = "") =
        leg.copy(
            endKm = endKm,
            endedAt = now.toString(),
            destinationName = if (leg.kind == VOLTA) cleanPlace(arrival) ?: leg.destinationName else leg.destinationName,
            synced = false,
            error = null,
        )

    private fun newId() = java.util.UUID.randomUUID().toString()

    /** Km rodados no trecho; null enquanto ele está em andamento. */
    fun km(leg: RouteLeg): Int? = leg.endKm?.let { it - leg.startKm }

    /** "Para Pátio Sul" (ida) ou "De Pátio Sul" (volta). */
    fun label(leg: RouteLeg): String = if (leg.kind == IDA) "Para ${leg.destinationName ?: "—"}" else "De ${leg.originName ?: "—"}"

    /** Grava o trecho no lugar dele (mesmo clientId) ou no fim da lista. */
    fun upsert(legs: List<RouteLeg>, leg: RouteLeg): List<RouteLeg> =
        if (legs.any { it.clientId == leg.clientId }) legs.map { if (it.clientId == leg.clientId) leg else it } else legs + leg

    /** Trechos para enviar: os que o servidor ainda não tem neste estado e que ele não recusou. */
    fun pending(legs: List<RouteLeg>): List<RouteLeg> = legs.filter { !it.synced && it.error == null }

    fun payload(leg: RouteLeg) = RouteLegPayload(
        clientId = leg.clientId,
        tripId = leg.tripId,
        vehicleId = leg.vehicleId,
        workFrontId = leg.workFrontId,
        kind = leg.kind,
        originName = leg.originName,
        destinationName = leg.destinationName,
        startKm = leg.startKm,
        endKm = leg.endKm,
        startedAt = leg.startedAt,
        endedAt = leg.endedAt,
    )

    /**
     * Grava no celular o resultado do envio. [sent] é o que foi enviado: um trecho que mudou enquanto
     * o envio rodava (a chegada foi informada) continua pendente e vai de novo.
     */
    fun applyResults(legs: List<RouteLeg>, sent: List<RouteLegPayload>, results: List<RouteSyncResult>): List<RouteLeg> {
        val byId = results.associateBy { it.clientId }
        val sentById = sent.associateBy { it.clientId }
        return legs.map { leg ->
            val result = byId[leg.clientId] ?: return@map leg
            when (result.status) {
                "CREATED", "UPDATED", "DUPLICATE" -> {
                    val snapshot = sentById[leg.clientId]
                    if (snapshot != null && snapshot.endKm == leg.endKm && snapshot.endedAt == leg.endedAt) leg.copy(synced = true, error = null) else leg
                }
                // Erro de dado: reenviar não adianta. A pessoa lê o motivo e descarta o trecho.
                "REJECTED" -> leg.copy(error = result.message ?: "O servidor recusou este destino.")
                else -> leg // RETRY ou desconhecido: tenta de novo mais tarde
            }
        }
    }

    /** Marca como recusado um trecho (a API recusou a requisição por dado inválido). */
    fun reject(legs: List<RouteLeg>, clientId: String, message: String): List<RouteLeg> =
        legs.map { if (it.clientId == clientId) it.copy(error = message) else it }

    /** Mantém os não enviados, os recusados e só os últimos [KEEP_SYNCED] já enviados. */
    /**
     * Junta os destinos do servidor ("meu dia") com os do celular. O servidor vale para o que já foi enviado (ex.: a
     * chegada registrada em outro celular); o que este celular ainda não enviou (ou o servidor recusou) fica como
     * está. Mesmo clientId nunca duplica. Fica em ordem de saída.
     */
    fun mergeFromServer(local: List<RouteLeg>, server: List<RouteLeg>): List<RouteLeg> {
        val localById = local.associateBy { it.clientId }
        val fromServer = server.map { remote ->
            val mine = localById[remote.clientId]
            if (mine != null && (!mine.synced || mine.error != null)) mine else remote.copy(synced = true, error = null)
        }
        val serverIds = server.map { it.clientId }.toSet()
        return (fromServer + local.filter { it.clientId !in serverIds })
            .sortedBy { runCatching { Instant.parse(it.startedAt) }.getOrDefault(Instant.EPOCH) }
    }

    fun prune(legs: List<RouteLeg>): List<RouteLeg> {
        val keep = legs.filter { it.synced && it.error == null }.takeLast(KEEP_SYNCED).map { it.clientId }.toSet()
        return legs.filter { !it.synced || it.error != null || it.clientId in keep }
    }

    /** "Ida 42 km + volta 48 km = 90 km" da última viagem concluída; null se a última não terminou com a volta. */
    fun lastTripSummary(legs: List<RouteLeg>): String? {
        val volta = legs.lastOrNull()?.takeIf { it.kind == VOLTA && it.endKm != null } ?: return null
        val ida = legs.lastOrNull { it.tripId == volta.tripId && it.kind == IDA && it.endKm != null } ?: return null
        val idaKm = km(ida) ?: return null
        val voltaKm = km(volta) ?: return null
        return "Ida ${Rules.formatKm(idaKm)} + volta ${Rules.formatKm(voltaKm)} = ${Rules.formatKm(idaKm + voltaKm)}"
    }
}
