package com.checkon.app.data

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Resultado da instalação da atualização, para a tela inicial mostrar se algo deu errado. */
object InstallEvents {
    private val _failure = MutableStateFlow<String?>(null)
    val failure: StateFlow<String?> = _failure
    fun report(message: String?) { _failure.value = message }
}

/**
 * Recebe o resultado da sessão do instalador do Android. Se o Android pedir confirmação (1ª atualização feita pelo
 * app, Android antes do 12 ou permissão nova), abre a tela de confirmação. Em caso de sucesso o Android fecha o app
 * e já abre a versão nova quando o motorista tocar no ícone.
 */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                if (confirm != null) {
                    try {
                        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        InstallEvents.report(null)
                    } catch (e: Exception) {
                        InstallEvents.report("Toque em Instalar para concluir a atualização.")
                    }
                }
            }
            PackageInstaller.STATUS_SUCCESS -> InstallEvents.report(null)
            PackageInstaller.STATUS_FAILURE_ABORTED -> InstallEvents.report("Atualização cancelada. Ela será oferecida de novo.")
            PackageInstaller.STATUS_FAILURE_STORAGE -> InstallEvents.report("Celular sem espaço para atualizar. Libere espaço e tente de novo.")
            else -> InstallEvents.report(
                "Não foi possível atualizar: " + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "erro do instalador do Android") + ".",
            )
        }
    }
}
