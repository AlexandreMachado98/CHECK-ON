package com.checkon.app.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.Bootstrap
import com.checkon.app.data.WorkStatusRules
import kotlinx.coroutines.launch

/**
 * Escala na tela inicial: amanhã (sigla e turno) e, quando o colaborador não está escalado hoje, "hoje é sua folga" e, se foi chamado para
 * trabalhar (cobrir uma falta, por exemplo), o aviso ao gestor com quem liberou. Depois mostra se o gestor confirmou.
 */
@Composable
fun WorkStatusCard(vm: AppViewModel, bootstrap: Bootstrap?) {
    TodayStatusCard(vm, bootstrap)
    TomorrowCard(bootstrap)
}

/** Amanhã na escala: uma linha discreta, com ou sem o cartão de hoje. */
@Composable
private fun TomorrowCard(bootstrap: Bootstrap?) {
    WorkStatusRules.tomorrowText(bootstrap?.workStatus, java.time.LocalDate.now().toString())?.let { text ->
        AppCard {
            IconRow(Icons.Filled.Event, Palette.Primary) {
                Column {
                    Text("Amanhã", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Palette.Muted)
                    Text(text, fontWeight = FontWeight.Bold, color = Palette.Text)
                }
            }
        }
    }
}

@Composable
private fun TodayStatusCard(vm: AppViewModel, bootstrap: Bootstrap?) {
    val status = bootstrap?.workStatus
    val card = WorkStatusRules.cardFor(status, java.time.LocalDate.now().toString()) ?: return
    var open by remember { mutableStateOf(false) }
    when (card) {
        WorkStatusRules.Card.DayOff -> AppCard(accent = Palette.Warning) {
            IconRow(Icons.Filled.EventBusy, Palette.Warning) {
                Column {
                    Text("Hoje é sua folga na escala", fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("Foi chamado para trabalhar (cobrir uma falta, por exemplo)? Avise o gestor antes de começar.")
                }
            }
            val canAsk = status?.authorizers?.isNotEmpty() == true
            PrimaryButton("Fui chamado para trabalhar", onClick = { open = true }, enabled = canAsk)
            if (!canAsk) Muted("Nenhum gestor ou supervisor ativo para liberar. Fale com o gestor por telefone.")
        }
        is WorkStatusRules.Card.Absence -> AppCard(accent = Palette.Warning) {
            IconRow(Icons.Filled.EventBusy, Palette.Warning) {
                Column {
                    Text("Hoje: ${card.label ?: "ausência"} (${card.code})", fontWeight = FontWeight.Bold, color = Palette.Text)
                    WorkStatusRules.absenceUntilText(card.until, java.time.LocalDate.now().toString())?.let {
                        Text(it, fontWeight = FontWeight.SemiBold, color = Palette.Text, fontSize = 14.sp)
                    }
                    Muted("Marcado pelo gestor na escala. Você não está escalado hoje.")
                }
            }
            // Raro, mas acontece: chamado para trabalhar durante a ausência. O aviso continua possível.
            val canAsk = status?.authorizers?.isNotEmpty() == true
            if (canAsk) SecondaryButton("Fui chamado para trabalhar", onClick = { open = true })
        }
        is WorkStatusRules.Card.Pending -> AppCard(accent = Palette.Info) {
            Text("Trabalho fora da escala avisado", fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted("${card.info.reason}, liberado por ${card.info.authorizerName}${card.info.workFrontName?.let { " · $it" } ?: ""}. Aguardando o gestor confirmar no portal; você já pode trabalhar.")
        }
        is WorkStatusRules.Card.Confirmed -> AppCard(accent = Palette.Primary) {
            Text("Trabalho de hoje confirmado", fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted("${card.info.reason}, liberado por ${card.info.authorizerName}. O dia entrou na sua escala.")
        }
        is WorkStatusRules.Card.Rejected -> AppCard(accent = Palette.Danger) {
            Text("O gestor não confirmou o trabalho de hoje", fontWeight = FontWeight.Bold, color = Palette.Text)
            Muted(card.info.decisionNote?.let { "Motivo: $it" } ?: "Fale com o gestor antes de começar.")
            SecondaryButton("Avisar de novo", onClick = { open = true }, enabled = status?.authorizers?.isNotEmpty() == true)
        }
    }
    if (open && status != null) {
        ExtraShiftDialog(vm, bootstrap, onDone = { open = false })
    }
}

@Composable
private fun ExtraShiftDialog(vm: AppViewModel, bootstrap: Bootstrap, onDone: () -> Unit) {
    val authorizers = bootstrap.workStatus?.authorizers.orEmpty()
    // Já vem marcado o supervisor responsável (ou o único da lista); antes, o botão ficava apagado sem explicar.
    var authorizerId by remember { mutableStateOf(bootstrap.workStatus?.suggestedAuthorizerId?.takeIf { id -> authorizers.any { it.id == id } }) }
    var reason by remember { mutableStateOf("COBRIR_FALTA") }
    var frontId by remember { mutableStateOf(bootstrap.assignment?.workFrontId) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    AlertDialog(
        onDismissRequest = { if (!sending) onDone() },
        title = { Text("Trabalhar fora da escala") },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                Muted("O gestor recebe o aviso no portal e confirma o dia na sua escala.")
                Choice("Quem liberou?", authorizers.map { it.id to "${it.name} (${WorkStatusRules.roleLabel(it.role)})" }, authorizerId) { authorizerId = it }
                Choice("Motivo", WorkStatusRules.REASONS, reason) { reason = it }
                if (bootstrap.workFronts.isNotEmpty()) {
                    Choice("Frente de trabalho", listOf<Pair<String?, String>>(null to "Não sei ainda") + bootstrap.workFronts.map { it.id to it.name }, frontId) { frontId = it }
                }
                OutlinedTextField(
                    value = note,
                    onValueChange = { if (it.length <= 300) note = it },
                    label = { Text("Observação (opcional)") },
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                )
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp, modifier = Modifier.padding(top = 8.dp)) }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !sending,
                onClick = {
                    val who = authorizerId
                    if (who == null) {
                        error = "Escolha quem liberou (o gestor ou supervisor que chamou você)."
                        return@TextButton
                    }
                    sending = true
                    error = null
                    scope.launch {
                        try {
                            vm.repository.declareExtraShift(who, reason, frontId, note)
                            vm.refreshBootstrap()
                            onDone()
                        } catch (e: Exception) {
                            error = e.message ?: "Não foi possível avisar. Confira a internet e tente de novo."
                        } finally {
                            sending = false
                        }
                    }
                },
            ) { Text(if (sending) "Enviando…" else "Avisar o gestor") }
        },
        dismissButton = { TextButton(enabled = !sending, onClick = onDone) { Text("Cancelar") } },
    )
}

@Composable
private fun <T> Choice(title: String, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    Text(title, fontWeight = FontWeight.SemiBold, color = Palette.Text, modifier = Modifier.padding(top = 12.dp, bottom = 2.dp))
    Column(Modifier.selectableGroup()) {
        options.forEach { (value, label) ->
            Row(
                Modifier.fillMaxWidth().selectable(selected = value == selected, role = Role.RadioButton, onClick = { onSelect(value) }).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = value == selected, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = Palette.Primary, unselectedColor = Palette.Muted))
                Text(label, color = Palette.Text, modifier = Modifier.padding(start = 10.dp))
            }
        }
    }
}
