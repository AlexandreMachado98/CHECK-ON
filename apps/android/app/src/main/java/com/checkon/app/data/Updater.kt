package com.checkon.app.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Atualizador dentro do app: procura nas releases do GitHub uma versão mais nova, baixa o APK assinado
 * e abre o instalador do Android. O Android só aceita se o APK tiver a mesma assinatura do app instalado,
 * então os dados e o login continuam (não precisa desinstalar).
 */
class Updater(private val context: Context) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()
    private val dir get() = File(context.cacheDir, "updates")

    /** Versão nova disponível, ou null (atualizado, sem internet ou GitHub fora do ar: tenta na próxima). */
    suspend fun check(currentCode: Int): AppUpdate? = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(RELEASES_URL)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "CHECK-ON-app")
            .build()
        try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@withContext null
                val text = response.body?.string() ?: return@withContext null
                UpdateRules.latest(AppJson.decodeFromString(ListSerializer(Release.serializer()), text), currentCode)
            }
        } catch (e: IOException) {
            null
        } catch (e: kotlinx.serialization.SerializationException) {
            null
        }
    }

    /** Baixa o APK para a pasta temporária do app. [onProgress] vai de 0 a 1. Falha: IOException. */
    suspend fun download(update: AppUpdate, onProgress: (Float) -> Unit): File = withContext(Dispatchers.IO) {
        dir.mkdirs()
        dir.listFiles()?.forEach { it.delete() } // só a versão mais nova fica guardada
        val target = File(dir, "checkon-${update.versionName}.apk")
        val request = Request.Builder().url(update.url).header("User-Agent", "CHECK-ON-app").build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("Download recusado (${response.code}).")
            val body = response.body ?: throw IOException("Download vazio.")
            val total = if (update.size > 0) update.size else body.contentLength()
            var done = 0L
            body.byteStream().use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        done += read
                        onProgress(UpdateRules.progress(done, total))
                    }
                }
            }
            if (!UpdateRules.complete(target.length(), update.size)) {
                target.delete()
                throw IOException("Download incompleto.")
            }
        }
        target
    }

    /** O Android já deixa este app instalar atualizações? (Na 1ª vez pede a permissão "instalar apps desta fonte".) */
    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Tela do Android para permitir que o app instale a atualização. */
    fun permissionIntent(): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))

    /** Abre o instalador do Android com o APK baixado. */
    fun installIntent(apk: File): Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", apk)
        return Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    companion object {
        /** Releases do repositório público do app (o CI publica uma por versão, com o APK assinado). */
        const val RELEASES_URL = "https://api.github.com/repos/AlexandreMachado98/CHECK-ON/releases?per_page=15"
    }
}
