package com.checkon.app.data

import java.time.Duration
import java.time.Instant
import java.util.UUID

/** Bafômetro do início do turno: regras puras (iguais às da API, em breath-rules.ts), testadas no JVM. */
object BreathRules {
    const val APROVADO = "APROVADO"
    const val ACIMA = "ACIMA"
    const val NAO_REALIZADO = "NAO_REALIZADO"
    const val LIBERADO = "LIBERADO"
    const val AFASTADO = "AFASTADO"

    /** Intervalo mínimo para repetir o teste depois de um resultado acima do limite. */
    const val RETEST_MINUTES = 15L
    const val MAX_RESULT = 5.0
    /** Por quanto tempo o registro fica no celular (a validade máxima do teste é de 24 h). */
    private const val KEEP_HOURS = 48L

    /** Motivos de não ter feito o teste (mesmos códigos da API). */
    val REASONS = linkedMapOf(
        "APARELHO" to "Aparelho com defeito ou indisponível",
        "RECUSA" to "Não quero fazer o teste",
        "OUTRO" to "Outro motivo",
    )

    enum class State { OK, BLOQUEADO, PENDENTE }

    /** Pode iniciar rota: sim, sim com aviso (falta o teste, mas a empresa só avisa) ou não. */
    enum class Gate { FREE, WARN, BLOCK }

    fun status(result: Double, limit: Double): String = if (result > limit) ACIMA else APROVADO

    /** Junta os testes do servidor com os do celular. O do servidor vale mais: pode ter correção e decisão do gestor. */
    fun merge(server: List<BreathMoment>, local: List<BreathMoment>): List<BreathMoment> {
        val known = server.map { it.clientId }.toSet()
        return (server + local.filter { it.clientId !in known }).sortedBy { instant(it.testedAt) }
    }

    /** Testes ainda dentro da validade, do mais antigo ao mais novo. */
    private fun valid(tests: List<BreathMoment>, now: Instant, validHours: Int): List<BreathMoment> = tests
        .filter { t -> instant(t.testedAt).let { it <= now && Duration.between(it, now) <= Duration.ofHours(validHours.toLong()) } }
        .sortedBy { instant(it.testedAt) }

    fun last(tests: List<BreathMoment>, now: Instant, validHours: Int): BreathMoment? = valid(tests, now, validHours).lastOrNull()

    /** Última decisão do gestor entre os testes válidos. */
    fun decided(tests: List<BreathMoment>, now: Instant, validHours: Int): BreathMoment? =
        valid(tests, now, validHours).filter { it.decision != null && it.decidedAt != null }.maxByOrNull { instant(it.decidedAt) }

    /**
     * Vale o último teste dentro da validade. A decisão do gestor prevalece sobre os testes anteriores a ela, e um
     * teste novo não desfaz o afastamento.
     */
    fun state(tests: List<BreathMoment>, now: Instant, validHours: Int): State {
        val last = last(tests, now, validHours) ?: return State.PENDENTE
        val decided = decided(tests, now, validHours)
        return when {
            decided?.decision == AFASTADO -> State.BLOQUEADO
            last.status == APROVADO -> State.OK
            decided != null && (decided.clientId == last.clientId || instant(decided.decidedAt) >= instant(last.testedAt)) -> State.OK
            last.status == ACIMA -> State.BLOQUEADO
            else -> State.PENDENTE
        }
    }

    /** [config] nulo: a empresa não usa o bafômetro (ou a API é antiga). */
    fun gate(config: BreathConfig?, local: List<BreathMoment>, now: Instant): Gate {
        if (config == null) return Gate.FREE
        return when (state(merge(config.tests, local), now, config.validHours)) {
            State.OK -> Gate.FREE
            State.BLOQUEADO -> Gate.BLOCK
            State.PENDENTE -> if (config.blockRoute) Gate.BLOCK else Gate.WARN
        }
    }

    /**
     * O checklist só abre com o bafômetro em dia: devolve o que falta (PENDENTE ou BLOQUEADO) ou nulo quando está
     * liberado. [config] nulo: a empresa não usa o bafômetro, ou o usuário não é colaborador (gestor), e nada trava.
     */
    fun checklistLock(config: BreathConfig?, local: List<BreathMoment>, now: Instant): State? {
        if (config == null) return null
        return state(merge(config.tests, local), now, config.validHours).takeIf { it != State.OK }
    }

    /** Quando pode repetir o teste (nulo: já pode). */
    fun retestAt(tests: List<BreathMoment>, now: Instant): Instant? {
        val over = tests.filter { it.status == ACIMA }.map { instant(it.testedAt) }.filter { it <= now }.maxOrNull() ?: return null
        return over.plus(Duration.ofMinutes(RETEST_MINUTES)).takeIf { it > now }
    }

    fun validUntil(test: BreathMoment, validHours: Int): Instant = instant(test.testedAt).plus(Duration.ofHours(validHours.toLong()))

    /** O que falta para guardar o teste feito (nulo: tudo certo). */
    fun testProblem(device: BreathDevice?, result: Double?, photo: String?, signed: Boolean): String? = when {
        device == null -> "Escolha o aparelho."
        result == null -> "Informe o resultado que aparece no visor (ex.: 0,00)."
        result > MAX_RESULT -> "Resultado alto demais. Confira o número (mg/L)."
        Math.abs(result * 1000 - Math.round(result * 1000)) > 1e-6 -> "Use no máximo 3 casas depois da vírgula."
        photo == null -> "Tire a foto do visor ou do comprovante."
        !signed -> "Assine para concluir."
        else -> null
    }

    /** O que falta para guardar o teste não realizado. */
    fun missedProblem(reason: String?, note: String, signed: Boolean): String? = when {
        reason == null -> "Escolha o motivo."
        reason == "OUTRO" && note.trim().length < 3 -> "Escreva o motivo."
        !signed -> "Assine para concluir."
        else -> null
    }

    fun test(device: BreathDevice, result: Double, testNumber: String, photo: String, signature: String, now: Instant, clientId: String = UUID.randomUUID().toString()) =
        FieldReport(
            clientId = clientId,
            kind = FieldRules.BAFOMETRO,
            vehicleId = "",
            vehicleLabel = device.label,
            createdAt = now.toString(),
            breathResult = result,
            breathDeviceId = device.id,
            breathTestNumber = clean(testNumber, 40),
            signatureLocal = signature,
            localPhotos = listOf(photo, signature),
        )

    fun missed(reason: String, note: String, signature: String, now: Instant, clientId: String = UUID.randomUUID().toString()) =
        FieldReport(
            clientId = clientId,
            kind = FieldRules.BAFOMETRO,
            vehicleId = "",
            vehicleLabel = "teste não realizado",
            createdAt = now.toString(),
            description = clean(note, 500),
            breathReason = reason,
            signatureLocal = signature,
            localPhotos = listOf(signature),
        )

    /** O registro como entra na conta da situação do motorista, antes mesmo de ser enviado. */
    fun moment(item: FieldReport, limit: Double) = BreathMoment(
        clientId = item.clientId,
        status = item.breathResult?.let { status(it, limit) } ?: NAO_REALIZADO,
        resultMgL = item.breathResult,
        testedAt = item.createdAt,
    )

    fun payload(item: FieldReport) = BreathTestPayload(
        clientId = item.clientId,
        resultMgL = item.breathResult,
        deviceId = item.breathDeviceId,
        testNumber = item.breathTestNumber,
        reason = item.breathReason,
        note = item.description,
        photoKey = item.localPhotos.firstOrNull { it != item.signatureLocal }?.let { item.uploaded[it] },
        signatureKey = item.signatureLocal?.let { item.uploaded[it] } ?: "",
        testedAt = item.createdAt,
    )

    /** Tira do celular os registros antigos. */
    fun prune(log: List<BreathMoment>, now: Instant): List<BreathMoment> =
        log.filter { Duration.between(instant(it.testedAt), now) <= Duration.ofHours(KEEP_HOURS) }

    private fun clean(text: String, max: Int): String? = text.replace(Regex("\\s+"), " ").trim().take(max).ifEmpty { null }

    private fun instant(iso: String?): Instant = runCatching { Instant.parse(iso) }.getOrDefault(Instant.EPOCH)
}
