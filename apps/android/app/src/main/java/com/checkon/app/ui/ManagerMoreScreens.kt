package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.CloseLegPayload
import com.checkon.app.data.MaintenanceOverview
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.PassengerSuggestion
import com.checkon.app.data.SuggestionAction
import com.checkon.app.data.SuggestionList
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import com.checkon.app.data.MaintenanceVehicle
import com.checkon.app.data.MaintenancePlanState
import com.checkon.app.data.MaintenanceRecordPayload

private fun maintenanceTone(state: String): Tone = when (state) {
    "VENCIDA" -> Tone.Danger
    "PROXIMA" -> Tone.Warning
    "EM_DIA" -> Tone.Success
    else -> Tone.Muted
}

/** Manutenção preventiva: os veículos com manutenção vencida ou próxima primeiro, com os planos de cada um. */
@Composable
fun ManagerMaintenanceScreen(vm: AppViewModel, onVehicle: (String) -> Unit, onPlans: () -> Unit = {}) {
    // Gestor e administrador registram a manutenção feita (como no portal); supervisor e TST acompanham.
    val canRecord = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var reload by remember { mutableIntStateOf(0) }
    var recording by remember { mutableStateOf<Pair<MaintenanceVehicle, MaintenancePlanState?>?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    key(reload) { ManagerLoader<MaintenanceOverview>("Manutenção", { vm.repository.maintenanceOverview() }) { m ->
        done?.let { msg -> item { Banner("Pronto", msg, Tone.Success, onDismiss = { done = null }) } }
        if (canRecord) item { SecondaryButton("Planos de manutenção (criar e editar)", onClick = onPlans, modifier = Modifier.fillMaxWidth()) }
        item {
            val s = m.summary
            Muted("Vencidas: ${s["VENCIDA"] ?: 0} · Próximas: ${s["PROXIMA"] ?: 0} · Em dia: ${s["EM_DIA"] ?: 0}" + ((s["SEM_KM"] ?: 0).let { if (it > 0) " · Sem km: $it" else "" }))
        }
        if (m.vehicles.isEmpty()) item { Muted("Nenhum plano de manutenção cadastrado. Crie o primeiro em Planos de manutenção.") }
        items(m.vehicles, key = { it.id }) { v ->
            AppCard(accent = when (v.state) { "VENCIDA" -> Palette.Danger; "PROXIMA" -> Palette.Warning; else -> null }, onClick = { onVehicle(v.id) }) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(v.label, fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted(ManagerRules.formatKm(v.mileage))
                    }
                    Tag(ManagerRules.maintenanceLabel(v.state), maintenanceTone(v.state))
                }
                v.plans.forEach { p ->
                    val due = when {
                        p.state == "SEM_KM" -> "informe o km do veículo"
                        p.remainingKm <= 0 -> "venceu há ${ManagerRules.formatKm(-p.remainingKm)}"
                        else -> "faltam ${ManagerRules.formatKm(p.remainingKm)}"
                    } + (p.remainingDays?.let { d -> if (d <= 0) " · prazo vencido" else " · $d dia${if (d == 1) "" else "s"}" } ?: "")
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("${p.name}: $due", color = if (p.state == "VENCIDA") Palette.Danger else Palette.Text, fontSize = 14.sp, modifier = Modifier.weight(1f))
                        if (canRecord && p.id != null) TextButton(onClick = { recording = v to p }) { Text("Feita") }
                    }
                }
                if (canRecord) TextButton(onClick = { recording = v to null }) { Text("Registrar outra manutenção") }
            }
        }
    } }
    recording?.let { (vehicle, plan) ->
        MaintenanceRecordDialog(vm, vehicle, plan) { saved ->
            recording = null
            if (saved != null) {
                done = saved
                reload++
            }
        }
    }
}

/** Registra a manutenção feita (do plano, que reinicia o ciclo, ou avulsa): data, km do painel e oficina. */
@Composable
private fun MaintenanceRecordDialog(vm: AppViewModel, vehicle: MaintenanceVehicle, plan: MaintenancePlanState?, onDone: (String?) -> Unit) {
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var day by remember { mutableStateOf(LocalDate.now().toString()) }
    var km by remember { mutableStateOf(if (vehicle.mileage > 0) vehicle.mileage.toString() else "") }
    var workshop by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(null) },
        title = { Text(plan?.name ?: "Outra manutenção") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted(vehicle.label + (plan?.let { " · reinicia o ciclo do plano" } ?: ""))
                if (plan == null) OutlinedTextField(value = title, onValueChange = { title = it.take(120) }, label = { Text("O que foi feito") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = day, onValueChange = { day = it.take(10) }, label = { Text("Data (AAAA-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = km, onValueChange = { v -> km = v.filter { it.isDigit() }.take(7) }, label = { Text("Km do painel") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = workshop, onValueChange = { workshop = it.take(120) }, label = { Text("Oficina (opcional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val kmValue = km.toIntOrNull()
                val date = runCatching { LocalDate.parse(day) }.getOrNull()
                error = when {
                    plan == null && title.trim().length < 3 -> "Escreva o que foi feito."
                    date == null -> "Data inválida (ex.: 2026-12-16)."
                    date.isAfter(LocalDate.now()) -> "A data não pode ser no futuro."
                    kmValue == null -> "Informe o km do painel."
                    else -> null
                }
                if (error != null || kmValue == null || date == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.recordMaintenance(
                            MaintenanceRecordPayload(
                                vehicleId = vehicle.id,
                                planId = plan?.id,
                                title = if (plan == null) title.trim() else null,
                                performedAt = date.toString(),
                                km = kmValue,
                                workshop = workshop.trim().ifBlank { null },
                            ),
                        )
                        onDone("${plan?.name ?: title.trim()} registrada em ${vehicle.label}.")
                    } catch (e: ApiException) {
                        error = e.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Registrar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(null) }) { Text("Cancelar") } },
    )
}

/** Sugestões dos passageiros (90 dias). Gestor e administrador respondem; supervisor e TST acompanham. */
@Composable
fun ManagerSuggestionsScreen(vm: AppViewModel) {
    val canHandle = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var handling by remember { mutableStateOf<PassengerSuggestion?>(null) }
    var version by remember { mutableIntStateOf(0) }
    var filter by rememberSaveable { mutableStateOf("ABERTAS") }
    var deleting by remember { mutableStateOf<PassengerSuggestion?>(null) }
    key(version) {
        ManagerLoader<SuggestionList>("Sugestões", { vm.repository.suggestionList() }) { s ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = filter == "ABERTAS", onClick = { filter = "ABERTAS" }, label = { Text("Em aberto") })
                    FilterChip(selected = filter == "TODAS", onClick = { filter = "TODAS" }, label = { Text("Todas (${s.items.size})") })
                }
            }
            if (!canHandle) item { Muted("Quem responde ao passageiro é o gestor ou o administrador. Aqui você acompanha.") }
            val shown = s.items.filter { filter == "TODAS" || it.status in setOf("RECEBIDA", "PRIORIZADA", "EM_ANDAMENTO") }
            if (shown.isEmpty()) item { Muted("Nenhuma sugestão nesta lista.") }
            items(shown, key = { it.id }) { x ->
                AppCard(accent = if (x.status == "RECEBIDA") Palette.Warning else null, onClick = if (canHandle) ({ handling = x }) else null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${x.category} · ${x.protocol}", fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Tag(ManagerRules.suggestionStatusLabel(x.status), when (x.status) { "RESOLVIDA" -> Tone.Success; "RECEBIDA" -> Tone.Warning; "ARQUIVADA" -> Tone.Muted; else -> Tone.Info })
                    }
                    Text(x.text, color = Palette.Text, fontSize = 14.sp)
                    Muted(listOfNotNull(TeamRules.dayBr(x.day), x.vehicle, x.unit, x.priority?.let { "prioridade ${it.lowercase()}" }, x.dueDate?.let { "prazo ${TeamRules.dayBr(it)}" }).joinToString(" · "))
                    x.response?.let { Text("Resposta: $it", color = Palette.Text, fontSize = 13.sp) }
                    x.rating?.let { Muted("Nota do passageiro: ${ManagerRules.stars(it)}") }
                    // Sugestão de teste: gestor e administrador excluem (sai da lista e da nota da empresa).
                    if (canHandle) TextButton(onClick = { deleting = x }) { Text("Excluir", color = Palette.Danger) }
                }
            }
        }
    }
    deleting?.let { x ->
        ConfirmDeleteDialog("Excluir sugestão", "Excluir ${x.protocol}? Ela sai da lista e da nota da empresa, e o link de acompanhamento do passageiro deixa de funcionar. Não tem como desfazer.", { vm.repository.admin.removeSuggestion(x.id) }) { ok ->
            deleting = null
            if (ok) version++
        }
    }
    handling?.let { x ->
        SuggestionDialog(vm, x) { changed ->
            handling = null
            if (changed) version++
        }
    }
}

@Composable
private fun SuggestionDialog(vm: AppViewModel, x: PassengerSuggestion, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    val actions = ManagerRules.suggestionActions(x.status)
    var action by remember { mutableStateOf(actions.firstOrNull()?.first) }
    var priority by remember { mutableStateOf("MEDIA") }
    var response by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Sugestão ${x.protocol}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(x.text, color = Palette.Text, fontSize = 14.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    actions.forEach { (key, text) -> FilterChip(selected = action == key, onClick = { action = key }, label = { Text(text) }) }
                }
                if (action == "PRIORIZAR") {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("ALTA" to "Alta", "MEDIA" to "Média", "BAIXA" to "Baixa").forEach { (key, text) -> FilterChip(selected = priority == key, onClick = { priority = key }, label = { Text(text) }) }
                    }
                }
                if (action == "RESOLVER" || action == "ARQUIVAR") {
                    OutlinedTextField(
                        value = response,
                        onValueChange = { response = it.take(2000) },
                        label = { Text(if (action == "RESOLVER") "Resposta ao passageiro (o que foi feito)" else "Por que foi arquivada") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving && action != null, onClick = {
                val a = action ?: return@TextButton
                if ((a == "RESOLVER" || a == "ARQUIVAR") && response.trim().length < 10) {
                    error = "Escreva pelo menos 10 caracteres para o passageiro."
                    return@TextButton
                }
                saving = true
                scope.launch {
                    try {
                        vm.repository.handleSuggestion(x.id, SuggestionAction(a, priority = if (a == "PRIORIZAR") priority else null, response = response.trim().ifEmpty { null }))
                        onDone(true)
                    } catch (e: ApiException) {
                        error = e.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Fechar uma rota esquecida aberta: km e hora de chegada, com o motivo (gestor e administrador). */
@Composable
fun CloseLegDialog(vm: AppViewModel, legId: String, title: String, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var km by remember { mutableStateOf("") }
    var day by remember { mutableStateOf(LocalDate.now().toString()) }
    var time by remember { mutableStateOf(LocalTime.now().withSecond(0).withNano(0).toString().take(5)) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Fechar rota esquecida") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted(title)
                OutlinedTextField(value = km, onValueChange = { v -> km = v.filter { it.isDigit() }.take(7) }, label = { Text("Km de chegada") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = day, onValueChange = { day = it.take(10) }, label = { Text("Dia (AAAA-MM-DD)") }, singleLine = true, modifier = Modifier.weight(1.3f))
                    OutlinedTextField(value = time, onValueChange = { time = it.take(5) }, label = { Text("Hora") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = note, onValueChange = { note = it.take(300) }, label = { Text("Motivo (ex.: motorista esqueceu de encerrar)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val endKm = km.toIntOrNull()
                val endedAt = runCatching { LocalDateTime.of(LocalDate.parse(day), LocalTime.parse(time)).atZone(ZoneId.systemDefault()).toInstant().toString() }.getOrNull()
                error = when {
                    endKm == null -> "Informe o km de chegada."
                    endedAt == null -> "Data ou hora inválida (ex.: 2026-12-15 e 17:30)."
                    note.trim().length < 5 -> "Escreva o motivo (pelo menos 5 letras)."
                    else -> null
                }
                if (error != null || endKm == null || endedAt == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.closeLeg(legId, CloseLegPayload(endKm, endedAt, note.trim()))
                        onDone(true)
                    } catch (e: ApiException) {
                        error = e.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Fechar rota") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}
