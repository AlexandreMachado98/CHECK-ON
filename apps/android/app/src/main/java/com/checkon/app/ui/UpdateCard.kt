package com.checkon.app.ui

import android.content.ActivityNotFoundException
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.BuildConfig
import com.checkon.app.data.InstallEvents
import com.checkon.app.data.UpdateRules
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val WHEN = DateTimeFormatter.ofPattern("dd/MM 'às' HH:mm")

/**
 * Cartão da atualização do app na tela inicial. A versão nova é baixada sozinha; o motorista instala quando quiser
 * e, 24 horas depois de publicada, o app instala sozinho (aqui na tela inicial, nunca no meio de uma inspeção).
 * Os dados do celular (inspeções guardadas, rascunho, rotas, histórico e login) continuam depois de atualizar.
 */
@Composable
fun UpdateCard(vm: AppViewModel) {
    val state by vm.update.collectAsState()
    val installFailure by InstallEvents.failure.collectAsState()
    val context = LocalContext.current

    fun openInstaller(file: File) {
        try {
            context.startActivity(vm.updater.installIntent(file))
        } catch (e: ActivityNotFoundException) {
            // Celular sem instalador de pacotes (raro): o APK continua na release, para instalar à mão.
        }
    }

    fun proceed(file: File) {
        if (!vm.installUpdate(file)) openInstaller(file)
    }

    // Volta da tela "instalar apps desta fonte": com a permissão dada, segue direto para a instalação.
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val ready = vm.update.value as? UpdateState.Ready
        if (ready != null && vm.updater.canInstall()) proceed(ready.file)
    }

    fun install(file: File) {
        if (vm.updater.canInstall()) {
            proceed(file)
        } else {
            try {
                permission.launch(vm.updater.permissionIntent())
            } catch (e: ActivityNotFoundException) {
                openInstaller(file)
            }
        }
    }

    // Prazo vencido: instala sozinho, uma vez por abertura do app.
    LaunchedEffect(state) {
        val ready = state as? UpdateState.Ready ?: return@LaunchedEffect
        if (!vm.autoInstallTried && UpdateRules.autoInstallDue(ready.update.publishedAt, Instant.now()) && vm.updater.canInstall()) {
            vm.autoInstallTried = true
            proceed(ready.file)
        }
    }

    val deadline = state.update?.publishedAt?.let { UpdateRules.autoInstallAt(it) }
    val deadlineText = deadline?.let {
        if (Instant.now().isBefore(it)) "Se não instalar antes, ela será instalada sozinha em ${WHEN.format(it.atZone(ZoneId.systemDefault()))}."
        else "O prazo para instalar terminou: a atualização é instalada agora."
    }

    when (val s = state) {
        UpdateState.None -> Unit
        is UpdateState.Available -> AppCard(accent = Palette.Primary) {
            Text("Nova versão ${s.update.versionName} disponível", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted("Preparando o download...")
        }
        is UpdateState.Downloading -> AppCard(accent = Palette.Primary) {
            Text("Baixando a versão ${s.update.versionName}...", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            LinearProgressIndicator(progress = { s.progress }, modifier = Modifier.fillMaxWidth())
            Muted("${(s.progress * 100).toInt()}%")
        }
        is UpdateState.Ready -> AppCard(accent = Palette.Primary) {
            Text("Versão ${s.update.versionName} pronta para instalar", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted(
                "As inspeções guardadas, o rascunho, as rotas e o seu login continuam no celular. O app fecha por alguns segundos e volta atualizado." +
                    (deadlineText?.let { "\n$it" } ?: ""),
            )
            installFailure?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            PrimaryButton("Instalar agora", onClick = { install(s.file) })
        }
        is UpdateState.Failed -> AppCard(accent = Palette.Danger) {
            Text("A atualização não foi baixada", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted(s.message)
            SecondaryButton("Tentar de novo", onClick = vm::downloadUpdate)
        }
    }
}

/** Rodapé da tela inicial: a versão instalada e o botão para procurar atualização na hora. */
@Composable
fun AppVersionFooter(vm: AppViewModel) {
    val checking by vm.checkingUpdate.collectAsState()
    val message by vm.updateMessage.collectAsState()
    Column(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("CHECK-ON · versão ${BuildConfig.VERSION_NAME}", color = Palette.Muted, fontSize = 12.sp)
        TextButton(onClick = { vm.checkForUpdate(manual = true) }, enabled = !checking) {
            Text(if (checking) "Procurando..." else "Procurar atualização", color = Palette.Primary, fontWeight = FontWeight.SemiBold)
        }
        message?.let { Text(it, color = Palette.Muted, fontSize = 13.sp, textAlign = TextAlign.Center) }
    }
}
