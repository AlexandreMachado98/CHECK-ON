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
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.FixLegKmPayload
import com.checkon.app.data.FixMileagePayload
import com.checkon.app.data.LegEditPayload
import com.checkon.app.data.KmFixRules
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.RouteHistory
import com.checkon.app.data.RouteHistoryRow
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/** Histórico de rotas: período, abertas/encerradas, busca; gestor fecha rota esquecida e corrige km. */
@Composable
fun ManagerRoutesScreen(vm: AppViewModel) {
    var days by rememberSaveable { mutableIntStateOf(7) }
    var status by rememberSaveable { mutableStateOf("ALL") }
    var query by rememberSaveable { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    var closing by remember { mutableStateOf<RouteHistoryRow?>(null) }
    var fixing by remember { mutableStateOf<RouteHistoryRow?>(null) }
    val canEdit = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    // Seleção de viagens (ida e volta) para unificar duplicadas ou excluir uma lançada por engano.
    var selecting by remember { mutableStateOf(false) }
    val selected = remember { mutableStateListOf<String>() }
    var merging by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<String?>(null) }
    key(days, status, reload) {
        ManagerLoader<RouteHistory>("Rotas", { vm.repository.routeHistory(days, status) }) { h ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1 to "Hoje", 7 to "7 dias", 30 to "30 dias", 90 to "90 dias").forEach { (d, l) -> FilterChip(selected = days == d, onClick = { days = d }, label = { Text(l) }) }
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("ALL" to "Todas", "OPEN" to "Abertas", "DONE" to "Encerradas").forEach { (s, l) -> FilterChip(selected = status == s, onClick = { status = s }, label = { Text(l) }) }
                }
            }
            item {
                StatRow(
                    Stat("Km rodados", ManagerRules.formatKm(h.totalKm), "${h.legs} trecho${if (h.legs == 1) "" else "s"}", Tone.Info),
                    Stat("Abertas", "${h.open}", if (h.open > 0) "sem chegada registrada" else "todas encerradas", if (h.open > 0) Tone.Warning else Tone.Success),
                )
            }
            if (h.drivers.isNotEmpty()) {
                item { SectionTitle("Quem mais rodou") }
                item {
                    AppCard {
                        h.drivers.take(5).forEach { d ->
                            Row(Modifier.fillMaxWidth()) {
                                Text(d.name, color = Palette.Text, modifier = Modifier.weight(1f))
                                Text("${ManagerRules.formatKm(d.km)} · ${d.legs}", color = Palette.Muted, fontSize = 13.sp)
                            }
                        }
                    }
                }
            }
            if (canEdit) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = selecting, onClick = { selecting = !selecting; selected.clear() }, label = { Text(if (selecting) "Selecionando viagens" else "Unificar ou excluir viagens") })
                        if (selecting && selected.size >= 2) TextButton(onClick = { merging = true }) { Text("Unificar (${selected.size})") }
                        if (selecting && selected.size == 1) TextButton(onClick = { deleting = selected.first() }) { Text("Excluir", color = Palette.Danger) }
                    }
                }
                if (selecting) item { Muted("Toque nas viagens: 2 ou mais para unificar (duplicadas), 1 para excluir.") }
            }
            item {
                OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Placa, motorista ou destino") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            val q = query.trim().lowercase()
            val shown = if (q.isEmpty()) h.rows else h.rows.filter { listOf(it.vehicle, it.driver, it.route, it.workFront ?: "").any { s -> s.lowercase().contains(q) } }
            if (h.truncated) item { Muted("Mostrando os trechos mais recentes. Para o período todo, use o relatório do portal.") }
            if (shown.isEmpty()) item { Muted("Nenhuma rota encontrada.") }
            items(shown, key = { it.id }) { r ->
                val open = r.status == "OPEN"
                val picked = r.tripId in selected
                AppCard(
                    accent = if (picked) Palette.Primary else if (open) Palette.Warning else null,
                    onClick = when {
                        !canEdit -> null
                        selecting -> ({ if (picked) selected.remove(r.tripId) else selected.add(r.tripId); Unit })
                        else -> ({ if (open) { closing = r } else { fixing = r } })
                    },
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(r.route.ifBlank { "Rota" }, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Text(r.kmDriven?.let { ManagerRules.formatKm(it) } ?: "em rota", fontWeight = FontWeight.Bold, color = if (open) Palette.Warning else Palette.Text)
                    }
                    Muted(listOfNotNull(r.driver, r.vehicle, r.workFront).joinToString(" · "))
                    Muted(
                        "${TeamRules.dayBr(r.day)} · saída ${KmFixRules.clock(r.startedAt)} (${ManagerRules.formatKm(r.startKm)})" +
                            (r.endKm?.let { " · chegada ${KmFixRules.clock(r.endedAt)} (${ManagerRules.formatKm(it)})" } ?: ""),
                    )
                    if (!r.checklist) Text("Sem checklist do veículo nesse dia", color = Palette.Danger, fontSize = 13.sp)
                    r.edited?.let { Text("Corrigido por $it", color = Palette.Muted, fontSize = 12.sp) }
                    if (canEdit) Text(if (open) "Toque para fechar a rota esquecida." else "Toque para corrigir o trecho (km, horários, origem e destino).", color = Palette.Primary, fontSize = 13.sp)
                }
            }
        }
    }
    closing?.let { r ->
        CloseLegDialog(vm, r.id, "${r.driver} · ${r.vehicle} · ${r.route}") { changed ->
            closing = null
            if (changed) reload++
        }
    }
    fixing?.let { r ->
        LegEditDialog(vm, r) { changed ->
            fixing = null
            if (changed) reload++
        }
    }
    if (merging) {
        MergeTripsDialog(vm, selected.toList()) { changed ->
            merging = false
            if (changed) { selected.clear(); selecting = false; reload++ }
        }
    }
    deleting?.let { trip ->
        ConfirmDeleteDialog("Excluir viagem", "Excluir a viagem (ida e volta) com os km registrados? Não tem como desfazer.", { vm.repository.admin.removeTrip(trip) }) { ok ->
            deleting = null
            if (ok) { selected.clear(); selecting = false; reload++ }
        }
    }
}

/** Unifica viagens duplicadas: mostra como fica (prévia) e grava ao confirmar. */
@Composable
private fun MergeTripsDialog(vm: AppViewModel, tripIds: List<String>, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var preview by remember { mutableStateOf<com.checkon.app.data.MergePreview?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(tripIds) {
        try {
            preview = vm.repository.admin.mergeTrips(tripIds, dryRun = true)
        } catch (e: ApiException) {
            error = e.message
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(false) },
        title = { Text("Unificar viagens") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val p = preview
                if (p != null) {
                    Muted("Fica assim (${if (p.removed == 1) "1 trecho duplicado sai" else "${p.removed} trechos duplicados saem"}):")
                    p.legs.forEach { l -> Text("${l.label} · ${l.kmDriven?.let { ManagerRules.formatKm(it) } ?: "em rota"}", color = Palette.Text, fontSize = 14.sp) }
                } else if (error == null) {
                    Muted("Conferindo...")
                }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && preview != null, onClick = {
                busy = true
                scope.launch {
                    try {
                        vm.repository.admin.mergeTrips(tripIds, dryRun = false)
                        onDone(true)
                    } catch (e: ApiException) {
                        error = e.message
                    } finally {
                        busy = false
                    }
                }
            }) { Text(if (busy) "Unificando..." else "Unificar") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Corrige o km de saída e de chegada de um trecho encerrado (com motivo). */
@Composable
fun FixLegKmDialog(vm: AppViewModel, leg: RouteHistoryRow, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var start by remember { mutableStateOf(leg.startKm.toString()) }
    var end by remember { mutableStateOf(leg.endKm?.toString() ?: "") }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Corrigir km do trecho") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted("${leg.driver} · ${leg.vehicle} · ${TeamRules.dayBr(leg.day)}")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = start, onValueChange = { v -> start = v.filter { it.isDigit() }.take(7) }, label = { Text("Km saída") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                    OutlinedTextField(value = end, onValueChange = { v -> end = v.filter { it.isDigit() }.take(7) }, label = { Text("Km chegada") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }
                val s = start.toIntOrNull(); val e = end.toIntOrNull()
                if (s != null && e != null && e >= s) Muted("Rodou ${ManagerRules.formatKm(e - s)}")
                OutlinedTextField(value = note, onValueChange = { note = it.take(300) }, label = { Text("Motivo (ex.: digitou um zero a mais)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val s = start.toIntOrNull(); val e = end.toIntOrNull()
                error = KmFixRules.legProblem(s, e, note)
                if (error != null || s == null || e == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.fixLegKm(leg.id, FixLegKmPayload(s, e, note.trim()))
                        onDone(true)
                    } catch (ex: ApiException) {
                        error = ex.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Corrige o km (hodômetro) do veículo, por exemplo quando alguém digitou um zero a mais. */
@Composable
fun FixMileageDialog(vm: AppViewModel, vehicleId: String, label: String, current: Int, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var km by remember { mutableStateOf(current.toString()) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Corrigir km do veículo") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted("$label · hoje ${ManagerRules.formatKm(current)}. Os próximos registros passam a comparar com o km corrigido.")
                OutlinedTextField(value = km, onValueChange = { v -> km = v.filter { it.isDigit() }.take(7) }, label = { Text("Km certo do painel") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = note, onValueChange = { note = it.take(300) }, label = { Text("Motivo") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val value = km.toIntOrNull()
                error = KmFixRules.mileageProblem(value, note)
                if (error != null || value == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.fixMileage(vehicleId, FixMileagePayload(value, note.trim()))
                        onDone(true)
                    } catch (ex: ApiException) {
                        error = ex.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}


/** "2026-12-16T10:30:00Z" -> ("2026-12-16", "07:30") no fuso do celular. */
private fun localParts(iso: String?): Pair<String, String> =
    iso?.let { runCatching { java.time.Instant.parse(it).atZone(java.time.ZoneId.systemDefault()) }.getOrNull() }
        ?.let { it.toLocalDate().toString() to it.toLocalTime().withSecond(0).withNano(0).toString().take(5) }
        ?: ("" to "")

/** Dia + hora locais -> instante ISO para a API (ou null se inválidos). */
private fun toIso(day: String, time: String): String? = runCatching {
    java.time.LocalDateTime.of(java.time.LocalDate.parse(day), java.time.LocalTime.parse(time)).atZone(java.time.ZoneId.systemDefault()).toInstant().toString()
}.getOrNull()

/** Corrige o trecho inteiro (km, horários, origem e destino), com motivo — as mesmas regras do portal. */
@Composable
fun LegEditDialog(vm: AppViewModel, leg: RouteHistoryRow, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    val (sDay, sTime) = localParts(leg.startedAt)
    val (eDay, eTime) = localParts(leg.endedAt)
    var startDay by remember { mutableStateOf(sDay) }
    var startTime by remember { mutableStateOf(sTime) }
    var endDay by remember { mutableStateOf(eDay) }
    var endTime by remember { mutableStateOf(eTime) }
    var startKm by remember { mutableStateOf(leg.startKm.toString()) }
    var endKm by remember { mutableStateOf(leg.endKm?.toString() ?: "") }
    var origin by remember { mutableStateOf(leg.originName.orEmpty()) }
    var destination by remember { mutableStateOf(leg.destinationName.orEmpty()) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Corrigir trecho") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted("${leg.driver} · ${leg.vehicle}")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = startDay, onValueChange = { startDay = it.take(10) }, label = { Text("Saída: dia") }, singleLine = true, modifier = Modifier.weight(1.3f))
                    OutlinedTextField(value = startTime, onValueChange = { startTime = it.take(5) }, label = { Text("Hora") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = endDay, onValueChange = { endDay = it.take(10) }, label = { Text("Chegada: dia") }, singleLine = true, modifier = Modifier.weight(1.3f))
                    OutlinedTextField(value = endTime, onValueChange = { endTime = it.take(5) }, label = { Text("Hora") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = startKm, onValueChange = { v -> startKm = v.filter { it.isDigit() }.take(7) }, label = { Text("Km saída") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                    OutlinedTextField(value = endKm, onValueChange = { v -> endKm = v.filter { it.isDigit() }.take(7) }, label = { Text("Km chegada") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = origin, onValueChange = { origin = it.take(120) }, label = { Text("Origem") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = destination, onValueChange = { destination = it.take(120) }, label = { Text("Destino") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = note, onValueChange = { note = it.take(300) }, label = { Text("Motivo (ex.: motorista digitou errado)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val s = startKm.toIntOrNull()
                val e = endKm.toIntOrNull()
                val startedAt = toIso(startDay, startTime)
                val endedAt = toIso(endDay, endTime)
                error = when {
                    startedAt == null -> "Saída inválida (ex.: 2026-12-16 e 07:30)."
                    endedAt == null -> "Chegada inválida (ex.: 2026-12-16 e 17:30)."
                    else -> KmFixRules.legProblem(s, e, note)
                }
                if (error != null || s == null || e == null || startedAt == null || endedAt == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.editLeg(
                            leg.id,
                            LegEditPayload(
                                startKm = s,
                                endKm = e,
                                startedAt = startedAt,
                                endedAt = endedAt,
                                originName = origin.trim().ifBlank { null },
                                destinationName = destination.trim().ifBlank { null },
                                note = note.trim(),
                            ),
                        )
                        onDone(true)
                    } catch (ex: ApiException) {
                        error = ex.message
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}
