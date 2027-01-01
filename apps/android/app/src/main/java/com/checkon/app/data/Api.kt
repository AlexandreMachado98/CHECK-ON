package com.checkon.app.data

import com.checkon.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

val AppJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false // campos nulos não vão para a API (ela recusa campos desconhecidos)
    encodeDefaults = true
}

/** Cliente da API do CHECK-ON. Renova o token sozinho quando ele vence. */
class Api(private val sessions: SessionStore, private val deviceInfo: String) {
    private val baseUrl = BuildConfig.API_URL.trimEnd('/')
    private val json = "application/json".toMediaType()
    private val refreshLock = Mutex()
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(40, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    /** Login do aplicativo: código da empresa + matrícula. */
    suspend fun appLogin(companyCode: String, matricula: String, password: String? = null): Session {
        val fields = mutableMapOf<String, kotlinx.serialization.json.JsonElement>("companyCode" to JsonPrimitive(companyCode), "matricula" to JsonPrimitive(matricula))
        // Perfis de gestão (supervisor, gestor, administrador, TST) entram também com a senha do portal.
        if (!password.isNullOrEmpty()) fields["password"] = JsonPrimitive(password)
        val body = AppJson.encodeToString(JsonObject.serializer(), JsonObject(fields))
        val (code, text) = call(Request.Builder().url("$baseUrl/auth/app-login").post(body.toRequestBody(json)).build())
        if (code !in 200..299) throw errorFrom(code, text)
        val session = parse(TokenResponse.serializer(), text).toSession()
        sessions.save(session)
        return session
    }

    /** Troca a própria senha (provisória -> definitiva). A sessão antiga cai: guarda a nova que a API devolve. */
    suspend fun changePassword(currentPassword: String, newPassword: String): Session {
        val body = AppJson.encodeToString(
            JsonObject.serializer(),
            JsonObject(mapOf("currentPassword" to JsonPrimitive(currentPassword), "newPassword" to JsonPrimitive(newPassword))),
        )
        val text = authorized { it.url("$baseUrl/auth/change-password").post(body.toRequestBody(json)) }
        val session = parse(TokenResponse.serializer(), text).toSession()
        sessions.save(session)
        return session
    }

    /** Sai do aplicativo. Avisar o servidor é melhor esforço: sem internet, o token só expira sozinho. */
    suspend fun logout() {
        val current = sessions.current() ?: return
        sessions.save(null)
        runCatching {
            val body = """{"refreshToken":${JsonPrimitive(current.refreshToken)}}"""
            call(
                Request.Builder().url("$baseUrl/auth/logout")
                    .header("Authorization", "Bearer ${current.accessToken}")
                    .post(body.toRequestBody(json)).build(),
            )
        }
    }

    suspend fun bootstrap(): Bootstrap =
        parse(Bootstrap.serializer(), authorized { it.url("$baseUrl/mobile/bootstrap").get() })

    /** Histórico de inspeções do motorista (de qualquer celular), 20 por página. */
    suspend fun myInspections(cursor: String?): MyInspectionPage =
        parse(MyInspectionPage.serializer(), authorized { it.url("$baseUrl/mobile/my-inspections" + (cursor?.let { c -> "?cursor=$c" } ?: "")).get() })

    /** Uma inspeção do histórico com os itens respondidos. */
    suspend fun myInspection(id: String): MyInspectionDetail =
        parse(MyInspectionDetail.serializer(), authorized { it.url("$baseUrl/mobile/my-inspections/$id").get() })

    /** Corrige ou informa o km de uma inspeção do histórico (o gestor é avisado no portal). */
    suspend fun editInspectionKm(id: String, payload: InspectionKmPayload) {
        val body = AppJson.encodeToString(InspectionKmPayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/my-inspections/$id/km").put(body.toRequestBody(json)) }
    }

    /** Manda o relato de um fechamento inesperado do app para "Erros do sistema". */
    suspend fun reportCrash(report: CrashReport) {
        val body = AppJson.encodeToString(
            ClientErrorPayload.serializer(),
            ClientErrorPayload(message = report.message, detail = report.detail, path = report.where, appVersion = report.appVersion),
        )
        authorized { it.url("$baseUrl/errors/client").post(body.toRequestBody(json)) }
    }

    /** Emoji de perfil de quem está logado (vale também no portal e no crachá). */
    suspend fun setAvatar(avatar: String?) {
        val body = AppJson.encodeToString(AvatarPayload.serializer(), AvatarPayload(avatar))
        authorized { it.url("$baseUrl/auth/me/avatar").put(body.toRequestBody(json)) }
    }

    /** Equipe do dia (supervisor, gestor e administrador). */
    suspend fun myWeek(start: String?): WeekSchedule =
        parse(WeekSchedule.serializer(), authorized { it.url("$baseUrl/mobile/my-week" + (start?.let { s -> "?start=$s" } ?: "")).get() })

    /** Indicadores da aba Gestão (supervisor, gestor, administrador e TST). */
    suspend fun managerPanel(): ManagerPanel = parse(ManagerPanel.serializer(), authorized { it.url("$baseUrl/mobile/gestao/painel").get() })

    suspend fun managerInspections(days: Int, onlyProblems: Boolean): List<InspectionRow> =
        parse(kotlinx.serialization.builtins.ListSerializer(InspectionRow.serializer()), authorized { it.url("$baseUrl/mobile/gestao/inspecoes?dias=$days&problemas=${if (onlyProblems) 1 else 0}").get() })
    suspend fun managerInspection(id: String): ManagerInspection = parse(ManagerInspection.serializer(), authorized { it.url("$baseUrl/mobile/gestao/inspecoes/$id").get() })

    suspend fun managerFuel(): ManagerFuel = parse(ManagerFuel.serializer(), authorized { it.url("$baseUrl/mobile/gestao/abastecimentos").get() })

    suspend fun managerExpirations(): ManagerExpirations = parse(ManagerExpirations.serializer(), authorized { it.url("$baseUrl/mobile/gestao/vencimentos").get() })

    suspend fun vehicleDetail(id: String): VehicleDetail = parse(VehicleDetail.serializer(), authorized { it.url("$baseUrl/mobile/gestao/veiculos/$id").get() })

    suspend fun teamPerformance(days: Int): TeamPerformance = parse(TeamPerformance.serializer(), authorized { it.url("$baseUrl/mobile/gestao/desempenho?dias=$days").get() })

    suspend fun passengerRatings(): PassengerRatings = parse(PassengerRatings.serializer(), authorized { it.url("$baseUrl/mobile/gestao/avaliacoes").get() })

    suspend fun treatRating(id: String, payload: RatingTreatment) {
        val body = AppJson.encodeToString(RatingTreatment.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/avaliacoes/$id").patch(body.toRequestBody(json)) }
    }

    suspend fun maintenanceOverview(): MaintenanceOverview = parse(MaintenanceOverview.serializer(), authorized { it.url("$baseUrl/mobile/gestao/manutencao").get() })

    suspend fun suggestionList(): SuggestionList = parse(SuggestionList.serializer(), authorized { it.url("$baseUrl/mobile/gestao/sugestoes").get() })

    suspend fun handleSuggestion(id: String, payload: SuggestionAction) {
        val body = AppJson.encodeToString(SuggestionAction.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/sugestoes/$id").patch(body.toRequestBody(json)) }
    }

    suspend fun routeHistory(days: Int, status: String): RouteHistory =
        parse(RouteHistory.serializer(), authorized { it.url("$baseUrl/mobile/gestao/rotas?dias=$days&situacao=$status").get() })

    suspend fun fixLegKm(id: String, payload: FixLegKmPayload) {
        val body = AppJson.encodeToString(FixLegKmPayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/rotas/$id/km").put(body.toRequestBody(json)) }
    }

    suspend fun fixMileage(id: String, payload: FixMileagePayload) {
        val body = AppJson.encodeToString(FixMileagePayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/veiculos/$id/km").put(body.toRequestBody(json)) }
    }

    suspend fun schedulePublication(month: String): SchedulePublication =
        parse(SchedulePublication.serializer(), authorized { it.url("$baseUrl/mobile/gestao/escala/publicacao?month=$month").get() })

    suspend fun setSchedulePublication(month: String, published: Boolean): SchedulePublication {
        val body = AppJson.encodeToString(SchedulePublicationPayload.serializer(), SchedulePublicationPayload(month, published))
        return parse(SchedulePublication.serializer(), authorized { it.url("$baseUrl/mobile/gestao/escala/publicacao").put(body.toRequestBody(json)) })
    }

    suspend fun coverCandidates(day: String, start: String?, end: String?): CoverList {
        val query = "dia=$day" + (start?.let { "&inicio=$it" } ?: "") + (end?.let { "&fim=$it" } ?: "")
        return parse(CoverList.serializer(), authorized { it.url("$baseUrl/mobile/gestao/cobrir?$query").get() })
    }

    suspend fun recordMaintenance(payload: MaintenanceRecordPayload) {
        val body = AppJson.encodeToString(MaintenanceRecordPayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/manutencao/registro").post(body.toRequestBody(json)) }
    }

    suspend fun editLeg(id: String, payload: LegEditPayload) {
        val body = AppJson.encodeToString(LegEditPayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/rotas/$id").put(body.toRequestBody(json)) }
    }

    suspend fun closeLeg(id: String, payload: CloseLegPayload) {
        val body = AppJson.encodeToString(CloseLegPayload.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/rotas/$id/fechar").put(body.toRequestBody(json)) }
    }

    /** Chamada às rotas de administração do gestor (mobile/gestao/...): devolve o texto da resposta. */
    suspend fun gestao(method: String, path: String, body: String? = null): String = authorized {
        val payload = body?.toRequestBody(json) ?: if (method == "GET" || method == "DELETE") null else "{}".toRequestBody(json)
        it.url("$baseUrl/mobile/gestao/$path").method(method, payload)
    }

    suspend fun people(): PeopleList = parse(PeopleList.serializer(), authorized { it.url("$baseUrl/mobile/gestao/colaboradores").get() })

    suspend fun vehicleKm(days: Int): VehicleKmReport = parse(VehicleKmReport.serializer(), authorized { it.url("$baseUrl/mobile/gestao/km-veiculos?dias=$days").get() })

    suspend fun managerFleet(): FleetList = parse(FleetList.serializer(), authorized { it.url("$baseUrl/mobile/gestao/frota").get() })

    suspend fun dayMovement(): DayMovement = parse(DayMovement.serializer(), authorized { it.url("$baseUrl/mobile/gestao/dia").get() })

    /** Semana da equipe para editar a escala. */
    suspend fun scheduleWeek(start: String?): ScheduleWeek =
        parse(ScheduleWeek.serializer(), authorized { it.url("$baseUrl/mobile/gestao/escala" + (start?.let { s -> "?start=$s" } ?: "")).get() })

    suspend fun saveScheduleDay(payload: ScheduleSave) {
        val body = AppJson.encodeToString(ScheduleSave.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/escala").put(body.toRequestBody(json)) }
    }

    suspend fun markScheduleDay(payload: ScheduleMark) {
        val body = AppJson.encodeToString(ScheduleMark.serializer(), payload)
        authorized { it.url("$baseUrl/mobile/gestao/escala/marca").put(body.toRequestBody(json)) }
    }

    /** NCs para tratar (ACTIVE ou RESOLVED). */
    suspend fun managerNcs(status: String): ManagerNcList =
        parse(ManagerNcList.serializer(), authorized { it.url("$baseUrl/mobile/gestao/ncs?status=$status").get() })

    suspend fun managerNc(id: String): ManagerNcDetail =
        parse(ManagerNcDetail.serializer(), authorized { it.url("$baseUrl/mobile/gestao/ncs/$id").get() })

    /** Foto da tratativa (JPEG reduzido no celular). Devolve o endereço para o registro. */
    suspend fun managerNcPhoto(file: File): String {
        val text = authorized {
            val body: RequestBody = MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("file", "foto.jpg", file.asRequestBody("image/jpeg".toMediaType()))
                .build()
            it.url("$baseUrl/mobile/gestao/ncs/photos").post(body)
        }
        return parse(PhotoResponse.serializer(), text).photoUrl
    }

    suspend fun managerNcAction(id: String, payload: NcActionPayload): ManagerNcDetail {
        val body = AppJson.encodeToString(NcActionPayload.serializer(), payload)
        return parse(ManagerNcDetail.serializer(), authorized { it.url("$baseUrl/mobile/gestao/ncs/$id/actions").post(body.toRequestBody(json)) })
    }

    suspend fun vehicleStatus(id: String, status: String): VehicleStatusResult {
        val body = AppJson.encodeToString(VehicleStatusPayload.serializer(), VehicleStatusPayload(status))
        return parse(VehicleStatusResult.serializer(), authorized { it.url("$baseUrl/mobile/gestao/vehicles/$id/status").post(body.toRequestBody(json)) })
    }

    suspend fun pendingExtraShifts(): List<PendingExtraShift> =
        parse(kotlinx.serialization.builtins.ListSerializer(PendingExtraShift.serializer()), authorized { it.url("$baseUrl/mobile/gestao/extra-shifts").get() })

    suspend fun decideExtraShift(id: String, confirm: Boolean, decision: ExtraShiftDecision) {
        val body = AppJson.encodeToString(ExtraShiftDecision.serializer(), decision)
        authorized { it.url("$baseUrl/mobile/gestao/extra-shifts/$id/${if (confirm) "confirm" else "reject"}").post(body.toRequestBody(json)) }
    }

    /** Ficha de um motorista da equipe. */
    suspend fun teamDriver(id: String): TeamDriverDetail = parse(TeamDriverDetail.serializer(), authorized { it.url("$baseUrl/mobile/team/driver/$id").get() })

    suspend fun team(): TeamDay = parse(TeamDay.serializer(), authorized { it.url("$baseUrl/mobile/team").get() })

    /** Destinos recentes e inspeções de hoje do motorista (para retomar a rota em outro celular). */
    suspend fun myDay(): MyDay = parse(MyDay.serializer(), authorized { it.url("$baseUrl/routes/my-day").get() })

    suspend fun vehicleNcs(vehicleId: String): List<OpenNc> =
        parse(
            kotlinx.serialization.builtins.ListSerializer(OpenNc.serializer()),
            authorized { it.url("$baseUrl/mobile/vehicles/$vehicleId/ncs").get() },
        )

    suspend fun uploadPhoto(file: File): String = parse(PhotoResponse.serializer(), upload(file, "checklists/photos")).photoUrl

    /** Foto do visor ou assinatura do bafômetro: área protegida. Devolve a chave, não um endereço. */
    suspend fun uploadBreathPhoto(file: File): String = parse(BreathPhotoResponse.serializer(), upload(file, "mobile/breath-tests/photos")).photoKey

    /** Teste de bafômetro. A API grava pelo clientId: reenviar não duplica. */
    suspend fun breathTest(payload: BreathTestPayload): BreathTestResult {
        val body = AppJson.encodeToString(BreathTestPayload.serializer(), payload)
        return parse(BreathTestResult.serializer(), authorized { it.url("$baseUrl/mobile/breath-tests").post(body.toRequestBody(json)) })
    }

    private suspend fun upload(file: File, path: String): String = authorized {
        val body: RequestBody = MultipartBody.Builder().setType(MultipartBody.FORM)
            // Foto da câmera é JPEG; a assinatura é PNG.
            .addFormDataPart(
                "file",
                if (file.extension.equals("png", true)) "assinatura.png" else "foto.jpg",
                file.asRequestBody((if (file.extension.equals("png", true)) "image/png" else "image/jpeg").toMediaType()),
            )
            .build()
        it.url("$baseUrl/$path").post(body)
    }

    /** Envia trechos da rota. A API grava pelo clientId: reenviar o mesmo trecho não duplica. */
    suspend fun routeSync(legs: List<RouteLegPayload>): List<RouteSyncResult> {
        val body = AppJson.encodeToString(RouteSyncRequest.serializer(), RouteSyncRequest(legs))
        val text = authorized { it.url("$baseUrl/routes/sync").post(body.toRequestBody(json)) }
        return parse(RouteSyncResponse.serializer(), text).results
    }

    /** Avisos de NC desde [since] (ISO). Sem [since], só a hora do servidor (para começar a contar). */
    /** Avisos do gestor desde [since] (sem ele, só a hora do servidor). */
    suspend fun managerAlerts(since: String?): ManagerAlerts =
        parse(ManagerAlerts.serializer(), authorized { it.url("$baseUrl/mobile/gestao/alerts" + (since?.let { s -> "?since=" + java.net.URLEncoder.encode(s, "UTF-8") } ?: "")).get() })

    suspend fun alerts(since: String?): AlertsResponse =
        parse(AlertsResponse.serializer(), authorized { it.url("$baseUrl/mobile/alerts" + (since?.let { s -> "?since=" + java.net.URLEncoder.encode(s, "UTF-8") } ?: "")).get() })

    /** Aviso de trabalho fora da escala (folga e chamado para trabalhar). Repetir só atualiza o aviso de hoje. */
    suspend fun extraShift(payload: ExtraShiftPayload): ExtraShiftResult {
        val body = AppJson.encodeToString(ExtraShiftPayload.serializer(), payload)
        return parse(ExtraShiftResult.serializer(), authorized { it.url("$baseUrl/mobile/extra-shifts").post(body.toRequestBody(json)) })
    }

    /** Relato de avaria (abre NC). A API grava pelo clientId: reenviar não duplica. */
    suspend fun damageReport(payload: DamageReportPayload): FieldReportResult {
        val body = AppJson.encodeToString(DamageReportPayload.serializer(), payload)
        return parse(FieldReportResult.serializer(), authorized { it.url("$baseUrl/mobile/damage-reports").post(body.toRequestBody(json)) })
    }

    /** Abastecimento. A API grava pelo clientId: reenviar não duplica. */
    suspend fun fuelRecord(payload: FuelRecordPayload): FieldReportResult {
        val body = AppJson.encodeToString(FuelRecordPayload.serializer(), payload)
        return parse(FieldReportResult.serializer(), authorized { it.url("$baseUrl/mobile/fuel-records").post(body.toRequestBody(json)) })
    }

    suspend fun sync(payloads: List<SubmitPayload>): List<SyncResult> {
        val body = AppJson.encodeToString(SyncRequest.serializer(), SyncRequest(payloads))
        val text = authorized { it.url("$baseUrl/checklists/sync").post(body.toRequestBody(json)) }
        return parse(SyncResponse.serializer(), text).results
    }

    /** Chamada com o token; se ele venceu, renova e tenta de novo uma vez. */
    private suspend fun authorized(build: (Request.Builder) -> Request.Builder): String {
        suspend fun send(): Pair<Int, String> {
            val session = sessions.current() ?: throw SessionEndedException("Entre no aplicativo.")
            val request = build(Request.Builder())
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("X-Device-Info", deviceInfo)
                .header("Accept", "application/json")
                .build()
            return call(request)
        }
        var (code, text) = send()
        if (code == 401) {
            refresh()
            val retry = send()
            code = retry.first
            text = retry.second
        }
        if (code == 401) {
            sessions.save(null)
            throw SessionEndedException(messageFrom(text, "Sua sessão terminou. Entre de novo."))
        }
        if (code == 403 && codeFrom(text) == PASSWORD_CHANGE_REQUIRED) {
            // Senha provisória no servidor: abre a tela de definir a senha (em vez de só mostrar o aviso em cada tela).
            sessions.current()?.let { if (!it.user.mustChangePassword) sessions.save(it.copy(user = it.user.copy(mustChangePassword = true))) }
        }
        if (code !in 200..299) throw errorFrom(code, text)
        return text
    }

    /** Uma renovação por vez: o servidor encerra a sessão se o mesmo refresh token for usado duas vezes. */
    private suspend fun refresh() {
        val before = sessions.current() ?: throw SessionEndedException("Entre no aplicativo.")
        refreshLock.withLock {
            val current = sessions.current() ?: throw SessionEndedException("Entre no aplicativo.")
            if (current.accessToken != before.accessToken) return // outra chamada já renovou
            val body = """{"refreshToken":${JsonPrimitive(current.refreshToken)}}"""
            val (code, text) = call(Request.Builder().url("$baseUrl/auth/refresh").post(body.toRequestBody(json)).build())
            if (code == 401 || code == 403) {
                sessions.save(null)
                throw SessionEndedException(messageFrom(text, "Sua sessão terminou. Entre de novo."))
            }
            if (code !in 200..299) throw errorFrom(code, text)
            sessions.save(parse(TokenResponse.serializer(), text).toSession())
        }
    }

    private suspend fun call(request: Request): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            client.newCall(request).execute().use { response: Response -> response.code to (response.body?.string() ?: "") }
        } catch (e: IOException) {
            throw ApiException("Sem conexão com o servidor. Confira a internet e tente de novo.", 0, offline = true)
        }
    }

    private fun errorFrom(code: Int, text: String): ApiException = when {
        // Servidor com problema: trata como "sem conexão" para a inspeção ficar na fila e ser reenviada.
        code >= 500 -> ApiException("O servidor está com instabilidade. Tente de novo em instantes.", code, offline = true)
        code == 429 -> ApiException(messageFrom(text, "Muitas tentativas. Aguarde alguns minutos."), code)
        else -> ApiException(messageFrom(text, "Erro $code."), code, errorCode = codeFrom(text))
    }

    companion object {
        /** Código da API quando a senha ainda é provisória. */
        const val PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED"

        /** Aviso quando a resposta não é da API (Wi-Fi com página de login, proxy, servidor fora do ar). */
        const val UNEXPECTED_RESPONSE =
            "O servidor não respondeu como esperado. Se estiver num Wi-Fi que pede login (posto, hotel, pátio), " +
                "entre nele pelo navegador ou use os dados móveis. Suas inspeções continuam guardadas."

        /**
         * Lê a resposta da API. Se não for o JSON esperado (por exemplo, a página HTML de um Wi-Fi
         * com login, que responde 200), vira "sem conexão": a inspeção fica na fila e o envio tenta
         * de novo depois, em vez de o erro de leitura escapar e fechar o aplicativo.
         */
        fun <T> parse(deserializer: DeserializationStrategy<T>, text: String): T = try {
            AppJson.decodeFromString(deserializer, text)
        } catch (e: SerializationException) {
            throw ApiException(UNEXPECTED_RESPONSE, 0, offline = true)
        } catch (e: IllegalArgumentException) {
            throw ApiException(UNEXPECTED_RESPONSE, 0, offline = true)
        }

        /** Mensagem de erro da API (NestJS devolve texto ou lista em "message"). */
        /** Código do erro da API ({ "code": "PASSWORD_REQUIRED" }), quando houver. */
        fun codeFrom(text: String): String? = try {
            ((AppJson.parseToJsonElement(text) as? JsonObject)?.get("code") as? JsonPrimitive)?.contentOrNull
        } catch (_: Exception) {
            null
        }

        fun messageFrom(text: String, fallback: String): String = try {
            when (val message = (AppJson.parseToJsonElement(text) as? JsonObject)?.get("message")) {
                is JsonArray -> message.mapNotNull { it.jsonPrimitive.contentOrNull?.takeIf(String::isNotBlank) }
                    .joinToString("\n").ifBlank { fallback }
                is JsonPrimitive -> message.contentOrNull?.takeIf(String::isNotBlank) ?: fallback
                else -> fallback
            }
        } catch (_: Exception) {
            fallback
        }

        private fun TokenResponse.toSession() = Session(accessToken, refreshToken, user)
    }
}
