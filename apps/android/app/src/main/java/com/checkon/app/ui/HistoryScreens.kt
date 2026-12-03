package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.MyInspectionDetail
import com.checkon.app.data.MyInspectionItem
import com.checkon.app.data.MyInspectionSummary
import com.checkon.app.data.Rules
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

private fun hhmm(iso: String): String =
    runCatching { Instant.parse(iso).atZone(ZoneId.systemDefault()).let { "%02d:%02d".format(it.hour, it.minute) } }.getOrDefault("")

private fun ncLabel(status: String): String = when (status) {
    "OPEN" -> "NC aberta"
    "IN_PROGRESS" -> "NC em tratativa"
    "RESOLVED" -> "NC resolvida"
    "CLOSED" -> "NC encerrada"
    else -> "NC"
}

/**
 * Meu histórico: as inspeções que o motorista concluiu, vindas do servidor (aparecem em qualquer celular em que
 * ele entrar), agrupadas por dia. Sem internet, mostra a última lista baixada.
 */
@Composable
fun HistoryScreen(vm: AppViewModel, onOpen: (id: String) -> Unit) {
    val repository = vm.repository
    val queue by vm.queue.collectAsState()
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<MyInspectionSummary>>(emptyList()) }
    var next by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadingMore by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    val pending = queue.count { it.state == "PENDING" }

    suspend fun refresh() {
        loading = true
        try {
            val page = repository.myInspections(null)
            items = page.items
            next = page.nextCursor
            offline = false
        } catch (e: ApiException) {
            offline = true
            if (items.isEmpty()) repository.cachedMyInspections()?.let { items = it.items }
            next = null
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        // Mostra na hora o que está salvo e atualiza com a internet.
        repository.cachedMyInspections()?.let { items = it.items }
        refresh()
    }

    val now = Instant.now()
    val zone = ZoneId.systemDefault()
    val byDay = items.groupBy { Rules.historyDay(it.completedAt, now, zone) }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Meu histórico", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
                    Muted("Inspeções que você concluiu, em qualquer celular em que entrou.")
                }
                TextButton(onClick = { scope.launch { refresh() } }, enabled = !loading) {
                    Text(if (loading) "Atualizando..." else "Atualizar", color = Palette.Primary, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        if (pending > 0) {
            item { Banner("Aguardando envio", "${Rules.plural(pending, "inspeção deste celular ainda não foi enviada", "inspeções deste celular ainda não foram enviadas")}: aparecem aqui depois do envio.", Tone.Warning) }
        }
        if (offline) {
            item { Banner("Sem conexão com o servidor", "Mostrando o histórico salvo neste celular. Toque em Atualizar quando houver internet.", Tone.Info) }
        }
        if (loading && items.isEmpty()) {
            item { Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Palette.Primary) } }
        } else if (items.isEmpty()) {
            item { Muted("Nenhuma inspeção concluída ainda. Elas aparecem aqui depois de enviadas.") }
        }
        byDay.forEach { (day, list) ->
            item(key = "dia-$day") { SectionTitle(day.replaceFirstChar { it.uppercase() }) }
            items(list, key = { it.id }) { summary -> HistoryCard(summary, onOpen) }
        }
        val cursor = next
        if (cursor != null) {
            item {
                SecondaryButton(
                    if (loadingMore) "Carregando..." else "Carregar mais",
                    enabled = !loadingMore,
                    onClick = {
                        scope.launch {
                            loadingMore = true
                            try {
                                val page = repository.myInspections(cursor)
                                val known = items.map { it.id }.toSet()
                                items = items + page.items.filter { it.id !in known }
                                next = page.nextCursor
                            } catch (e: ApiException) {
                                offline = true
                            } finally {
                                loadingMore = false
                            }
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun HistoryCard(item: MyInspectionSummary, onOpen: (String) -> Unit) {
    AppCard(accent = if (item.nonCompliant > 0) Palette.Danger else null, onClick = { onOpen(item.id) }) {
        Text(item.vehicleLabel, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Palette.Text)
        Muted("${item.templateName} · ${hhmm(item.completedAt)}")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (item.nonCompliant > 0) {
                Tag(Rules.plural(item.nonCompliant, "item não conforme", "itens não conformes"), Tone.Danger)
            } else {
                Tag("Tudo conforme", Tone.Success)
            }
            if (item.ncsOpened > 0) Tag(Rules.plural(item.ncsOpened, "NC aberta", "NCs abertas"), Tone.Warning)
        }
        val details = listOfNotNull(item.odometerKm?.let { Rules.formatKm(it) }, Rules.deviceModel(item.deviceInfo)?.let { "aparelho $it" })
        if (details.isNotEmpty()) Muted(details.joinToString(" · "))
    }
}

/** Uma inspeção do histórico: os itens respondidos, por seção (dá para ver só os não conformes). */
@Composable
fun HistoryDetailScreen(vm: AppViewModel, id: String) {
    var detail by remember(id) { mutableStateOf<MyInspectionDetail?>(null) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    var onlyProblems by remember(id) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            detail = vm.repository.myInspection(id)
        } catch (e: ApiException) {
            error = e.message ?: "Erro ao carregar."
        }
    }
    LaunchedEffect(id) { load() }

    val current = detail
    when {
        current == null && error != null -> Column(Modifier.fillMaxSize().padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Banner("Não foi possível abrir a inspeção", "$error O histórico detalhado precisa de internet.", Tone.Danger)
            SecondaryButton("Tentar de novo", onClick = { scope.launch { load() } })
        }
        current == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Palette.Primary) }
        else -> {
            val problems = current.items.count { it.result == "NAO_CONFORME" }
            val shown = if (onlyProblems) current.items.filter { it.result == "NAO_CONFORME" } else current.items
            LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    AppCard(accent = if (problems > 0) Palette.Danger else Palette.Primary) {
                        Text(current.vehicleLabel, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
                        Muted(current.templateName)
                        Muted("Concluída em ${formatDateTime(current.completedAt)}")
                        val details = listOfNotNull(
                            current.odometerKm?.let { Rules.formatKm(it) },
                            Rules.deviceModel(current.deviceInfo)?.let { "Aparelho $it" },
                        )
                        if (details.isNotEmpty()) Muted(details.joinToString(" · "))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Tag(Rules.plural(current.items.size, "item", "itens"), Tone.Muted)
                            if (problems > 0) Tag(Rules.plural(problems, "não conforme", "não conformes"), Tone.Danger) else Tag("Tudo conforme", Tone.Success)
                        }
                    }
                }
                if (problems > 0) {
                    item {
                        SecondaryButton(
                            if (onlyProblems) "Mostrar todos os itens" else "Mostrar só os não conformes ($problems)",
                            onClick = { onlyProblems = !onlyProblems },
                        )
                    }
                }
                shown.groupBy { it.category }.forEach { (category, list) ->
                    item { SectionTitle(category) }
                    items(list) { answer -> AnswerRow(answer) }
                }
            }
        }
    }
}

@Composable
private fun AnswerRow(item: MyInspectionItem) {
    val bad = item.result == "NAO_CONFORME"
    AppCard(accent = if (bad) Palette.Danger else null) {
        Text(item.text, color = Palette.Text, fontWeight = if (bad) FontWeight.SemiBold else FontWeight.Normal)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            when (item.result) {
                "NAO_CONFORME" -> Tag("Não conforme", Tone.Danger)
                "NA" -> Tag("Não se aplica", Tone.Muted)
                else -> Tag("Conforme", Tone.Success)
            }
            item.ncStatus?.let { Tag(ncLabel(it), Tone.Warning) }
        }
        item.value?.takeIf { it.isNotBlank() }?.let { Muted("Valor: $it") }
        item.observations?.takeIf { it.isNotBlank() }?.let { Muted("Observação: $it") }
    }
}
