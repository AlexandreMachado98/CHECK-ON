package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.ManagerPanel
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/** Guarda o último painel enquanto o app está aberto (voltar para a aba não pisca vazio). */
private var lastPanel: ManagerPanel? = null

/** Aba Gestão: supervisor, gestor, administrador e TST acompanham a operação do dia, como no Painel do dia do portal. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerScreen(vm: AppViewModel, onTeam: () -> Unit, onNcs: () -> Unit = {}, onExtras: () -> Unit = {}, onSchedule: () -> Unit = {}, onMyWork: () -> Unit = {}, onFleet: () -> Unit = {}, onDay: () -> Unit = {}, onFuel: () -> Unit = {}, onExpirations: () -> Unit = {}, onPerformance: () -> Unit = {}, onRatings: () -> Unit = {}, onMaintenance: () -> Unit = {}, onSuggestions: () -> Unit = {}, onPeople: () -> Unit = {}, onVehicleKm: () -> Unit = {}, onInspections: () -> Unit = {}, onRoutes: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var panel by remember { mutableStateOf(lastPanel) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var showAllExpirations by rememberSaveable { mutableStateOf(false) }
    // Rota esquecida: gestor e administrador fecham pelo app (como no portal).
    val canClose = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var closing by remember { mutableStateOf<Pair<String, String>?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            panel = vm.repository.managerPanel().also { lastPanel = it }
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet: mostrando a última consulta." else e.message
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { refresh() }
    LaunchedEffect(Unit) { vm.checkForUpdate() }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { vm.checkForUpdate(); scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            // Atualização do aplicativo (a mesma do motorista: avisa e instala a versão nova).
            item { UpdateCard(vm) }
            error?.let { item { Banner("Gestão", it, Tone.Warning, onDismiss = { error = null }) } }
            val p = panel
            if (p == null) {
                if (!loading) item { Muted("Não foi possível carregar os indicadores. Puxe a tela para baixo para tentar de novo.") }
                item { AppVersionFooter(vm) }
                return@LazyColumn
            }
            item { Muted("Hoje · atualizado às ${TeamRules.clock(p.downloadedAt)} · puxe para atualizar") }

            // Hoje: quem está trabalhando e quanto a frota já rodou (toque para ver as rotas e inspeções do dia).
            item {
                StatRow(
                    Stat("Em atividade hoje", "${p.today.activeDrivers}", "motoristas com checklist ou rota", Tone.Info, onDay),
                    Stat("Km hoje", ManagerRules.formatKm(p.today.kmDriven), "${p.today.trips} trecho${if (p.today.trips == 1) "" else "s"} · ${p.inRoute} em rota agora", Tone.Info, onDay),
                )
            }

            // Placar do dia: o que pede atenção primeiro.
            item {
                val pct = ManagerRules.percent(p.checklists.done, p.checklists.expected)
                StatRow(
                    Stat("Checklists", "${p.checklists.done}/${p.checklists.expected}", pct?.let { "$it% · ontem ${p.checklists.yesterday}" } ?: "ontem ${p.checklists.yesterday}", if (pct != null && pct < 70) Tone.Warning else Tone.Success),
                    Stat("Em rota agora", "${p.inRoute}", "motoristas rodando", Tone.Muted),
                )
            }
            item {
                StatRow(
                    Stat("Não começaram", "${p.notStarted.count}", if (p.notStarted.late > 0) "${p.notStarted.late} atrasado${if (p.notStarted.late == 1) "" else "s"}" else "no horário", if (p.notStarted.late > 0) Tone.Danger else Tone.Muted),
                    Stat("NCs abertas", "${p.ncs.total}", (p.ncs.bySeverity["CRITICAL"] ?: 0).let { if (it > 0) "$it crítica${if (it == 1) "" else "s"}" else "nenhuma crítica" }, if ((p.ncs.bySeverity["CRITICAL"] ?: 0) > 0) Tone.Danger else Tone.Muted),
                )
            }
            // Ausentes hoje pela escala (férias, atestado...): quem não vem e por quê (toque abre a escala).
            if (p.absences.isNotEmpty()) item {
                AppCard(accent = Palette.Warning, onClick = onSchedule) {
                    Text("Ausentes hoje (${p.absences.size})", fontWeight = FontWeight.Bold, color = Palette.Text)
                    p.absences.take(5).forEach { a ->
                        Text(
                            listOfNotNull(a.code, a.name, a.label, a.until?.let { if (it == p.day) "volta amanhã" else "até ${TeamRules.dayBr(it)}" }).joinToString(" · "),
                            fontSize = 13.sp, color = Palette.Text, maxLines = 1,
                        )
                    }
                    if (p.absences.size > 5) Muted("e mais ${p.absences.size - 5}. Toque para abrir a escala.")
                }
            }
            item {
                StatRow(
                    Stat("Frota", "${p.fleet.released}/${p.fleet.total}", if (p.fleet.blocked > 0) "${p.fleet.blocked} bloqueado${if (p.fleet.blocked == 1) "" else "s"}" else "liberados", if (p.fleet.blocked > 0) Tone.Danger else Tone.Success, onFleet),
                    Stat("Vencimentos", "${p.expirations.counts.expired + p.expirations.counts.soon}", "${p.expirations.counts.expired} vencido${if (p.expirations.counts.expired == 1) "" else "s"} · 30 dias", if (p.expirations.counts.expired > 0) Tone.Danger else if (p.expirations.counts.soon > 0) Tone.Warning else Tone.Muted, onExpirations),
                )
            }

            // Atalhos em grupos (antes eram cartões soltos, um embaixo do outro).
            item { SectionTitle("Operação") }
            item {
                TileRow(
                    Tile("Equipe de hoje", "quem trabalha, folga e está em rota", onClick = onTeam),
                    Tile("Movimento do dia", "rotas com km e inspeções", onClick = onDay),
                )
            }
            item {
                TileRow(
                    Tile("Escala", "mudar turno, veículo, folga", onClick = onSchedule),
                    Tile("Desempenho", "km, inspeções e notas", onClick = onPerformance),
                )
            }
            item {
                TileRow(
                    Tile("Inspeções", "histórico e as com problema", onClick = onInspections),
                    Tile("Meu trabalho", "minhas inspeções e rotas", onClick = onMyWork),
                )
            }
            item { SectionTitle("Frota") }
            item {
                TileRow(
                    Tile("Frota", "situação e liberar/bloquear", badge = p.fleet.blocked.takeIf { it > 0 }, danger = true, onClick = onFleet),
                    Tile("Km por veículo", "7, 30 ou 90 dias", onClick = onVehicleKm),
                )
            }
            item {
                TileRow(
                    Tile("Rotas", "histórico, abertas e correção de km", badge = p.alerts.forgottenRoutes.size.takeIf { it > 0 }, onClick = onRoutes),
                    null,
                )
            }
            item {
                TileRow(
                    Tile("Manutenção", "vencidas e próximas", onClick = onMaintenance),
                    Tile("Abastecimentos", "consumo e preço por litro", onClick = onFuel),
                )
            }
            item { SectionTitle("Qualidade e pessoas") }
            item {
                TileRow(
                    Tile("Não conformidades", "tratar com foto", badge = p.ncs.total.takeIf { it > 0 }, danger = (p.ncs.bySeverity["CRITICAL"] ?: 0) > 0, onClick = onNcs),
                    Tile("Vencimentos", "CNH, treinamentos, documentos", badge = p.expirations.counts.expired.takeIf { it > 0 }, danger = true, onClick = onExpirations),
                )
            }
            item {
                TileRow(
                    Tile("Colaboradores", "CNH, telefone e acesso", onClick = onPeople),
                    Tile("Avaliações", "notas dos passageiros", onClick = onRatings),
                )
            }
            item {
                TileRow(
                    Tile("Sugestões", "pedidos dos passageiros", onClick = onSuggestions),
                    null,
                )
            }

            if (p.alerts.pendingExtraShifts > 0) {
                item {
                    AppCard(accent = Palette.Warning, onClick = onExtras) {
                        Text("Trabalho fora da escala (${p.alerts.pendingExtraShifts})", fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted("Confirmar ou recusar os avisos dos motoristas.")
                    }
                }
            }

            // Alertas que pedem ação (no portal: Painel do dia e o sino).
            val alerts = p.alerts
            if (alerts.forgottenRoutes.isNotEmpty() || alerts.submissionIssues.isNotEmpty()) {
                item { SectionTitle("Alertas") }
                items(alerts.forgottenRoutes, key = { "r" + it.id }) { r ->
                    AppCard(accent = Palette.Warning, onClick = if (canClose) ({ closing = r.id to "${r.driver} · ${r.plate} · ${r.place}" }) else null) {
                        Text("Rota aberta há muito tempo", fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted("${r.driver} · ${r.plate} · ${r.place} · desde ${TeamRules.dayBr(r.startedAt)}")
                        if (canClose) Text("Toque para fechar a rota (km e hora de chegada).", color = Palette.Primary, fontSize = 13.sp)
                    }
                }
                items(alerts.submissionIssues, key = { "i" + it.id }) { i ->
                    AppCard {
                        Text(ManagerRules.issueLabel(i.kind), fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted(listOfNotNull(i.userName, i.vehicleLabel, i.reason).joinToString(" · "))
                    }
                }
            }

            if (p.ncs.total > 0) {
                item { SectionTitle("NCs abertas por gravidade") }
                item {
                    AppCard {
                        listOf("CRITICAL", "HIGH", "MEDIUM", "LOW").forEach { s ->
                            val n = p.ncs.bySeverity[s] ?: 0
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(ManagerRules.severityLabel(s), color = Palette.Text)
                                Text("$n", fontWeight = FontWeight.Bold, color = if (s == "CRITICAL" && n > 0) Palette.Danger else Palette.Text)
                            }
                        }
                    }
                }
            }

            if (p.fleet.list.isNotEmpty()) {
                item { SectionTitle("Veículos com atenção") }
                items(p.fleet.list, key = { "v" + it.id }) { v ->
                    AppCard(accent = if (v.status == "BLOQUEADO") Palette.Danger else Palette.Warning) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(v.plate, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                            Tag(if (v.status == "BLOQUEADO") "Bloqueado" else "Atenção", if (v.status == "BLOQUEADO") Tone.Danger else Tone.Warning)
                        }
                        v.reason?.let { Muted(it) }
                    }
                }
            }

            if (p.expirations.items.isNotEmpty()) {
                item { SectionTitle("Vencimentos (próximos 30 dias)") }
                val shown = if (showAllExpirations) p.expirations.items else p.expirations.items.take(5)
                items(shown, key = { "e" + it.subject.name + it.label + it.expiresAt }) { e ->
                    AppCard(accent = if (e.daysLeft < 0) Palette.Danger else null) {
                        Text("${e.label} · ${e.subject.name}", fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted(ManagerRules.expirationLine(e))
                    }
                }
                if (p.expirations.items.size > 5) {
                    item {
                        androidx.compose.material3.TextButton(onClick = { showAllExpirations = !showAllExpirations }) {
                            Text(if (showAllExpirations) "Mostrar menos" else "Ver todos (${p.expirations.items.size})")
                        }
                    }
                }
            }

            item { SectionTitle("Últimos 7 dias") }
            item {
                val w = p.week
                StatRow(
                    Stat("Km rodados", ManagerRules.formatKm(w.kmDriven), "${w.trips} trecho${if (w.trips == 1) "" else "s"} de rota", Tone.Info),
                    Stat("Checklists", "${w.checklists}", "feitos na semana", Tone.Muted),
                )
            }
            item {
                val w = p.week
                StatRow(
                    Stat("Combustível", "${"%.1f".format(w.fuelLiters).replace('.', ',')} L", w.fuelCost?.let { "R$ ${"%.2f".format(it).replace('.', ',')}" } ?: "sem valor informado", Tone.Muted),
                    null,
                )
            }
            item { AppVersionFooter(vm) }
        }
    }
    closing?.let { (legId, title) ->
        CloseLegDialog(vm, legId, title) { changed ->
            closing = null
            if (changed) scope.launch { refresh() }
        }
    }
}

/** Atalho do painel: título, uma linha de explicação e, se houver, um número de pendências. */
private data class Tile(val title: String, val hint: String, val badge: Int? = null, val danger: Boolean = false, val onClick: () -> Unit)

@Composable
private fun TileRow(left: Tile, right: Tile?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        TileCard(left, Modifier.weight(1f))
        if (right != null) TileCard(right, Modifier.weight(1f)) else Spacer(Modifier.weight(1f))
    }
}

@Composable
private fun TileCard(tile: Tile, modifier: Modifier) {
    AppCard(modifier, accent = if (tile.badge != null && tile.danger) Palette.Danger else null, onClick = tile.onClick) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text(tile.title, fontWeight = FontWeight.Bold, color = Palette.Text, fontSize = 15.sp, modifier = Modifier.weight(1f))
            tile.badge?.let { Tag("$it", if (tile.danger) Tone.Danger else Tone.Warning) }
        }
        Text(tile.hint, fontSize = 12.sp, color = Palette.Muted, lineHeight = 16.sp)
    }
}

internal data class Stat(val label: String, val value: String, val hint: String, val tone: Tone, val onClick: (() -> Unit)? = null)

@Composable
internal fun StatRow(left: Stat, right: Stat?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        StatCard(left, Modifier.weight(1f))
        if (right != null) StatCard(right, Modifier.weight(1f)) else androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
    }
}

@Composable
private fun StatCard(stat: Stat, modifier: Modifier) {
    AppCard(modifier, onClick = stat.onClick) {
        Text(stat.label, fontSize = 12.sp, color = Palette.Muted)
        Text(stat.value, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = if (stat.tone == Tone.Muted) Palette.Text else stat.tone.fg)
        Text(stat.hint, fontSize = 12.sp, color = Palette.Muted, lineHeight = 16.sp)
    }
}

