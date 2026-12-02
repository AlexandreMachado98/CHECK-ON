package com.checkon.app.ui

import android.content.ActivityNotFoundException
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import java.io.File

/**
 * Cartão da atualização do app na tela inicial: avisa da versão nova, baixa e abre o instalador do Android.
 * Os dados do celular (inspeções guardadas, rascunho, rotas) continuam depois de atualizar.
 */
@Composable
fun UpdateCard(vm: AppViewModel) {
    val state by vm.update.collectAsState()
    val context = LocalContext.current

    fun openInstaller(file: File) {
        try {
            context.startActivity(vm.updater.installIntent(file))
        } catch (e: ActivityNotFoundException) {
            // Celular sem instalador de pacotes (raro): o APK continua na release, para instalar à mão.
        }
    }

    // Volta da tela "instalar apps desta fonte": com a permissão dada, segue direto para o instalador.
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val ready = vm.update.value as? UpdateState.Ready
        if (ready != null && vm.updater.canInstall()) openInstaller(ready.file)
    }

    fun install(file: File) {
        if (vm.updater.canInstall()) {
            openInstaller(file)
        } else {
            try {
                permission.launch(vm.updater.permissionIntent())
            } catch (e: ActivityNotFoundException) {
                openInstaller(file)
            }
        }
    }

    when (val s = state) {
        UpdateState.None -> Unit
        is UpdateState.Available -> AppCard(accent = Palette.Primary) {
            Text("Nova versão ${s.update.versionName} disponível", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted("Atualize para receber as melhorias. As inspeções guardadas e o seu login continuam no celular.")
            PrimaryButton("Atualizar agora", onClick = vm::downloadUpdate)
        }
        is UpdateState.Downloading -> AppCard(accent = Palette.Primary) {
            Text("Baixando a versão ${s.update.versionName}...", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            LinearProgressIndicator(progress = { s.progress }, modifier = Modifier.fillMaxWidth())
            Muted("${(s.progress * 100).toInt()}%")
        }
        is UpdateState.Ready -> AppCard(accent = Palette.Primary) {
            Text("Versão ${s.update.versionName} pronta para instalar", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted("Toque em Instalar e confirme na tela do Android. Na primeira vez, o Android pede para permitir atualizações deste app.")
            PrimaryButton("Instalar", onClick = { install(s.file) })
        }
        is UpdateState.Failed -> AppCard(accent = Palette.Danger) {
            Text("A atualização não foi baixada", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted(s.message)
            SecondaryButton("Tentar de novo", onClick = vm::downloadUpdate)
        }
    }
}
