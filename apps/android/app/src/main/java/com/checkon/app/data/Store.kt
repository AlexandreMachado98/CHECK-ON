package com.checkon.app.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.io.File

/** Sessão do aplicativo, guardada na área privada do app (o motorista continua conectado sem internet). */
class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("checkon.session", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(load())
    val session: StateFlow<Session?> = state

    fun current(): Session? = state.value

    fun save(session: Session?) {
        prefs.edit().apply {
            if (session == null) remove("session") else putString("session", AppJson.encodeToString(Session.serializer(), session))
        }.apply()
        state.value = session
    }

    var lastCompanyCode: String
        get() = prefs.getString("lastCompanyCode", "") ?: ""
        set(value) = prefs.edit().putString("lastCompanyCode", value).apply()

    private fun load(): Session? = prefs.getString("session", null)?.let {
        runCatching { AppJson.decodeFromString(Session.serializer(), it) }.getOrNull()
    }
}

/**
 * Dados guardados no celular, separados por pessoa (o celular pode ser compartilhado):
 * dados para trabalhar offline, fila de envio e rascunho da inspeção.
 */
class LocalStore(context: Context) {
    private val root = File(context.filesDir, "data")
    private val lock = Mutex()

    private fun file(userId: String, name: String) = File(File(root, userId.filter { it.isLetterOrDigit() || it == '-' }), name)

    private suspend fun <T> read(file: File, serializer: KSerializer<T>): T? = withContext(Dispatchers.IO) {
        if (!file.exists()) return@withContext null
        val text = runCatching { file.readText() }.getOrNull() ?: return@withContext null
        try {
            AppJson.decodeFromString(serializer, text)
        } catch (e: Exception) {
            // Arquivo ilegível: segue como vazio para o app abrir, mas guarda uma cópia antes que a
            // próxima gravação o substitua. Na fila, são inspeções não enviadas: dá para recuperar.
            // No máximo [MAX_BROKEN_COPIES] cópias por arquivo: sem espaço, a gravação seguinte falha e cada leitura
            // faria outra cópia, enchendo o celular.
            val copies = file.parentFile?.listFiles { f -> f.name.startsWith("${file.name}.ilegivel-") }?.size ?: 0
            if (text.isNotBlank() && copies < MAX_BROKEN_COPIES) {
                runCatching { file.copyTo(File(file.parentFile, "${file.name}.ilegivel-${System.currentTimeMillis()}")) }
            }
            null
        }
    }

    private suspend fun <T> write(file: File, serializer: KSerializer<T>, value: T?) = withContext(Dispatchers.IO) {
        if (value == null) {
            file.delete()
            return@withContext
        }
        file.parentFile?.mkdirs()
        // Grava num arquivo temporário e troca: um app fechado no meio não corrompe os dados.
        val temp = File(file.parentFile, file.name + ".tmp")
        java.io.FileOutputStream(temp).use { out ->
            out.write(AppJson.encodeToString(serializer, value).toByteArray())
            // Garante que está no disco antes da troca: sem isso, a bateria acabando logo depois
            // pode deixar o arquivo vazio em alguns celulares (e a fila de envio se perderia).
            out.fd.sync()
        }
        if (!temp.renameTo(file)) {
            file.delete()
            temp.renameTo(file)
        }
    }

    suspend fun readBootstrap(userId: String) = lock.withLock { read(file(userId, "bootstrap.json"), Bootstrap.serializer()) }
    suspend fun saveBootstrap(userId: String, value: Bootstrap) = lock.withLock { write(file(userId, "bootstrap.json"), Bootstrap.serializer(), value) }

    /** Como cada dia da escala estava na última consulta (dia → texto), para avisar o que mudou. */
    private val seenSerializer = MapSerializer(String.serializer(), String.serializer())
    suspend fun readSeenSchedule(userId: String): Map<String, String> = lock.withLock { read(file(userId, "seen-schedule.json"), seenSerializer) ?: emptyMap() }
    suspend fun saveSeenSchedule(userId: String, value: Map<String, String>) = lock.withLock { write(file(userId, "seen-schedule.json"), seenSerializer, value) }

    suspend fun readDraft(userId: String) = lock.withLock { read(file(userId, "draft.json"), Draft.serializer()) }
    suspend fun saveDraft(userId: String, value: Draft?) = lock.withLock { write(file(userId, "draft.json"), Draft.serializer(), value) }

    /** 1ª página do histórico, para ver sem internet. */
    suspend fun readMyInspections(userId: String) = lock.withLock { read(file(userId, "my-inspections.json"), MyInspectionPage.serializer()) }
    suspend fun saveMyInspections(userId: String, value: MyInspectionPage) = lock.withLock { write(file(userId, "my-inspections.json"), MyInspectionPage.serializer(), value) }

    /** Última equipe do dia baixada (supervisor vê sem internet). */
    suspend fun readTeam(userId: String) = lock.withLock { read(file(userId, "team.json"), TeamDay.serializer()) }
    suspend fun saveTeam(userId: String, value: TeamDay) = lock.withLock { write(file(userId, "team.json"), TeamDay.serializer(), value) }

    suspend fun readLastAnswers(userId: String) = lock.withLock { read(file(userId, "last-answers.json"), LastAnswers.serializer()) }
    suspend fun saveLastAnswers(userId: String, value: LastAnswers) = lock.withLock { write(file(userId, "last-answers.json"), LastAnswers.serializer(), value) }

    private val historySerializer = ListSerializer(SentInspection.serializer())
    suspend fun readHistory(userId: String): List<SentInspection> = lock.withLock { read(file(userId, "history.json"), historySerializer) ?: emptyList() }

    /** Acrescenta ao histórico de enviadas (mais recentes primeiro, sem repetir, até [limit]). */
    suspend fun addHistory(userId: String, items: List<SentInspection>, limit: Int = 30): List<SentInspection> = lock.withLock {
        val f = file(userId, "history.json")
        val current = read(f, historySerializer) ?: emptyList()
        val ids = items.map { it.clientId }.toSet()
        val next = (items.sortedByDescending { it.sentAt } + current.filter { it.clientId !in ids }).take(limit)
        write(f, historySerializer, next)
        next
    }

    /**
     * Fotos e assinaturas em uso por QUALQUER pessoa deste celular (fila e rascunho). O celular pode ser compartilhado:
     * a limpeza feita no envio de um motorista não pode apagar a foto da inspeção que outro deixou na fila.
     */
    suspend fun photosInUse(): List<String> = lock.withLock {
        val users = withContext(Dispatchers.IO) { root.listFiles()?.filter { it.isDirectory }?.map { it.name } } ?: emptyList()
        users.flatMap { user ->
            val queue = read(file(user, "outbox.json"), queueSerializer) ?: emptyList()
            val draft = read(file(user, "draft.json"), Draft.serializer())
            val field = read(file(user, "field.json"), fieldSerializer) ?: emptyList()
            queue.flatMap { item -> item.payload.answers.flatMap { Rules.localPhotos(it) } + listOfNotNull(item.payload.signatureLocal) } +
                (draft?.answers?.values?.flatMap { Rules.localPhotos(it) } ?: emptyList()) +
                field.flatMap { it.localPhotos }
        }
    }

    private val fieldSerializer = ListSerializer(FieldReport.serializer())
    suspend fun readFieldReports(userId: String): List<FieldReport> = lock.withLock { read(file(userId, "field.json"), fieldSerializer) ?: emptyList() }

    /** Fila de relatos de avaria e abastecimentos, com exclusividade (salvar e enviar não se atropelam). */
    suspend fun updateFieldReports(userId: String, change: (List<FieldReport>) -> List<FieldReport>): List<FieldReport> =
        lock.withLock {
            val f = file(userId, "field.json")
            val next = change(read(f, fieldSerializer) ?: emptyList())
            write(f, fieldSerializer, next)
            next
        }

    private val breathSerializer = ListSerializer(BreathMoment.serializer())
    suspend fun readBreath(userId: String): List<BreathMoment> = lock.withLock { read(file(userId, "breath.json"), breathSerializer) ?: emptyList() }

    /** Testes de bafômetro feitos neste celular: valem na hora, antes de o servidor confirmar. */
    suspend fun updateBreath(userId: String, change: (List<BreathMoment>) -> List<BreathMoment>): List<BreathMoment> =
        lock.withLock {
            val f = file(userId, "breath.json")
            val next = change(read(f, breathSerializer) ?: emptyList())
            write(f, breathSerializer, next)
            next
        }

    private val routesSerializer = ListSerializer(RouteLeg.serializer())
    suspend fun readRoutes(userId: String): List<RouteLeg> = lock.withLock { read(file(userId, "routes.json"), routesSerializer) ?: emptyList() }

    /** Alteração dos trechos da rota com exclusividade (salvar e enviar não se atropelam). */
    suspend fun updateRoutes(userId: String, change: (List<RouteLeg>) -> List<RouteLeg>): List<RouteLeg> =
        lock.withLock {
            val f = file(userId, "routes.json")
            val next = change(read(f, routesSerializer) ?: emptyList())
            write(f, routesSerializer, next)
            next
        }

    private val queueSerializer = ListSerializer(QueuedInspection.serializer())
    suspend fun readQueue(userId: String): List<QueuedInspection> = lock.withLock { read(file(userId, "outbox.json"), queueSerializer) ?: emptyList() }

    /** Alteração da fila com exclusividade: salvar, descartar e sincronizar não se atropelam. */
    suspend fun updateQueue(userId: String, change: (List<QueuedInspection>) -> List<QueuedInspection>): List<QueuedInspection> =
        lock.withLock {
            val f = file(userId, "outbox.json")
            val next = change(read(f, queueSerializer) ?: emptyList())
            write(f, queueSerializer, next)
            next
        }

    private companion object {
        const val MAX_BROKEN_COPIES = 3
    }
}
