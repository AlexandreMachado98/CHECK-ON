package com.checkon.app

import android.app.Application
import android.os.Build
import com.checkon.app.data.Api
import com.checkon.app.data.CrashReporter
import com.checkon.app.data.LocalStore
import com.checkon.app.data.Photos
import com.checkon.app.data.Repository
import com.checkon.app.data.Rules
import com.checkon.app.data.SessionStore
import com.checkon.app.data.ThemeSettings

class CheckOnApp : Application() {
    lateinit var repository: Repository
        private set
    lateinit var themeSettings: ThemeSettings
        private set
    lateinit var crashes: CrashReporter
        private set

    override fun onCreate() {
        super.onCreate()
        // App fechou sozinho: guarda o erro para mandar na próxima abertura ("Erros do sistema" no portal).
        crashes = CrashReporter(this, BuildConfig.VERSION_NAME).also { it.install() }
        themeSettings = ThemeSettings(this)
        val sessions = SessionStore(this)
        // Ex.: "Android 15 - samsung SM-A256E - app 1.0.0" (aparece no portal em "Enviada do aparelho").
        val device = Rules.asciiOnly("Android ${Build.VERSION.RELEASE} - ${Build.MANUFACTURER} ${Build.MODEL} - app ${BuildConfig.VERSION_NAME}")
        repository = Repository(sessions, Api(sessions, device), LocalStore(this), Photos(this))
        // Avisos de hora em hora (rota esquecida, checklist pendente, NCs), mesmo com o app fechado.
        // Nos testes (Robolectric) o WorkManager não existe e getInstance lança IllegalStateException: o app segue sem avisos.
        com.checkon.app.sync.AlertsWorker.createChannel(this)
        try {
            com.checkon.app.sync.AlertsWorker.schedule(this)
        } catch (e: IllegalStateException) {
            android.util.Log.w("CheckOn", "Avisos não agendados: ${e.message}")
        }
    }
}
