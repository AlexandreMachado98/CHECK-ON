package com.checkon.app.data

import android.content.Context
import kotlinx.serialization.Serializable

/** Fechamento inesperado guardado no celular até poder ser enviado para "Erros do sistema". */
@Serializable
data class CrashReport(val message: String, val detail: String, val where: String, val appVersion: String, val at: Long)

/** Corpo de POST /errors/client. */
@Serializable
data class ClientErrorPayload(val source: String = "APP", val message: String, val detail: String? = null, val path: String? = null, val appVersion: String? = null)

/** Regras do relato de fechamento: sem nada pessoal, só a mensagem técnica e o rastro. */
object CrashRules {
    /** Mensagem curta: tipo do erro + mensagem (até 500 caracteres). */
    fun message(error: Throwable): String = "${error.javaClass.simpleName}: ${error.message ?: "sem mensagem"}".take(500)

    /** Rastro do erro (até 8000 caracteres). */
    fun detail(error: Throwable): String = error.stackTraceToString().take(8000)

    /** Onde aconteceu: a primeira linha do rastro que é do próprio app. */
    fun where(error: Throwable): String =
        error.stackTrace.firstOrNull { it.className.startsWith("com.checkon") }?.let { "${it.className.substringAfterLast('.')}.${it.methodName}" } ?: "app"
}

/**
 * Guarda o erro quando o app fecha sozinho (crash) e manda na próxima abertura com internet.
 * Guarda só o último: se fechar várias vezes seguidas pelo mesmo motivo, basta um relato.
 */
class CrashReporter(context: Context, private val appVersion: String) {
    private val prefs = context.getSharedPreferences("checkon.crash", Context.MODE_PRIVATE)

    /** Liga no início do app: registra o erro e deixa o Android encerrar o app como faria normalmente. */
    fun install() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try {
                val report = CrashReport(CrashRules.message(error), CrashRules.detail(error), CrashRules.where(error), appVersion, System.currentTimeMillis())
                // commit (não apply): o processo vai morrer logo em seguida.
                prefs.edit().putString(KEY, AppJson.encodeToString(CrashReport.serializer(), report)).commit()
            } catch (_: Throwable) {
                // Registrar o erro nunca pode impedir o app de encerrar.
            }
            previous?.uncaughtException(thread, error)
        }
    }

    fun pending(): CrashReport? = prefs.getString(KEY, null)?.let { runCatching { AppJson.decodeFromString(CrashReport.serializer(), it) }.getOrNull() }

    fun clear() {
        prefs.edit().remove(KEY).apply()
    }

    private companion object {
        const val KEY = "pending"
    }
}
