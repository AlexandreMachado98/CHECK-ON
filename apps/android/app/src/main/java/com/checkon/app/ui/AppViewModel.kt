package com.checkon.app.ui

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.checkon.app.BuildConfig
import com.checkon.app.CheckOnApp
import com.checkon.app.data.AppUpdate
import com.checkon.app.data.UpdateCheck
import com.checkon.app.data.Updater
import com.checkon.app.data.ApiException
import com.checkon.app.data.Bootstrap
import com.checkon.app.data.DriverInfo
import com.checkon.app.data.QueuedInspection
import com.checkon.app.data.SessionEndedException
import com.checkon.app.sync.SyncWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import com.checkon.app.data.RouteRules
import com.checkon.app.data.WorkFront
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.launch

/** Estado do app inteiro: sessão, dados offline, fila de envio e internet. */
class AppViewModel(application: Application) : AndroidViewModel(application) {
    val repository = (application as CheckOnApp).repository
    val themeSettings = (application as CheckOnApp).themeSettings
    val session = repository.sessions.session
    val queue = repository.queue
    val history = repository.history
    val syncing = repository.syncing
    val syncProgress = repository.syncProgress
    val lastSync = repository.lastSync
    /** Destinos da rota na tela (sem as viagens descartadas, que só esperam o envio para sumir do servidor). */
    val fieldReports = repository.fieldReports
    val breathLog = repository.breathLog
    val routes: StateFlow<List<com.checkon.app.data.RouteLeg>> = repository.routes
        .map(RouteRules::visible)
        .stateIn(viewModelScope, SharingStarted.Eagerly, RouteRules.visible(repository.routes.value))

    private val _bootstrap = MutableStateFlow<Bootstrap?>(null)
    val bootstrap: StateFlow<Bootstrap?> = _bootstrap
    private val _loadingBootstrap = MutableStateFlow(false)
    val loadingBootstrap: StateFlow<Boolean> = _loadingBootstrap
    private val _bootstrapError = MutableStateFlow<String?>(null)
    val bootstrapError: StateFlow<String?> = _bootstrapError
    /** Mensagem na tela de login quando a sessão terminou sozinha (ex.: acesso bloqueado). */
    private val _sessionMessage = MutableStateFlow<String?>(null)
    val sessionMessage: StateFlow<String?> = _sessionMessage
    private val _online = MutableStateFlow(true)
    val online: StateFlow<Boolean> = _online

    private val connectivity = application.getSystemService(ConnectivityManager::class.java)
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = updateOnline()
        override fun onLost(network: Network) = updateOnline()
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = updateOnline()
    }

    /** Atualizador do app: versão nova nas releases, download e instalação (o motorista confirma no Android). */
    val updater = Updater(application)
    private val _update = MutableStateFlow<UpdateState>(UpdateState.None)
    val update: StateFlow<UpdateState> = _update
    private var lastUpdateCheck = 0L
    /** Resposta da procura feita pelo botão "Procurar atualização" (some sozinha na próxima procura). */
    private val _updateMessage = MutableStateFlow<String?>(null)
    val updateMessage: StateFlow<String?> = _updateMessage
    private val _checkingUpdate = MutableStateFlow(false)
    val checkingUpdate: StateFlow<Boolean> = _checkingUpdate


    init {
        updateOnline()
        runCatching { connectivity.registerDefaultNetworkCallback(networkCallback) }
        // A cada login (ou ao abrir o app já logado): carrega o que está no celular e atualiza com a internet.
        viewModelScope.launch {
            session.distinctUntilChangedBy { it?.user?.id }.collect { current ->
                if (current == null) {
                    _bootstrap.value = null
                    return@collect
                }
                _bootstrap.value = repository.cachedBootstrap()
                repository.reloadQueue()
                catchUp()
            }
        }
    }

    private fun updateOnline() {
        val wasOnline = _online.value
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork)
        _online.value = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        if (_online.value && !wasOnline) viewModelScope.launch { catchUp() }
    }

    /**
     * Procura versão nova. Sozinho, a cada abertura do app (no máximo a cada 15 minutos); pelo botão ([manual]),
     * na hora e com resposta na tela. Não roda no app de desenvolvimento (Android Studio): a assinatura é outra.
     */
    fun checkForUpdate(manual: Boolean = false) {
        if (BuildConfig.DEBUG) {
            if (manual) _updateMessage.value = "Este é o app de desenvolvimento: as atualizações vêm pelo Android Studio."
            return
        }
        if (!manual && (!_online.value || System.currentTimeMillis() - lastUpdateCheck < 15 * 60 * 1000L)) return
        if (_checkingUpdate.value) return
        lastUpdateCheck = System.currentTimeMillis()
        _checkingUpdate.value = true
        if (manual) _updateMessage.value = null
        viewModelScope.launch {
            try {
                when (val result = updater.check(BuildConfig.VERSION_CODE)) {
                    is UpdateCheck.Available -> {
                        if (manual) _updateMessage.value = "Versão ${result.update.versionName} encontrada: o download começou, veja no topo da tela."
                        val current = _update.value
                        if (current is UpdateState.None || current is UpdateState.Failed || (current.update?.versionCode ?: 0) < result.update.versionCode) {
                            _update.value = UpdateState.Available(result.update)
                            // Já baixa: quando o motorista tocar em Instalar (ou passar o prazo), está pronto.
                            downloadUpdate()
                        }
                    }
                    UpdateCheck.UpToDate -> if (manual) _updateMessage.value = "Você já está na versão mais recente (${BuildConfig.VERSION_NAME})."
                    UpdateCheck.Failed -> if (manual) _updateMessage.value = "Não foi possível procurar agora. Confira a internet e tente de novo."
                }
            } finally {
                _checkingUpdate.value = false
            }
        }
    }

    /** A instalação automática (prazo vencido) é tentada uma vez por abertura do app, para não insistir em loop. */
    var autoInstallTried = false

    /**
     * Instala a versão baixada pelo instalador nativo do Android. Devolve false se não deu para preparar a
     * instalação (a tela usa o instalador comum como plano B).
     */
    fun installUpdate(file: java.io.File): Boolean = try {
        com.checkon.app.data.InstallEvents.report(null)
        updater.install(file)
        true
    } catch (e: Exception) {
        false
    }

    /** Baixa a versão nova; ao terminar, a tela oferece "Instalar". */
    fun downloadUpdate() {
        val target = _update.value.update ?: return
        if (_update.value is UpdateState.Downloading) return
        viewModelScope.launch {
            _update.value = UpdateState.Downloading(target, 0f)
            _update.value = try {
                val file = updater.download(target) { progress -> _update.value = UpdateState.Downloading(target, progress) }
                UpdateState.Ready(target, file)
            } catch (e: java.io.IOException) {
                UpdateState.Failed(target, "Não foi possível baixar a atualização. Confira a internet (ou o espaço no celular) e tente de novo.")
            }
        }
    }

    /** Fechamento inesperado guardado: manda (melhor esforço) e apaga se a API recebeu. */
    private fun sendPendingCrash() {
        val crashes = (getApplication<Application>() as CheckOnApp).crashes
        val report = crashes.pending() ?: return
        viewModelScope.launch {
            try {
                repository.reportCrash(report)
                crashes.clear()
            } catch (_: ApiException) {
                // Sem internet ou sessão: tenta de novo na próxima vez.
            }
        }
    }

    /** Com internet: atualiza dados com mais de 15 minutos e envia a fila. */
    fun catchUp() {
        checkForUpdate()
        if (session.value == null || !_online.value) return
        sendPendingCrash()
        val downloadedAt = _bootstrap.value?.downloadedAt ?: 0
        if (System.currentTimeMillis() - downloadedAt > 15 * 60 * 1000) refreshBootstrap()
        syncNow()
    }

    /** Troca o emoji de perfil (precisa de internet). Devolve a mensagem de erro, ou null se deu certo. */
    suspend fun setAvatar(avatar: String?): String? = try {
        repository.setAvatar(avatar)
        _bootstrap.value = _bootstrap.value?.let { it.copy(driver = (it.driver ?: DriverInfo()).copy(avatar = avatar)) }
        null
    } catch (e: ApiException) {
        e.message ?: "Não foi possível salvar. Confira a internet e tente de novo."
    }

    fun refreshBootstrap() {
        if (_loadingBootstrap.value) return
        viewModelScope.launch {
            _loadingBootstrap.value = true
            try {
                _bootstrap.value = repository.downloadBootstrap()
                _bootstrapError.value = null
                // Rota e inspeções do dia feitas em outro celular (servidor antigo não tem: segue sem).
                try {
                    repository.syncMyDay()
                } catch (e: ApiException) {
                    // tenta de novo na próxima atualização
                }
            } catch (e: ApiException) {
                handle(e)
                _bootstrapError.value = e.message
            } finally {
                _loadingBootstrap.value = false
            }
        }
    }

    fun syncNow() {
        SyncWorker.schedule(getApplication())
        viewModelScope.launch {
            try {
                val summary = repository.sync()
                // Inspeção enviada pode ter aberto NC ou mudado o status do veículo.
                if ((summary?.sent ?: 0) > 0) refreshBootstrap()
                // Os trechos da rota sobem o km do veículo: com algum enviado, atualiza o km mostrado.
                val hadRoutes = repository.routes.value.any { !it.synced && it.error == null }
                if (repository.syncRoutes() && hadRoutes) refreshBootstrap()
                // Avaria (pode bloquear o veículo) e abastecimento (sobe o km): com algum enviado, atualiza os dados.
                val hadField = repository.fieldReports.value.any { it.error == null }
                if (repository.syncFieldReports() && hadField) refreshBootstrap()
            } catch (e: ApiException) {
                handle(e)
            }
        }
    }

    suspend fun login(companyCode: String, matricula: String, password: String? = null) {
        repository.login(companyCode, matricula, password)
        _sessionMessage.value = null
    }

    fun logout() {
        viewModelScope.launch {
            _sessionMessage.value = null
            repository.logout()
        }
    }

    /** Grava o trecho da rota e tenta enviar. Devolve false se o celular está sem espaço. */
    suspend fun saveLeg(leg: com.checkon.app.data.RouteLeg): Boolean {
        val saved = repository.saveLeg(leg)
        syncNow()
        return saved
    }

    /** Descarta a viagem (ida e volta) e manda apagar no servidor. Devolve false se o celular está sem espaço. */
    suspend fun discardTrip(tripId: String): Boolean {
        val saved = repository.changeRoutes { RouteRules.discardTrip(it, tripId) }
        if (saved) syncNow()
        return saved
    }

    /** Descarta só o trecho em aberto de uma rota esquecida e envia. Devolve false se o celular está sem espaço. */
    suspend fun discardOpenLeg(clientId: String): Boolean {
        val saved = repository.changeRoutes { RouteRules.discardOpenLeg(it, clientId) }
        if (saved) syncNow()
        return saved
    }

    /** Corrige o destino (lugar, km e a frente da viagem) e envia. Devolve false se o celular está sem espaço. */
    suspend fun editLeg(clientId: String, place: String, startKm: Int, endKm: Int?, front: WorkFront?, vehicle: com.checkon.app.data.Vehicle? = null): Boolean {
        val saved = repository.changeRoutes { RouteRules.applyEdit(it, clientId, place, startKm, endKm, front, vehicle) }
        if (saved) syncNow()
        return saved
    }

    /** Guarda o relato de avaria ou o abastecimento e tenta enviar. Devolve false se o celular está sem espaço. */
    suspend fun addFieldReport(item: com.checkon.app.data.FieldReport): Boolean {
        val saved = repository.addFieldReport(item)
        if (saved) syncNow()
        return saved
    }

    /** Teste de bafômetro: vale na hora e vai para o gestor assim que houver internet. */
    suspend fun addBreathTest(item: com.checkon.app.data.FieldReport, limit: Double): Boolean {
        val saved = repository.addBreathTest(item, limit)
        if (saved) syncNow()
        return saved
    }

    suspend fun discardFieldReport(clientId: String): Boolean = try {
        repository.discardFieldReport(clientId)
        true
    } catch (e: java.io.IOException) {
        false
    }

    /** Apaga o destino recusado. Devolve false se o celular está sem espaço (a tela avisa em vez de fechar o app). */
    suspend fun discardLeg(clientId: String): Boolean = try {
        repository.discardLeg(clientId)
        true
    } catch (e: java.io.IOException) {
        false
    }

    suspend fun enqueue(item: QueuedInspection) {
        repository.enqueue(item)
        syncNow()
    }

    /** Refaz uma inspeção recusada aproveitando as respostas. Devolve o rascunho criado. */
    suspend fun redoRejected(clientId: String, template: com.checkon.app.data.Template) = repository.redoRejected(clientId, template)

    /** Apaga a inspeção recusada. Devolve false se o celular está sem espaço (a tela avisa em vez de fechar o app). */
    suspend fun discard(clientId: String): Boolean = try {
        repository.discard(clientId)
        true
    } catch (e: java.io.IOException) {
        false
    }

    private fun handle(e: ApiException) {
        if (e is SessionEndedException) _sessionMessage.value = e.message
    }

    override fun onCleared() {
        runCatching { connectivity.unregisterNetworkCallback(networkCallback) }
    }
}

/** Situação da atualização do app na tela inicial. */
sealed interface UpdateState {
    val update: AppUpdate? get() = null

    data object None : UpdateState
    data class Available(override val update: AppUpdate) : UpdateState
    data class Downloading(override val update: AppUpdate, val progress: Float) : UpdateState
    data class Ready(override val update: AppUpdate, val file: java.io.File) : UpdateState
    data class Failed(override val update: AppUpdate, val message: String) : UpdateState
}
