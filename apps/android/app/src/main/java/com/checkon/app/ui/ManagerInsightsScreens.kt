package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.PassengerRating
import com.checkon.app.data.PassengerRatings
import com.checkon.app.data.RatingTreatment
import com.checkon.app.data.TeamPerformance
import com.checkon.app.data.TeamRules
import com.checkon.app.data.VehicleDetail
import kotlinx.coroutines.launch

/** Ficha do veículo: NCs abertas (toque trata), últimas inspeções (toque abre), abastecimentos e viagens. */
@Composable
fun ManagerVehicleScreen(vm: AppViewModel, id: String, onNc: (String) -> Unit, onInspection: (String) -> Unit) {
    var reload by remember { mutableIntStateOf(0) }
    var fixing by remember { mutableStateOf<Pair<String, Int>?>(null) }
    val canFix = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    key(reload) { ManagerLoader<VehicleDetail>("Veículo", { vm.repository.vehicleDetail(id) }) { v ->
        if (canFix) item { SecondaryButton("Corrigir km do veículo", onClick = { fixing = v.label to v.mileage }, modifier = Modifier.fillMaxWidth()) }
        item {
            AppCard(accent = when (v.status) { "BLOQUEADO" -> Palette.Danger; "ATENCAO" -> Palette.Warning; else -> null }) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(v.label, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Palette.Text, modifier = Modifier.weight(1f))
                    Tag(ManagerRules.vehicleStatusLabel(v.status), when (v.status) { "BLOQUEADO" -> Tone.Danger; "ATENCAO" -> Tone.Warning; else -> Tone.Success })
                }
                Muted(listOfNotNull(v.model, v.fleet, ManagerRules.formatKm(v.mileage)).joinToString(" · "))
            }
        }
        item { EmCard(vm, id, canFix) { reload++ } }
        item { SectionTitle("NCs abertas (${v.ncs.size})") }
        if (v.ncs.isEmpty()) item { Muted("Nenhuma NC aberta.") }
        items(v.ncs, key = { "n" + it.id }) { nc ->
            AppCard(accent = if (nc.severity == "CRITICAL") Palette.Danger else null, onClick = { onNc(nc.id) }) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(nc.title, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                    Tag(ManagerRules.severityLabel(nc.severity), if (nc.severity == "CRITICAL") Tone.Danger else Tone.Muted)
                }
                Muted("${ManagerRules.ncStatusLabel(nc.status)} · desde ${TeamRules.dayBr(nc.since)}")
            }
        }
        item { SectionTitle("Últimas inspeções") }
        if (v.inspections.isEmpty()) item { Muted("Nenhuma inspeção ainda.") }
        items(v.inspections, key = { "i" + it.id }) { i ->
            AppCard(accent = if (i.problems > 0) Palette.Warning else null, onClick = { onInspection(i.id) }) {
                Text("${i.day?.let { TeamRules.dayBr(it) } ?: ""} · ${i.driver ?: "—"}", fontWeight = FontWeight.SemiBold, color = Palette.Text)
                Muted(listOfNotNull(i.template, if (i.problems > 0) "${i.problems} fora do padrão" else "tudo conforme").joinToString(" · "))
            }
        }
        if (v.trips.isNotEmpty()) {
            item { SectionTitle("Viagens recentes") }
            items(v.trips, key = { "t" + it.id }) { t ->
                AppCard(accent = if (t.open) Palette.Primary else null) {
                    Text("${TeamRules.dayBr(t.day)} · ${t.driver}", fontWeight = FontWeight.SemiBold, color = Palette.Text)
                    Muted(listOfNotNull(t.text, if (t.open) "em rota" else t.kmDriven?.let { ManagerRules.formatKm(it) }).joinToString(" · "))
                }
            }
        }
        if (v.fuel.isNotEmpty()) {
            item { SectionTitle("Abastecimentos") }
            items(v.fuel, key = { "f" + it.id }) { f ->
                AppCard {
                    Text("${TeamRules.dayBr(f.day)} · ${ManagerRules.liters(f.liters)} · ${ManagerRules.money(f.totalCost)}", fontWeight = FontWeight.SemiBold, color = Palette.Text)
                    Muted(listOfNotNull(f.driver, ManagerRules.formatKm(f.odometerKm)).joinToString(" · "))
                }
            }
        }
    } }
    fixing?.let { (label, km) ->
        FixMileageDialog(vm, id, label, km) { changed ->
            fixing = null
            if (changed) reload++
        }
    }
}

/** Desempenho da equipe em 7 ou 30 dias: km, viagens, inspeções e nota dos passageiros de cada motorista. */
@Composable
fun ManagerPerformanceScreen(vm: AppViewModel, onDriver: (String) -> Unit) {
    var days by rememberSaveable { mutableIntStateOf(7) }
    key(days) {
        ManagerLoader<TeamPerformance>("Desempenho", { vm.repository.teamPerformance(days) }) { p ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = days == 7, onClick = { days = 7 }, label = { Text("7 dias") })
                    FilterChip(selected = days == 30, onClick = { days = 30 }, label = { Text("30 dias") })
                }
            }
            item { Muted("Equipe: ${ManagerRules.formatKm(p.totals.kmDriven)} · ${p.totals.trips} trechos de rota · ${p.totals.inspections} inspeções") }
            if (p.drivers.isEmpty()) item { Muted("Nenhum motorista ativo.") }
            items(p.drivers, key = { it.driver.id }) { r ->
                AppCard(onClick = { onDriver(r.driver.id) }) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        AvatarBadge(r.driver.avatar, r.driver.name, size = 36.dp)
                        Column(Modifier.weight(1f)) {
                            Text(r.driver.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                            Muted("${ManagerRules.formatKm(r.kmDriven)} · ${r.trips} trecho${if (r.trips == 1) "" else "s"} · ${r.inspections} inspeç${if (r.inspections == 1) "ão" else "ões"}")
                        }
                        r.ratingAverage?.let { Text("★ ${"%.1f".format(java.util.Locale.US, it).replace(".", ",")}", fontWeight = FontWeight.Bold, color = Palette.Text) }
                    }
                    if (r.inspectionsWithProblems > 0) Text("${r.inspectionsWithProblems} inspeç${if (r.inspectionsWithProblems == 1) "ão" else "ões"} com itens fora do padrão", color = Palette.Warning, fontSize = 13.sp)
                    if (r.kmDriven == 0 && r.inspections == 0) Muted("Sem atividade no período.")
                }
            }
        }
    }
}

/** Avaliações dos passageiros (30 dias): as que pedem tratativa primeiro; toque para tratar. */
@Composable
fun ManagerRatingsScreen(vm: AppViewModel) {
    var treating by remember { mutableStateOf<PassengerRating?>(null) }
    var version by remember { mutableIntStateOf(0) }
    // Avaliação de teste: gestor e administrador excluem (sai da nota e dos alertas).
    val canDelete = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var deleting by remember { mutableStateOf<PassengerRating?>(null) }
    key(version) {
        ManagerLoader<PassengerRatings>("Avaliações", { vm.repository.passengerRatings() }) { r ->
            item {
                Muted(
                    "Últimos 30 dias: ${r.count} avaliaç${if (r.count == 1) "ão" else "ões"}" +
                        (r.average?.let { " · média ★ " + "%.1f".format(java.util.Locale.US, it).replace(".", ",") } ?: "") +
                        (if (r.alerts > 0) " · ${r.alerts} pedindo tratativa" else ""),
                )
            }
            if (r.items.isEmpty()) item { Muted("Nenhuma avaliação dos passageiros nos últimos 30 dias.") }
            items(r.items, key = { it.id }) { a ->
                val pending = a.alert && a.status != "TRATADA"
                AppCard(accent = if (pending) Palette.Danger else null, onClick = { treating = a }) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(ManagerRules.stars(a.rating), color = if (a.rating <= 2) Palette.Danger else Palette.Text, fontSize = 16.sp, modifier = Modifier.weight(1f))
                        Tag(ManagerRules.ratingStatusLabel(a.status), if (a.status == "TRATADA") Tone.Success else if (pending) Tone.Danger else Tone.Muted)
                    }
                    Muted(listOfNotNull(TeamRules.dayBr(a.day), a.driver?.name ?: "motorista não identificado", a.vehicle).joinToString(" · "))
                    if (a.tags.isNotEmpty()) Text(a.tags.joinToString(" · "), color = Palette.Text, fontSize = 13.sp)
                    a.comment?.let { Text("“$it”", color = Palette.Text, fontSize = 14.sp) }
                    a.treatment?.let { Muted("Tratativa${a.treatedBy?.let { b -> " ($b)" } ?: ""}: $it") }
                    if (canDelete) TextButton(onClick = { deleting = a }) { Text("Excluir", color = Palette.Danger) }
                }
            }
        }
    }
    deleting?.let { a ->
        ConfirmDeleteDialog("Excluir avaliação", "Excluir esta avaliação (${ManagerRules.stars(a.rating)} · ${a.driver?.name ?: "motorista não identificado"})? Ela sai da nota e dos alertas do motorista. Não tem como desfazer.", { vm.repository.admin.removeRating(a.id) }) { ok ->
            deleting = null
            if (ok) version++
        }
    }
    treating?.let { a ->
        TreatRatingDialog(vm, a, onDone = { changed ->
            treating = null
            if (changed) version++
        })
    }
}

@Composable
private fun TreatRatingDialog(vm: AppViewModel, a: PassengerRating, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf(if (a.status == "NOVA") "EM_ANALISE" else a.status) }
    var text by remember { mutableStateOf(a.treatment.orEmpty()) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Tratar avaliação") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("${ManagerRules.stars(a.rating)} · ${a.driver?.name ?: "motorista não identificado"}", color = Palette.Text)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = status == "EM_ANALISE", onClick = { status = "EM_ANALISE" }, label = { Text("Em análise") })
                    FilterChip(selected = status == "TRATADA", onClick = { status = "TRATADA" }, label = { Text("Tratada") })
                }
                OutlinedTextField(value = text, onValueChange = { text = it.take(2000) }, label = { Text("O que foi feito") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                if (status == "TRATADA" && text.trim().length < 5) {
                    error = "Descreva o que foi feito (conversa com o motorista, treinamento...) para marcar como tratada."
                    return@TextButton
                }
                saving = true
                scope.launch {
                    try {
                        vm.repository.treatRating(a.id, RatingTreatment(status, text.trim().ifEmpty { null }))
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
