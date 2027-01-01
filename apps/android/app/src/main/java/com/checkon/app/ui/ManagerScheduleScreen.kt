package com.checkon.app.ui

import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.ScheduleCell
import com.checkon.app.data.ScheduleAlertRules
import com.checkon.app.data.ScheduleRules
import com.checkon.app.data.ScheduleSave
import com.checkon.app.data.ScheduleMark
import com.checkon.app.data.ScheduleWeek
import com.checkon.app.data.TeamPerson
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.launch
import com.checkon.app.data.SchedulePublication
import com.checkon.app.data.CoverCandidate
import com.checkon.app.data.CoverRules
import com.checkon.app.data.ManagerRules
import androidx.compose.foundation.layout.padding

/** Escala da equipe pelo app: semana a semana, toque num dia para mudar turno, veículo, frente ou dar folga. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerScheduleScreen(vm: AppViewModel, onTools: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var start by rememberSaveable { mutableStateOf<String?>(null) }
    var week by remember { mutableStateOf<ScheduleWeek?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf<Pair<TeamPerson, ScheduleCell>?>(null) }
    var search by remember { mutableStateOf("") }
    // Escala do mês no app dos colaboradores (só aparece para eles depois de lançada).
    var publication by remember { mutableStateOf<SchedulePublication?>(null) }
    var publishing by remember { mutableStateOf(false) }
    var covering by remember { mutableStateOf(false) }

    suspend fun refresh() {
        loading = true
        try {
            week = vm.repository.scheduleWeek(start)
            if (start == null) start = week?.days?.firstOrNull()?.day
            publication = week?.days?.firstOrNull()?.day?.let { runCatching { vm.repository.schedulePublication(CoverRules.monthOf(it)) }.getOrNull() }
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(start) { refresh() }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Escala", it, Tone.Warning, onDismiss = { error = null }) } }
            done?.let { item { Banner("Pronto", it, Tone.Success, onDismiss = { done = null }) } }
            val w = week ?: return@LazyColumn
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { start = start?.let { ScheduleRules.shiftWeek(it, -1) } }) { Text("‹ Anterior") }
                    Text(
                        w.days.firstOrNull()?.let { "${TeamRules.dayBr(it.day)} a ${TeamRules.dayBr(w.days.last().day)}" } ?: "",
                        fontWeight = FontWeight.Bold,
                        color = Palette.Text,
                        modifier = Modifier.weight(1f),
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                    TextButton(onClick = { start = start?.let { ScheduleRules.shiftWeek(it, 1) } }) { Text("Próxima ›") }
                }
            }
            publication?.let { pub ->
                item {
                    val month = "${pub.month.drop(5)}/${pub.month.take(4)}"
                    AppCard(accent = if (!pub.enabled) null else if (pub.published) Palette.Primary else Palette.Warning) {
                        Text(
                            when {
                                !pub.enabled -> "Função Escala desligada: o app dos colaboradores não mostra escala (liga nas configurações do portal)."
                                pub.published -> "Escala de $month lançada no app${pub.publishedByName?.let { " por $it" } ?: ""}: os colaboradores veem turno e folga."
                                else -> "Escala de $month ainda não lançada no app: os colaboradores não veem nada de escala."
                            },
                            color = Palette.Text,
                            fontSize = 14.sp,
                        )
                        if (pub.enabled) {
                            TextButton(
                                enabled = !publishing,
                                onClick = {
                                    publishing = true
                                    scope.launch {
                                        try {
                                            publication = vm.repository.setSchedulePublication(pub.month, !pub.published)
                                            done = if (pub.published) "Escala de $month tirada do app." else "Escala de $month lançada no app."
                                        } catch (e: ApiException) {
                                            error = e.message
                                        } finally {
                                            publishing = false
                                        }
                                    }
                                },
                            ) { Text(if (pub.published) "Tirar do app" else "Lançar no app", fontWeight = FontWeight.Bold) }
                        }
                    }
                }
            }
            item {
                PrimaryButton("Cobrir falta", onClick = { covering = true }, modifier = Modifier.fillMaxWidth())
            }
            if (ManagerRules.isPanelManager(vm.session.value?.user?.role)) {
                item { SecondaryButton("Gerar, limpar ou restaurar a escala do mês", onClick = onTools, modifier = Modifier.fillMaxWidth()) }
            }
            w.drivers.count { it.alerts.isNotEmpty() }.takeIf { it > 0 }?.let { n ->
                item {
                    val severe = w.drivers.any { ScheduleAlertRules.isSevere(it.alerts) }
                    Banner("Escala", "$n motorista${if (n == 1) "" else "s"} com alerta nesta semana (lei, fora da escala ou domingos sem folga). Toque no ⚠ ao lado do nome.", if (severe) Tone.Danger else Tone.Warning)
                }
            }
            item { Muted("Toque num dia para mudar. As siglas são as da escala do portal: verde trabalho, amarelo ausência, cinza folga.") }
            if (w.drivers.size > 6) {
                item {
                    OutlinedTextField(value = search, onValueChange = { search = it.take(40) }, label = { Text("Buscar pelo nome") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            }
            val q = search.trim().lowercase()
            items(w.drivers.filter { q.isEmpty() || it.driver.name.lowercase().contains(q) }, key = { it.driver.id }) { row ->
                val severe = ScheduleAlertRules.isSevere(row.alerts)
                var open by remember(row.driver.id) { mutableStateOf(false) }
                AppCard(accent = if (row.alerts.isEmpty()) null else if (severe) Palette.Danger else Palette.Warning) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        AvatarBadge(row.driver.avatar, row.driver.name, size = 28.dp)
                        Text(row.driver.name, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        // Alertas da semana (lei, fora da escala, domingos): toque para ver.
                        if (row.alerts.isNotEmpty()) {
                            Text(
                                "⚠ ${ScheduleAlertRules.count(row.alerts.size)}",
                                color = if (severe) Palette.Danger else Palette.Warning,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                modifier = Modifier.clickable { open = !open },
                            )
                        }
                    }
                    if (open) {
                        row.alerts.forEach { a ->
                            Text(
                                "${ScheduleAlertRules.title(a.code)}: ${a.message}",
                                color = if (a.severity == "ERRO") Palette.Danger else Palette.Warning,
                                fontSize = 13.sp,
                            )
                        }
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        row.days.forEachIndexed { i, cell ->
                            val wd = w.days.getOrNull(i)?.weekday.orEmpty()
                            DayChip(wd, cell) { editing = row.driver to cell }
                        }
                    }
                }
            }
        }
    }

    if (covering) {
        week?.let { w ->
            CoverDialog(vm, w, onDismiss = { covering = false }, onPick = { person, cell ->
                covering = false
                editing = person to cell
            })
        }
    }

    editing?.let { (driver, cell) ->
        DayEditDialog(
            vm = vm,
            driver = driver,
            cell = cell,
            week = week ?: return@let,
            onDismiss = { editing = null },
            onSaved = { message ->
                editing = null
                done = message
                scope.launch { refresh() }
            },
        )
    }
}

@Composable
private fun DayChip(weekday: String, cell: ScheduleCell, onClick: () -> Unit) {
    val code = ScheduleRules.code(cell)
    // Trabalho em verde, ausência marcada (férias, atestado...) em amarelo e folga em cinza.
    val bg = when {
        !cell.off -> Palette.PrimarySoft
        cell.absence -> Palette.WarningSoft
        else -> Palette.Border
    }
    Column(
        Modifier
            // Altura livre: com a fonte do celular maior, a sigla não fica cortada.
            .width(46.dp)
            .heightIn(min = 58.dp)
            .padding(vertical = 6.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(if (cell.risk) 2.dp else 0.dp, if (cell.risk) Palette.Danger else bg, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(weekday, fontSize = 10.sp, color = Palette.Muted)
        Text(TeamRules.dayBr(cell.day).take(2), fontSize = 11.sp, color = Palette.Muted)
        Text(code, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, color = when {
            !cell.off -> Palette.PrimaryDark
            cell.absence -> Palette.Text
            else -> Palette.Muted
        })
    }
}

/**
 * Mudar um dia: trabalha (turno, veículo, frente), folga ou ausência da legenda (férias, atestado...). Fora da lei,
 * pede a justificativa de quem assume o risco. Dia com ausência marcada: trabalhar ou folgar tira a marca antes.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DayEditDialog(vm: AppViewModel, driver: TeamPerson, cell: ScheduleCell, week: ScheduleWeek, onDismiss: () -> Unit, onSaved: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf(if (cell.absence) DayMode.ABSENCE else if (cell.off) DayMode.OFF else DayMode.WORK) }
    val off = mode != DayMode.WORK
    var absenceCode by remember { mutableStateOf(cell.code?.takeIf { cell.absence && week.absences.any { a -> a.code == it } } ?: week.absences.firstOrNull()?.code) }
    var startTime by remember { mutableStateOf(cell.start ?: "07:00") }
    var endTime by remember { mutableStateOf(cell.end ?: "16:00") }
    var vehicleId by remember { mutableStateOf(cell.vehicleId) }
    var frontId by remember { mutableStateOf(cell.workFrontId) }
    var error by remember { mutableStateOf<String?>(null) }
    var riskMessage by remember { mutableStateOf<String?>(null) }
    var riskNote by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    val unit = week.vehicles.firstOrNull { it.id == vehicleId }?.unitId
    val fronts = week.fronts.filter { unit == null || it.unitId == unit }

    fun save(acceptRisk: Boolean) {
        if (mode == DayMode.WORK && (!ScheduleRules.validTime(startTime) || !ScheduleRules.validTime(endTime))) {
            error = "Horário inválido. Use HH:MM (ex.: 07:00)."
            return
        }
        saving = true
        scope.launch {
            try {
                if (mode == DayMode.ABSENCE) {
                    val code = absenceCode ?: return@launch
                    // Troca o trabalho do dia pela ausência (o aviso já aparece no diálogo).
                    vm.repository.markScheduleDay(ScheduleMark(driver.id, cell.day, cell.day, code, replaceWork = true))
                    val label = week.absences.firstOrNull { it.code == code }?.label ?: code
                    onSaved("${driver.name}: $code ($label) em ${TeamRules.dayBr(cell.day)}.")
                    return@launch
                }
                // Dia com ausência marcada: tira a marca antes de escalar ou deixar de folga.
                if (cell.absence) vm.repository.markScheduleDay(ScheduleMark(driver.id, cell.day, cell.day, null))
                vm.repository.saveScheduleDay(
                    if (off) ScheduleSave(driver.id, cell.day)
                    else ScheduleSave(
                        driverId = driver.id,
                        day = cell.day,
                        shiftStart = startTime,
                        shiftEnd = endTime,
                        vehicleId = vehicleId,
                        workFrontId = frontId?.takeIf { id -> fronts.any { it.id == id } },
                        destinationName = cell.destination,
                        acceptRisk = if (acceptRisk) true else null,
                        riskNote = if (acceptRisk) riskNote.trim() else null,
                    ),
                )
                onSaved(if (off) "${driver.name}: folga em ${TeamRules.dayBr(cell.day)}." else "${driver.name}: ${TeamRules.dayBr(cell.day)} salvo ($startTime–$endTime).")
            } catch (e: ApiException) {
                if (e.errorCode == "LEGAL_RISK") riskMessage = e.message else error = e.message
            } finally {
                saving = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = { Text("${driver.name.substringBefore(' ')} · ${TeamRules.dayBr(cell.day)}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                // Sigla do dia na escala da empresa (ex.: "M · Manhã", "FE · Férias").
                cell.code?.takeIf { it.isNotBlank() }?.let { code ->
                    Muted(listOfNotNull(code, cell.codeLabel).distinct().joinToString(" · ") + if (cell.absence) " (ausência marcada no portal)" else "")
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = mode == DayMode.WORK, onClick = { mode = DayMode.WORK }, label = { Text("Trabalha") })
                    FilterChip(selected = mode == DayMode.OFF, onClick = { mode = DayMode.OFF }, label = { Text("Folga") })
                    if (week.absences.isNotEmpty()) FilterChip(selected = mode == DayMode.ABSENCE, onClick = { mode = DayMode.ABSENCE }, label = { Text("Ausência") })
                }
                if (cell.absence && mode != DayMode.ABSENCE) Muted("Ao salvar, a marca ${cell.code ?: ""} sai deste dia.")
                if (mode == DayMode.ABSENCE) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        week.absences.forEach { a ->
                            FilterChip(selected = absenceCode == a.code, onClick = { absenceCode = a.code }, label = { Text("${a.code} · ${a.label}") })
                        }
                    }
                    if (!cell.off) Muted("O turno deste dia sai da escala e fica a ausência.")
                }
                if (mode == DayMode.WORK) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ScheduleRules.PRESETS.forEach { (code, times) ->
                            FilterChip(selected = startTime == times.first && endTime == times.second, onClick = { startTime = times.first; endTime = times.second }, label = { Text(ScheduleRules.presetLabel(times)) })
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = startTime, onValueChange = { startTime = it.take(5) }, label = { Text("Início") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(value = endTime, onValueChange = { endTime = it.take(5) }, label = { Text("Fim") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Picker("Veículo", week.vehicles.firstOrNull { it.id == vehicleId }?.label ?: "Sem veículo", listOf<Pair<String?, String>>(null to "Sem veículo") + week.vehicles.map { it.id to it.label }) {
                        vehicleId = it
                        val u = week.vehicles.firstOrNull { v -> v.id == it }?.unitId
                        if (u != null && week.fronts.firstOrNull { f -> f.id == frontId }?.unitId != u) frontId = null
                    }
                    Picker("Frente", fronts.firstOrNull { it.id == frontId }?.name ?: "Sem frente", listOf<Pair<String?, String>>(null to "Sem frente") + fronts.map { it.id to it.name }) { frontId = it }
                }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
                riskMessage?.let {
                    Text(it, color = Palette.Danger, fontSize = 13.sp)
                    OutlinedTextField(value = riskNote, onValueChange = { v -> riskNote = v.take(500) }, label = { Text("Justificativa (assumo o risco)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                }
            }
        },
        confirmButton = {
            if (riskMessage != null) TextButton(enabled = !saving && riskNote.trim().length >= 10, onClick = { save(true) }) { Text("Salvar mesmo assim") }
            else TextButton(enabled = !saving, onClick = { save(false) }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = onDismiss) { Text("Cancelar") } },
    )
}

/** O que o dia vira no diálogo: trabalho, folga ou ausência da legenda. */
private enum class DayMode { WORK, OFF, ABSENCE }

/** Escolha simples numa lista (veículo ou frente). */
@Composable
private fun Picker(label: String, current: String, options: List<Pair<String?, String>>, onPick: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) { Text("$label: $current") }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (id, text) ->
                DropdownMenuItem(text = { Text(text) }, onClick = { open = false; onPick(id) })
            }
        }
    }
}


/**
 * Cobrir falta: escolhe o dia e o horário; a lista mostra quem pode cobrir (de folga e dentro da lei primeiro, com
 * alerta, fora da lei e quem já está escalado). Tocar em alguém abre o dia dele para salvar (com a conferência da lei).
 */
@Composable
private fun CoverDialog(vm: AppViewModel, week: ScheduleWeek, onDismiss: () -> Unit, onPick: (TeamPerson, ScheduleCell) -> Unit) {
    var day by remember { mutableStateOf(week.days.firstOrNull { it.day >= java.time.LocalDate.now().toString() }?.day ?: week.days.first().day) }
    var startTime by remember { mutableStateOf("07:00") }
    var endTime by remember { mutableStateOf("16:00") }
    var list by remember { mutableStateOf<List<CoverCandidate>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    LaunchedEffect(day, startTime, endTime) {
        if (!ScheduleRules.validTime(startTime) || !ScheduleRules.validTime(endTime)) return@LaunchedEffect
        list = null
        try {
            list = vm.repository.coverCandidates(day, startTime, endTime).candidates
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet." else e.message
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Cobrir falta") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    week.days.forEach { d -> FilterChip(selected = day == d.day, onClick = { day = d.day }, label = { Text("${d.weekday} ${TeamRules.dayBr(d.day).take(5)}") }) }
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ScheduleRules.PRESETS.forEach { (code, times) ->
                        FilterChip(selected = startTime == times.first && endTime == times.second, onClick = { startTime = times.first; endTime = times.second }, label = { Text(ScheduleRules.presetLabel(times)) })
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = startTime, onValueChange = { startTime = it.take(5) }, label = { Text("Início") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = endTime, onValueChange = { endTime = it.take(5) }, label = { Text("Fim") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = query, onValueChange = { query = it.take(40) }, label = { Text("Buscar pelo nome") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
                val q = query.trim().lowercase()
                val shown = list?.filter { q.isEmpty() || it.name.lowercase().contains(q) }
                when {
                    shown == null && error == null -> Muted("Buscando quem pode cobrir…")
                    shown?.isEmpty() == true -> Muted("Ninguém encontrado.")
                }
                shown?.take(60)?.forEach { c ->
                    val kind = CoverRules.kind(c)
                    val color = when (kind) {
                        CoverRules.Kind.FREE -> Palette.Primary
                        CoverRules.Kind.ALERT -> Palette.Warning
                        CoverRules.Kind.ILLEGAL -> Palette.Danger
                        CoverRules.Kind.SCHEDULED -> Palette.Muted
                    }
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clickable(enabled = kind != CoverRules.Kind.SCHEDULED) {
                                onPick(TeamPerson(c.id, c.name, c.matricula), ScheduleCell(day = day, off = false, start = startTime, end = endTime))
                            }
                            .padding(vertical = 6.dp),
                    ) {
                        Text(c.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                        Text(
                            CoverRules.label(kind) + (c.usualFront?.let { " · costuma ficar em $it" } ?: "") +
                                (c.scheduled?.let { s -> " · ${s.start ?: ""}–${s.end ?: ""}${s.front?.let { " · $it" } ?: ""}" } ?: ""),
                            color = color,
                            fontSize = 13.sp,
                        )
                        (c.legal?.errors.orEmpty() + c.legal?.alerts.orEmpty()).firstOrNull()?.let { Text(it, color = color, fontSize = 12.sp) }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Fechar") } },
    )
}
