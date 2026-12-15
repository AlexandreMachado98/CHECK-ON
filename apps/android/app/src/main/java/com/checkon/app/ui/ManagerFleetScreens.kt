package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import com.checkon.app.data.DayMovement
import com.checkon.app.data.FleetVehicle
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/** Frota para o gestor: situação de cada veículo, NCs, quem está rodando, última inspeção e liberar/bloquear. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerFleetScreen(vm: AppViewModel, onVehicle: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<FleetVehicle>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    var filter by rememberSaveable { mutableStateOf("TODOS") }
    var search by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Pair<FleetVehicle, String>?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            items = vm.repository.managerFleet().items
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(Unit) { refresh() }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Frota", it, Tone.Warning, onDismiss = { error = null }) } }
            done?.let { item { Banner("Pronto", it, Tone.Success, onDismiss = { done = null }) } }
            val list = items ?: return@LazyColumn
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("TODOS" to "Todos (${list.size})", "BLOQUEADO" to "Bloqueados (${list.count { it.status == "BLOQUEADO" }})", "EM_USO" to "Em uso (${list.count { it.inUseBy != null }})").forEach { (key, text) ->
                        FilterChip(selected = filter == key, onClick = { filter = key }, label = { Text(text) })
                    }
                }
            }
            if (list.size > 6) {
                item { OutlinedTextField(value = search, onValueChange = { search = it.take(30) }, label = { Text("Buscar placa ou prefixo") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
            }
            val q = search.trim().lowercase()
            val shown = list.filter {
                (filter == "TODOS" || (filter == "BLOQUEADO" && it.status == "BLOQUEADO") || (filter == "EM_USO" && it.inUseBy != null)) &&
                    (q.isEmpty() || it.label.lowercase().contains(q))
            }
            if (shown.isEmpty()) item { Muted("Nenhum veículo nesta situação.") }
            items(shown, key = { it.id }) { v ->
                AppCard(accent = when (v.status) { "BLOQUEADO" -> Palette.Danger; "ATENCAO" -> Palette.Warning; else -> null }, onClick = { onVehicle(v.id) }) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text(v.label, fontWeight = FontWeight.Bold, color = Palette.Text)
                            Muted(listOfNotNull(v.model, v.fleet, ManagerRules.formatKm(v.mileage)).joinToString(" · "))
                        }
                        Tag(ManagerRules.vehicleStatusLabel(v.status), when (v.status) { "BLOQUEADO" -> Tone.Danger; "ATENCAO" -> Tone.Warning; else -> Tone.Success })
                    }
                    if (v.ncs.total > 0) Text("${v.ncs.total} NC${if (v.ncs.total == 1) "" else "s"} aberta${if (v.ncs.total == 1) "" else "s"}${if (v.ncs.critical > 0) " (${v.ncs.critical} crítica${if (v.ncs.critical == 1) "" else "s"})" else ""}", color = if (v.ncs.critical > 0) Palette.Danger else Palette.Text, fontSize = 14.sp)
                    v.inUseBy?.let { Text("Em uso: ${it.driver} desde ${if (it.day.isNotEmpty()) TeamRules.dayBr(it.day) + " " else ""}${it.since}", color = Palette.Text, fontSize = 14.sp) }
                    Muted(v.lastInspection?.let { "Última inspeção: ${TeamRules.dayBr(it.day)}${it.driver?.let { d -> " por $d" } ?: ""}" } ?: "Sem inspeção registrada")
                    OutlinedButton(onClick = { confirm = v to if (v.status == "BLOQUEADO") "LIBERADO" else "BLOQUEADO" }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (v.status == "BLOQUEADO") "Liberar" else "Bloquear")
                    }
                }
            }
        }
    }

    confirm?.let { (v, target) ->
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(if (target == "LIBERADO") "Liberar o veículo?" else "Bloquear o veículo?") },
            text = { Text(if (target == "LIBERADO") "${v.label} volta a poder rodar." else "${v.label} fica impedido de rodar até ser liberado.") },
            confirmButton = {
                TextButton(onClick = {
                    confirm = null
                    scope.launch {
                        try {
                            vm.repository.vehicleStatus(v.id, target)
                            done = if (target == "LIBERADO") "${v.label} liberado." else "${v.label} bloqueado."
                            refresh()
                        } catch (e: ApiException) {
                            error = e.message
                        }
                    }
                }) { Text(if (target == "LIBERADO") "Liberar" else "Bloquear") }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Cancelar") } },
        )
    }
}

/** Movimento de hoje: todos os trechos de rota (abertos primeiro, com km) e todas as inspeções (com itens fora do padrão). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerDayScreen(vm: AppViewModel, onDriver: (String) -> Unit, onInspection: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<DayMovement?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var tab by rememberSaveable { mutableStateOf("ROTAS") }
    // Rota aberta esquecida: gestor e administrador fecham daqui.
    val canClose = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var closing by remember { mutableStateOf<Pair<String, String>?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            data = vm.repository.dayMovement()
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(Unit) { refresh() }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Movimento do dia", it, Tone.Warning, onDismiss = { error = null }) } }
            val d = data ?: return@LazyColumn
            item {
                Muted("Hoje: ${ManagerRules.formatKm(d.kmDriven)} rodados · ${d.trips.count { it.open }} em rota agora · ${d.inspections.size} inspeç${if (d.inspections.size == 1) "ão" else "ões"}")
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = tab == "ROTAS", onClick = { tab = "ROTAS" }, label = { Text("Rotas (${d.trips.size})") })
                    FilterChip(selected = tab == "INSPECOES", onClick = { tab = "INSPECOES" }, label = { Text("Inspeções (${d.inspections.size})") })
                }
            }
            if (tab == "ROTAS") {
                if (d.trips.isEmpty()) item { Muted("Nenhuma rota hoje.") }
                items(d.trips, key = { "t" + it.id }) { t ->
                    AppCard(accent = if (t.open) Palette.Primary else null, onClick = { onDriver(t.driverId) }) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(t.driver, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                            Tag(if (t.open) "Em rota" else "Concluído", if (t.open) Tone.Info else Tone.Success)
                        }
                        Text("${t.text} · ${t.vehicle}", color = Palette.Text, fontSize = 14.sp)
                        Muted(
                            listOfNotNull(
                                (if (t.startedDay.isNotEmpty() && t.startedDay != d.day) "saiu ${TeamRules.dayBr(t.startedDay)} " else "saiu ") + t.startedAt,
                                t.endedAt?.let { "chegou $it" },
                                t.kmDriven?.let { ManagerRules.formatKm(it) },
                            ).joinToString(" · "),
                        )
                        if (t.open && canClose && t.startedDay.isNotEmpty() && t.startedDay != d.day) {
                            TextButton(onClick = { closing = t.id to "${t.driver} · ${t.vehicle} · ${t.text}" }) { Text("Fechar rota esquecida") }
                        }
                    }
                }
            } else {
                if (d.inspections.isEmpty()) item { Muted("Nenhuma inspeção hoje.") }
                items(d.inspections, key = { "i" + it.id }) { i ->
                    AppCard(accent = if (i.problems > 0) Palette.Warning else null, onClick = { onInspection(i.id) }) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(i.driver, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                            Tag(if (i.problems > 0) "${i.problems} fora do padrão" else "Conforme", if (i.problems > 0) Tone.Warning else Tone.Success)
                        }
                        Muted(listOfNotNull(i.at, i.vehicle, i.template).joinToString(" · "))
                    }
                }
            }
        }
    }
    closing?.let { (legId, title) ->
        CloseLegDialog(vm, legId, title) { changed ->
            closing = null
            if (changed) scope.launch { refresh() }
        }
    }
}
