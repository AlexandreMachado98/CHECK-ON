package com.checkon.app.ui

import com.checkon.app.data.PanelExpiration
import com.checkon.app.data.AdminRules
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
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.checkon.app.data.InspectionRow
import com.checkon.app.data.ManagerExpirations
import com.checkon.app.data.ManagerFuel
import com.checkon.app.data.ManagerInspection
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/** Carrega uma tela do gestor (puxar para atualizar, sem internet avisa). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun <T> ManagerLoader(title: String, load: suspend () -> T, content: androidx.compose.foundation.lazy.LazyListScope.(T) -> Unit) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<T?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    suspend fun refresh() {
        loading = true
        try {
            data = load()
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
            error?.let { item { Banner(title, it, Tone.Warning, onDismiss = { error = null }) } }
            data?.let { content(it) }
        }
    }
}

/** Inspeção completa: os itens fora do padrão primeiro, com observação e foto; depois os conformes. */
@Composable
fun ManagerInspectionScreen(vm: AppViewModel, id: String, onDeleted: () -> Unit = {}) {
    var viewing by remember { mutableStateOf<String?>(null) }
    var showAll by rememberSaveable { mutableStateOf(false) }
    // Inspeção lançada por engano: gestor e administrador excluem (com as NCs abertas por ela), como no portal.
    val canDelete = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var deleting by remember { mutableStateOf(false) }
    if (deleting) {
        ConfirmDeleteDialog("Excluir inspeção", "Excluir esta inspeção com respostas, fotos, assinatura e as NCs abertas por ela? Não tem como desfazer.", { vm.repository.admin.removeInspection(id) }) { ok ->
            deleting = false
            if (ok) onDeleted()
        }
    }
    ManagerLoader<ManagerInspection>("Inspeção", { vm.repository.managerInspection(id) }) { c ->
        if (canDelete) item { TextButton(onClick = { deleting = true }) { Text("Excluir esta inspeção", color = Palette.Danger) } }
        item {
            AppCard(accent = if (c.problems > 0) Palette.Warning else null) {
                Text("${c.vehicle.label} · ${c.day?.let { TeamRules.dayBr(it) } ?: ""} ${c.at ?: ""}".trim(), fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Palette.Text)
                Muted(listOfNotNull(c.driver?.name, c.template, c.odometerKm?.let { ManagerRules.formatKm(it) }).joinToString(" · "))
                c.formVersion?.let { Muted("Versão do checklist: $it") }
                Tag(if (c.problems > 0) "${c.problems} ite${if (c.problems == 1) "m" else "ns"} fora do padrão" else "Tudo conforme", if (c.problems > 0) Tone.Warning else Tone.Success)
                c.signedName?.let { Muted("Assinado por $it") }
                c.warning?.let { Text(it, color = Palette.Warning, fontSize = 13.sp) }
            }
        }
        val problems = c.answers.filter { it.status == "NAO_CONFORME" }
        val others = c.answers.filter { it.status != "NAO_CONFORME" }
        if (problems.isNotEmpty()) item { SectionTitle("Fora do padrão") }
        items(problems, key = { it.id }) { a ->
            AppCard(accent = if (a.critical) Palette.Danger else Palette.Warning) {
                Text(a.item, fontWeight = FontWeight.Bold, color = Palette.Text)
                a.category?.let { Muted(it) }
                a.value?.let { Text("Resposta: $it", color = Palette.Text, fontSize = 14.sp) }
                a.observations?.let { Text(it, color = Palette.Text, fontSize = 14.sp) }
                // Até 3 fotos do item (inspeções antigas têm só photoUrl).
                val photos = a.photoUrls.ifEmpty { listOfNotNull(a.photoUrl) }
                if (photos.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        photos.forEach { url -> RemoteImage(url, 96.dp) { viewing = url } }
                    }
                }
            }
        }
        if (others.isNotEmpty()) {
            item {
                TextButton(onClick = { showAll = !showAll }) { Text(if (showAll) "Esconder os outros itens" else "Ver os outros ${others.size} itens") }
            }
            if (showAll) {
                items(others, key = { it.id }) { a ->
                    AppCard {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(a.item, color = Palette.Text, modifier = Modifier.weight(1f))
                            Tag(if (a.status == "NA") "Não se aplica" else "Conforme", if (a.status == "NA") Tone.Muted else Tone.Success)
                        }
                        a.value?.let { Muted(it) }
                    }
                }
            }
        }
    }
    viewing?.let { url ->
        AlertDialog(onDismissRequest = { viewing = null }, confirmButton = { TextButton(onClick = { viewing = null }) { Text("Fechar") } }, text = { RemoteImage(url, 320.dp) })
    }
}

/** Abastecimentos dos últimos 30 dias: total, consumo por veículo e cada abastecimento (preço suspeito marcado). */
@Composable
fun ManagerFuelScreen(vm: AppViewModel) {
    var tab by rememberSaveable { mutableStateOf("LISTA") }
    ManagerLoader<ManagerFuel>("Abastecimentos", { vm.repository.managerFuel() }) { f ->
        item {
            Muted("Últimos 30 dias: ${f.totals.count} abastecimento${if (f.totals.count == 1) "" else "s"} · ${ManagerRules.liters(f.totals.liters)} · ${ManagerRules.money(f.totals.totalCost)}")
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = tab == "LISTA", onClick = { tab = "LISTA" }, label = { Text("Abastecimentos") })
                FilterChip(selected = tab == "VEICULOS", onClick = { tab = "VEICULOS" }, label = { Text("Por veículo") })
            }
        }
        if (tab == "LISTA") {
            if (f.records.isEmpty()) item { Muted("Nenhum abastecimento nos últimos 30 dias.") }
            items(f.records, key = { it.id }) { r ->
                AppCard(accent = if (r.priceWarning) Palette.Warning else null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${TeamRules.dayBr(r.day)} · ${r.vehicle}", fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Text(ManagerRules.money(r.totalCost), fontWeight = FontWeight.Bold, color = Palette.Text)
                    }
                    Muted(listOfNotNull(r.driver, ManagerRules.liters(r.liters), ManagerRules.formatKm(r.odometerKm), if (r.fullTank) null else "parcial", r.station).joinToString(" · "))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        r.pricePerLiter?.let { Text("${ManagerRules.money(it)}/L", color = if (r.priceWarning) Palette.Warning else Palette.Text, fontSize = 14.sp) }
                        r.kmPerLiter?.let { Text("%.1f km/L".format(java.util.Locale.US, it).replace(".", ","), color = Palette.Text, fontSize = 14.sp) }
                    }
                    if (r.priceWarning) Text("Preço por litro fora do normal: confira o valor e os litros.", color = Palette.Warning, fontSize = 13.sp)
                }
            }
        } else {
            items(f.vehicles, key = { it.label }) { v ->
                AppCard {
                    Text(v.label, fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("${v.count} abastecimento${if (v.count == 1) "" else "s"} · ${ManagerRules.liters(v.liters)} · ${ManagerRules.money(v.totalCost)}")
                    Text(v.kmPerLiter?.let { "Consumo: " + "%.1f km/L".format(java.util.Locale.US, it).replace(".", ",") } ?: "Consumo: precisa de dois tanques cheios", color = Palette.Text, fontSize = 14.sp)
                }
            }
        }
    }
}

/** Histórico de inspeções: hoje, 7 ou 30 dias, todas ou só as com problema, busca por placa ou motorista. */
@Composable
fun ManagerInspectionsScreen(vm: AppViewModel, onInspection: (String) -> Unit) {
    var days by rememberSaveable { mutableIntStateOf(7) }
    var onlyProblems by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    key(days, onlyProblems) {
        ManagerLoader<List<InspectionRow>>("Inspeções", { vm.repository.managerInspections(days, onlyProblems) }) { list ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1 to "Hoje", 7 to "7 dias", 30 to "30 dias").forEach { (d, l) -> FilterChip(selected = days == d, onClick = { days = d }, label = { Text(l) }) }
                }
            }
            item { FilterChip(selected = onlyProblems, onClick = { onlyProblems = !onlyProblems }, label = { Text("Só com problema") }) }
            item {
                OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Placa ou motorista") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            val q = query.trim().lowercase()
            val shown = if (q.isEmpty()) list else list.filter { it.vehicle.lowercase().contains(q) || it.driver.lowercase().contains(q) }
            item { Muted("${shown.size} inspeç${if (shown.size == 1) "ão" else "ões"}" + if (list.size >= 200) " (as 200 mais recentes)" else "") }
            if (shown.isEmpty()) item { Muted("Nenhuma inspeção encontrada.") }
            items(shown, key = { it.id }) { r ->
                AppCard(accent = if (r.problems > 0) Palette.Danger else null, onClick = { onInspection(r.id) }) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(r.vehicle, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Text(listOfNotNull(r.day?.let { TeamRules.dayBr(it) }, r.at).joinToString(" "), color = Palette.Muted, fontSize = 13.sp)
                    }
                    Muted(listOfNotNull(r.driver, r.template).joinToString(" · "))
                    Text(
                        if (r.problems > 0) "${r.problems} item${if (r.problems == 1) "" else "s"} fora do padrão" else "Tudo conforme",
                        color = if (r.problems > 0) Palette.Danger else Palette.Primary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}

/** Vencimentos dos próximos 60 dias: CNH, treinamentos, integrações e documentos dos veículos. */
@Composable
fun ManagerExpirationsScreen(vm: AppViewModel) {
    var filter by rememberSaveable { mutableStateOf("TODOS") }
    // Gestor e administrador corrigem a data direto da lista (renovou a CNH, o CRLV...).
    val canEdit = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var reload by remember { mutableIntStateOf(0) }
    var editing by remember { mutableStateOf<PanelExpiration?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    key(reload) { ManagerLoader<ManagerExpirations>("Vencimentos", { vm.repository.managerExpirations() }) { e ->
        done?.let { msg -> item { Banner("Pronto", msg, Tone.Success, onDismiss = { done = null }) } }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = filter == "TODOS", onClick = { filter = "TODOS" }, label = { Text("Todos (${e.items.size})") })
                FilterChip(selected = filter == "VENCIDO", onClick = { filter = "VENCIDO" }, label = { Text("Vencidos (${e.counts.expired})") })
                FilterChip(selected = filter == "VENCE_EM_BREVE", onClick = { filter = "VENCE_EM_BREVE" }, label = { Text("A vencer (${e.counts.soon})") })
            }
        }
        val shown = e.items.filter { filter == "TODOS" || it.state == filter }
        if (shown.isEmpty()) item { Muted("Nada vencido ou a vencer nos próximos 60 dias.") }
        items(shown, key = { it.label + it.subject.name + it.expiresAt }) { x ->
            val laudo = canEdit && x.kind == "ELETROMECANICA" && x.subject.id.isNotEmpty()
            val editable = laudo || (canEdit && x.subject.id.isNotEmpty() && AdminRules.expirationEditable(x.kind) && (x.kind != "TREINAMENTO" || x.refId != null))
            AppCard(accent = if (x.daysLeft < 0) Palette.Danger else if (x.daysLeft <= 15) Palette.Warning else null, onClick = if (editable) ({ editing = x }) else null) {
                Text("${x.label} · ${x.subject.name}", fontWeight = FontWeight.Bold, color = Palette.Text)
                Muted("${if (x.subject.type == "VEHICLE") "Veículo" else "Colaborador"} · ${TeamRules.dayBr(x.expiresAt)} · ${ManagerRules.expirationLine(x)}")
                if (editable) Text(if (laudo) "Toque para registrar o novo laudo." else "Toque para informar a nova validade.", color = Palette.Primary, fontSize = 13.sp)
            }
        }
    } }
    editing?.let { x ->
        if (x.kind == "ELETROMECANICA") {
            EmInspectionDialog(vm, x.subject.id) { ok -> editing = null; if (ok) { done = "Laudo eletromecânico de ${x.subject.name} registrado."; reload++ } }
        } else {
            ExpirationDateDialog(vm, x) { msg -> editing = null; if (msg != null) { done = msg; reload++ } }
        }
    }
}
