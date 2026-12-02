package com.checkon.app.data

import android.content.Context
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import com.checkon.app.BuildConfig
import kotlinx.serialization.Serializable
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

    /**
     * Procura versão nova. Pergunta primeiro à API do CHECK-ON (que consulta o GitHub e guarda a resposta por alguns
     * minutos: muitos celulares na mesma rede não esbarram no limite do GitHub); se a API não responder, vai direto
     * ao GitHub.
     */
    suspend fun check(currentCode: Int): UpdateCheck = withContext(Dispatchers.IO) {
        val fromApi = fromApi()
        val latest = when (fromApi) {
            is Lookup.Found -> fromApi.update
            Lookup.None -> null
            Lookup.Failed -> when (val direct = fromGithub()) {
                is Lookup.Found -> direct.update
                Lookup.None -> null
                Lookup.Failed -> return@withContext UpdateCheck.Failed
            }
        }
        if (latest != null && latest.versionCode > currentCode) UpdateCheck.Available(latest) else UpdateCheck.UpToDate
    }

    private fun fromApi(): Lookup {
        return try {
            val request = Request.Builder().url("${BuildConfig.API_URL.trimEnd('/')}/public/app-version").header("User-Agent", "CHECK-ON-app").build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return Lookup.Failed
                val body = AppJson.decodeFromString(ApiAppVersion.serializer(), response.body?.string() ?: return Lookup.Failed)
                body.latest?.let { Lookup.Found(AppUpdate(it.versionName, it.versionCode, it.url, it.size, it.publishedAt)) } ?: Lookup.Failed
            }
        } catch (e: IOException) {
            Lookup.Failed
        } catch (e: kotlinx.serialization.SerializationException) {
            Lookup.Failed
        }
    }

    private fun fromGithub(): Lookup {
        return try {
            val request = Request.Builder()
                .url(RELEASES_URL)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "CHECK-ON-app")
                .build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return Lookup.Failed
                val text = response.body?.string() ?: return Lookup.Failed
                // Pega a mais nova publicada, qualquer que seja (a comparação com a instalada é feita em check()).
                UpdateRules.latest(AppJson.decodeFromString(ListSerializer(Release.serializer()), text), 0)?.let { Lookup.Found(it) } ?: Lookup.None
            }
        } catch (e: IOException) {
            Lookup.Failed
        } catch (e: kotlinx.serialization.SerializationException) {
            Lookup.Failed
        }
    }

    private sealed interface Lookup {
        data class Found(val update: AppUpdate) : Lookup
        data object None : Lookup
        data object Failed : Lookup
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

    /**
     * Instala pelo instalador nativo do Android (sessão do PackageInstaller). No Android 12 ou mais novo, quando o
     * próprio CHECK-ON é quem instalou a versão atual, a atualização entra sem nenhum toque; senão o Android mostra a
     * tela de confirmação (o [InstallResultReceiver] abre essa tela). Ao terminar, o Android fecha e atualiza o app:
     * os dados do celular continuam (mesma assinatura). Falha ao preparar: IOException/SecurityException.
     */
    fun install(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val sessionId = installer.createSession(params)
        try {
            installer.openSession(sessionId).use { session ->
                apk.inputStream().use { input ->
                    session.openWrite("checkon.apk", 0, apk.length()).use { output ->
                        input.copyTo(output)
                        session.fsync(output)
                    }
                }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
                val callback = PendingIntent.getBroadcast(context, sessionId, Intent(context, InstallResultReceiver::class.java), flags)
                session.commit(callback.intentSender)
            }
        } catch (e: Exception) {
            runCatching { installer.abandonSession(sessionId) }
            throw e
        }
    }

    /** Abre o instalador do Android com o APK baixado (plano B, se a sessão do instalador não puder ser criada). */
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

/** Resultado da procura por versão nova. */
sealed interface UpdateCheck {
    data class Available(val update: AppUpdate) : UpdateCheck
    data object UpToDate : UpdateCheck
    data object Failed : UpdateCheck
}

/** Resposta de GET /public/app-version. */
@Serializable
private data class ApiAppVersion(val latest: ApiLatest? = null)

@Serializable
private data class ApiLatest(val versionName: String, val versionCode: Int, val url: String, val size: Long = 0, val publishedAt: String? = null)

