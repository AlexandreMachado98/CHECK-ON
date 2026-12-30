package com.checkon.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Arquivo de uma release do GitHub (o APK assinado). */
@Serializable
data class ReleaseAsset(
    val name: String,
    @SerialName("browser_download_url") val url: String,
    val size: Long = 0,
)

/** Release do GitHub, só com o que o atualizador usa. */
@Serializable
data class Release(
    @SerialName("tag_name") val tag: String,
    val draft: Boolean = false,
    val prerelease: Boolean = false,
    @SerialName("published_at") val publishedAt: String? = null,
    val assets: List<ReleaseAsset> = emptyList(),
)

/** Versão nova do app disponível para baixar. */
data class AppUpdate(
    val versionName: String,
    val versionCode: Int,
    val url: String,
    val size: Long,
    /** Quando foi publicada (ISO); null se não informada (aí nunca instala sozinha). */
    val publishedAt: String? = null,
)

/** Regras do atualizador dentro do app. Funções puras. */
object UpdateRules {
    /** As releases do app são publicadas pelo CI com a tag "app-v<versão>-<código>", ex.: app-v1.4.33-46. */
    private val TAG = Regex("""^app-v(\d+(?:\.\d+)*)-(\d+)$""")

    /** Versão e código de uma tag do app; null se a tag não é do app. */
    fun parseTag(tag: String): Pair<String, Int>? =
        TAG.matchEntire(tag.trim())?.let { match -> match.groupValues[2].toIntOrNull()?.let { match.groupValues[1] to it } }

    /**
     * A versão mais nova que o app instalado ([currentCode]), entre as releases publicadas (sem rascunho nem
     * pré-lançamento) que têm o APK assinado. APK de teste fica de fora. Null: o app já está atualizado.
     */
    fun latest(releases: List<Release>, currentCode: Int): AppUpdate? =
        releases
            .asSequence()
            .filter { !it.draft && !it.prerelease }
            .mapNotNull { release ->
                val (name, code) = parseTag(release.tag) ?: return@mapNotNull null
                val apk = release.assets.firstOrNull { it.name.endsWith(".apk", ignoreCase = true) && !it.name.contains("teste", ignoreCase = true) }
                    ?: return@mapNotNull null
                AppUpdate(name, code, apk.url, apk.size, release.publishedAt)
            }
            .filter { it.versionCode > currentCode }
            .maxByOrNull { it.versionCode }

    /** Prazo para o motorista instalar quando quiser; depois disso o app instala sozinho. */
    val AUTO_INSTALL_AFTER: java.time.Duration = java.time.Duration.ofHours(24)

    /** Quando a versão passa a ser instalada sozinha (publicação + 24 h); null sem data de publicação. */
    fun autoInstallAt(publishedAt: String?): java.time.Instant? =
        publishedAt?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }?.plus(AUTO_INSTALL_AFTER)

    /** Já passou o prazo: o app instala sozinho (na tela inicial, nunca no meio de uma inspeção). */
    fun autoInstallDue(publishedAt: String?, now: java.time.Instant): Boolean =
        autoInstallAt(publishedAt)?.let { !now.isBefore(it) } ?: false

    /** Progresso do download (0 a 1); 0 quando o tamanho é desconhecido. */
    fun progress(done: Long, total: Long): Float = if (total <= 0) 0f else (done.toFloat() / total).coerceIn(0f, 1f)

    /** O download chegou inteiro? Sem tamanho informado, aceita o que veio (o Android confere a assinatura ao instalar). */
    fun complete(downloaded: Long, expected: Long): Boolean = downloaded > 0 && (expected <= 0 || downloaded == expected)
}
