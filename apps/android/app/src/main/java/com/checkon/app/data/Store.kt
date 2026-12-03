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
            if (text.isNotBlank()) runCatching { file.copyTo(File(file.parentFile, "${file.name}.ilegivel-${System.currentTimeMillis()}")) }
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

    suspend fun readBootstrap(userId: String) = read(file(userId, "bootstrap.json"), Bootstrap.serializer())
    suspend fun saveBootstrap(userId: String, value: Bootstrap) = write(file(userId, "bootstrap.json"), Bootstrap.serializer(), value)

    suspend fun readDraft(userId: String) = read(file(userId, "draft.json"), Draft.serializer())
    suspend fun saveDraft(userId: String, value: Draft?) = write(file(userId, "draft.json"), Draft.serializer(), value)

    /** 1ª página do histórico, para ver sem internet. */
    suspend fun readMyInspections(userId: String) = read(file(userId, "my-inspections.json"), MyInspectionPage.serializer())
    suspend fun saveMyInspections(userId: String, value: MyInspectionPage) = write(file(userId, "my-inspections.json"), MyInspectionPage.serializer(), value)

    suspend fun readLastAnswers(userId: String) = read(file(userId, "last-answers.json"), LastAnswers.serializer())
    suspend fun saveLastAnswers(userId: String, value: LastAnswers) = write(file(userId, "last-answers.json"), LastAnswers.serializer(), value)

    private val historySerializer = ListSerializer(SentInspection.serializer())
    suspend fun readHistory(userId: String): List<SentInspection> = read(file(userId, "history.json"), historySerializer) ?: emptyList()

    /** Acrescenta ao histórico de enviadas (mais recentes primeiro, sem repetir, até [limit]). */
    suspend fun addHistory(userId: String, items: List<SentInspection>, limit: Int = 30): List<SentInspection> = lock.withLock {
        val f = file(userId, "history.json")
        val current = read(f, historySerializer) ?: emptyList()
        val ids = items.map { it.clientId }.toSet()
        val next = (items.sortedByDescending { it.sentAt } + current.filter { it.clientId !in ids }).take(limit)
        write(f, historySerializer, next)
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
}
