package com.checkon.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.PasswordRules
import kotlinx.coroutines.launch

/**
 * Primeira entrada com senha provisória (supervisor, gestor, administrador, TST): cria a senha definitiva aqui
 * mesmo, sem precisar ir ao portal. Depois de salvar, o app abre normalmente.
 */
@Composable
/** [voluntary]: aberta pelo menu (troca de senha normal), e não no primeiro acesso com senha provisória. */
fun ChangePasswordScreen(vm: AppViewModel, voluntary: Boolean = false, onDone: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val name = vm.session.value?.user?.name?.substringBefore(' ').orEmpty()

    fun submit() {
        error = PasswordRules.problem(current, next, confirm)
        if (error != null) return
        saving = true
        scope.launch {
            try {
                vm.repository.changePassword(current, next)
                if (voluntary) onDone()
            } catch (e: ApiException) {
                error = e.message
            } finally {
                saving = false
            }
        }
    }

    val transformation = if (show) VisualTransformation.None else PasswordVisualTransformation()
    Column(
        Modifier
            .fillMaxSize()
            .background(Palette.Background)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
    ) {
        Text(if (voluntary) "Trocar senha" else "Crie a sua senha", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
        Muted(
            if (voluntary) "Digite a senha atual e a nova. A nova senha vale no app e no portal."
            else "${if (name.isNotEmpty()) "$name, a" else "A"} senha que você recebeu é provisória. Crie a sua senha definitiva: ela vale no app e no portal.",
        )
        OutlinedTextField(
            value = current,
            onValueChange = { current = it.take(200) },
            label = { Text(if (voluntary) "Senha atual" else "Senha provisória") },
            singleLine = true,
            visualTransformation = transformation,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = next,
            onValueChange = { next = it.take(200) },
            label = { Text("Nova senha") },
            supportingText = { Text("Pelo menos 8 caracteres.") },
            singleLine = true,
            visualTransformation = transformation,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = confirm,
            onValueChange = { confirm = it.take(200) },
            label = { Text("Repita a nova senha") },
            singleLine = true,
            visualTransformation = transformation,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth(),
        )
        TextButton(onClick = { show = !show }) { Text(if (show) "Ocultar senhas" else "Mostrar senhas") }
        error?.let { Banner("Não foi possível salvar", it, Tone.Danger) }
        PrimaryButton(if (voluntary) "Salvar nova senha" else "Salvar senha e entrar", onClick = ::submit, loading = saving)
        if (!voluntary) TextButton(onClick = { vm.logout() }, modifier = Modifier.fillMaxWidth()) { Text("Sair") }
    }
}
