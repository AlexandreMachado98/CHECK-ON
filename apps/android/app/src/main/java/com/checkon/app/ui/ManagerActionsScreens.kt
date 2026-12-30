package com.checkon.app.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ApiException
import com.checkon.app.data.ExtraShiftDecision
import com.checkon.app.data.ManagerNc
import com.checkon.app.data.ManagerNcDetail
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.NcActionPayload
import com.checkon.app.data.PendingExtraShift
import com.checkon.app.data.TeamRules
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL

private fun severityTone(severity: String): Tone = when (severity) {
    "CRITICAL" -> Tone.Danger
    "HIGH" -> Tone.Warning
    else -> Tone.Muted
}

/** Foto da internet (endereço público da API), reduzida para caber na tela. Sem internet, mostra um aviso. */
@Composable
fun RemoteImage(url: String, size: Dp, onClick: (() -> Unit)? = null) {
    val bitmap by produceState<Bitmap?>(null, url) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                val bytes = URL(url).openStream().use { it.readBytes() }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                var sample = 1
                while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1200) sample *= 2
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            }.getOrNull()
        }
    }
    val base = Modifier.size(size).clip(RoundedCornerShape(10.dp)).background(Palette.Border)
    Box(if (onClick != null) base.clickable(onClick = onClick) else base, contentAlignment = Alignment.Center) {
        val b = bitmap
        if (b != null) Image(b.asImageBitmap(), contentDescription = "Foto", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else Text("foto", fontSize = 11.sp, color = Palette.Muted)
    }
}

/** Lista das NCs para tratar pelo app: ativas (mais graves primeiro) ou as últimas resolvidas. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerNcListScreen(vm: AppViewModel, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf("ACTIVE") }
    var items by remember { mutableStateOf<List<ManagerNc>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            items = vm.repository.managerNcs(status).items
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(status) { refresh() }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = status == "ACTIVE", onClick = { status = "ACTIVE" }, label = { Text("Para tratar") })
                    FilterChip(selected = status == "RESOLVED", onClick = { status = "RESOLVED" }, label = { Text("Resolvidas") })
                }
            }
            error?.let { item { Banner("Não conformidades", it, Tone.Warning, onDismiss = { error = null }) } }
            val list = items ?: return@LazyColumn
            if (list.isEmpty()) item { Muted(if (status == "ACTIVE") "Nenhuma NC aberta. Tudo em dia." else "Nenhuma NC resolvida recentemente.") }
            items(list, key = { it.id }) { nc ->
                AppCard(accent = if (nc.severity == "CRITICAL" && status == "ACTIVE") Palette.Danger else null, onClick = { onOpen(nc.id) }) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(nc.title, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Tag(ManagerRules.severityLabel(nc.severity), severityTone(nc.severity))
                    }
                    Muted(
                        listOfNotNull(
                            nc.vehicle?.let { "${it.label} (${ManagerRules.vehicleStatusLabel(it.status).lowercase()})" },
                            ManagerRules.ncStatusLabel(nc.status),
                            "desde ${TeamRules.dayBr(nc.since)}",
                            if (nc.occurrences > 1) "${nc.occurrences} ocorrências" else null,
                        ).joinToString(" · "),
                    )
                }
            }
        }
    }
}

/** NC: o que o motorista relatou, fotos, histórico e o registro da tratativa (com foto da câmera). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerNcScreen(vm: AppViewModel, id: String) {
    val scope = rememberCoroutineScope()
    var nc by remember { mutableStateOf<ManagerNcDetail?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    var newStatus by remember { mutableStateOf<String?>(null) }
    val photos = remember { mutableStateListOf<String>() }
    var saving by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf<String?>(null) }
    var viewing by remember { mutableStateOf<String?>(null) }
    var confirmVehicle by remember { mutableStateOf<String?>(null) }
    var changingSeverity by remember { mutableStateOf(false) }

    suspend fun refresh() {
        loading = true
        try {
            nc = vm.repository.managerNc(id)
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(id) { refresh() }
    if (changingSeverity) {
        nc?.let { d ->
            NcSeverityDialog(vm, d.id, d.severity) { changed ->
                changingSeverity = false
                if (changed) {
                    saved = "Gravidade da NC alterada."
                    scope.launch { refresh() }
                }
            }
        }
    }

    val takePhoto = rememberPhotoTaker(vm, onAdded = { if (photos.size < 3) photos.add(it) }, onFailed = { error = it })

    fun submit(current: ManagerNcDetail) {
        val problem = ManagerRules.actionProblem(text, newStatus, photos.size, current.severity)
        if (problem != null) {
            error = problem
            return
        }
        saving = true
        scope.launch {
            try {
                val urls = photos.map { vm.repository.managerNcPhoto(it) }
                nc = vm.repository.managerNcAction(current.id, NcActionPayload(text.trim().ifEmpty { null }, newStatus, urls))
                photos.forEach { vm.repository.photos.delete(it) }
                photos.clear()
                text = ""
                newStatus = null
                error = null
                saved = "Tratativa registrada."
            } catch (e: ApiException) {
                error = e.message
            } finally {
                saving = false
            }
        }
    }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Atenção", it, Tone.Warning, onDismiss = { error = null }) } }
            saved?.let { item { Banner("Pronto", it, Tone.Success, onDismiss = { saved = null }) } }
            val d = nc ?: return@LazyColumn
            item {
                AppCard(accent = if (d.severity == "CRITICAL") Palette.Danger else null) {
                    Text(d.title, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Palette.Text)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Tag(ManagerRules.severityLabel(d.severity), severityTone(d.severity))
                        Tag(ManagerRules.ncStatusLabel(d.status), if (d.status == "RESOLVED" || d.status == "CLOSED") Tone.Success else Tone.Info)
                        TextButton(onClick = { changingSeverity = true }) { Text("Mudar gravidade") }
                    }
                    Muted(listOfNotNull("desde ${TeamRules.dayBr(d.since)}", d.reportedBy?.let { "por $it" }, if (d.occurrences > 1) "${d.occurrences} ocorrências" else null).joinToString(" · "))
                    d.description?.let { Text(it, color = Palette.Text, fontSize = 14.sp) }
                    if (d.photos.isNotEmpty()) {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            d.photos.forEach { p -> RemoteImage(p.photoUrl, 96.dp) { viewing = p.photoUrl } }
                        }
                    }
                }
            }
            d.vehicle?.let { v ->
                item {
                    AppCard {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(v.label, fontWeight = FontWeight.Bold, color = Palette.Text)
                                Muted("Veículo ${ManagerRules.vehicleStatusLabel(v.status).lowercase()}")
                            }
                            if (v.status == "BLOQUEADO") OutlinedButton(onClick = { confirmVehicle = "LIBERADO" }) { Text("Liberar") }
                            else OutlinedButton(onClick = { confirmVehicle = "BLOQUEADO" }) { Text("Bloquear") }
                        }
                    }
                }
            }
            if (d.actions.isNotEmpty()) {
                item { SectionTitle("Tratativa") }
                items(d.actions, key = { it.id }) { a ->
                    AppCard {
                        Text("${a.by} · ${TeamRules.dayBr(a.day)}", fontWeight = FontWeight.SemiBold, color = Palette.Text)
                        if (a.toStatus != null && a.toStatus != a.fromStatus) Muted("Situação: ${ManagerRules.ncStatusLabel(a.toStatus)}")
                        a.text?.let { Text(it, color = Palette.Text, fontSize = 14.sp) }
                        if (a.photos.isNotEmpty()) {
                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                a.photos.forEach { p -> RemoteImage(p.photoUrl, 72.dp) { viewing = p.photoUrl } }
                            }
                        }
                    }
                }
            }
            if (d.status != "CLOSED") {
                item { SectionTitle("Registrar tratativa") }
                item {
                    AppCard {
                        OutlinedTextField(
                            value = text,
                            onValueChange = { text = it.take(2000) },
                            label = { Text("O que foi feito") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (d.status == "OPEN") FilterChip(selected = newStatus == "IN_PROGRESS", onClick = { newStatus = if (newStatus == "IN_PROGRESS") null else "IN_PROGRESS" }, label = { Text("Em tratativa") })
                            if (d.status != "RESOLVED") FilterChip(selected = newStatus == "RESOLVED", onClick = { newStatus = if (newStatus == "RESOLVED") null else "RESOLVED" }, label = { Text("Resolvida") })
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            photos.forEach { path -> PhotoThumb(path) }
                            if (photos.size < 3) OutlinedButton(onClick = takePhoto) { Text(if (photos.isEmpty()) "Tirar foto" else "Mais uma foto") }
                        }
                        if (d.severity == "CRITICAL") Muted("NC crítica: para resolver, anexe a foto da correção.")
                        PrimaryButton("Salvar tratativa", onClick = { submit(d) }, loading = saving)
                    }
                }
            }
        }
    }

    confirmVehicle?.let { target ->
        val v = nc?.vehicle
        AlertDialog(
            onDismissRequest = { confirmVehicle = null },
            title = { Text(if (target == "LIBERADO") "Liberar o veículo?" else "Bloquear o veículo?") },
            text = { Text(if (target == "LIBERADO") "${v?.label} volta a poder rodar." else "${v?.label} fica impedido de rodar até ser liberado.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmVehicle = null
                    val vehicleId = v?.id ?: return@TextButton
                    scope.launch {
                        try {
                            vm.repository.vehicleStatus(vehicleId, target)
                            saved = if (target == "LIBERADO") "Veículo liberado." else "Veículo bloqueado."
                            refresh()
                        } catch (e: ApiException) {
                            error = e.message
                        }
                    }
                }) { Text(if (target == "LIBERADO") "Liberar" else "Bloquear") }
            },
            dismissButton = { TextButton(onClick = { confirmVehicle = null }) { Text("Cancelar") } },
        )
    }
    viewing?.let { url ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            confirmButton = { TextButton(onClick = { viewing = null }) { Text("Fechar") } },
            text = { RemoteImage(url, 320.dp) },
        )
    }
}

/** Miniatura de uma foto tirada agora (arquivo no celular). */
@Composable
private fun PhotoThumb(path: String) {
    val bitmap = remember(path) { BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = 8 }) }
    Box(Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)).background(Palette.Border)) {
        bitmap?.let { Image(it.asImageBitmap(), contentDescription = "Foto da tratativa", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) }
    }
}

/** Avisos de trabalho fora da escala: confirmar (entra na escala, com a conferência da lei) ou recusar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagerExtraShiftsScreen(vm: AppViewModel) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<PendingExtraShift>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    var risk by remember { mutableStateOf<Pair<PendingExtraShift, String>?>(null) }
    var rejecting by remember { mutableStateOf<PendingExtraShift?>(null) }

    suspend fun refresh() {
        loading = true
        try {
            items = vm.repository.pendingExtraShifts()
            error = null
        } catch (e: ApiException) {
            error = if (e.offline) "Sem internet. Puxe a tela para tentar de novo." else e.message
        } finally {
            loading = false
        }
    }
    LaunchedEffect(Unit) { refresh() }

    fun decide(row: PendingExtraShift, confirm: Boolean, decision: ExtraShiftDecision) {
        scope.launch {
            try {
                vm.repository.decideExtraShift(row.id, confirm, decision)
                done = if (confirm) "${row.driver.name}: confirmado, o dia entrou na escala." else "${row.driver.name}: aviso recusado."
                refresh()
            } catch (e: ApiException) {
                // Fora da lei (jornada, descanso): só confirma com a justificativa de quem assume o risco.
                if (confirm && e.errorCode == "LEGAL_RISK") risk = row to (e.message ?: "")
                else error = e.message
            }
        }
    }

    PullToRefreshBox(isRefreshing = loading, onRefresh = { scope.launch { refresh() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Banner("Trabalho fora da escala", it, Tone.Warning, onDismiss = { error = null }) } }
            done?.let { item { Banner("Pronto", it, Tone.Success, onDismiss = { done = null }) } }
            val list = items ?: return@LazyColumn
            if (list.isEmpty()) item { Muted("Nenhum aviso esperando resposta.") }
            items(list, key = { it.id }) { row ->
                AppCard(accent = Palette.Warning) {
                    Text(row.driver.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted(listOfNotNull(TeamRules.dayBr(row.day), row.reasonLabel, row.workFront?.name, row.authorizerName?.let { "chamado por $it" }).joinToString(" · "))
                    row.note?.let { Text(it, color = Palette.Text, fontSize = 14.sp) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { rejecting = row }, modifier = Modifier.weight(1f)) { Text("Recusar") }
                        OutlinedButton(onClick = { decide(row, true, ExtraShiftDecision()) }, modifier = Modifier.weight(1f)) { Text("Confirmar") }
                    }
                }
            }
        }
    }

    risk?.let { (row, message) ->
        var note by remember(row.id) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { risk = null },
            title = { Text("Fora da lei") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(message, color = Palette.Text, fontSize = 14.sp)
                    OutlinedTextField(value = note, onValueChange = { note = it.take(500) }, label = { Text("Justificativa (assumo o risco)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                TextButton(enabled = note.trim().length >= 10, onClick = {
                    risk = null
                    decide(row, true, ExtraShiftDecision(acceptRisk = true, riskNote = note.trim()))
                }) { Text("Confirmar mesmo assim") }
            },
            dismissButton = { TextButton(onClick = { risk = null }) { Text("Cancelar") } },
        )
    }
    rejecting?.let { row ->
        var note by remember(row.id) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { rejecting = null },
            title = { Text("Recusar o aviso?") },
            text = { OutlinedTextField(value = note, onValueChange = { note = it.take(300) }, label = { Text("Motivo (opcional)") }, modifier = Modifier.fillMaxWidth()) },
            confirmButton = {
                TextButton(onClick = {
                    rejecting = null
                    decide(row, false, ExtraShiftDecision(note = note.trim().ifEmpty { null }))
                }) { Text("Recusar") }
            },
            dismissButton = { TextButton(onClick = { rejecting = null }) { Text("Cancelar") } },
        )
    }
}
