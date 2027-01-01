package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.TeamDay
import com.checkon.app.data.TeamDriver
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/**
 * Equipe do dia para o supervisor: quem não começou, quem está em rota, quem já concluiu e quem está de folga,
 * com a escala, o checklist e a rota de cada um, e as NCs abertas dos veículos. Puxe para baixo para atualizar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamScreen(vm: AppViewModel, onDriver: (String) -> Unit = {}) {
    val repository = vm.repository
    val scope = rememberCoroutineScope()
    var team by remember { mutableStateOf<TeamDay?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var filter by remember { mutableStateOf<String?>(null) }
    var search by remember { mutableStateOf("") }

    suspend fun refresh() {
        loading = true
        try {
            team = repository.team()
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet: mostrando a última consulta." else e.message
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        repository.cachedTeam()?.let { team = it }
        refresh()
    }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Equipe", it, Tone.Warning, onDismiss = { error = null }) } }
            val current = team
            if (current == null) {
                if (!loading) item { Muted("Não foi possível carregar a equipe. Puxe a tela para baixo para tentar de novo.") }
                return@LazyColumn
            }
            item {
                Muted(
                    (if (current.scope == "MINHA_EQUIPE") "Seus motoristas" else "Motoristas dos seus contratos") +
                        " · atualizado às " + TeamRules.clock(current.downloadedAt),
                )
            }
            item {
                val s = current.summary
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SummaryChip("Não começaram", s.notStarted, Tone.Danger, filter == "NAO_INICIOU") { filter = if (filter == "NAO_INICIOU") null else "NAO_INICIOU" }
                    SummaryChip("Só checklist", s.checklistOnly, Tone.Warning, filter == "CHECKLIST_FEITO") { filter = if (filter == "CHECKLIST_FEITO") null else "CHECKLIST_FEITO" }
                    SummaryChip("Em rota", s.inRoute, Tone.Info, filter == "EM_ROTA") { filter = if (filter == "EM_ROTA") null else "EM_ROTA" }
                    SummaryChip("Concluíram", s.done, Tone.Success, filter == "ROTA_CONCLUIDA") { filter = if (filter == "ROTA_CONCLUIDA") null else "ROTA_CONCLUIDA" }
                    if (s.absent > 0) SummaryChip("Ausentes", s.absent, Tone.Warning, filter == "AUSENTE") { filter = if (filter == "AUSENTE") null else "AUSENTE" }
                    if (s.off - s.absent > 0) SummaryChip("Folga", s.off - s.absent, Tone.Muted, filter == "FOLGA") { filter = if (filter == "FOLGA") null else "FOLGA" }
                }
            }
            if (current.summary.damageToday > 0) {
                item { Banner("Avarias hoje", TeamRules.plural(current.summary.damageToday, "avaria relatada", "avarias relatadas") + " pelos motoristas. Veja nas NCs abaixo.", Tone.Warning) }
            }
            if (current.drivers.size > 6) {
                item {
                    androidx.compose.material3.OutlinedTextField(
                        value = search,
                        onValueChange = { search = it.take(40) },
                        label = { Text("Buscar pelo nome ou matrícula") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            val query = search.trim().lowercase()
            val shown = current.drivers.filter {
                TeamRules.matches(it, filter) &&
                    (query.isEmpty() || it.driver.name.lowercase().contains(query) || it.driver.matricula.orEmpty().lowercase().contains(query))
            }
            if (shown.isEmpty()) item { Muted(if (current.drivers.isEmpty()) "Nenhum motorista na equipe." else "Ninguém nesta situação agora.") }
            items(shown, key = { it.driver.id }) { DriverRow(it) { onDriver(it.driver.id) } }
            if (current.ncs.isNotEmpty()) {
                item { SectionTitle("NCs abertas (${current.summary.openNcs})") }
                items(current.ncs, key = { it.id }) { nc ->
                    AppCard(accent = if (nc.severity == "CRITICAL") Palette.Danger else Palette.Warning) {
                        Text(nc.text, fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted("${nc.vehicle} · desde ${TeamRules.dayBr(nc.since)}${if (nc.status == "IN_PROGRESS") " · em tratamento" else ""}")
                    }
                }
            }
        }
    }
}

@Composable
private fun SummaryChip(label: String, count: Int, tone: Tone, selected: Boolean, onClick: () -> Unit) {
    AppCard(accent = if (selected) Palette.Primary else null, onClick = onClick) {
        Text("$count", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = tone.fg)
        Text(label, fontSize = 12.sp, color = Palette.Muted)
    }
}

private fun toneOf(tone: TeamRules.Tone): Tone = when (tone) {
    TeamRules.Tone.Danger -> Tone.Danger
    TeamRules.Tone.Warning -> Tone.Warning
    TeamRules.Tone.Info -> Tone.Info
    TeamRules.Tone.Success -> Tone.Success
    TeamRules.Tone.Muted -> Tone.Muted
}

@Composable
private fun DriverRow(row: TeamDriver, onClick: () -> Unit) {
    val (label, teamTone) = TeamRules.labelOf(row)
    val tone = toneOf(teamTone)
    AppCard(accent = when (row.state) { "NAO_INICIOU" -> Palette.Danger; "EM_ROTA" -> Palette.Primary; else -> null }, onClick = onClick) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            AvatarBadge(row.driver.avatar, row.driver.name, size = 36.dp)
            Column(Modifier.weight(1f)) {
                Text(row.driver.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                row.driver.matricula?.let { Muted(it) }
            }
            Tag(label, tone)
        }
        TeamRules.lines(row).forEach { Text(it, color = Palette.Text, fontSize = 14.sp) }
    }
}
