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

    /** Janela do "meu dia" da API (horas): o que começou nela e não veio do servidor foi apagado no portal. Um pouco menor que a da API. */
    const val MY_DAY_HOURS = 35L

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

    /**
     * Depois de quantas horas uma rota é "esquecida": o trecho aberto pede para ser encerrado ou descartado, e a ida
     * que chegou e nunca teve volta deixa de esperar a volta (o motorista já pode começar outra rota).
     */
    const val STALE_HOURS = 16L

    /** O trecho mais recente decide o estado ([legs] em ordem cronológica). */
    fun state(legs: List<RouteLeg>, now: Instant = Instant.now()): State {
        val last = legs.lastOrNull() ?: return State.Idle
        // Trecho aberto em qualquer posição (ex.: rota esquecida que veio do servidor, de outro celular, mais antiga
        // que a última viagem): ele manda, senão o motorista não teria como encerrar e a API recusaria a rota nova.
        legs.lastOrNull { it.endKm == null }?.let { return State.InProgress(it) }
        return when {
            // Ida de outro dia que nunca teve volta: não prende o motorista esperando uma volta que não vai existir.
            last.kind == IDA && !isOld(last.endedAt ?: last.startedAt, now) -> State.AwaitingReturn(last)
            else -> State.Idle
        }
    }

    /** O trecho está aberto há mais de [STALE_HOURS] horas (rota esquecida de outro dia)? */
    fun isStale(leg: RouteLeg, now: Instant = Instant.now()): Boolean = leg.endKm == null && isOld(leg.startedAt, now)

    private fun isOld(iso: String, now: Instant): Boolean =
        runCatching { Instant.parse(iso).plusSeconds(STALE_HOURS * 3600).isBefore(now) }.getOrDefault(false)

    /** Ida esperando a volta para o mesmo destino que o motorista digitou (evita duas rotas para o mesmo lugar). */
    fun sameDestination(ida: RouteLeg, destination: String): Boolean =
        cleanPlace(destination)?.lowercase() == ida.destinationName?.let { cleanPlace(it) }?.lowercase()

    /** A escala só vale no dia dela (os dados no celular podem ser de ontem, sem internet). */
    fun assignmentFor(assignment: TodayAssignment?, today: java.time.LocalDate): TodayAssignment? =
        assignment?.takeIf { it.day == today.toString() }

    /** "ABC1D23 · P-1 · Frente Norte · para Obra Sul": a linha da escala na tela inicial. */
    fun assignmentText(a: TodayAssignment): String =
        listOfNotNull(
            if (a.shiftStart != null && a.shiftEnd != null) "${a.shiftStart}–${a.shiftEnd}" else null,
            a.vehicleLabel,
            a.workFrontName,
            a.destinationName?.let { "para $it" },
        ).joinToString(" · ").ifEmpty { "Sem veículo definido" }

    /** Nome do destino ou do ponto de partida: sem espaços sobrando; vazio vira null. */
    fun cleanPlace(text: String): String? = text.replace(Regex("\\s+"), " ").trim().take(MAX_PLACE).ifEmpty { null }

    /** Mensagem se o nome do lugar não pode ser vazio. [what]: "o nome do destino" ou "o ponto de partida". */
    fun placeProblem(text: String, what: String): String? = if (cleanPlace(text) == null) "Informe $what." else null

    /** Mensagem se o km de chegada não serve; null se está certo. */
    fun endKmProblem(startKm: Int, endKm: Int?): String? = when {
        endKm == null -> "Informe o km de chegada."
        endKm < startKm -> "O km de chegada não pode ser menor que o km inicial (${Rules.formatKm(startKm)})."
        // Igual à API: trecho com mais que isso é número digitado errado (o servidor recusaria).
        endKm - startKm > Rules.MAX_KM_JUMP -> "Mais de ${Rules.formatKm(Rules.MAX_KM_JUMP)} num trecho: confira o km de chegada."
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

    /**
     * Troca de veículo no meio do destino: encerra o destino atual no veículo anterior (km de chegada no local da troca)
     * e abre outro, na mesma viagem, frente e sentido (ida ou volta), no veículo novo. A ida segue para o mesmo destino;
     * a volta continua no veículo novo.
     */
    fun swapVehicle(
        leg: RouteLeg,
        endKm: Int,
        place: String,
        vehicle: Vehicle,
        startKm: Int,
        now: Instant,
        clientId: String = newId(),
    ): Pair<RouteLeg, RouteLeg> {
        val closed = finish(leg, endKm, now, arrival = if (leg.kind == VOLTA) place else "")
        val opened = RouteLeg(
            clientId = clientId,
            tripId = leg.tripId,
            vehicleId = vehicle.id,
            vehicleLabel = vehicle.label,
            workFrontId = leg.workFrontId,
            workFrontName = leg.workFrontName,
            kind = leg.kind,
            originName = cleanPlace(place),
            destinationName = if (leg.kind == IDA) leg.destinationName else null,
            startKm = startKm,
            startedAt = now.toString(),
        )
        return closed to opened
    }

    /** O que impede a troca: veículo não escolhido (ou o mesmo), local em branco, km de chegada menor que o de saída. */
    fun swapProblem(leg: RouteLeg, vehicle: Vehicle?, place: String, endKm: Int?, startKm: Int?): String? = when {
        vehicle == null -> "Escolha o veículo novo."
        vehicle.id == leg.vehicleId -> "Escolha um veículo diferente do atual."
        cleanPlace(place) == null -> "Informe o local da troca."
        endKm == null -> "Informe o km de chegada do ${leg.vehicleLabel}."
        endKmProblem(leg.startKm, endKm) != null -> endKmProblem(leg.startKm, endKm)
        startKm == null -> "Informe o km inicial do ${vehicle.label}."
        else -> null
    }

    /** O destino começou numa troca de veículo? (o anterior da mesma viagem e sentido foi em outro veículo e já terminou) */
    fun swappedFrom(leg: RouteLeg, legs: List<RouteLeg>): RouteLeg? {
        val at = { value: String -> runCatching { Instant.parse(value) }.getOrDefault(Instant.EPOCH) }
        val start = at(leg.startedAt)
        val previous = legs
            .filter { it.tripId == leg.tripId && it.clientId != leg.clientId && !at(it.startedAt).isAfter(start) }
            .maxByOrNull { at(it.startedAt) } ?: return null
        return previous.takeIf { it.kind == leg.kind && it.vehicleId != leg.vehicleId && it.endKm != null }
    }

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
        edited = leg.edited.takeIf { it },
        discarded = leg.discarded.takeIf { it },
    )

    /** Até quantas horas depois da saída o motorista ainda pode corrigir ou descartar (igual à API; depois, só o gestor). */
    const val EDIT_HOURS = 48L

    /** O que aparece na tela: tudo menos as viagens descartadas (que só esperam o envio para sumir do servidor). */
    fun visible(legs: List<RouteLeg>): List<RouteLeg> = legs.filter { !it.discarded }

    /** A viagem atual (em andamento ou esperando a volta) ainda pode ser corrigida ou descartada pelo motorista? */
    fun canChange(leg: RouteLeg, now: Instant): Boolean {
        val started = runCatching { Instant.parse(leg.startedAt) }.getOrNull() ?: return false
        return !started.plusSeconds(EDIT_HOURS * 3600).isBefore(now)
    }

    /**
     * Descarta a viagem inteira (ida, volta e as trocas de veículo): os destinos somem da tela e ficam esperando o envio,
     * que apaga no servidor. Erro de envio anterior é limpo para o descarte poder subir.
     */
    fun discardTrip(legs: List<RouteLeg>, tripId: String): List<RouteLeg> =
        legs.map { if (it.tripId == tripId) it.copy(discarded = true, synced = false, error = null) else it }

    /**
     * Rota esquecida aberta há mais de [EDIT_HOURS] h: o motorista descarta só o trecho em aberto (o servidor aceita
     * a qualquer momento); os trechos já concluídos ficam, porque passaram do prazo de correção.
     */
    fun discardOpenLeg(legs: List<RouteLeg>, clientId: String): List<RouteLeg> =
        legs.map { if (it.clientId == clientId && it.endKm == null) it.copy(discarded = true, synced = false, error = null) else it }

    /** O que impede a correção: lugar em branco, km faltando ou km de chegada menor que o de saída. */
    fun editProblem(leg: RouteLeg, place: String, startKm: Int?, endKm: Int?): String? = when {
        cleanPlace(place) == null -> if (leg.kind == IDA) "Informe o nome do destino." else "Informe o ponto de partida."
        startKm == null -> "Informe o km de saída."
        leg.endKm != null && endKm == null -> "Informe o km de chegada."
        endKm != null && endKm < startKm -> "O km de chegada não pode ser menor que o km de saída (${Rules.formatKm(startKm)})."
        endKm != null && endKm - startKm > Rules.MAX_KM_JUMP -> "Mais de ${Rules.formatKm(Rules.MAX_KM_JUMP)} num trecho: confira o km de chegada."
        else -> null
    }

    /**
     * Corrige o destino [clientId]: o lugar (destino na ida, ponto de partida na volta), os km e, se a placa estava
     * errada, o veículo. A frente vale para a viagem inteira. O sentido e os horários não mudam (trocar de veículo no
     * meio do caminho tem botão próprio).
     */
    fun applyEdit(legs: List<RouteLeg>, clientId: String, place: String, startKm: Int, endKm: Int?, front: WorkFront?, vehicle: Vehicle? = null): List<RouteLeg> {
        val target = legs.firstOrNull { it.clientId == clientId } ?: return legs
        // Placa errada: o veículo novo vale para todos os destinos da viagem que estavam no veículo errado.
        val newVehicle = vehicle?.takeIf { it.id != target.vehicleId }
        val oldVehicleId = target.vehicleId
        return legs.map { leg ->
            val sameTrip = leg.tripId == target.tripId
            val moved = if (newVehicle != null && sameTrip && leg.vehicleId == oldVehicleId) leg.copy(vehicleId = newVehicle.id, vehicleLabel = newVehicle.label) else leg
            when {
                leg.clientId == clientId -> moved.copy(
                    originName = if (leg.kind == VOLTA) cleanPlace(place) else leg.originName,
                    destinationName = if (leg.kind == IDA) cleanPlace(place) else leg.destinationName,
                    startKm = startKm,
                    endKm = if (leg.endKm != null) endKm else null,
                    workFrontId = front?.id ?: leg.workFrontId,
                    workFrontName = front?.name ?: leg.workFrontName,
                    edited = true, synced = false, error = null,
                )
                front != null && sameTrip && moved.workFrontId != front.id ->
                    moved.copy(workFrontId = front.id, workFrontName = front.name, edited = true, synced = false, error = null)
                moved !== leg -> moved.copy(edited = true, synced = false, error = null)
                else -> leg
            }
        }
    }

    /**
     * Grava no celular o resultado do envio. [sent] é o que foi enviado: um trecho que mudou enquanto
     * o envio rodava (a chegada foi informada) continua pendente e vai de novo.
     */
    fun applyResults(legs: List<RouteLeg>, sent: List<RouteLegPayload>, results: List<RouteSyncResult>): List<RouteLeg> {
        val byId = results.associateBy { it.clientId }
        val sentById = sent.associateBy { it.clientId }
        return legs.mapNotNull { leg ->
            val result = byId[leg.clientId] ?: return@mapNotNull leg
            // Mudou enquanto o envio rodava (chegada, correção ou descarte): continua pendente e vai de novo.
            val unchanged = sentById[leg.clientId] == payload(leg)
            when (result.status) {
                "DELETED" -> if (leg.discarded) null else leg // apagado no servidor: sai do celular
                "CREATED", "UPDATED", "DUPLICATE" -> if (unchanged) leg.copy(synced = true, error = null) else leg
                // Erro de dado: reenviar não adianta. A pessoa lê o motivo e descarta o trecho.
                "REJECTED" -> rejected(leg, result.message ?: "O servidor recusou este destino.")
                else -> leg // RETRY ou desconhecido: tenta de novo mais tarde
            }
        }
    }

    /** Marca como recusado um trecho (a API recusou a requisição por dado inválido). */
    fun reject(legs: List<RouteLeg>, clientId: String, message: String): List<RouteLeg> =
        legs.map { if (it.clientId == clientId) rejected(it, message) else it }

    /** Descarte recusado (ex.: passou do prazo): o destino volta para a tela com o motivo. */
    private fun rejected(leg: RouteLeg, message: String) = leg.copy(error = message, discarded = false)

    /** Mantém os não enviados, os recusados e só os últimos [KEEP_SYNCED] já enviados. */
    /**
     * Junta os destinos do servidor ("meu dia") com os do celular. O servidor vale para o que já foi enviado (ex.: a
     * chegada registrada em outro celular); o que este celular ainda não enviou (ou o servidor recusou) fica como
     * está. Mesmo clientId nunca duplica. Fica em ordem de saída.
     */
    fun mergeFromServer(local: List<RouteLeg>, server: List<RouteLeg>, now: Instant? = null): List<RouteLeg> {
        val localById = local.associateBy { it.clientId }
        // O servidor manda as viagens recentes e toda rota aberta. Um destino já enviado que não veio, e que deveria ter
        // vindo, foi apagado no portal pelo gestor: sai do celular (senão a rota ficava presa aberta no app).
        val serverIdsAll = server.map { it.clientId }.toSet()
        val deletedInPortal = { leg: RouteLeg ->
            now != null && leg.synced && leg.error == null && leg.clientId !in serverIdsAll &&
                (leg.endKm == null || runCatching { Instant.parse(leg.startedAt).plusSeconds(MY_DAY_HOURS * 3600).isAfter(now) }.getOrDefault(false))
        }
        val fromServer = server.map { remote ->
            val mine = localById[remote.clientId]
            if (mine != null && (!mine.synced || mine.error != null)) mine else remote.copy(synced = true, error = null)
        }
        val serverIds = server.map { it.clientId }.toSet()
        return (fromServer + local.filter { it.clientId !in serverIds && !deletedInPortal(it) })
            .sortedBy { runCatching { Instant.parse(it.startedAt) }.getOrDefault(Instant.EPOCH) }
    }

    fun prune(legs: List<RouteLeg>): List<RouteLeg> {
        val keep = legs.filter { it.synced && it.error == null }.takeLast(KEEP_SYNCED).map { it.clientId }.toSet()
        return legs.filter { !it.synced || it.error != null || it.clientId in keep }
    }

    /** "Ida 42 km + volta 48 km = 90 km" da última viagem concluída; null se a última não terminou com a volta. */
    fun lastTripSummary(legs: List<RouteLeg>): String? {
        val volta = legs.lastOrNull()?.takeIf { it.kind == VOLTA && it.endKm != null } ?: return null
        // Com troca de veículo, a ida (ou a volta) tem mais de um destino: soma todos.
        val trip = legs.filter { it.tripId == volta.tripId }
        val idas = trip.filter { it.kind == IDA }
        if (idas.isEmpty() || idas.any { it.endKm == null }) return null
        val idaKm = idas.sumOf { km(it) ?: 0 }
        val voltaKm = trip.filter { it.kind == VOLTA }.sumOf { km(it) ?: 0 }
        return "Ida ${Rules.formatKm(idaKm)} + volta ${Rules.formatKm(voltaKm)} = ${Rules.formatKm(idaKm + voltaKm)}"
    }
}
