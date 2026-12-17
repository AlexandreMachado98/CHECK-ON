package com.checkon.app.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.AssistChip
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.checkon.app.data.Answer
import com.checkon.app.data.CardRules
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import kotlinx.coroutines.delay
import com.checkon.app.data.Draft
import com.checkon.app.data.QueuedInspection
import com.checkon.app.data.Rules
import com.checkon.app.data.SubmitPayload
import com.checkon.app.data.TemplateCategory
import com.checkon.app.data.TemplateItem
import com.checkon.app.data.Vehicle
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant
import java.util.UUID
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalDensity
import com.checkon.app.data.Photos

@Composable
fun InspectionScreen(
    vm: AppViewModel,
    vehicleId: String,
    templateId: String,
    onDone: (clientId: String) -> Unit,
    onDiscarded: () -> Unit,
    onLeave: () -> Unit,
    /** A inspeção passou para outro veículo: abre a mesma inspeção no veículo novo. */
    onVehicleChanged: (vehicleId: String, templateId: String) -> Unit = { _, _ -> },
) {
    val bootstrap by vm.bootstrap.collectAsState()
    val vehicle = bootstrap?.vehicles?.firstOrNull { it.id == vehicleId }
    val template = bootstrap?.templates?.firstOrNull { it.id == templateId }
    val repository = vm.repository
    val context = LocalContext.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf<Draft?>(null) }
    var highlight by remember { mutableStateOf(setOf<String>()) }
    var pendencies by remember { mutableStateOf<List<String>?>(null) }
    var confirm by remember { mutableStateOf(false) }
    var confirmDiscard by remember { mutableStateOf(false) }
    var draftNotSaved by remember { mutableStateOf(false) }
    var photoNotSaved by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    // Troca de veículo: escolher o veículo e confirmar (as respostas ficam).
    var pickingVehicle by remember { mutableStateOf(false) }
    var moveTo by remember { mutableStateOf<Vehicle?>(null) }
    // Assinatura: quem está logado assina; destaca em vermelho se tentar concluir sem assinar.
    val session by vm.session.collectAsState()
    val signerName = session?.user?.name ?: ""
    var signatureHighlight by remember { mutableStateOf(false) }
    var kmHighlight by remember { mutableStateOf(false) }
    // Seção a marcar como conforme (pede confirmação antes).
    var markSection by remember { mutableStateOf<TemplateCategory?>(null) }
    var saving by remember { mutableStateOf(false) }
    // Foto sendo tirada: guardada para sobreviver se o Android fechar o app enquanto a câmera está aberta.
    var photoItemId by rememberSaveable { mutableStateOf<String?>(null) }
    var photoPath by rememberSaveable { mutableStateOf<String?>(null) }
    var processingPhoto by remember { mutableStateOf<String?>(null) }
    val listState = rememberLazyListState()
    // Modo cartões (um item por vez, arrastar para responder) ou lista. A escolha fica guardada no celular.
    val prefs = remember { context.getSharedPreferences("checkon.settings", Context.MODE_PRIVATE) }
    var cards by remember { mutableStateOf(prefs.getBoolean("inspection_cards", true)) }
    var cardIndex by rememberSaveable { mutableStateOf(-1) }
    // Saiu dos cartões pelo resumo do fim: a lista abre já no km e na assinatura.
    var jumpToEnd by remember { mutableStateOf(false) }
    var collapsed by rememberSaveable(stateSaver = androidx.compose.runtime.saveable.listSaver<Set<String>, String>({ it.toList() }, { it.toSet() })) {
        mutableStateOf(emptySet<String>())
    }

    // Retoma o rascunho desta inspeção ou começa uma nova.
    LaunchedEffect(vehicle?.id, template?.id) {
        if (vehicle == null || template == null || draft != null) return@LaunchedEffect
        val saved = repository.readDraft()
        draft = if (saved != null && saved.vehicleId == vehicle.id && saved.templateId == template.id) saved else Draft(
            clientId = UUID.randomUUID().toString(),
            vehicleId = vehicle.id,
            vehicleLabel = vehicle.label,
            templateId = template.id,
            templateName = template.name,
            templateVersion = template.version,
            startedAt = Instant.now().toString(),
        )
    }
    // Salva o rascunho a cada mudança, em ordem.
    LaunchedEffect(Unit) {
        // Sem espaço, a gravação falha: avisa em vez de fechar o app (as respostas seguem na tela).
        snapshotFlow { draft }.filterNotNull().collect { draftNotSaved = !repository.saveDraft(it) }
    }

    fun update(itemId: String, change: (Answer) -> Answer) {
        val current = draft ?: return
        val answer = change(current.answers[itemId] ?: Answer(itemId = itemId))
        draft = current.copy(answers = current.answers + (itemId to answer))
        highlight = highlight - itemId
    }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val itemId = photoItemId
        val path = photoPath
        photoItemId = null
        photoPath = null
        if (itemId == null || path == null) return@rememberLauncherForActivityResult
        if (!ok) {
            repository.photos.delete(path)
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            processingPhoto = itemId
            val finished = repository.photos.finish(File(path))
            // Se o app foi reaberto, espera o rascunho carregar antes de aplicar a foto.
            val loaded = snapshotFlow { draft }.filterNotNull().first()
            if (finished != null) {
                // Até 3 fotos por item: com o limite cheio, a foto nova não entra.
                if (Rules.localPhotos(loaded.answers[itemId]).size >= Rules.MAX_PHOTOS) repository.photos.delete(finished)
                else update(itemId) { Rules.addPhoto(it, finished) }
            } else {
                // A câmera disse que tirou, mas não sobrou foto legível (quase sempre falta de espaço).
                photoNotSaved = true
            }
            processingPhoto = null
        }
    }

    fun takePhoto(itemId: String) {
        val (file, uri) = repository.photos.newCaptureTarget()
        photoItemId = itemId
        photoPath = file.path
        try {
            camera.launch(uri)
        } catch (_: Exception) {
            photoItemId = null
            photoPath = null
            file.delete()
            pendencies = listOf("Não foi possível abrir a câmera deste celular.")
        }
    }

    // Localização é "melhor esforço": pede a permissão uma vez; sem ela, a inspeção segue normalmente.
    val locationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }
    LaunchedEffect(Unit) {
        if (!hasLocationPermission(context)) {
            locationPermission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }
    }

    if (vehicle == null || template == null) {
        CenteredMessage("Checklist indisponível", "O veículo ou o checklist não está mais ativo. Atualize os dados na tela inicial.")
        return
    }
    val current = draft
    if (current == null) {
        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator(color = Palette.Primary)
        }
        return
    }

    val ncItemIds = bootstrap?.openNcs?.filter { it.vehicleId == vehicleId }?.map { it.itemId }?.toSet() ?: emptySet()
    val items = template.allItems
    val answered = items.count { Rules.isAnswered(it, current.answers[it.id]) }
    val nonCompliant = items.filter { it.type == "PASS_FAIL" && current.answers[it.id]?.isCompliant == false }
    // Linhas da lista: título da categoria seguido dos itens.
    // Seções recolhidas (toque no título): checklist longo fica mais fácil de percorrer.
    val rows = Rules.inspectionRows(template, collapsed)
    // Rola até o item (abrindo a seção dele, se recolhida). +1: a 1ª linha da lista é o aviso de bloqueio.
    fun scrollToItem(itemId: String) {
        val (index, opened) = Rules.rowOfItem(template, collapsed, itemId)
        collapsed = opened
        if (index >= 0) scope.launch { listState.animateScrollToItem(index + 1) }
    }

    fun finish() {
        val missing = Rules.pendingItems(template, current.answers)
        val needsSignature = !Rules.hasSignature(current.signature)
        val needsKm = template.askOdometer && current.odometerKm == null
        signatureHighlight = needsSignature
        kmHighlight = needsKm
        if (missing.isNotEmpty() || needsSignature || needsKm) {
            highlight = missing.map { it.itemId }.toSet()
            pendencies = missing.map { it.message } +
                (if (needsKm) listOf("Informe o km do veículo.") else emptyList()) +
                (if (needsSignature) listOf("Assine no fim da inspeção.") else emptyList())
            // Item pendente primeiro; depois o km (logo após os itens); se só falta a assinatura, vai até ela.
            val first = missing.firstOrNull()?.itemId
            when {
                first != null -> scrollToItem(first)
                needsKm -> scope.launch { listState.animateScrollToItem(rows.size + 2) }
                else -> scope.launch { listState.animateScrollToItem(rows.size + 1) }
            }
            return
        }
        confirm = true
    }

    fun save() {
        saving = true
        scope.launch {
            val location = lastLocation(context)
            val signature = try {
                repository.photos.saveSignature(current.signature)
            } catch (e: Exception) {
                saving = false
                pendencies = listOf("Não foi possível guardar a assinatura no celular. Libere espaço e tente de novo.")
                return@launch
            }
            val payload = SubmitPayload(
                clientId = current.clientId,
                templateId = current.templateId,
                templateVersion = current.templateVersion,
                vehicleId = current.vehicleId,
                startedAt = current.startedAt,
                completedAt = Instant.now().toString(),
                latitude = location?.latitude,
                longitude = location?.longitude,
                answers = Rules.answersToSend(template, current.answers),
                signatureLocal = signature,
                signedName = signerName,
                odometerKm = if (template.askOdometer) current.odometerKm else null,
            )
            try {
                vm.enqueue(QueuedInspection(current.clientId, payload, current.vehicleLabel, current.templateName))
            } catch (e: Exception) {
                // Ex.: celular sem espaço. O rascunho continua salvo; o motorista pode tentar de novo.
                saving = false
                pendencies = listOf("Não foi possível guardar a inspeção no celular. Libere espaço e toque em \"Concluir inspeção\" de novo.")
                return@launch
            }
            repository.saveDraft(null)
            onDone(current.clientId)
        }
    }

    // A lista só existe depois de sair dos cartões: rola quando ela já está na tela.
    LaunchedEffect(cards, jumpToEnd) {
        if (!cards && jumpToEnd) {
            listState.scrollToItem(rows.size + 2)
            jumpToEnd = false
        }
    }

    // Cartões: começa no primeiro item sem resposta (uma vez; depois o índice só muda pelo motorista).
    LaunchedEffect(current.clientId) {
        if (cardIndex < 0) cardIndex = CardRules.firstIndex(items, current.answers)
    }

    // Tela acesa durante a inspeção: o motorista anda em volta do veículo com o celular na mão.
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }

    // "Voltar" (do celular ou da barra do topo) com respostas marcadas: avisa que nada se perde.
    BackHandler(enabled = current.answers.isNotEmpty() && !saving) { confirmLeave = true }

    Column(Modifier.fillMaxSize().imePadding()) {
        Column(Modifier.fillMaxWidth().background(Palette.Surface).padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // Placa em destaque: confere que está inspecionando o veículo certo.
                Column(Modifier.weight(1f)) {
                    Text(vehicle.label, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = Palette.Text)
                    Text(template.name, fontSize = 13.sp, color = Palette.Muted, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    com.checkon.app.data.formVersionText(template.formVersion, template.formUpdatedAt)?.let { Text(it, fontSize = 12.sp, color = Palette.Muted, maxLines = 1) }
                }
                TextButton(onClick = { pickingVehicle = true }) { Text("Trocar", color = Palette.Primary) }
                TextButton(onClick = { confirmDiscard = true }) { Text("Descartar", color = Palette.Danger) }
            }
            LinearProgressIndicator(
                progress = { if (items.isEmpty()) 0f else answered.toFloat() / items.size },
                modifier = Modifier.fillMaxWidth().height(8.dp),
                color = Palette.Primary,
                trackColor = Palette.Border,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Muted(
                    "$answered de ${items.size} respondidos" + (if (nonCompliant.isNotEmpty()) " · ${Rules.plural(nonCompliant.size, "não conforme", "não conformes")}" else "") + " · salvo no celular",
                    Modifier.weight(1f),
                )
                TextButton(onClick = {
                    cards = !cards
                    prefs.edit().putBoolean("inspection_cards", cards).apply()
                    if (cards) cardIndex = CardRules.firstIndex(items, current.answers)
                }) { Text(if (cards) "Ver lista" else "Cartões", color = Palette.Primary, fontWeight = FontWeight.SemiBold) }
                // Checklist longo: leva direto ao próximo item que falta responder.
                val next = Rules.nextToAnswer(template, current.answers)
                if (next != null && !cards) {
                    TextButton(onClick = {
                        scrollToItem(next)
                    }) {
                        Text("Próximo", color = Palette.Primary, fontWeight = FontWeight.SemiBold)
                        Icon(Icons.Filled.KeyboardArrowDown, contentDescription = null, tint = Palette.Primary, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
        if (cards) {
            InspectionCards(
                modifier = Modifier.weight(1f),
                items = items,
                sections = remember(template.id) { CardRules.sectionOf(template) },
                answers = current.answers,
                index = if (cardIndex < 0) CardRules.firstIndex(items, current.answers) else cardIndex,
                onIndex = { cardIndex = it.coerceIn(0, items.size) },
                ncItemIds = ncItemIds,
                highlight = highlight,
                processingPhoto = processingPhoto,
                warnings = {
                    if (draftNotSaved) Banner("Celular sem espaço", "As últimas respostas não foram guardadas no celular. Libere espaço para não perder a inspeção se o app fechar.", Tone.Danger)
                    if (vehicle.status == "BLOQUEADO") Banner("Veículo bloqueado", "Registre a inspeção, mas o veículo não deve circular até ser liberado.", Tone.Danger)
                },
                onChange = { id, change -> update(id, change) },
                answerOf = { id -> draft?.answers?.get(id) },
                onPhoto = ::takePhoto,
                onRemovePhoto = { id, path ->
                    repository.photos.delete(path)
                    update(id) { Rules.removePhoto(it, path) }
                },
                onFinish = {
                    // Km, assinatura e "Concluir" ficam no fim da lista.
                    cards = false
                    jumpToEnd = true
                },
            )
        } else LazyColumn(state = listState, modifier = Modifier.weight(1f), contentPadding = ScreenPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                if (draftNotSaved) {
                    Banner(
                        "Celular sem espaço",
                        "As últimas respostas não foram guardadas no celular. Libere espaço (fotos e vídeos antigos) para não perder a inspeção se o app fechar.",
                        Tone.Danger,
                    )
                }
            }
            item {
                if (vehicle.status == "BLOQUEADO") Banner("Veículo bloqueado", "Registre a inspeção, mas o veículo não deve circular até ser liberado.", Tone.Danger)
            }
            items(rows.size, key = { index -> (rows[index] as? TemplateItem)?.id ?: "cat-${(rows[index] as TemplateCategory).id}" }) { index ->
                when (val row = rows[index]) {
                    is TemplateCategory -> SectionHeader(
                        name = row.name,
                        progress = Rules.sectionProgress(row, current.answers),
                        pending = Rules.unansweredPassFail(row, current.answers).size,
                        onMarkCompliant = { markSection = row },
                        collapsed = row.id in collapsed,
                        onToggle = { collapsed = if (row.id in collapsed) collapsed - row.id else collapsed + row.id },
                    )
                    is TemplateItem -> ItemCard(
                        item = row,
                        answer = current.answers[row.id],
                        hasOpenNc = row.id in ncItemIds,
                        highlighted = row.id in highlight,
                        processingPhoto = processingPhoto == row.id,
                        onChange = { change -> update(row.id, change) },
                        onPhoto = { takePhoto(row.id) },
                        onRemovePhoto = { path ->
                            repository.photos.delete(path)
                            update(row.id) { Rules.removePhoto(it, path) }
                        },
                    )
                }
            }
            if (template.askOdometer) {
                item(key = "km") {
                    Spacer(Modifier.height(8.dp))
                    OdometerCard(
                        km = current.odometerKm,
                        lastKm = vehicle.mileage,
                        highlighted = kmHighlight,
                        onChange = { km -> draft = draft?.copy(odometerKm = km) },
                    )
                }
            }
            item(key = "assinatura") {
                Spacer(Modifier.height(8.dp))
                SignatureCard(
                    signerName = signerName,
                    strokes = current.signature,
                    highlighted = signatureHighlight && !Rules.hasSignature(current.signature),
                    onChange = { strokes ->
                        draft = draft?.copy(signature = strokes)
                        if (Rules.hasSignature(strokes)) signatureHighlight = false
                    },
                )
            }
            item {
                Spacer(Modifier.height(8.dp))
                PrimaryButton("Concluir inspeção", onClick = ::finish, loading = saving)
            }
        }
    }

    pendencies?.let { list ->
        AlertDialog(
            onDismissRequest = { pendencies = null },
            title = { Text("Falta pouco") },
            text = { Text(list.take(6).joinToString("\n") { "• $it" } + if (list.size > 6) "\n...e mais ${list.size - 6}." else "") },
            confirmButton = { TextButton(onClick = { pendencies = null }) { Text("Ok") } },
        )
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text(if (nonCompliant.any { it.isCritical }) "Concluir com item crítico?" else "Concluir inspeção?") },
            text = {
                val km = current.odometerKm?.takeIf { template.askOdometer }
                val kmLine = km?.let { value ->
                    "Km: ${Rules.formatKm(value)}" + (Rules.kmWarning(value, vehicle.mileage)?.let { "\nAtenção: o km está $it" } ?: "") + "\n\n"
                } ?: ""
                Text("${vehicle.label} · ${template.name}\n\n" + kmLine + Rules.nonCompliantList(nonCompliant))
            },
            confirmButton = { TextButton(onClick = { confirm = false; save() }) { Text("Concluir") } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Revisar") } },
        )
    }
    markSection?.let { category ->
        val count = Rules.unansweredPassFail(category, current.answers).size
        AlertDialog(
            onDismissRequest = { markSection = null },
            title = { Text("Marcar como conforme?") },
            text = {
                Text(
                    "${Rules.plural(count, "item sem resposta", "itens sem resposta")} da seção \"${category.name}\" " +
                        "${if (count == 1) "será marcado" else "serão marcados"} como conforme.\n\n" +
                        "Confirme só se você verificou cada um. Itens já respondidos não mudam e você ainda pode trocar qualquer resposta.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val latest = draft
                    if (latest != null) {
                        draft = latest.copy(answers = Rules.markSectionCompliant(category, latest.answers))
                        view.answerHaptic(AnswerFeel.Confirm)
                    }
                    markSection = null
                }) { Text("Verifiquei, marcar") }
            },
            dismissButton = { TextButton(onClick = { markSection = null }) { Text("Cancelar") } },
        )
    }
    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Sair da inspeção?") },
            text = {
                Text(
                    "${Rules.plural(current.answers.size, "resposta está salva", "respostas estão salvas")} neste celular. " +
                        "Para continuar depois, toque em \"Continuar inspeção\" na tela inicial.\n\n" +
                        "A inspeção só é enviada ao gestor depois de concluída.",
                )
            },
            confirmButton = { TextButton(onClick = { confirmLeave = false; onLeave() }) { Text("Sair") } },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Continuar inspeção") } },
        )
    }
    if (photoNotSaved) {
        AlertDialog(
            onDismissRequest = { photoNotSaved = false },
            title = { Text("Foto não guardada") },
            text = { Text("Não foi possível guardar a foto. Se o celular estiver sem espaço, apague fotos ou vídeos antigos e tire a foto de novo.") },
            confirmButton = { TextButton(onClick = { photoNotSaved = false }) { Text("Entendi") } },
        )
    }

    if (pickingVehicle) {
        val options = Rules.vehiclesForDraft(bootstrap?.vehicles ?: emptyList(), bootstrap?.templates ?: emptyList(), current)
        if (options.isEmpty()) {
            AlertDialog(
                onDismissRequest = { pickingVehicle = false },
                title = { Text("Trocar o veículo") },
                text = { Text("Nenhum outro veículo usa o checklist ${template.name}. Para inspecionar outro veículo, descarte esta inspeção e comece a dele.") },
                confirmButton = { TextButton(onClick = { pickingVehicle = false }) { Text("Entendi") } },
            )
        } else {
            VehiclePickerDialog(options, onPick = { moveTo = it; pickingVehicle = false }, onDismiss = { pickingVehicle = false })
        }
    }

    moveTo?.let { target ->
        val photoCount = Rules.draftPhotos(current).size
        AlertDialog(
            onDismissRequest = { moveTo = null },
            title = { Text("Trocar para ${target.label}?") },
            text = {
                Text(
                    "As respostas e observações já marcadas ficam. " +
                        (if (photoCount > 0) "As ${Rules.plural(photoCount, "foto", "fotos")}, o km e a assinatura " else "O km e a assinatura ") +
                        "são do veículo ${current.vehicleLabel} e saem: faça de novo no ${target.label}.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    moveTo = null
                    scope.launch {
                        if (repository.moveDraft(current, target)) {
                            draft = null
                            onVehicleChanged(target.id, current.templateId)
                        } else {
                            draftNotSaved = true
                        }
                    }
                }) { Text("Trocar") }
            },
            dismissButton = { TextButton(onClick = { moveTo = null }) { Text("Cancelar") } },
        )
    }

    if (confirmDiscard) {
        AlertDialog(
            onDismissRequest = { confirmDiscard = false },
            title = { Text("Descartar esta inspeção?") },
            text = { Text("As respostas e fotos desta inspeção serão apagadas do celular.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDiscard = false
                    scope.launch {
                        current.answers.values.forEach { a -> Rules.localPhotos(a).forEach { repository.photos.delete(it) } }
                        draft = null
                        repository.saveDraft(null)
                        onDiscarded()
                    }
                }) { Text("Descartar", color = Palette.Danger) }
            },
            dismissButton = { TextButton(onClick = { confirmDiscard = false }) { Text("Cancelar") } },
        )
    }
}

/**
 * Checklist em cartões: um item por vez. Arrastar para a direita marca conforme e passa para o próximo; para a
 * esquerda marca problema e fica no cartão para a foto e a descrição. Os botões do cartão continuam valendo.
 */
@Composable
private fun InspectionCards(
    modifier: Modifier,
    items: List<TemplateItem>,
    sections: Map<String, String>,
    answers: Map<String, Answer>,
    index: Int,
    onIndex: (Int) -> Unit,
    ncItemIds: Set<String>,
    highlight: Set<String>,
    processingPhoto: String?,
    warnings: @Composable () -> Unit,
    onChange: (String, (Answer) -> Answer) -> Unit,
    answerOf: (String) -> Answer?,
    onPhoto: (String) -> Unit,
    onRemovePhoto: (String, String) -> Unit,
    onFinish: () -> Unit,
) {
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val item = items.getOrNull(index)
    // Resposta que fecha o item (conforme, N/A): passa para o próximo cartão depois de um instante.
    val currentIndex by androidx.compose.runtime.rememberUpdatedState(index)
    fun answer(target: TemplateItem, change: (Answer) -> Answer) {
        val before = answerOf(target.id)
        onChange(target.id, change)
        val after = answerOf(target.id)
        val decided = before?.isCompliant != after?.isCompliant || before?.notApplicable != after?.notApplicable
        val at = items.indexOf(target)
        if (decided && CardRules.advancesAfter(target, after)) scope.launch {
            delay(220)
            // Só avança se o motorista ainda está nesse cartão (não voltou nem pulou no meio tempo).
            if (currentIndex == at) onIndex(at + 1)
        }
    }

    Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        warnings()
        if (item == null) {
            val missing = items.count { !Rules.isAnswered(it, answers[it.id]) && it.isRequired }
            val problems = items.count { it.type == "PASS_FAIL" && answers[it.id]?.isCompliant == false }
            AppCard {
                Text(if (missing == 0) "Todos os itens vistos" else "Faltam ${Rules.plural(missing, "item", "itens")}", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
                Muted(if (problems > 0) "${Rules.plural(problems, "problema marcado", "problemas marcados")}. Agora informe o km e assine." else "Agora informe o km e assine para concluir.")
                if (missing > 0) SecondaryButton("Ir ao primeiro que falta", onClick = { onIndex(CardRules.firstIndex(items, answers)) })
                PrimaryButton("Km, assinatura e concluir", onClick = onFinish)
                if (items.isNotEmpty()) TextButton(onClick = { onIndex(items.size - 1) }) { Text("Voltar ao último item", color = Palette.Primary) }
            }
            return@Column
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Item ${index + 1} de ${items.size}", fontWeight = FontWeight.Bold, color = Palette.Text)
                sections[item.id]?.let { Muted(it) }
            }
        }
        if (CardRules.canSwipe(item)) Muted("Arraste para a direita se está conforme, ou para a esquerda se tem problema.")

        SwipeCard(
            key = item.id,
            enabled = CardRules.canSwipe(item),
            onSwipe = { swipe ->
                if (swipe == CardRules.Swipe.CONFORME) {
                    view.answerHaptic(AnswerFeel.Confirm)
                    answer(item) { it.copy(isCompliant = true, notApplicable = null) }
                } else {
                    view.answerHaptic(AnswerFeel.Reject)
                    answer(item) { it.copy(isCompliant = false, notApplicable = null) }
                }
            },
        ) {
            ItemCard(
                item = item,
                answer = answers[item.id],
                hasOpenNc = item.id in ncItemIds,
                highlighted = item.id in highlight,
                processingPhoto = processingPhoto == item.id,
                onChange = { change -> answer(item, change) },
                onPhoto = { onPhoto(item.id) },
                onRemovePhoto = { path -> onRemovePhoto(item.id, path) },
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryButton("Anterior", onClick = { onIndex(index - 1) }, enabled = index > 0, modifier = Modifier.weight(1f))
            val done = Rules.isAnswered(item, answers[item.id])
            PrimaryButton(if (done || !item.isRequired) "Próximo" else "Pular", onClick = { onIndex(index + 1) }, modifier = Modifier.weight(1f))
        }
    }
}

/** Cartão que se arrasta para os lados; ao soltar depois do limite, vale como resposta e volta ao centro. */
@Composable
private fun SwipeCard(key: String, enabled: Boolean, onSwipe: (CardRules.Swipe) -> Unit, content: @Composable () -> Unit) {
    val offset = remember(key) { Animatable(0f) }
    val scope = rememberCoroutineScope()
    var width by remember { mutableStateOf(0f) }
    Box(Modifier.fillMaxWidth().onSizeChanged { width = it.width.toFloat() }) {
        val o = offset.value
        if (o != 0f) {
            // Atrás do cartão: o que vai acontecer ao soltar.
            val right = o > 0
            Box(
                Modifier.matchParentSize().clip(RoundedCornerShape(20.dp)).background(if (right) Palette.PrimarySoft else Palette.DangerSoft).padding(horizontal = 20.dp),
                contentAlignment = if (right) Alignment.CenterStart else Alignment.CenterEnd,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(if (right) Icons.Filled.CheckCircle else Icons.Filled.Cancel, contentDescription = null, tint = if (right) Palette.PrimaryDark else Palette.Danger)
                    Text(if (right) "Conforme" else "Problema", fontWeight = FontWeight.Bold, color = if (right) Palette.PrimaryDark else Palette.Danger)
                }
            }
        }
        Box(
            Modifier
                .graphicsLayer { translationX = offset.value; rotationZ = offset.value / 80f }
                .draggable(
                    enabled = enabled,
                    orientation = Orientation.Horizontal,
                    state = rememberDraggableState { delta -> scope.launch { offset.snapTo(offset.value + delta) } },
                    onDragStopped = { velocity ->
                        // Um movimento rápido também vale, mesmo curto.
                        when (val swipe = CardRules.swipeOf(offset.value + velocity * 0.15f, width)) {
                            null -> offset.animateTo(0f)
                            else -> {
                                offset.animateTo(if (swipe == CardRules.Swipe.CONFORME) width else -width)
                                onSwipe(swipe)
                                offset.snapTo(0f)
                            }
                        }
                    },
                ),
        ) { content() }
    }
}

@Composable
private fun ItemCard(
    item: TemplateItem,
    answer: Answer?,
    hasOpenNc: Boolean,
    highlighted: Boolean,
    processingPhoto: Boolean,
    onChange: ((Answer) -> Answer) -> Unit,
    onPhoto: () -> Unit,
    onRemovePhoto: (String) -> Unit,
) {
    val na = Rules.isNotApplicable(answer)
    val view = LocalView.current
    val failed = !na && answer?.isCompliant == false
    var numberText by rememberSaveable(item.id) { mutableStateOf(answer?.numberValue?.toString()?.removeSuffix(".0")?.replace('.', ',') ?: "") }
    var showNotes by rememberSaveable(item.id) { mutableStateOf(!answer?.observations.isNullOrBlank()) }
    var viewing by remember { mutableStateOf<String?>(null) }
    viewing?.let { PhotoViewer(it, title = item.text, onClose = { viewing = null }) }

    AppCard(accent = if (highlighted) Palette.Danger else null) {
        Text(item.text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (item.isCritical) Tag("Crítico", Tone.Danger)
            if (!item.isRequired) Tag("Opcional")
            if (item.photoRequirement == "ALWAYS" && item.type != "PHOTO") Tag("Foto obrigatória", Tone.Info)
            if (hasOpenNc) Tag("NC em aberto", Tone.Warning)
        }

        // Item de texto, número ou foto: N/A é um botão à parte (no conforme/não conforme é a 3ª opção).
        if (item.type != "PASS_FAIL") {
            TextButton(onClick = {
                if (na) onChange { it.copy(notApplicable = null) }
                else onChange { it.copy(notApplicable = true, isCompliant = null, textValue = null, numberValue = null) }
            }) {
                Icon(Icons.Filled.Block, contentDescription = null, tint = if (na) Palette.Text else Palette.Muted, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(if (na) "Desfazer \"não se aplica\"" else "Não se aplica a este veículo", color = if (na) Palette.Text else Palette.Muted, fontWeight = FontWeight.SemiBold)
            }
        }

        if (na && item.type != "PASS_FAIL") {
            Tag("N/A · não se aplica", Tone.Muted)
        } else when (item.type) {
            "TEXT" -> OutlinedTextField(
                value = answer?.textValue ?: "",
                onValueChange = { text -> onChange { it.copy(textValue = text.take(2000)) } },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )
            "NUMBER" -> {
                val invalid = numberText.isNotBlank() && Rules.parseNumber(numberText) == null
                OutlinedTextField(
                    value = numberText,
                    onValueChange = { text ->
                        numberText = text
                        onChange { it.copy(numberValue = Rules.parseNumber(text)) }
                    },
                    singleLine = true,
                    isError = invalid,
                    supportingText = { if (invalid) Text("Digite só números (ex.: 12,5).") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            "PHOTO" -> Unit
            else -> AnswerChoices(
                compliant = !na && answer?.isCompliant == true,
                failed = failed,
                na = na,
                onCompliant = {
                    view.answerHaptic(AnswerFeel.Confirm)
                    onChange { it.copy(isCompliant = true, notApplicable = null) }
                },
                onFailed = {
                    view.answerHaptic(AnswerFeel.Reject)
                    onChange { it.copy(isCompliant = false, notApplicable = null) }
                },
                onNa = {
                    view.answerHaptic(AnswerFeel.Neutral)
                    onChange { it.copy(notApplicable = true, isCompliant = null) }
                },
            )
        }

        // Item crítico com problema: o motorista fica sabendo na hora, não só depois de enviar.
        if (failed && item.isCritical) {
            Banner(
                "Problema em item crítico",
                "O gestor recebe um alerta e o veículo pode ficar bloqueado até ser liberado. Não use o veículo sem falar com o seu gestor.",
                Tone.Danger,
            )
        }

        if (Rules.showsPhoto(item, answer)) {
            // Até 3 fotos por item: cada uma com o botão de tirar; mais uma enquanto couber.
            val paths = Rules.localPhotos(answer).filter { File(it).exists() }
            if (paths.isNotEmpty()) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    paths.forEach { path ->
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            PhotoThumb(path, onOpen = { viewing = path })
                            TextButton(onClick = { onRemovePhoto(path) }) { Text("Remover", color = Palette.Text, fontSize = 13.sp) }
                        }
                    }
                }
            }
            if (paths.size < Rules.MAX_PHOTOS) {
                SecondaryButton(
                    when {
                        paths.isEmpty() && failed -> "Fotografar o problema"
                        paths.isEmpty() -> "Tirar foto"
                        else -> "Adicionar foto (${paths.size}/${Rules.MAX_PHOTOS})"
                    },
                    onClick = onPhoto,
                    icon = Icons.Filled.CameraAlt,
                    loading = processingPhoto,
                )
            } else {
                Muted("Limite de ${Rules.MAX_PHOTOS} fotos neste item. Remova uma para tirar outra.")
            }
        }

        if (failed || showNotes || na) {
            val needsReason = na && item.isCritical
            OutlinedTextField(
                value = answer?.observations ?: "",
                onValueChange = { text -> onChange { it.copy(observations = text.take(2000)) } },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                label = {
                    Text(
                        when {
                            needsReason -> "Motivo do N/A (obrigatório em item crítico)"
                            na -> "Motivo do N/A (opcional)"
                            failed -> "Descreva o problema (opcional)"
                            else -> "Observação (opcional)"
                        },
                    )
                },
                isError = needsReason && answer?.observations.isNullOrBlank() && highlighted,
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )
            // Problema comum com um toque (menos digitação no celular, às vezes de luva).
            if (failed) {
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Rules.QUICK_PROBLEMS.forEach { problem ->
                        val used = answer?.observations?.contains(problem, ignoreCase = true) == true
                        AssistChip(
                            onClick = { onChange { it.copy(observations = Rules.appendObservation(it.observations, problem)) } },
                            label = { Text(problem, fontSize = 13.sp) },
                            enabled = !used,
                        )
                    }
                }
            }
        } else {
            TextButton(onClick = { showNotes = true }) { Text("+ Observação", color = Palette.Info, fontWeight = FontWeight.SemiBold) }
        }
    }
}

/**
 * Conforme / Não conforme / N/A. Lado a lado no tamanho normal; com fonte grande do sistema
 * ou tela estreita, uma embaixo da outra, para o texto não ser cortado.
 * Leitor de tela anuncia como grupo de opções, com a marcada como "selecionada".
 */
@Composable
internal fun AnswerChoices(
    compliant: Boolean,
    failed: Boolean,
    na: Boolean,
    onCompliant: () -> Unit,
    onFailed: () -> Unit,
    onNa: () -> Unit,
) {
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
        // Mede "Não conforme" com a fonte atual do sistema (já inclui o tamanho de fonte escolhido).
        val measurer = androidx.compose.ui.text.rememberTextMeasurer()
        val density = androidx.compose.ui.platform.LocalDensity.current
        val labelDp = with(density) {
            measurer.measure("Não conforme", androidx.compose.ui.text.TextStyle(fontWeight = FontWeight.Bold, fontSize = 13.sp), softWrap = false)
                .size.width.toDp().value
        }
        val stacked = Rules.stackAnswerChoices(maxWidth.value, labelDp)
        val group = Modifier.fillMaxWidth().selectableGroup()
        if (stacked) {
            Column(group, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Choice("Conforme", Icons.Filled.CheckCircle, compliant, Palette.Primary, Modifier.fillMaxWidth(), stacked = true, onClick = onCompliant)
                Choice("Não conforme", Icons.Filled.Cancel, failed, Palette.Danger, Modifier.fillMaxWidth(), stacked = true, onClick = onFailed)
                Choice("N/A · não se aplica", Icons.Filled.Block, na, Palette.Muted, Modifier.fillMaxWidth(), stacked = true, onClick = onNa)
            }
        } else {
            Row(group, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Choice("Conforme", Icons.Filled.CheckCircle, compliant, Palette.Primary, Modifier.weight(1f), stacked = false, onClick = onCompliant)
                Choice("Não conforme", Icons.Filled.Cancel, failed, Palette.Danger, Modifier.weight(1f), stacked = false, onClick = onFailed)
                Choice("N/A", Icons.Filled.Block, na, Palette.Muted, Modifier.weight(0.8f), stacked = false, onClick = onNa)
            }
        }
    }
}

@Composable
private fun Choice(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    active: Boolean,
    color: Color,
    modifier: Modifier,
    stacked: Boolean,
    onClick: () -> Unit,
) {
    val content = if (active) Palette.contentOn(color) else Palette.Text
    // Escolher a resposta fecha o teclado aberto numa observação, para não cobrir o próximo item.
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    OutlinedButton(
        onClick = { focus.clearFocus(); onClick() },
        modifier = modifier
            .heightIn(min = 52.dp)
            .semantics { selected = active; role = Role.RadioButton },
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(2.dp, if (active) color else Palette.Border),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (active) color else Palette.Surface,
            contentColor = content,
        ),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = if (stacked) 16.dp else 4.dp, vertical = 8.dp),
    ) {
        val tint = if (active) Palette.contentOn(color) else color
        if (stacked) {
            // Uma opção por linha: ícone e texto na mesma linha, à esquerda.
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(24.dp))
                Text(label, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            }
        } else {
            // Ícone em cima e texto embaixo: as três opções cabem lado a lado.
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
                Text(label, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, softWrap = false)
            }
        }
    }
}

@Composable
private fun PhotoThumb(path: String, onOpen: () -> Unit) {
    // Miniatura lida fora da thread da tela, no tamanho do quadro (nítida e leve na memória).
    val targetPx = with(LocalDensity.current) { 96.dp.roundToPx() }
    // null = carregando; Result vazio = foto ilegível (não mostra nada, como antes).
    var loaded by remember(path, targetPx) { mutableStateOf<Result<ImageBitmap>?>(null) }
    LaunchedEffect(path, targetPx) {
        loaded = Photos.decodeThumbnail(path, targetPx)?.let { Result.success(it.asImageBitmap()) }
            ?: Result.failure(IllegalStateException("Foto ilegível"))
    }
    val state = loaded
    if (state == null) {
        // Mesmo tamanho enquanto carrega: a lista não pula quando a foto aparece.
        Box(Modifier.size(96.dp).clip(RoundedCornerShape(10.dp)).background(Palette.Border))
        return
    }
    val bitmap = state.getOrNull() ?: return
    // Toque abre a foto em tela cheia para conferir os detalhes.
    Box(
        Modifier
            .size(96.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(Palette.Border)
            .clickable(onClickLabel = "Ampliar foto", onClick = onOpen),
    ) {
        Image(bitmap, contentDescription = "Foto do item", contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
        Icon(
            Icons.Filled.ZoomIn,
            contentDescription = null,
            tint = Color.White,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(4.dp)
                .background(Color.Black.copy(alpha = 0.55f), CircleShape)
                .padding(4.dp)
                .size(18.dp),
        )
    }
}

private fun hasLocationPermission(context: Context) =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

/** Última localização conhecida do celular (até 30 min). Sem permissão ou sem sinal: null. */
@SuppressLint("MissingPermission")
private fun lastLocation(context: Context): Location? {
    if (!hasLocationPermission(context)) return null
    val manager = context.getSystemService(LocationManager::class.java) ?: return null
    val limit = System.currentTimeMillis() - 30 * 60 * 1000
    return runCatching {
        manager.getProviders(true)
            .mapNotNull { manager.getLastKnownLocation(it) }
            .filter { it.time >= limit }
            .maxByOrNull { it.time }
    }.getOrNull()
}
