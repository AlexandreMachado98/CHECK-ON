package com.checkon.app.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.TeamDriverDetail
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch

/** Ficha do motorista para o supervisor: contato, escala da semana, rota de hoje (com km) e últimas inspeções. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamDriverScreen(vm: AppViewModel, id: String, onInspection: (String) -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<TeamDriverDetail?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            detail = vm.repository.teamDriver(id)
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }

    LaunchedEffect(id) { refresh() }

    fun open(uri: String) {
        runCatching { context.startActivity(Intent(if (uri.startsWith("tel:")) Intent.ACTION_DIAL else Intent.ACTION_VIEW, Uri.parse(uri))) }
    }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Motorista", it, Tone.Warning, onDismiss = { error = null }) } }
            val d = detail ?: return@LazyColumn
            val p = d.driver
            item {
                AppCard {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        AvatarBadge(p.avatar, p.name, size = 52.dp)
                        Column(Modifier.weight(1f)) {
                            Text(p.name, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Palette.Text)
                            Muted(listOfNotNull(p.matricula?.let { "Matrícula $it" }, p.workScale?.let { "Escala $it" }).joinToString(" · ").ifEmpty { "Sem matrícula" })
                            ManagerRules.formatPhone(p.phone)?.let { Muted(it) }
                        }
                    }
                    val whats = ManagerRules.whatsAppNumber(p.phone)
                    if (whats != null) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { open("tel:${p.phone}") }, modifier = Modifier.weight(1f)) { Text("Ligar") }
                            OutlinedButton(onClick = { open("https://wa.me/$whats") }, modifier = Modifier.weight(1f)) { Text("WhatsApp") }
                        }
                    } else {
                        Muted("Sem telefone no cadastro. Inclua em Colaboradores, no portal, para ligar ou chamar no WhatsApp daqui.")
                    }
                }
            }

            item { SectionTitle("Rota de hoje") }
            if (d.legs.isEmpty()) {
                item { Muted("Nenhum trecho de rota hoje.") }
            } else {
                items(d.legs, key = { "l" + it.id }) { l ->
                    AppCard(accent = if (l.open) Palette.Primary else null) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(l.text, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                            Tag(if (l.open) "Em rota" else "Concluído", if (l.open) Tone.Info else Tone.Success)
                        }
                        Muted(
                            listOfNotNull(
                                l.vehicle,
                                (if (l.startedDay.isNotEmpty() && l.startedDay != d.day) "saiu ${TeamRules.dayBr(l.startedDay)} " else "saiu ") + l.startedAt,
                                l.endedAt?.let { "chegou $it" },
                            ).joinToString(" · "),
                        )
                        Muted(
                            "Km ${ManagerRules.formatKm(l.startKm)}" + (l.endKm?.let { " → ${ManagerRules.formatKm(it)}" } ?: "") +
                                (l.kmDriven?.let { " · ${ManagerRules.formatKm(it)} rodados" } ?: ""),
                        )
                    }
                }
            }

            item { SectionTitle("Escala dos próximos 7 dias") }
            item {
                AppCard {
                    d.week.forEach { w ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("${w.weekday} ${TeamRules.dayBr(w.day)}", fontWeight = if (w.day == d.day) FontWeight.Bold else FontWeight.Normal, color = Palette.Text, modifier = Modifier.weight(0.35f))
                            Text(
                                when {
                                    w.absence != null -> listOfNotNull(w.absence.code, w.absence.label).joinToString(" · ")
                                    w.off -> "Folga"
                                    else -> listOfNotNull(w.shift, w.front, w.vehicle).joinToString(" · ").ifEmpty { "Escalado" }
                                },
                                color = when { w.absence != null -> Palette.Warning; w.off -> Palette.Muted; else -> Palette.Text },
                                fontWeight = if (w.absence != null) FontWeight.Bold else FontWeight.Normal,
                                fontSize = 14.sp,
                                modifier = Modifier.weight(0.65f),
                            )
                        }
                    }
                }
            }

            item { SectionTitle("Últimas inspeções") }
            if (d.inspections.isEmpty()) {
                item { Muted("Nenhuma inspeção ainda.") }
            } else {
                items(d.inspections, key = { "i" + it.id }) { i ->
                    AppCard(accent = if (i.problems > 0) Palette.Warning else null, onClick = { onInspection(i.id) }) {
                        Text("${i.day?.let { TeamRules.dayBr(it) } ?: ""} ${i.at ?: ""} · ${i.vehicle}".trim(), fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted(listOfNotNull(i.template, if (i.problems > 0) "${i.problems} ite${if (i.problems == 1) "m" else "ns"} fora do padrão" else "tudo conforme").joinToString(" · "))
                    }
                }
            }
        }
    }
}
