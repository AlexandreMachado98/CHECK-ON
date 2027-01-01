package com.checkon.app.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File

/** Junta API, dados do celular e fotos. Uma instância para o app inteiro (CheckOnApp.repository). */
class Repository(
    val sessions: SessionStore,
    private val api: Api,
    private val store: LocalStore,
    val photos: Photos,
) {
    /** Administração pelo app do gestor (acesso, cadastros, escala automática...). */
    val admin = ManagerAdminApi(api)

    private val _queue = MutableStateFlow<List<QueuedInspection>>(emptyList())
    val queue: StateFlow<List<QueuedInspection>> = _queue
    private val _syncing = MutableStateFlow(false)
    val syncing: StateFlow<Boolean> = _syncing
    private val _syncProgress = MutableStateFlow<SyncProgress?>(null)
    /** Fotos enviadas / total durante o envio; null fora do envio ou sem fotos. */
    val syncProgress: StateFlow<SyncProgress?> = _syncProgress
    private val _history = MutableStateFlow<List<SentInspection>>(emptyList())
    /** Últimas inspeções aceitas pelo servidor, deste celular (mais recentes primeiro). */
    val history: StateFlow<List<SentInspection>> = _history
    private val _lastSync = MutableStateFlow<SyncSummary?>(null)
    val lastSync: StateFlow<SyncSummary?> = _lastSync
    private val syncLock = Mutex()
    private val _routes = MutableStateFlow<List<RouteLeg>>(emptyList())
    /** Trechos da rota deste celular, em ordem: o em andamento, os não enviados e os últimos enviados. */
    val routes: StateFlow<List<RouteLeg>> = _routes
    private val routeLock = Mutex()
    private val _fieldReports = MutableStateFlow<List<FieldReport>>(emptyList())
    /** Relatos de avaria e abastecimentos ainda no celular (não enviados ou recusados). */
    val fieldReports: StateFlow<List<FieldReport>> = _fieldReports
    private val _breathLog = MutableStateFlow<List<BreathMoment>>(emptyList())
    /** Testes de bafômetro feitos neste celular nas últimas 48 h. */
    val breathLog: StateFlow<List<BreathMoment>> = _breathLog
    private val fieldLock = Mutex()

    private fun userId(): String? = sessions.current()?.user?.id

    /**
     * Mostra na tela só se ainda é a mesma pessoa: um envio que termina depois de sair e outra pessoa entrar
     * (celular compartilhado) grava no arquivo de quem enviou, mas não mistura os dados na tela de quem entrou.
     */
    private fun <T> MutableStateFlow<T>.setFor(id: String, value: T) {
        if (userId() == id) this.value = value
    }

    suspend fun changePassword(currentPassword: String, newPassword: String): Session = api.changePassword(currentPassword, newPassword)

    suspend fun login(companyCode: String, matricula: String, password: String? = null): Session {
        val session = api.appLogin(companyCode, matricula, password)
        sessions.lastCompanyCode = companyCode
        reloadQueue()
        return session
    }

    /** Sai do app. A fila continua guardada e é enviada quando a mesma pessoa entrar de novo. */
    suspend fun logout() {
        api.logout()
        _queue.value = emptyList()
        _history.value = emptyList()
        _routes.value = emptyList()
        _fieldReports.value = emptyList()
        _breathLog.value = emptyList()
    }

    suspend fun reloadQueue() {
        val id = userId() ?: return
        _queue.setFor(id, store.readQueue(id))
        _history.setFor(id, store.readHistory(id))
        _routes.setFor(id, store.readRoutes(id))
        _fieldReports.setFor(id, store.readFieldReports(id))
        _breathLog.setFor(id, store.readBreath(id))
    }

    suspend fun cachedBootstrap(): Bootstrap? = userId()?.let { store.readBootstrap(it) }

    suspend fun downloadBootstrap(): Bootstrap {
        val id = userId() ?: throw SessionEndedException("Entre no aplicativo.")
        val data = api.bootstrap().copy(downloadedAt = System.currentTimeMillis())
        // Sem espaço, só não fica guardado para usar sem internet: os dados novos valem nesta sessão.
        try {
            store.saveBootstrap(id, data)
        } catch (e: java.io.IOException) {
            // segue com os dados em memória
        }
        return data
    }

    suspend fun vehicleNcs(vehicleId: String): List<OpenNc> = api.vehicleNcs(vehicleId)

    /** Histórico de inspeções do motorista (servidor). A 1ª página fica guardada para ver sem internet. Falha: ApiException. */
    suspend fun myInspections(cursor: String?): MyInspectionPage {
        val page = api.myInspections(cursor)
        val id = userId()
        if (cursor == null && id != null) {
            try {
                store.saveMyInspections(id, page)
            } catch (e: java.io.IOException) {
                // sem espaço: só não guarda para ver sem internet
            }
        }
        return page
    }

    /** Equipe do dia (com internet); guarda a última para ver sem internet. */
    suspend fun team(): TeamDay {
        val team = api.team().copy(downloadedAt = System.currentTimeMillis())
        userId()?.let { id -> runCatching { store.saveTeam(id, team) } }
        return team
    }

    // Frota, movimento do dia, escala e tratativas da gestão (precisam de internet).
    suspend fun managerFleet() = api.managerFleet()
    suspend fun people() = api.people()
    suspend fun vehicleKm(days: Int) = api.vehicleKm(days)
    suspend fun maintenanceOverview() = api.maintenanceOverview()
    suspend fun suggestionList() = api.suggestionList()
    suspend fun handleSuggestion(id: String, payload: SuggestionAction) = api.handleSuggestion(id, payload)
    suspend fun closeLeg(id: String, payload: CloseLegPayload) = api.closeLeg(id, payload)
    suspend fun schedulePublication(month: String) = api.schedulePublication(month)
    suspend fun setSchedulePublication(month: String, published: Boolean) = api.setSchedulePublication(month, published)
    suspend fun coverCandidates(day: String, start: String?, end: String?) = api.coverCandidates(day, start, end)
    suspend fun recordMaintenance(payload: MaintenanceRecordPayload) = api.recordMaintenance(payload)
    suspend fun editLeg(id: String, payload: LegEditPayload) = api.editLeg(id, payload)
    suspend fun routeHistory(days: Int, status: String) = api.routeHistory(days, status)
    suspend fun fixLegKm(id: String, payload: FixLegKmPayload) = api.fixLegKm(id, payload)
    suspend fun fixMileage(id: String, payload: FixMileagePayload) = api.fixMileage(id, payload)
    suspend fun vehicleDetail(id: String) = api.vehicleDetail(id)
    suspend fun teamPerformance(days: Int) = api.teamPerformance(days)
    suspend fun passengerRatings() = api.passengerRatings()
    suspend fun treatRating(id: String, payload: RatingTreatment) = api.treatRating(id, payload)
    suspend fun managerInspection(id: String) = api.managerInspection(id)
    suspend fun managerInspections(days: Int, onlyProblems: Boolean) = api.managerInspections(days, onlyProblems)
    suspend fun managerFuel() = api.managerFuel()
    suspend fun managerExpirations() = api.managerExpirations()
    suspend fun dayMovement() = api.dayMovement()
    suspend fun scheduleWeek(start: String?) = api.scheduleWeek(start)
    suspend fun saveScheduleDay(payload: ScheduleSave) = api.saveScheduleDay(payload)
    suspend fun markScheduleDay(payload: ScheduleMark) = api.markScheduleDay(payload)
    suspend fun managerNcs(status: String) = api.managerNcs(status)
    suspend fun managerNc(id: String) = api.managerNc(id)
    suspend fun managerNcPhoto(path: String) = api.managerNcPhoto(java.io.File(path))
    suspend fun managerNcAction(id: String, payload: NcActionPayload) = api.managerNcAction(id, payload)
    suspend fun vehicleStatus(id: String, status: String) = api.vehicleStatus(id, status)
    suspend fun pendingExtraShifts() = api.pendingExtraShifts()
    suspend fun decideExtraShift(id: String, confirm: Boolean, decision: ExtraShiftDecision) = api.decideExtraShift(id, confirm, decision)

    /** Ficha de um motorista (precisa de internet). */
    suspend fun teamDriver(id: String): TeamDriverDetail = api.teamDriver(id)

    suspend fun cachedTeam(): TeamDay? = userId()?.let { store.readTeam(it) }

    /** Avisa o gestor que foi chamado para trabalhar hoje (precisa de internet: o gestor precisa saber na hora). */
    suspend fun declareExtraShift(authorizerId: String, reason: String, workFrontId: String?, note: String?): ExtraShiftResult =
        api.extraShift(ExtraShiftPayload(authorizerId, reason, workFrontId, note?.trim()?.takeIf { it.isNotEmpty() }))

    /** Minha semana: busca na API e guarda a última no celular (para ver sem internet). */
    suspend fun myWeek(start: String?): WeekSchedule {
        val fetched = api.myWeek(start)
        // O que o gestor mudou desde a última consulta; os dias novos já ficam guardados, os mudados só no "Entendi".
        val week = userId()?.let { id ->
            runCatching {
                val seen = store.readSeenSchedule(id)
                val changes = WeekChangeRules.changes(seen, fetched)
                store.saveSeenSchedule(id, WeekChangeRules.remember(seen, fetched))
                fetched.copy(changes = changes)
            }.getOrNull()
        } ?: fetched
        // Guarda só a semana atual: sem internet, a tela abre nela, e não numa semana que só foi consultada.
        if (start == null) lastWeek = week
        return week
    }

    /** "Entendi" no aviso de escala alterada: a semana como está agora passa a ser a vista. */
    suspend fun acknowledgeWeek(week: WeekSchedule): WeekSchedule {
        userId()?.let { id -> runCatching { store.saveSeenSchedule(id, WeekChangeRules.acknowledge(store.readSeenSchedule(id), week)) } }
        val clean = week.copy(changes = emptyList())
        if (lastWeek?.from == week.from) lastWeek = clean
        return clean
    }

    /** Última semana vista nesta sessão do app. */
    @Volatile var lastWeek: WeekSchedule? = null
        private set

    /** Supervisor, gestor e administrador veem a equipe do dia no app. */
    fun canSeeTeam(): Boolean = ManagerRules.isManager(sessions.current()?.user?.role)

    /** Indicadores da aba Gestão (precisa de internet; a última consulta fica na memória da tela). */
    suspend fun managerPanel(): ManagerPanel = api.managerPanel().copy(downloadedAt = System.currentTimeMillis())

    /** Histórico guardado no celular (a 1ª página da última consulta com internet). */
    suspend fun cachedMyInspections(): MyInspectionPage? = userId()?.let { store.readMyInspections(it) }

    suspend fun myInspection(id: String): MyInspectionDetail = api.myInspection(id)

    suspend fun setAvatar(avatar: String?) = api.setAvatar(avatar)
    suspend fun reportCrash(report: CrashReport) = api.reportCrash(report)

    suspend fun editInspectionKm(id: String, km: Int, note: String?) = api.editInspectionKm(id, InspectionKmPayload(km, note?.trim()?.takeIf { it.isNotEmpty() }))

    /**
     * Passa a inspeção em andamento para outro veículo (respostas e observações ficam; fotos, km e assinatura saem)
     * e apaga as fotos do veículo anterior. Devolve false se o celular está sem espaço (nada muda).
     */
    suspend fun moveDraft(draft: Draft, vehicle: Vehicle): Boolean {
        if (!saveDraft(Rules.moveDraft(draft, vehicle))) return false
        Rules.draftPhotos(draft).forEach { photos.delete(it) }
        return true
    }

    suspend fun readDraft(): Draft? = userId()?.let { store.readDraft(it) }
    /** Guarda o rascunho. Devolve false se não conseguiu (celular sem espaço), para a tela avisar. */
    suspend fun saveDraft(draft: Draft?): Boolean {
        val id = userId() ?: return true
        return try {
            store.saveDraft(id, draft)
            true
        } catch (e: java.io.IOException) {
            false
        }
    }

    /** Grava um trecho da rota (novo ou o mesmo com a chegada). Devolve false se o celular está sem espaço. */
    suspend fun saveLeg(leg: RouteLeg): Boolean {
        val id = userId() ?: return true
        return try {
            _routes.setFor(id, store.updateRoutes(id) { RouteRules.prune(RouteRules.upsert(it, leg)) })
            true
        } catch (e: java.io.IOException) {
            false
        }
    }

    /** Muda vários destinos de uma vez (correção ou descarte da viagem). Devolve false se o celular está sem espaço. */
    suspend fun changeRoutes(change: (List<RouteLeg>) -> List<RouteLeg>): Boolean {
        val id = userId() ?: return true
        return try {
            _routes.setFor(id, store.updateRoutes(id) { RouteRules.prune(change(it)) })
            true
        } catch (e: java.io.IOException) {
            false
        }
    }

    /** Guarda o relato de avaria ou o abastecimento para enviar. Devolve false se o celular está sem espaço. */
    suspend fun addFieldReport(item: FieldReport): Boolean {
        val id = userId() ?: return true
        return try {
            _fieldReports.setFor(id, store.updateFieldReports(id) { list -> list.filter { it.clientId != item.clientId } + item })
            true
        } catch (e: java.io.IOException) {
            false
        }
    }

    /** Guarda o teste de bafômetro para enviar; ele já vale na hora, com o limite da empresa. false: celular sem espaço. */
    suspend fun addBreathTest(item: FieldReport, limit: Double): Boolean {
        val id = userId() ?: return true
        // Primeiro a situação: se faltar espaço na fila, ela volta atrás e nada fica pela metade.
        val moment = BreathRules.moment(item, limit)
        try {
            _breathLog.setFor(id, store.updateBreath(id) { log -> BreathRules.prune(log, java.time.Instant.now()) + moment })
        } catch (e: java.io.IOException) {
            return false
        }
        if (addFieldReport(item)) return true
        forgetBreath(id, item.clientId)
        return false
    }

    /** Teste que o servidor recusou (ou que não coube no celular) não conta para a situação do motorista. */
    private suspend fun forgetBreath(id: String, clientId: String) {
        try {
            _breathLog.setFor(id, store.updateBreath(id) { log -> log.filter { it.clientId != clientId } })
        } catch (e: java.io.IOException) {
            _breathLog.setFor(id, _breathLog.value.filter { it.clientId != clientId })
        }
    }

    /** Tira da fila (recusado pelo servidor ou desistência) e apaga as fotos. */
    suspend fun discardFieldReport(clientId: String) {
        val id = userId() ?: return
        _fieldReports.setFor(id, store.updateFieldReports(id) { list ->
            list.firstOrNull { it.clientId == clientId }?.localPhotos?.forEach { photos.delete(it) }
            list.filter { it.clientId != clientId }
        })
    }

    /**
     * Envia os relatos de avaria e os abastecimentos, um por vez: primeiro as fotos (guardando cada endereço, para não
     * subir de novo), depois o registro. Enviado: sai do celular com as fotos. true = nada pendente.
     */
    suspend fun syncFieldReports(): Boolean = fieldLock.withLock {
        val id = userId() ?: return true
        for (start in FieldRules.pending(store.readFieldReports(id))) {
            var item = start
            try {
                for (path in FieldRules.photosToUpload(item)) {
                    val file = File(path)
                    if (!file.isFile) {
                        // Foto sumiu do celular (limpeza do sistema): segue sem ela.
                        item = item.copy(localPhotos = item.localPhotos - path)
                        continue
                    }
                    val url = if (item.kind == FieldRules.BAFOMETRO) api.uploadBreathPhoto(file) else api.uploadPhoto(file)
                    item = item.copy(uploaded = item.uploaded + (path to url))
                    val saved = item
                    _fieldReports.setFor(id, store.updateFieldReports(id) { list -> list.map { if (it.clientId == saved.clientId) saved else it } })
                }
                when (item.kind) {
                    FieldRules.AVARIA -> api.damageReport(FieldRules.damagePayload(item))
                    FieldRules.BAFOMETRO -> api.breathTest(BreathRules.payload(item))
                    else -> api.fuelRecord(FieldRules.fuelPayload(item))
                }
                val done = item
                _fieldReports.setFor(id, store.updateFieldReports(id) { list -> list.filter { it.clientId != done.clientId } })
                done.localPhotos.forEach { photos.delete(it) }
            } catch (e: SessionEndedException) {
                throw e
            } catch (e: ApiException) {
                if (e.offline || e.status !in 400..499 || e.status == 408 || e.status == 429) return false
                val message = e.message ?: "O servidor recusou este registro."
                val failed = item
                if (failed.kind == FieldRules.BAFOMETRO) forgetBreath(id, failed.clientId)
                try {
                    _fieldReports.setFor(id, store.updateFieldReports(id) { list -> list.map { if (it.clientId == failed.clientId) failed.copy(error = message) else it } })
                } catch (io: java.io.IOException) {
                    return false
                }
            } catch (e: java.io.IOException) {
                return false
            }
        }
        FieldRules.pending(_fieldReports.value).isEmpty()
    }

    /** Quem está logado (os avisos ficam separados por pessoa). */
    fun currentUserId(): String? = userId()

    /**
     * Avisos que o celular descobre sozinho, sem internet: rota esquecida aberta e veículo em uso sem checklist hoje.
     * Só veículos que o celular conhece (senão não dá para saber se teve checklist).
     */
    suspend fun localAlerts(now: java.time.Instant, zone: java.time.ZoneId): List<LocalAlert> {
        val id = userId() ?: return emptyList()
        val legs = store.readRoutes(id)
        val bootstrap = store.readBootstrap(id)
        val vehicles = bootstrap?.vehicles ?: emptyList()
        val known = vehicles.map { it.id }.toSet()
        val inspected = Rules.inspectedTodayIds(vehicles, store.readQueue(id), store.readHistory(id), sessions.current()?.user?.name, now, zone)
        return listOfNotNull(NotifyRules.forgottenRoute(legs, now)) +
            NotifyRules.missingChecklists(legs.filter { it.vehicleId in known }, inspected, now, zone) +
            VehicleRules.maintenanceAlerts(vehicles, legs, now, zone) +
            listOfNotNull(VehicleRules.cnhAlert(bootstrap?.driver, now.atZone(zone).toLocalDate()))
    }

    /** Avisos de NC desde [since] e a hora do servidor (para a próxima consulta). Sem internet: ApiException. */
    suspend fun serverAlerts(since: String?): AlertsResponse = api.alerts(since)

    /** Supervisor, gestor, administrador e TST: avisos de gestão (null para quem não é gestão). */
    suspend fun managerAlerts(since: String?): ManagerAlerts? = if (canSeeTeam()) api.managerAlerts(since) else null

    /** Tira do celular um trecho que o servidor recusou (a pessoa leu o motivo). */
    suspend fun discardLeg(clientId: String) {
        val id = userId() ?: return
        _routes.setFor(id, store.updateRoutes(id) { legs -> legs.filter { it.clientId != clientId } })
    }

    /**
     * Envia os trechos que o servidor ainda não tem, um por vez e na ordem (um trecho com problema não
     * trava os outros). true = nada pendente; false = falta enviar (sem internet ou erro temporário): tentar depois.
     */
    /**
     * Traz do servidor os destinos recentes e as inspeções de hoje do motorista e junta com o celular: ao trocar de
     * aparelho, a rota em andamento (ou esperando a volta) e o histórico do dia aparecem. Falha de rede: ApiException.
     * Devolve false se o celular está sem espaço para gravar.
     */
    suspend fun syncMyDay(): Boolean = routeLock.withLock {
        val id = userId() ?: return true
        val day = api.myDay()
        try {
            _routes.setFor(id, store.updateRoutes(id) { RouteRules.prune(RouteRules.mergeFromServer(it, day.legs, java.time.Instant.now())) })
            if (day.inspections.isNotEmpty()) {
                _history.setFor(id, store.addHistory(
                    id,
                    day.inspections.map {
                        SentInspection(
                            clientId = it.clientId,
                            vehicleLabel = it.vehicleLabel,
                            templateName = it.templateName,
                            completedAt = it.completedAt,
                            sentAt = runCatching { java.time.Instant.parse(it.completedAt).toEpochMilli() }.getOrDefault(0L),
                            vehicleStatus = it.vehicleStatus,
                            ncsOpened = it.ncsOpened,
                        )
                    },
                ))
            }
        } catch (e: java.io.IOException) {
            return false
        }
        true
    }

    suspend fun syncRoutes(): Boolean = routeLock.withLock {
        val id = userId() ?: return true
        for (leg in RouteRules.pending(store.readRoutes(id))) {
            val payloads = listOf(RouteRules.payload(leg))
            val results = try {
                api.routeSync(payloads)
            } catch (e: SessionEndedException) {
                throw e
            } catch (e: ApiException) {
                if (e.offline || e.status !in 400..499 || e.status == 408 || e.status == 429) return false
                // O servidor recusou por dado inválido: guarda o motivo e segue com os outros trechos.
                try {
                    _routes.setFor(id, store.updateRoutes(id) { RouteRules.reject(it, leg.clientId, e.message ?: "O servidor recusou este destino.") })
                } catch (io: java.io.IOException) {
                    return false
                }
                continue
            }
            try {
                _routes.setFor(id, store.updateRoutes(id) { RouteRules.applyResults(it, payloads, results) })
            } catch (e: java.io.IOException) {
                return false // sem espaço para gravar o resultado: reenvia depois (a API não duplica)
            }
        }
        RouteRules.pending(_routes.value).isEmpty()
    }

    suspend fun enqueue(item: QueuedInspection) {
        val id = userId() ?: return
        _queue.setFor(id, store.updateQueue(id) { queue -> queue.filter { it.clientId != item.clientId } + item })
        // Guarda as respostas (sem fotos) para reaproveitar numa troca de veículo. Sem espaço: só não guarda.
        try {
            store.saveLastAnswers(
                id,
                LastAnswers(
                    templateId = item.payload.templateId,
                    vehicleId = item.payload.vehicleId,
                    vehicleLabel = item.vehicleLabel,
                    completedAt = item.payload.completedAt,
                    answers = item.payload.answers.map { Rules.withoutPhotos(it) },
                ),
            )
        } catch (e: java.io.IOException) {
            // segue sem o reaproveitamento
        }
    }

    /**
     * Na troca de veículo da rota: começa a inspeção do [vehicle] já preenchida com as respostas da última inspeção
     * deste celular (mesmo dia e checklist). Devolve o rascunho criado, ou null (sem respostas para aproveitar, outra
     * inspeção em andamento ou sem espaço): aí o motorista começa pelo caminho normal.
     */
    suspend fun startPrefilled(vehicle: Vehicle, templates: List<Template>): Draft? {
        val id = userId() ?: return null
        if (store.readDraft(id) != null) return null
        val draft = Rules.draftFromLast(
            store.readLastAnswers(id), vehicle, templates, java.time.Instant.now(), java.time.ZoneId.systemDefault(),
            java.util.UUID.randomUUID().toString(),
        ) ?: return null
        return if (saveDraft(draft)) draft else null
    }

    /** Tira da fila uma inspeção recusada pelo servidor (a pessoa leu o motivo e vai refazer). */
    suspend fun discard(clientId: String) {
        val id = userId() ?: return
        _queue.setFor(id, store.updateQueue(id) { queue ->
            queue.firstOrNull { it.clientId == clientId }?.payload?.let { payload ->
                payload.answers.forEach { a -> Rules.localPhotos(a).forEach { photos.delete(it) } }
                photos.delete(payload.signatureLocal)
            }
            queue.filter { it.clientId != clientId }
        })
    }

    /**
     * Refaz uma inspeção recusada: vira o rascunho atual (com as respostas que ainda valem) e sai
     * da fila. Fotos aproveitadas continuam no celular; as outras e a assinatura são apagadas.
     */
    suspend fun redoRejected(clientId: String, template: Template): Draft? {
        val id = userId() ?: return null
        val item = store.readQueue(id).firstOrNull { it.clientId == clientId && it.state == "REJECTED" } ?: return null
        val (draft, dropped) = Rules.draftFromRejected(item, template, java.util.UUID.randomUUID().toString(), java.time.Instant.now(), fileExists = { File(it).isFile })
        // Primeiro grava o rascunho; só depois tira da fila (se o app fechar no meio, nada se perde).
        store.saveDraft(id, draft)
        _queue.setFor(id, store.updateQueue(id) { queue -> queue.filter { it.clientId != clientId } })
        dropped.forEach { photos.delete(it) }
        return draft
    }

    /** Envia a fila. Chamadas ao mesmo tempo esperam o envio em andamento. */
    suspend fun sync(): SyncSummary? = syncLock.withLock {
        val id = userId() ?: return null
        val snapshot = store.readQueue(id)
        if (snapshot.none { it.state == "PENDING" }) {
            _queue.setFor(id, snapshot)
            return SyncSummary(rejected = snapshot.size)
        }
        val snapshotIds = snapshot.map { it.clientId }.toSet()
        _syncing.value = true
        try {
            val engine = SyncEngine(
                uploadPhoto = { path -> api.uploadPhoto(File(path)) },
                postSync = { payloads -> api.sync(payloads) },
                // Grava o resultado sem apagar o que foi salvo ou descartado durante o envio.
                persist = { result ->
                    _queue.setFor(id, store.updateQueue(id) { stored ->
                        val storedIds = stored.map { it.clientId }.toSet()
                        result.filter { it.clientId in storedIds } + stored.filter { it.clientId !in snapshotIds }
                    })
                },
                onProgress = { _syncProgress.value = it },
                fileExists = { File(it).isFile },
            )
            val (_, summary) = try {
                engine.run(snapshot)
            } catch (e: java.io.IOException) {
                // Celular sem espaço para gravar a fila: nada se perde (o que não foi gravado é
                // reenviado na próxima vez; o servidor não duplica a inspeção). Avisa e tenta depois.
                val pending = snapshot.count { it.state == "PENDING" }
                val failed = SyncSummary(pending = pending, error = NO_SPACE_MESSAGE)
                _lastSync.value = failed
                return failed
            }
            if (summary.accepted.isNotEmpty()) {
                // Histórico é só para consulta no celular: sem espaço, fica sem as últimas, mas o envio valeu.
                try {
                    _history.setFor(id, store.addHistory(id, summary.accepted))
                } catch (e: java.io.IOException) {
                    _history.setFor(id, (summary.accepted + _history.value).distinctBy { it.clientId })
                }
            }
            summary.photosToDelete.forEach { photos.delete(it) }
            if (summary.sent > 0) cleanupPhotos()
            _lastSync.value = summary
            return summary
        } finally {
            _syncing.value = false
            _syncProgress.value = null
            _queue.setFor(id, store.readQueue(id))
        }
    }

    /** Apaga as fotos que nenhuma pessoa deste celular usa mais (fila e rascunho de todos, não só de quem enviou). */
    private suspend fun cleanupPhotos() {
        photos.cleanOrphans(store.photosInUse())
    }
}

/** Aviso quando o celular não tem espaço para guardar a fila de envio. */
const val NO_SPACE_MESSAGE =
    "O celular está sem espaço para guardar o andamento do envio. Libere espaço (fotos e vídeos antigos); " +
        "as inspeções continuam guardadas e são enviadas em seguida."
