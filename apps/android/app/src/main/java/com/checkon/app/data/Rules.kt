package com.checkon.app.data

import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Regras da inspeção, iguais às da API (apps/api/src/checklist/checklist-rules.ts),
 * para avisar o motorista antes de salvar, mesmo sem internet. Quem decide é a API.
 */
object Rules {


    fun hasPhoto(answer: Answer?): Boolean = !answer?.photoUrl.isNullOrBlank() || !answer?.localPhoto.isNullOrBlank()

    /** Máximo de fotos por item (igual à API). */
    const val MAX_PHOTOS = 3

    /** Fotos do item guardadas no celular, na ordem (a primeira é [Answer.localPhoto]). */
    fun localPhotos(answer: Answer?): List<String> = listOfNotNull(answer?.localPhoto) + answer?.extraLocalPhotos.orEmpty()

    /** Mais uma foto no item (até [MAX_PHOTOS]): a primeira vai em localPhoto, as outras na lista. */
    fun addPhoto(answer: Answer, path: String): Answer =
        if (answer.localPhoto == null) answer.copy(localPhoto = path, photoUrl = null)
        else answer.copy(extraLocalPhotos = (answer.extraLocalPhotos.orEmpty() + path).take(MAX_PHOTOS - 1), extraPhotoUrls = null)

    /** Tira uma foto do item; a seguinte sobe para o lugar dela. */
    fun removePhoto(answer: Answer, path: String): Answer {
        val rest = localPhotos(answer) - path
        return answer.copy(localPhoto = rest.firstOrNull(), photoUrl = null, extraLocalPhotos = rest.drop(1).ifEmpty { null }, extraPhotoUrls = null)
    }

    /**
     * Foto apagada do celular: continua valendo se já foi enviada (o endereço fica); a que nem subiu sai, e a
     * pessoa tira de novo. Sem a primeira, a seguinte sobe para o lugar dela.
     */
    fun keepPhotosStillUsable(answer: Answer, fileExists: (String) -> Boolean): Answer {
        val first = answer.localPhoto
        val firstUrl = answer.photoUrl
        val extras = answer.extraLocalPhotos.orEmpty()
        val urls = answer.extraPhotoUrls.orEmpty()
        val keptExtras = extras.indices.filter { i -> i < urls.size || fileExists(extras[i]) }
        var result = answer.copy(
            localPhoto = first?.takeIf(fileExists),
            extraLocalPhotos = keptExtras.map { extras[it] }.ifEmpty { null },
            extraPhotoUrls = keptExtras.filter { it < urls.size }.map { urls[it] }.ifEmpty { null },
        )
        if (result.localPhoto == null && firstUrl == null && !result.extraLocalPhotos.isNullOrEmpty()) {
            val next = result.extraLocalPhotos!!
            val nextUrls = result.extraPhotoUrls.orEmpty()
            result = result.copy(localPhoto = next.first(), photoUrl = nextUrls.firstOrNull(), extraLocalPhotos = next.drop(1).ifEmpty { null }, extraPhotoUrls = nextUrls.drop(1).ifEmpty { null })
        }
        return result
    }

    /** A resposta sem nenhuma foto (troca de veículo, respostas reaproveitadas). */
    fun withoutPhotos(answer: Answer): Answer = answer.copy(localPhoto = null, photoUrl = null, extraLocalPhotos = null, extraPhotoUrls = null, photoUrls = null)

    fun isNotApplicable(answer: Answer?): Boolean = answer?.notApplicable == true

    fun isAnswered(item: TemplateItem, answer: Answer?): Boolean {
        if (answer == null) return false
        if (isNotApplicable(answer)) return true
        return when (item.type) {
            "TEXT" -> !answer.textValue.isNullOrBlank()
            "NUMBER" -> answer.numberValue?.isFinite() == true
            "PHOTO" -> hasPhoto(answer)
            else -> answer.isCompliant != null
        }
    }

    fun isCompliant(item: TemplateItem, answer: Answer?): Boolean =
        if (item.type == "PASS_FAIL") answer?.isCompliant == true else answer?.isCompliant != false

    /** Item que pede foto agora: item de foto, foto sempre exigida ou apontado como não conforme. */
    fun showsPhoto(item: TemplateItem, answer: Answer?): Boolean =
        !isNotApplicable(answer) && (item.type == "PHOTO" || item.photoRequirement == "ALWAYS" ||
            (item.photoRequirement == "ON_NON_COMPLIANCE" && answer?.isCompliant == false))

    private fun photoRequired(item: TemplateItem, compliant: Boolean): Boolean {
        if (item.type == "PHOTO") return false // a própria foto é a resposta
        if (item.photoRequirement == "ALWAYS") return true
        return item.photoRequirement == "ON_NON_COMPLIANCE" && !compliant
    }

    data class Pendency(val itemId: String, val message: String)

    /** O que falta para concluir a inspeção. */
    fun pendingItems(template: Template, answers: Map<String, Answer>): List<Pendency> {
        val result = mutableListOf<Pendency>()
        for (item in template.allItems) {
            val answer = answers[item.id]
            // N/A em item crítico: o motivo é obrigatório (mesma regra da API).
            if (isNotApplicable(answer)) {
                if (item.isCritical && answer?.observations.isNullOrBlank()) {
                    result += Pendency(item.id, "Informe o motivo do N/A: ${item.text}")
                }
                continue
            }
            if (!isAnswered(item, answer)) {
                if (item.isRequired) result += Pendency(item.id, "Responda: ${item.text}")
                if (answer == null || answer.isCompliant != false) continue
            }
            if (photoRequired(item, isCompliant(item, answer)) && !hasPhoto(answer)) {
                result += Pendency(
                    item.id,
                    if (item.photoRequirement == "ALWAYS") "Tire a foto: ${item.text}" else "Tire a foto do problema: ${item.text}",
                )
            }
        }
        return result
    }

    /** Problemas comuns: um toque preenche a observação do item não conforme. */
    val QUICK_PROBLEMS = listOf("Desgastado", "Quebrado", "Vazamento", "Solto", "Faltando", "Não funciona", "Amassado", "Sujo")

    /**
     * Acrescenta um problema comum à observação: "Desgastado" → "Desgastado, solto".
     * Não repete o que já está escrito e respeita o limite de 2000 caracteres.
     */
    fun appendObservation(current: String?, problem: String): String {
        val text = current?.trim().orEmpty()
        if (text.isEmpty()) return problem
        if (text.contains(problem, ignoreCase = true)) return text
        return "$text, ${problem.lowercase()}".take(2000)
    }

    /** Itens respondidos e total da seção (para o título: "RODAGEM · 3/5"). */
    fun sectionProgress(category: TemplateCategory, answers: Map<String, Answer>): Pair<Int, Int> =
        category.items.count { isAnswered(it, answers[it.id]) } to category.items.size

    /** Inspeção concluída hoje (no fuso do celular). */
    fun inspectedToday(last: LastInspection?, now: Instant, zone: ZoneId): Boolean {
        val date = last?.let { runCatching { Instant.parse(it.completedAt) }.getOrNull() } ?: return false
        return date.atZone(zone).toLocalDate() == now.atZone(zone).toLocalDate()
    }

    /**
     * Última inspeção do veículo juntando o que veio do servidor com o que foi feito neste celular
     * (na fila esperando envio ou já aceito depois do último download). Assim "Inspecionado hoje"
     * aparece na hora, mesmo sem internet. Inspeção recusada pelo servidor não conta.
     */
    fun latestInspection(
        vehicleId: String,
        server: LastInspection?,
        queue: List<QueuedInspection>,
        history: List<SentInspection>,
        myName: String?,
    ): LastInspection? {
        val local = queue.filter { it.state != "REJECTED" && it.payload.vehicleId == vehicleId }.map { it.payload.completedAt } +
            history.filter { it.vehicleId == vehicleId }.map { it.completedAt }
        val candidates = listOfNotNull(server) + local.map { LastInspection(it, myName) }
        return candidates
            .mapNotNull { last -> runCatching { Instant.parse(last.completedAt) }.getOrNull()?.let { it to last } }
            .maxByOrNull { it.first }?.second ?: server
    }

    /** Ids dos veículos com inspeção hoje (servidor + o que foi feito neste celular). */
    fun inspectedTodayIds(
        vehicles: List<Vehicle>,
        queue: List<QueuedInspection>,
        history: List<SentInspection>,
        myName: String?,
        now: Instant,
        zone: ZoneId,
    ): Set<String> = vehicles.filter { vehicle ->
        inspectedToday(latestInspection(vehicle.id, vehicle.lastInspection, queue, history, myName), now, zone)
    }.map { it.id }.toSet()

    /**
     * Inspeção recusada pelo servidor vira um rascunho novo com as mesmas respostas, para o
     * motorista corrigir e reenviar sem responder tudo de novo. Só ficam as respostas de itens
     * que ainda existem no checklist atual; a assinatura é pedida de novo.
     * Foto que não está mais no celular ([fileExists] falso) sai da resposta, para o item pedir
     * a foto de novo; se ela já tinha subido para o servidor, continua valendo.
     * Retorna o rascunho e as fotos que não foram aproveitadas (para apagar do celular).
     */
    fun draftFromRejected(
        item: QueuedInspection,
        template: Template,
        newClientId: String,
        now: Instant,
        fileExists: (String) -> Boolean,
    ): Pair<Draft, List<String>> {
        val itemIds = template.allItems.map { it.id }.toSet()
        val kept = item.payload.answers.filter { it.itemId in itemIds }
            .map { answer -> keepPhotosStillUsable(answer, fileExists) }
        val draft = Draft(
            clientId = newClientId,
            vehicleId = item.payload.vehicleId,
            vehicleLabel = item.vehicleLabel,
            templateId = template.id,
            templateName = template.name,
            templateVersion = template.version,
            startedAt = now.toString(),
            answers = kept.associateBy { it.itemId },
        )
        val keptPhotos = kept.flatMap { localPhotos(it) }.toSet()
        val dropped = item.payload.answers.flatMap { localPhotos(it) }.filter { it !in keptPhotos } +
            listOfNotNull(item.payload.signatureLocal)
        return draft to dropped
    }

    /** Linhas da inspeção: título de cada seção e, se ela não estiver recolhida, os itens dela. */
    fun inspectionRows(template: Template, collapsed: Set<String>): List<Any> =
        template.categories.flatMap { category -> listOf<Any>(category) + if (category.id in collapsed) emptyList() else category.items }

    /** Posição de um item na lista da inspeção, abrindo a seção dele se estiver recolhida. */
    fun rowOfItem(template: Template, collapsed: Set<String>, itemId: String): Pair<Int, Set<String>> {
        val category = template.categories.firstOrNull { c -> c.items.any { it.id == itemId } } ?: return -1 to collapsed
        val opened = collapsed - category.id
        return inspectionRows(template, opened).indexOfFirst { it is TemplateItem && it.id == itemId } to opened
    }

    /** O que fazer ao tocar num checklist na tela do veículo. */
    enum class StartAction { Start, AskAboutOtherDraft, AskInspectedToday }

    /**
     * Rascunho de outro veículo/checklist: pergunta se continua o anterior. Retomando o mesmo
     * rascunho: abre direto. Veículo já inspecionado hoje: confirma antes de fazer outra.
     */
    fun startAction(draft: Draft?, vehicleId: String, templateId: String, inspectedToday: Boolean, confirmedToday: Boolean): StartAction {
        val resuming = draft != null && draft.vehicleId == vehicleId && draft.templateId == templateId
        return when {
            draft != null && !resuming -> StartAction.AskAboutOtherDraft
            !resuming && inspectedToday && !confirmedToday -> StartAction.AskInspectedToday
            else -> StartAction.Start
        }
    }

    /** "Última inspeção: hoje às 07:12 · Maria" / "ontem às ..." / "21/11 às ...". */
    fun lastInspectionText(last: LastInspection?, now: Instant, zone: ZoneId): String {
        val date = last?.let { runCatching { Instant.parse(it.completedAt) }.getOrNull() } ?: return "Nenhuma inspeção registrada"
        val who = last.driverName?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
        return "Última inspeção: ${dayAndTime(date, now, zone)}$who"
    }

    /** "hoje às 07:12" / "ontem às 17:30" / "20/11 às 08:05", no fuso do celular. */
    fun dayAndTime(date: Instant, now: Instant, zone: ZoneId): String {
        val local = date.atZone(zone)
        val today = now.atZone(zone).toLocalDate()
        val time = local.format(DateTimeFormatter.ofPattern("HH:mm"))
        val day = when (local.toLocalDate()) {
            today -> "hoje"
            today.minusDays(1) -> "ontem"
            else -> local.format(DateTimeFormatter.ofPattern("dd/MM"))
        }
        return "$day às $time"
    }

    /** "Bom dia" (5h–11h), "Boa tarde" (12h–17h) ou "Boa noite". */
    fun greeting(hour: Int): String = when (hour) {
        in 5..11 -> "Bom dia"
        in 12..17 -> "Boa tarde"
        else -> "Boa noite"
    }

    /** Rascunho começado há mais de 12 horas: a situação do veículo pode ter mudado. */
    const val OLD_DRAFT_HOURS = 12L

    /**
     * Linha do cartão "Continuar inspeção": quando começou e, se for antigo, o alerta.
     * Retorna o texto e se é antigo.
     */
    fun draftStarted(startedAt: String, now: Instant, zone: ZoneId): Pair<String, Boolean> {
        val date = runCatching { Instant.parse(startedAt) }.getOrNull() ?: return "" to false
        val old = java.time.Duration.between(date, now).toHours() >= OLD_DRAFT_HOURS
        return "Começada ${dayAndTime(date, now, zone)}" to old
    }

    /** Dados do celular com mais de 24 horas: vale avisar para atualizar. */
    fun isStale(downloadedAt: Long, now: Long): Boolean = downloadedAt > 0 && now - downloadedAt > 24 * 60 * 60 * 1000L

    /** Resultado de uma inspeção enviada, em texto: "1 NC aberta" / "Sem NC nova". */
    fun sentResult(item: SentInspection): String = when {
        item.ncsOpened > 0 && item.ncsRecurrent > 0 ->
            "${plural(item.ncsOpened, "NC aberta", "NCs abertas")} · ${plural(item.ncsRecurrent, "reincidência", "reincidências")}"
        item.ncsOpened > 0 -> plural(item.ncsOpened, "NC aberta", "NCs abertas")
        item.ncsRecurrent > 0 -> plural(item.ncsRecurrent, "reincidência", "reincidências")
        else -> "Sem NC nova"
    }

    /** Assinatura válida: traços de verdade, não um toque sem querer (pelo menos 8 pontos). */
    fun hasSignature(strokes: List<List<Float>>): Boolean = strokes.sumOf { it.size / 2 } >= 8

    /**
     * "Marcar conformes" de uma seção: só os itens Conforme/Não conforme ainda sem resposta.
     * Nunca muda o que já foi respondido (Não conforme, N/A ou Conforme). Foto exigida continua exigida.
     */
    fun unansweredPassFail(category: TemplateCategory, answers: Map<String, Answer>): List<TemplateItem> =
        category.items.filter { item ->
            val answer = answers[item.id]
            item.type == "PASS_FAIL" && !isNotApplicable(answer) && answer?.isCompliant == null
        }

    /** Respostas depois de marcar como conformes os itens sem resposta da seção. */
    fun markSectionCompliant(category: TemplateCategory, answers: Map<String, Answer>): Map<String, Answer> =
        answers + unansweredPassFail(category, answers).associate { item ->
            item.id to (answers[item.id] ?: Answer(itemId = item.id)).copy(isCompliant = true, notApplicable = null)
        }

    /**
     * Próximo item a responder, na ordem do checklist: o primeiro sem resposta ou com
     * algo faltando (foto, motivo do N/A). Null quando não falta nada.
     */
    fun nextToAnswer(template: Template, answers: Map<String, Answer>): String? {
        val pending = pendingItems(template, answers).map { it.itemId }.toSet()
        return template.allItems.firstOrNull { it.id in pending || !isAnswered(it, answers[it.id]) }?.id
    }

    /** Respostas que vão para a API: só itens respondidos, sem campos vazios. */
    fun answersToSend(template: Template, answers: Map<String, Answer>): List<Answer> =
        template.allItems.mapNotNull { item ->
            val answer = answers[item.id] ?: return@mapNotNull null
            if (isNotApplicable(answer)) {
                return@mapNotNull Answer(itemId = item.id, notApplicable = true, observations = answer.observations?.trim()?.takeIf { it.isNotEmpty() })
            }
            if (!isAnswered(item, answer) && answer.isCompliant != false) return@mapNotNull null
            Answer(
                itemId = item.id,
                isCompliant = answer.isCompliant,
                textValue = answer.textValue?.trim()?.takeIf { item.type == "TEXT" && it.isNotEmpty() },
                numberValue = answer.numberValue?.takeIf { item.type == "NUMBER" },
                observations = answer.observations?.trim()?.takeIf { it.isNotEmpty() },
                localPhoto = answer.localPhoto,
                photoUrl = answer.photoUrl,
                extraLocalPhotos = answer.extraLocalPhotos,
                extraPhotoUrls = answer.extraPhotoUrls,
            )
        }

    /** "12,5" ou "12.5" → 12.5. Texto inválido → null. */
    fun parseNumber(text: String): Double? {
        val normalized = text.trim().replace(" ", "").replace(',', '.')
        if (!Regex("^-?\\d+(\\.\\d+)?$").matches(normalized)) return null
        return normalized.toDoubleOrNull()?.takeIf { it.isFinite() }
    }

    /** Placa sem traço, espaço ou diferença de maiúsculas: "abc-1d23" → "ABC1D23". */
    fun normalizePlate(value: String): String = value.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }

    /** Código da empresa como a API espera: sem espaços e em maiúsculas. */
    fun normalizeCompanyCode(value: String): String = value.filterNot { it.isWhitespace() }.uppercase()

    /** Filtro da lista de veículos: placa, prefixo, marca, modelo ou frota. */
    fun matchesVehicle(vehicle: Vehicle, query: String): Boolean {
        val q = query.trim().lowercase()
        if (q.isEmpty()) return true
        val plate = normalizePlate(q)
        if (plate.isNotEmpty() && normalizePlate(vehicle.plate).contains(plate)) return true
        return listOfNotNull(vehicle.prefix, vehicle.brand, vehicle.model, vehicle.fleet?.name)
            .any { it.lowercase().contains(q) }
    }

    /**
     * As três respostas (Conforme / Não conforme / N/A) ficam uma embaixo da outra quando
     * "Não conforme" não cabe no botão do meio: fonte do sistema aumentada ou tela estreita.
     * Lado a lado, os pesos são 1 : 1 : 0,8 com 8dp entre eles; o botão tem 4dp de respiro e
     * 2dp de borda de cada lado.
     */
    fun stackAnswerChoices(widthDp: Float, longestLabelDp: Float): Boolean {
        val middleButton = (widthDp - 16f) / 2.8f
        return longestLabelDp + 12f > middleButton
    }

    /**
     * Texto da confirmação de concluir: quais itens ficaram não conformes (críticos primeiro),
     * até [max] nomes e "...e mais N" no fim, para o motorista revisar antes de enviar.
     */
    fun nonCompliantList(items: List<TemplateItem>, max: Int = 5): String {
        if (items.isEmpty()) return "Todos os itens conformes."
        val ordered = items.sortedByDescending { it.isCritical }
        val lines = ordered.take(max).map { "• ${it.text}" + if (it.isCritical) " (crítico)" else "" }
        val more = if (items.size > max) listOf("...e mais ${items.size - max}") else emptyList()
        return (listOf(plural(items.size, "item não conforme:", "itens não conformes:")) + lines + more).joinToString("\n") +
            "\n\nO gestor vai receber a não conformidade no portal."
    }

    /**
     * Texto do envio em andamento: com fotos, "Enviando fotos: 12 de 40"; depois das fotos,
     * "Enviando inspeção..."; sem fotos, "Enviando...". No 4G fraco, 40 fotos levam mais de um
     * minuto: o número mostra que está andando e evita a pessoa fechar o app achando que travou.
     */
    fun syncingText(progress: SyncProgress?): String = when {
        progress == null || progress.photosTotal <= 0 -> "Enviando..."
        progress.photosSent < progress.photosTotal -> "Enviando fotos: ${progress.photosSent} de ${progress.photosTotal}"
        else -> "Enviando inspeção..."
    }

    /** Maior diferença de km entre duas inspeções sem aviso de "confira o número". */
    const val MAX_KM_JUMP = 2_000

    /** Km digitado: só dígitos (aceita ponto de milhar), até 7 dígitos; null se vazio ou inválido. */
    fun parseKm(text: String): Int? {
        val digits = text.replace(".", "").trim()
        if (digits.isEmpty() || digits.length > 7 || !digits.all { it.isDigit() }) return null
        return digits.toInt()
    }

    /** "125.430 km". */
    fun formatKm(km: Int): String = String.format(java.util.Locale.forLanguageTag("pt-BR"), "%,d km", km)

    /** Aviso sobre o km digitado (não impede concluir): menor que o último registro ou salto grande. */
    fun kmWarning(km: Int?, lastKm: Int): String? = when {
        km == null || lastKm <= 0 -> null
        km < lastKm -> "menor que o último registro (${formatKm(lastKm)}). Confira o painel."
        km - lastKm > MAX_KM_JUMP -> "${formatKm(km - lastKm)} a mais que o último registro. Confira o número."
        else -> null
    }

    /** "1 foto" / "3 fotos": número com a palavra no singular ou no plural. */
    fun plural(count: Int, singular: String, plural: String): String = "$count ${if (count == 1) singular else plural}"

    /**
     * Aviso extra ao sair do app: o que ainda não foi enviado fica só neste celular. Quem vai usar outro celular
     * precisa conectar este à internet antes, senão esses registros não aparecem no outro aparelho nem no portal.
     */
    fun logoutWarning(inspections: Int, routeLegs: Int): String {
        if (inspections <= 0 && routeLegs <= 0) return ""
        val items = listOfNotNull(
            if (inspections > 0) plural(inspections, "inspeção", "inspeções") else null,
            if (routeLegs > 0) plural(routeLegs, "destino de rota", "destinos de rota") else null,
        ).joinToString(" e ")
        return "\n\nAinda falta enviar: $items. Ficam guardados só neste celular e são enviados quando você entrar de novo nele, com internet." +
            "\n\nVai usar outro celular? Conecte este à internet e espere o envio antes de sair."
    }

    /**
     * Checklists que valem para o veículo: os de todos os contratos e os do contrato dele.
     * Sem o contrato do veículo (servidor antigo), mostra todos, como antes.
     */
    fun templatesForVehicle(templates: List<Template>, vehicle: Vehicle): List<Template> {
        val unitId = vehicle.fleet?.unitId ?: return templates
        return templates.filter { it.allUnits || it.units.any { unit -> unit.unitId == unitId } }
    }

    /** Veículos para onde a inspeção em andamento pode ir: outro veículo em que o mesmo checklist vale. */
    fun vehiclesForDraft(vehicles: List<Vehicle>, templates: List<Template>, draft: Draft): List<Vehicle> =
        vehicles.filter { vehicle ->
            vehicle.id != draft.vehicleId && templatesForVehicle(templates, vehicle).any { it.id == draft.templateId }
        }

    /**
     * Troca o veículo da inspeção em andamento sem perder o que foi preenchido: ficam as respostas (conforme,
     * não conforme, N/A, valores) e as observações. Saem as fotos, o km e a assinatura, que eram do veículo anterior.
     */
    fun moveDraft(draft: Draft, vehicle: Vehicle): Draft = draft.copy(
        vehicleId = vehicle.id,
        vehicleLabel = vehicle.label,
        answers = draft.answers.mapValues { (_, answer) -> withoutPhotos(answer) },
        signature = emptyList(),
        odometerKm = null,
    )

    /**
     * Inspeção nova do [vehicle] já preenchida com as respostas da última inspeção deste celular ([last]): usada na
     * troca de veículo da rota. Só vale se a última foi hoje, em outro veículo, e o mesmo checklist vale para este.
     * Sem fotos, km e assinatura (são do veículo anterior). Null: começa vazia, pelo caminho normal.
     */
    fun draftFromLast(last: LastAnswers?, vehicle: Vehicle, templates: List<Template>, now: Instant, zone: ZoneId, clientId: String): Draft? {
        if (last == null || last.vehicleId == vehicle.id || last.answers.isEmpty()) return null
        val day = runCatching { Instant.parse(last.completedAt) }.getOrNull()?.atZone(zone)?.toLocalDate() ?: return null
        if (day != now.atZone(zone).toLocalDate()) return null
        val template = templatesForVehicle(templates, vehicle).firstOrNull { it.id == last.templateId } ?: return null
        val itemIds = template.categories.flatMap { it.items }.map { it.id }.toSet()
        return Draft(
            clientId = clientId,
            vehicleId = vehicle.id,
            vehicleLabel = vehicle.label,
            templateId = template.id,
            templateName = template.name,
            templateVersion = template.version,
            startedAt = now.toString(),
            answers = last.answers
                .filter { it.itemId in itemIds }
                .associate { it.itemId to withoutPhotos(it) },
        )
    }

    /** Título do dia no histórico: "Hoje", "Ontem" ou "terça, 02/12/2026". */
    fun historyDay(completedAt: String, now: Instant, zone: ZoneId): String {
        val day = runCatching { Instant.parse(completedAt) }.getOrNull()?.atZone(zone)?.toLocalDate() ?: return "Sem data"
        val today = now.atZone(zone).toLocalDate()
        return when (day) {
            today -> "Hoje"
            today.minusDays(1) -> "Ontem"
            else -> DateTimeFormatter.ofPattern("EEEE, dd/MM/yyyy", java.util.Locale.forLanguageTag("pt-BR")).format(day)
        }
    }

    /** Aparelho em que a inspeção foi enviada, a partir do texto gravado ("Android 14 - samsung SM-A256E - app 1.4.37"). */
    fun deviceModel(deviceInfo: String?): String? {
        val parts = deviceInfo?.split(" - ")?.map { it.trim() } ?: return null
        return parts.getOrNull(1)?.takeIf { it.isNotBlank() }
    }

    /** Fotos da inspeção em andamento guardadas no celular. */
    fun draftPhotos(draft: Draft): List<String> = draft.answers.values.flatMap { localPhotos(it) }

    /** Contratos dos veículos (id → nome), na ordem do nome. Vazio se o servidor não informa. */
    fun vehicleUnits(vehicles: List<Vehicle>): List<Pair<String, String>> =
        vehicles.mapNotNull { vehicle ->
            val id = vehicle.fleet?.unitId ?: return@mapNotNull null
            id to (vehicle.fleet.unit?.name ?: "Contrato")
        }.distinctBy { it.first }.sortedBy { it.second.lowercase() }

    val STATUS_LABEL = mapOf("LIBERADO" to "Liberado", "ATENCAO" to "Atenção", "BLOQUEADO" to "Bloqueado")
    val SEVERITY_LABEL = mapOf("LOW" to "Baixa", "MEDIUM" to "Média", "HIGH" to "Alta", "CRITICAL" to "Crítica")

    /** Texto do aparelho só com ASCII (o cabeçalho HTTP não aceita acentos). */
    fun asciiOnly(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).filter { it.code in 0x20..0x7e }.take(200)

    /** Dias de antecedência do aviso de laudo a vencer (igual ao EM_WARN_DAYS da API). */
    const val EM_WARN_DAYS = 15

    enum class EmLevel { Danger, Warning }

    /** [title] e [text] vão no aviso da tela do veículo; [shortText] na etiqueta da lista. */
    data class EmNotice(val level: EmLevel, val title: String, val text: String, val shortText: String)

    /** "2027-03-10" (ou com hora) vira "10/03/2027"; texto inválido vira vazio. */
    fun dayBr(iso: String?): String {
        val parts = iso?.take(10)?.split("-").orEmpty()
        return if (parts.size == 3 && parts.all { it.isNotBlank() }) "${parts[2]}/${parts[1]}/${parts[0]}" else ""
    }

    private fun isoDay(iso: String?): LocalDate? = try {
        iso?.take(10)?.let { LocalDate.parse(it) }
    } catch (e: java.time.format.DateTimeParseException) {
        null
    }

    /**
     * Aviso do laudo eletromecânico para o motorista. Recalcula pelas datas (a lista fica no aparelho,
     * e "vence em 6 dias" ficaria errado dias depois, sem internet). Sem laudo ou em dia: sem aviso.
     */
    fun emNotice(em: EmStatus?, today: LocalDate = LocalDate.now()): EmNotice? {
        val expires = isoDay(em?.expiresAt) ?: return null
        val daysLeft = ChronoUnit.DAYS.between(today, expires).toInt()
        val expiresText = dayBr(em?.expiresAt)
        if (daysLeft < 0) {
            val releasedUntil = isoDay(em?.releasedUntil)
            if (releasedUntil != null && !releasedUntil.isBefore(today)) {
                val untilText = dayBr(em?.releasedUntil)
                return EmNotice(
                    EmLevel.Warning,
                    "Liberado provisoriamente",
                    "O laudo eletromecânico venceu em $expiresText, mas o gestor liberou o veículo até $untilText. Depois dessa data ele volta a ser bloqueado se não houver laudo novo.",
                    "Liberado até $untilText",
                )
            }
            return EmNotice(
                EmLevel.Danger,
                "Eletromecânica vencida",
                "O laudo venceu em $expiresText. O veículo fica bloqueado até o laudo novo ser registrado: fale com o seu gestor.",
                "Laudo vencido",
            )
        }
        if (daysLeft > EM_WARN_DAYS) return null
        val vence = if (daysLeft == 0) "vence hoje" else "vence em ${plural(daysLeft, "dia", "dias")}"
        return EmNotice(
            EmLevel.Warning,
            "Eletromecânica $vence",
            "Validade do laudo: $expiresText. Avise o gestor para renovar a tempo, antes de o veículo ser bloqueado.",
            "Laudo $vence",
        )
    }
}
