package com.checkon.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateRulesTest {
    private fun release(tag: String, vararg assets: String, draft: Boolean = false, prerelease: Boolean = false) =
        Release(tag, draft, prerelease, assets.map { ReleaseAsset(it, "https://example.com/$it", 2_000_000) })

    @Test fun `le a versao e o codigo da tag do app`() {
        assertEquals("1.4.33" to 46, UpdateRules.parseTag("app-v1.4.33-46"))
        assertNull(UpdateRules.parseTag("v1.0.0"))
        assertNull(UpdateRules.parseTag("app-v1.4.33"))
        assertNull(UpdateRules.parseTag("api-v2-10"))
    }

    @Test fun `escolhe a versao mais nova acima da instalada`() {
        val releases = listOf(
            release("app-v1.4.31-44", "checkon-1.4.31.apk"),
            release("app-v1.4.33-46", "checkon-1.4.33.apk"),
            release("app-v1.4.32-45", "checkon-1.4.32.apk"),
        )
        val update = UpdateRules.latest(releases, currentCode = 44)!!
        assertEquals("1.4.33", update.versionName)
        assertEquals(46, update.versionCode)
        assertEquals("https://example.com/checkon-1.4.33.apk", update.url)
    }

    @Test fun `app ja atualizado nao recebe aviso`() {
        assertNull(UpdateRules.latest(listOf(release("app-v1.4.33-46", "checkon-1.4.33.apk")), currentCode = 46))
        assertNull(UpdateRules.latest(emptyList(), currentCode = 1))
    }

    @Test fun `ignora rascunho, pre-lancamento, APK de teste e release sem APK`() {
        val releases = listOf(
            release("app-v1.5.0-50", "checkon-1.5.0.apk", draft = true),
            release("app-v1.4.40-49", "checkon-1.4.40.apk", prerelease = true),
            release("app-v1.4.39-48", "checkon-1.4.39-teste.apk"),
            release("app-v1.4.38-47", "notas.txt"),
            release("app-v1.4.33-46", "checkon-1.4.33.apk"),
        )
        assertEquals(46, UpdateRules.latest(releases, currentCode = 45)?.versionCode)
    }

    @Test fun `progresso e download completo`() {
        assertEquals(0.5f, UpdateRules.progress(1_000, 2_000), 0.0001f)
        assertEquals(0f, UpdateRules.progress(1_000, 0), 0.0001f)
        assertEquals(1f, UpdateRules.progress(3_000, 2_000), 0.0001f)
        assertTrue(UpdateRules.complete(2_000, 2_000))
        assertTrue(UpdateRules.complete(2_000, 0))
        assertFalse(UpdateRules.complete(1_500, 2_000))
        assertFalse(UpdateRules.complete(0, 0))
    }

    @Test fun `le a resposta do GitHub ignorando os campos que nao usa`() {
        val json = """[{"tag_name":"app-v1.4.33-46","name":"x","draft":false,"prerelease":false,"body":"...",
            "assets":[{"name":"checkon-1.4.33.apk","size":2123509,"browser_download_url":"https://github.com/a/b/c.apk","id":1}]}]"""
        val releases = AppJson.decodeFromString(kotlinx.serialization.builtins.ListSerializer(Release.serializer()), json)
        assertEquals(2123509L, UpdateRules.latest(releases, 45)?.size)
    }
}
