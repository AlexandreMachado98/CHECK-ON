package com.checkon.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Place
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.BreathRules
import com.checkon.app.data.RouteLeg
import com.checkon.app.data.RouteMessage
import com.checkon.app.data.RouteRules
import com.checkon.app.data.Rules
import com.checkon.app.data.Vehicle
import com.checkon.app.data.WorkFront
import kotlinx.coroutines.launch
import java.text.Normalizer
import java.time.Instant

private const val NO_SPACE_DISCARD = "O celular está sem espaço para apagar o destino. Libere espaço (fotos e vídeos antigos) e tente de novo."
private const val NO_SPACE = "O celular está sem espaço para guardar a rota. Libere espaço (fotos e vídeos antigos) e tente de novo."

/** Atalho da tela inicial: iniciar a rota ou voltar para a que está em andamento. */
@Composable
fun RouteHomeCard(legs: List<RouteLeg>, enabled: Boolean, onClick: () -> Unit) {
    when (val state = RouteRules.state(legs)) {
        is RouteRules.State.Idle -> SecondaryButton("Iniciar rota", icon = Icons.Filled.Place, enabled = enabled, onClick = onClick)
        is RouteRules.State.InProgress -> AppCard(accent = Palette.Primary, onClick = onClick) {
            IconRow(Icons.Filled.Place, Palette.Primary) {
                Column {
                    val stale = RouteRules.isStale(state.leg)
                    Text(
                        if (stale) "Rota aberta desde ${formatDateTime(state.leg.startedAt)}" else if (state.leg.kind == RouteRules.IDA) "Rota em andamento (ida)" else "Rota em andamento (volta)",
                        fontWeight = FontWeight.Bold, color = if (stale) Palette.Danger else Palette.Text,
                    )
                    Muted("${RouteRules.label(state.leg)} · saída ${Rules.formatKm(state.leg.startKm)} · ${state.leg.vehicleLabel}${state.leg.workFrontName?.let { " · $it" } ?: ""}")
                    Muted(if (stale) "Ficou aberta de outro dia: toque para encerrar ou descartar antes de começar outra." else "Toque para informar a chegada.")
                }
            }
        }
        is RouteRules.State.AwaitingReturn -> AppCard(accent = Palette.Warning, onClick = onClick) {
            IconRow(Icons.Filled.Place, Palette.Warning) {
                Column {
                    Text("Chegada registrada", fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("${state.ida.destinationName ?: "Destino"} · ${Rules.formatKm(state.ida.endKm ?: state.ida.startKm)}")
                    Muted("Toque para iniciar a volta.")
                }
            }
        }
    }
}

/**
 * Rota: o motorista informa o destino e o km ao sair, o km ao chegar, o ponto de partida e o km ao voltar
 * e o km ao concluir. Funciona sem internet: o trecho fica no celular e é enviado quando houver sinal.
 */
@Composable
fun RouteScreen(
    vm: AppViewModel,
    onBreath: () -> Unit = {},
    /** Abre o veículo (para começar o checklist dele pelo caminho normal). */
    onOpenVehicle: (vehicleId: String) -> Unit = {},
    /** Abre a inspeção já preparada (checklist do veículo novo, preenchido com as respostas do anterior). */
    onOpenInspection: (vehicleId: String, templateId: String) -> Unit = { _, _ -> },
) {
    val legs by vm.routes.collectAsState()
    val bootstrap by vm.bootstrap.collectAsState()
    val vehicles = bootstrap?.vehicles ?: emptyList()
    val fronts = bootstrap?.workFronts ?: emptyList()
    // Escala de hoje (portal): veículo, frente e destino da nova rota já vêm dela; o motorista pode mudar.
    val assignment = RouteRules.assignmentFor(bootstrap?.assignment, java.time.LocalDate.now())
    val state = RouteRules.state(legs)
    // Bafômetro: sem liberação, não abre rota nova. A volta só trava com resultado acima do limite ou afastamento.
    val breath = bootstrap?.breath
    val breathLog by vm.breathLog.collectAsState()
    val now = maxOf(rememberNow(), Instant.now())
    val breathGate = BreathRules.gate(breath, breathLog, now)
    val breathPending = breath != null && BreathRules.state(BreathRules.merge(breath.tests, breathLog), now, breath.validHours) == BreathRules.State.PENDENTE
    val blocked = breathGate == BreathRules.Gate.BLOCK
    var newRoute by rememberSaveable { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var pickedId by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    var saveError by remember { mutableStateOf<String?>(null) }
    val last = legs.lastOrNull()
    val session by vm.session.collectAsState()
    // Texto do WhatsApp do último início ou fim de trecho (aparece sozinho ao salvar; dá para abrir de novo).
    var whatsappText by remember { mutableStateOf<String?>(null) }

    // Troca de veículo no meio do destino e, depois, a oferta do checklist do veículo novo.
    var swapping by rememberSaveable { mutableStateOf(false) }
    // Correção e descarte da viagem atual (em andamento ou esperando a volta), pelo próprio motorista.
    var editing by rememberSaveable { mutableStateOf(false) }
    var confirmDiscard by remember { mutableStateOf(false) }
    var confirmDiscardOpen by remember { mutableStateOf(false) }
    val current: RouteLeg? = when (state) {
        is RouteRules.State.InProgress -> state.leg
        is RouteRules.State.AwaitingReturn -> state.ida
        is RouteRules.State.Idle -> null
    }
    var checklistFor by remember { mutableStateOf<Vehicle?>(null) }
    // Rota nova para o mesmo destino da ida que ainda espera a volta: pede confirmação antes de gravar.
    var duplicate by remember { mutableStateOf<RouteLeg?>(null) }

    fun messageFor(leg: RouteLeg): String = RouteMessage.forLeg(leg, legs, session?.user?.name ?: "")

    suspend fun save(leg: RouteLeg) {
        saveError = if (vm.saveLeg(leg)) null else NO_SPACE
        if (saveError == null) {
            newRoute = false
            pickedId = null
            whatsappText = messageFor(leg)
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding).imePadding(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        saveError?.let { Banner("Não foi possível guardar", it, Tone.Danger) }
        if (last?.error != null) {
            Banner("O servidor recusou o destino", last.error, Tone.Danger)
            SecondaryButton("Descartar este destino", onClick = { scope.launch { saveError = if (vm.discardLeg(last.clientId)) null else NO_SPACE_DISCARD } })
        } else if (last != null && !last.synced) {
            Banner("Guardado no celular", "Este destino será enviado quando houver internet.", Tone.Info)
        }

        if (last != null && last.error == null) {
            SecondaryButton("Texto para o WhatsApp", onClick = { whatsappText = messageFor(last) })
        }

        if (editing && current != null) {
            EditLegForm(
                leg = current,
                vehicles = vehicles,
                allFronts = fronts,
                onCancel = { editing = false },
                onSave = { place, startKm, endKm, front, vehicle ->
                    if (vm.editLeg(current.clientId, place, startKm, endKm, front, vehicle)) {
                        saveError = null
                        editing = false
                    } else {
                        saveError = NO_SPACE
                    }
                },
            )
        } else when (state) {
            is RouteRules.State.Idle -> {
                RouteRules.lastTripSummary(legs)?.let { Banner("Rota concluída", it, Tone.Success) }
                BreathNotice(breathGate, breathPending, onBreath)
                if (!blocked) NewIdaForm(
                    vehicles = vehicles,
                    fronts = fronts,
                    initialVehicleId = pickedId ?: assignment?.vehicleId ?: last?.vehicleId,
                    onPick = { picking = true },
                    pickedVehicle = vehicles.firstOrNull { it.id == (pickedId ?: assignment?.vehicleId ?: last?.vehicleId) },
                    assignment = assignment,
                    originInitial = legs.lastOrNull { it.kind == RouteRules.VOLTA }?.destinationName ?: "Garagem",
                    openNcs = bootstrap?.openNcs ?: emptyList(),
                    onStart = { vehicle, front, origin, destination, km -> save(RouteRules.startIda(vehicle, destination, km, Instant.now(), workFront = front, origin = origin)) },
                )
            }
            is RouteRules.State.AwaitingReturn -> {
                if (newRoute) {
                    Banner(
                        "A ida para ${state.ida.destinationName ?: "o destino"} ainda espera a volta",
                        "Se você está voltando de lá, toque em \"Voltar para a volta\". Uma rota nova deixa essa ida sem volta.",
                        Tone.Warning,
                    )
                    BreathNotice(breathGate, breathPending, onBreath)
                    if (!blocked) NewIdaForm(
                        vehicles = vehicles,
                        fronts = fronts,
                        initialVehicleId = pickedId ?: state.ida.vehicleId,
                        onPick = { picking = true },
                        pickedVehicle = vehicles.firstOrNull { it.id == (pickedId ?: state.ida.vehicleId) },
                        assignment = assignment,
                        originInitial = legs.lastOrNull { it.kind == RouteRules.VOLTA }?.destinationName ?: "Garagem",
                        openNcs = bootstrap?.openNcs ?: emptyList(),
                        onStart = { vehicle, front, origin, destination, km ->
                            val leg = RouteRules.startIda(vehicle, destination, km, Instant.now(), workFront = front, origin = origin)
                            // Mesmo destino da ida que espera a volta: quase sempre é a volta lançada como rota nova.
                            if (RouteRules.sameDestination(state.ida, destination)) duplicate = leg else save(leg)
                        },
                    )
                    SecondaryButton("Voltar para a volta", onClick = { newRoute = false })
                } else {
                    val arrival = state.ida.endKm ?: state.ida.startKm
                    if (blocked && !breathPending) BreathNotice(breathGate, false, onBreath)
                    else LegForm(
                        formKey = "volta-${state.ida.clientId}",
                        title = "Iniciar a volta",
                        subtitle = "${state.ida.vehicleLabel}${state.ida.workFrontName?.let { " · $it" } ?: ""} · chegou em ${state.ida.destinationName ?: "destino"} com ${Rules.formatKm(arrival)}.",
                        placeLabel = "Ponto de partida",
                        placeInitial = state.ida.destinationName ?: "",
                        placeWhat = "o ponto de partida",
                        kmLabel = "Km inicial da volta",
                        kmInitial = arrival.toString(),
                        lastKm = arrival,
                        minKm = null,
                        button = "Iniciar volta",
                        onSubmit = { place, km, _ -> save(RouteRules.startVolta(state.ida, place, km, Instant.now())) },
                    )
                    SecondaryButton("Fazer uma nova rota", onClick = { newRoute = true })
                }
            }
            is RouteRules.State.InProgress -> {
                val leg = state.leg
                val isIda = leg.kind == RouteRules.IDA
                if (RouteRules.isStale(leg)) {
                    Banner(
                        "Rota aberta desde ${formatDateTime(leg.startedAt)}",
                        if (RouteRules.canChange(leg, Instant.now())) "Ficou aberta de outro dia. Informe o km de chegada para encerrar, ou descarte se foi lançada por engano."
                        else "Ficou aberta de outro dia. Informe o km de chegada para encerrar ou, se não lembra o km, descarte o trecho em aberto (o gestor é avisado).",
                        Tone.Danger,
                    )
                }
                LegForm(
                    formKey = "fim-${leg.clientId}",
                    title = if (isIda) "Rota em andamento (ida)" else "Rota em andamento (volta)",
                    subtitle = "${RouteRules.label(leg)} · ${leg.vehicleLabel}${leg.workFrontName?.let { " · $it" } ?: ""} · saída ${Rules.formatKm(leg.startKm)} em ${formatDateTime(leg.startedAt)}.",
                    placeLabel = if (isIda) null else "Local de chegada (ex.: garagem)",
                    placeInitial = if (isIda) "" else legs.firstOrNull { it.tripId == leg.tripId && it.kind == RouteRules.IDA }?.originName ?: "Garagem",
                    placeWhat = "o local de chegada",
                    kmLabel = if (isIda) "Km de chegada" else "Km final da volta",
                    kmInitial = "",
                    // Compara com a saída: avisa um km de chegada com salto grande (número digitado errado).
                    lastKm = leg.startKm,
                    minKm = leg.startKm,
                    button = if (isIda) "Cheguei ao destino" else "Concluir a rota",
                    onSubmit = { place, km, _ -> save(RouteRules.finish(leg, km, Instant.now(), arrival = place)) },
                )
                if (swapping) {
                    SwapForm(
                        leg = leg,
                        vehicles = vehicles.filter { it.id != leg.vehicleId },
                        onCancel = { swapping = false },
                        onConfirm = { vehicle, place, endKm, startKm ->
                            val (closed, opened) = RouteRules.swapVehicle(leg, endKm, place, vehicle, startKm, Instant.now())
                            // Os dois na ordem: encerra no veículo anterior e abre no novo (o envio segue a mesma ordem).
                            if (vm.saveLeg(closed) && vm.saveLeg(opened)) {
                                saveError = null
                                swapping = false
                                val ida = legs.firstOrNull { it.tripId == leg.tripId && it.kind == RouteRules.IDA }
                                whatsappText = RouteMessage.buildSwap(closed, opened, session?.user?.name ?: "", ida)
                                val zone = java.time.ZoneId.systemDefault()
                                if (!Rules.inspectedToday(vehicle.lastInspection, Instant.now(), zone)) checklistFor = vehicle
                            } else {
                                saveError = NO_SPACE
                            }
                        },
                    )
                } else {
                    SecondaryButton("Trocar de veículo", onClick = { swapping = true })
                }
            }
        }

        if (current != null && !editing && !swapping && !newRoute) {
            if (RouteRules.canChange(current, Instant.now())) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    SecondaryButton("Corrigir rota", onClick = { editing = true }, modifier = Modifier.weight(1f))
                    SecondaryButton("Descartar rota", onClick = { confirmDiscard = true }, modifier = Modifier.weight(1f))
                }
            } else {
                Muted("Esta rota começou há mais de ${RouteRules.EDIT_HOURS} horas: correção só pelo gestor, no portal.")
                // Trecho ainda aberto: o motorista pode descartar, senão fica sem poder abrir outra rota.
                if (current.endKm == null) SecondaryButton("Descartar o trecho em aberto", onClick = { confirmDiscardOpen = true })
            }
        }
    }

    if (confirmDiscardOpen && current != null) {
        AlertDialog(
            onDismissRequest = { confirmDiscardOpen = false },
            title = { Text("Descartar o trecho em aberto?") },
            text = {
                Text(
                    "O trecho ${RouteRules.label(current)} (${current.vehicleLabel}), aberto desde ${formatDateTime(current.startedAt)}, será apagado do celular e do portal. " +
                        "Os trechos já concluídos continuam. O gestor é avisado. Não tem como desfazer.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDiscardOpen = false
                    scope.launch { saveError = if (vm.discardOpenLeg(current.clientId)) null else NO_SPACE_DISCARD }
                }) { Text("Descartar", color = Palette.Danger) }
            },
            dismissButton = { TextButton(onClick = { confirmDiscardOpen = false }) { Text("Cancelar") } },
        )
    }

    if (confirmDiscard && current != null) {
        AlertDialog(
            onDismissRequest = { confirmDiscard = false },
            title = { Text("Descartar esta rota?") },
            text = {
                Text(
                    "A ida e a volta desta viagem (${current.vehicleLabel}, ${RouteRules.label(current)}) serão apagadas do celular e do portal. " +
                        "Use quando a rota foi iniciada por engano. Não tem como desfazer.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDiscard = false
                    scope.launch {
                        saveError = if (vm.discardTrip(current.tripId)) null else NO_SPACE_DISCARD
                        if (saveError == null) whatsappText = null
                    }
                }) { Text("Descartar", color = Palette.Danger) }
            },
            dismissButton = { TextButton(onClick = { confirmDiscard = false }) { Text("Cancelar") } },
        )
    }

    duplicate?.let { leg ->
        AlertDialog(
            onDismissRequest = { duplicate = null },
            title = { Text("Já tem uma rota para ${leg.destinationName}") },
            text = { Text("A ida para ${leg.destinationName} ainda espera a volta. Se você está voltando de lá, registre a volta em vez de abrir uma rota nova.") },
            confirmButton = {
                TextButton(onClick = {
                    duplicate = null
                    newRoute = false
                }) { Text("Registrar a volta") }
            },
            dismissButton = {
                TextButton(onClick = {
                    duplicate = null
                    scope.launch { save(leg) }
                }) { Text("É outra rota, abrir") }
            },
        )
    }

    whatsappText?.let { text -> WhatsappTextDialog(text = text, onDismiss = { whatsappText = null }) }

    // Depois do texto da troca: oferece o checklist do veículo novo (sem bloquear a rota).
    val target = checklistFor
    if (whatsappText == null && target != null) {
        AlertDialog(
            onDismissRequest = { checklistFor = null },
            title = { Text("Checklist do ${target.label}") },
            text = {
                Text(
                    "O ${target.label} ainda não tem checklist hoje. Fazer agora? Se você fez o checklist do veículo anterior " +
                        "neste celular, as respostas já vêm marcadas: confira e tire as fotos, o km e a assinatura do veículo novo.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    checklistFor = null
                    scope.launch {
                        val draft = vm.repository.startPrefilled(target, bootstrap?.templates ?: emptyList())
                        if (draft != null) onOpenInspection(target.id, draft.templateId) else onOpenVehicle(target.id)
                    }
                }) { Text("Fazer agora") }
            },
            dismissButton = { TextButton(onClick = { checklistFor = null }) { Text("Depois") } },
        )
    }

    if (picking) {
        VehiclePickerDialog(vehicles, onPick = { pickedId = it.id; picking = false }, onDismiss = { picking = false })
    }
}

/** Começo de uma rota: veículo, destino e km inicial. */
@Composable
private fun NewIdaForm(
    vehicles: List<Vehicle>,
    fronts: List<WorkFront>,
    initialVehicleId: String?,
    pickedVehicle: Vehicle?,
    onPick: () -> Unit,
    /** Local de saída que já vem preenchido: o último local de chegada, ou Garagem. */
    originInitial: String,
    /** NCs abertas (para a situação do veículo antes de sair). */
    openNcs: List<com.checkon.app.data.OpenNc> = emptyList(),
    /** Escala de hoje: frente e destino já vêm preenchidos (o veículo vem por [initialVehicleId]). */
    assignment: com.checkon.app.data.TodayAssignment? = null,
    onStart: suspend (Vehicle, WorkFront?, String, String, Int) -> Unit,
) {
    var missingVehicle by remember { mutableStateOf(false) }
    // Veículo bloqueado: o motorista marca que está ciente antes de iniciar (trocar de veículo desmarca).
    var blockedAck by rememberSaveable(pickedVehicle?.id) { mutableStateOf(false) }
    var missingAck by remember(pickedVehicle?.id) { mutableStateOf(false) }
    // Frentes de trabalho do contrato do veículo; a escolha vale para o veículo atual (trocar de veículo limpa).
    val available = pickedVehicle?.let { RouteRules.frontsFor(it, fronts) } ?: emptyList()
    var frontId by rememberSaveable(pickedVehicle?.id) {
        mutableStateOf(assignment?.workFrontId?.takeIf { id -> available.any { it.id == id } })
    }
    val chosenFront = available.firstOrNull { it.id == frontId }
    var missingFront by remember { mutableStateOf(false) }
    AppCard(accent = if (missingVehicle && pickedVehicle == null) Palette.Danger else null) {
        Text("Veículo", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
        Muted(pickedVehicle?.let { "${it.label}${if (it.description.isNotBlank()) " · ${it.description}" else ""}" } ?: if (vehicles.isEmpty()) "Os veículos ainda não foram baixados. Volte à tela inicial e atualize." else "Escolha o veículo da rota.")
        SecondaryButton(if (pickedVehicle == null) "Escolher veículo" else "Trocar veículo", onClick = onPick, enabled = vehicles.isNotEmpty())
        if (missingVehicle && pickedVehicle == null) Text("Escolha o veículo.", color = Palette.Danger, fontSize = 13.sp)
    }
    pickedVehicle?.let { vehicle ->
        VehicleSituationCard(vehicle, openNcs, acknowledged = blockedAck, highlightAck = missingAck, onAcknowledge = { blockedAck = it; missingAck = false })
    }
    if (available.isNotEmpty()) {
        AppCard(accent = if (missingFront && chosenFront == null) Palette.Danger else if (chosenFront != null) Palette.Primary else null) {
            Text("Frente de trabalho", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            Muted("Escolha a frente de trabalho desta rota.")
            available.forEach { front ->
                Row(
                    Modifier.fillMaxWidth().clickable { frontId = front.id; missingFront = false },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = front.id == frontId, onClick = { frontId = front.id; missingFront = false })
                    Text(front.name, color = Palette.Text)
                }
            }
            if (missingFront && chosenFront == null) Text("Escolha a frente de trabalho.", color = Palette.Danger, fontSize = 13.sp)
        }
    }
    LegForm(
        formKey = "ida-${initialVehicleId ?: "nenhum"}",
        title = "Nova rota",
        subtitle = "Informe o destino e o km do painel ao sair.",
        placeLabel = "Destino",
        placeInitial = assignment?.destinationName ?: "",
        placeWhat = "o nome do destino",
        kmLabel = "Km inicial",
        kmInitial = "",
        lastKm = pickedVehicle?.mileage ?: 0,
        minKm = null,
        button = "Iniciar rota",
        extraLabel = "Local de saída (ex.: garagem)",
        extraInitial = originInitial,
        extraWhat = "o local de saída",
        beforeSubmit = {
            missingVehicle = pickedVehicle == null
            missingFront = RouteRules.frontProblem(available, chosenFront) != null
            missingAck = pickedVehicle != null && com.checkon.app.data.VehicleRules.blocked(pickedVehicle) && !blockedAck
            pickedVehicle != null && !missingFront && !missingAck
        },
        onSubmit = { place, km, extra -> pickedVehicle?.let { onStart(it, chosenFront, extra, place, km) } },
    )
}

/**
 * Formulário de um passo da rota: o nome do lugar (opcional) e o km. O km menor que o último registro só
 * avisa; o km de chegada menor que o de saída ([minKm]) não deixa seguir.
 */
@Composable
private fun LegForm(
    formKey: String,
    title: String,
    subtitle: String,
    placeLabel: String?,
    placeInitial: String,
    placeWhat: String,
    kmLabel: String,
    kmInitial: String,
    lastKm: Int,
    minKm: Int?,
    button: String,
    /** Segundo campo de lugar (ex.: o local de saída da ida); obrigatório quando tem rótulo. */
    extraLabel: String? = null,
    extraInitial: String = "",
    extraWhat: String = "",
    beforeSubmit: () -> Boolean = { true },
    onSubmit: suspend (place: String, km: Int, extra: String) -> Unit,
) {
    var place by rememberSaveable(formKey) { mutableStateOf(placeInitial) }
    var extra by rememberSaveable(formKey) { mutableStateOf(extraInitial) }
    var kmText by rememberSaveable(formKey) { mutableStateOf(kmInitial) }
    var tried by remember(formKey) { mutableStateOf(false) }
    var busy by remember(formKey) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val km = Rules.parseKm(kmText)
    val placeError = if (placeLabel != null) RouteRules.placeProblem(place, placeWhat) else null
    val extraError = if (extraLabel != null) RouteRules.placeProblem(extra, extraWhat) else null
    val kmError = when {
        kmText.isNotBlank() && km == null -> "Digite só números, até 7 dígitos."
        minKm != null -> if (km == null) "Informe o km." else RouteRules.endKmProblem(minKm, km)
        km == null -> "Informe o km do painel."
        else -> null
    }
    val warning = Rules.kmWarning(km, lastKm)

    AppCard(accent = if (tried && (placeError != null || extraError != null || kmError != null)) Palette.Danger else Palette.Primary) {
        Text(title, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
        Muted(subtitle)
        if (placeLabel != null) {
            OutlinedTextField(
                value = place,
                onValueChange = { place = it.take(RouteRules.MAX_PLACE) },
                label = { Text(placeLabel) },
                singleLine = true,
                isError = tried && placeError != null,
                supportingText = { if (tried && placeError != null) Text(placeError) },
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (extraLabel != null) {
            OutlinedTextField(
                value = extra,
                onValueChange = { extra = it.take(RouteRules.MAX_PLACE) },
                label = { Text(extraLabel) },
                singleLine = true,
                isError = tried && extraError != null,
                supportingText = { if (tried && extraError != null) Text(extraError) },
                modifier = Modifier.fillMaxWidth(),
            )
        }
        OutlinedTextField(
            value = kmText,
            onValueChange = { typed -> kmText = typed.filter { it.isDigit() || it == '.' }.take(9) },
            label = { Text(kmLabel) },
            suffix = { Text("km") },
            singleLine = true,
            isError = (tried || (minKm != null && km != null)) && kmError != null,
            supportingText = {
                when {
                    (tried || (minKm != null && km != null)) && kmError != null -> Text(kmError)
                    warning != null -> Text("Atenção: $warning", color = Palette.Text)
                    lastKm > 0 -> Text("Último registro do veículo: ${Rules.formatKm(lastKm)}.")
                }
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(),
        )
        PrimaryButton(
            button,
            loading = busy,
            enabled = !busy,
            onClick = {
                tried = true
                val allowed = beforeSubmit()
                if (!allowed || placeError != null || extraError != null || kmError != null || km == null) return@PrimaryButton
                busy = true
                scope.launch {
                    try {
                        onSubmit(RouteRules.cleanPlace(place) ?: "", km, RouteRules.cleanPlace(extra) ?: "")
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

/**
 * Correção da rota pelo motorista: o lugar (destino na ida, ponto de partida na volta), a frente de trabalho e os km
 * de saída e de chegada. O veículo e os horários não mudam (troca de veículo tem botão próprio).
 */
@Composable
private fun EditLegForm(
    leg: RouteLeg,
    vehicles: List<Vehicle>,
    allFronts: List<WorkFront>,
    onCancel: () -> Unit,
    onSave: suspend (place: String, startKm: Int, endKm: Int?, front: WorkFront?, vehicle: Vehicle?) -> Unit,
) {
    val isIda = leg.kind == RouteRules.IDA
    // Placa errada: o motorista escolhe o veículo certo (vale para a viagem toda que estava no veículo errado).
    var vehicleId by rememberSaveable(leg.clientId) { mutableStateOf(leg.vehicleId) }
    var picking by remember { mutableStateOf(false) }
    val vehicle = vehicles.firstOrNull { it.id == vehicleId }
    val fronts = vehicle?.let { RouteRules.frontsFor(it, allFronts) } ?: emptyList()
    var place by rememberSaveable(leg.clientId) { mutableStateOf((if (isIda) leg.destinationName else leg.originName) ?: "") }
    var frontId by rememberSaveable(leg.clientId) { mutableStateOf(leg.workFrontId) }
    var startText by rememberSaveable(leg.clientId) { mutableStateOf(leg.startKm.toString()) }
    var endText by rememberSaveable(leg.clientId) { mutableStateOf(leg.endKm?.toString() ?: "") }
    var tried by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val startKm = Rules.parseKm(startText)
    val endKm = if (leg.endKm != null) Rules.parseKm(endText) else null
    val problem = RouteRules.editProblem(leg, place, startKm, endKm)
    // Km fora do esperado para o veículo (menor que o último registro ou com salto grande): avisa, não impede.
    val startWarning = vehicle?.let { v -> Rules.kmWarning(startKm, v.mileage).takeIf { vehicleId != leg.vehicleId || startKm != leg.startKm } }
    val endWarning = if (endKm != null && startKm != null) Rules.kmWarning(endKm, startKm)?.takeIf { endKm >= startKm } else null

    AppCard(accent = if (tried && problem != null) Palette.Danger else Palette.Primary) {
        Text("Corrigir rota", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
        Muted("${if (isIda) "Ida" else "Volta"} · saída em ${formatDateTime(leg.startedAt)}. O portal recebe a correção.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Veículo", fontWeight = FontWeight.SemiBold, color = Palette.Text)
                Text(vehicle?.label ?: leg.vehicleLabel, color = if (vehicleId != leg.vehicleId) Palette.PrimaryDark else Palette.Text, fontWeight = FontWeight.Bold)
                if (vehicleId != leg.vehicleId) Muted("Antes: ${leg.vehicleLabel}")
            }
            TextButton(onClick = { picking = true }, enabled = vehicles.isNotEmpty()) { Text("Trocar placa", color = Palette.Primary) }
        }
        OutlinedTextField(
            value = place,
            onValueChange = { place = it.take(RouteRules.MAX_PLACE) },
            label = { Text(if (isIda) "Destino" else "Ponto de partida") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (fronts.isNotEmpty()) {
            Text("Frente de trabalho", fontWeight = FontWeight.SemiBold, color = Palette.Text)
            fronts.forEach { front ->
                Row(Modifier.fillMaxWidth().clickable { frontId = front.id }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = front.id == frontId, onClick = { frontId = front.id })
                    Text(front.name, color = Palette.Text)
                }
            }
        }
        OutlinedTextField(
            value = startText,
            onValueChange = { typed -> startText = typed.filter { it.isDigit() || it == '.' }.take(9) },
            label = { Text("Km de saída") },
            suffix = { Text("km") },
            singleLine = true,
            supportingText = { startWarning?.let { Text("Atenção: $it", color = Palette.Text) } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(),
        )
        if (leg.endKm != null) {
            OutlinedTextField(
                value = endText,
                onValueChange = { typed -> endText = typed.filter { it.isDigit() || it == '.' }.take(9) },
                label = { Text("Km de chegada") },
                suffix = { Text("km") },
                singleLine = true,
                supportingText = { endWarning?.let { Text("Atenção: $it", color = Palette.Text) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (tried && problem != null) Text(problem, color = Palette.Danger, fontSize = 13.sp)
        PrimaryButton(
            "Salvar correção",
            loading = busy,
            enabled = !busy,
            onClick = {
                tried = true
                if (problem != null || startKm == null) return@PrimaryButton
                busy = true
                scope.launch {
                    try {
                        onSave(RouteRules.cleanPlace(place) ?: "", startKm, endKm, fronts.firstOrNull { it.id == frontId }, vehicle?.takeIf { it.id != leg.vehicleId })
                    } finally {
                        busy = false
                    }
                }
            },
        )
        SecondaryButton("Cancelar", onClick = onCancel, enabled = !busy)
    }
    if (picking) {
        VehiclePickerDialog(vehicles, onPick = { picked ->
            vehicleId = picked.id
            // Frente de outro contrato não serve no veículo novo: escolhe de novo.
            if (RouteRules.frontsFor(picked, allFronts).none { it.id == frontId }) frontId = null
            picking = false
        }, onDismiss = { picking = false })
    }
}

/**
 * Troca de veículo no meio do destino: o veículo novo, o local da troca, o km de chegada do veículo atual e o
 * km inicial do novo. O destino atual é encerrado e outro começa no veículo novo, na mesma viagem.
 */
@Composable
private fun SwapForm(
    leg: RouteLeg,
    vehicles: List<Vehicle>,
    onCancel: () -> Unit,
    onConfirm: suspend (vehicle: Vehicle, place: String, endKm: Int, startKm: Int) -> Unit,
) {
    var picking by remember { mutableStateOf(false) }
    var vehicleId by rememberSaveable(leg.clientId) { mutableStateOf<String?>(null) }
    var place by rememberSaveable(leg.clientId) { mutableStateOf("") }
    var endText by rememberSaveable(leg.clientId) { mutableStateOf("") }
    var startText by rememberSaveable(leg.clientId) { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val vehicle = vehicles.firstOrNull { it.id == vehicleId }
    val endKm = Rules.parseKm(endText)
    val startKm = Rules.parseKm(startText)
    val problem = RouteRules.swapProblem(leg, vehicle, place, endKm, startKm)
    val startWarning = vehicle?.let { Rules.kmWarning(startKm, it.mileage) }

    AppCard(accent = if (tried && problem != null) Palette.Danger else Palette.Primary) {
        Text("Trocar de veículo", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
        Muted("O destino atual termina no ${leg.vehicleLabel} e continua no veículo novo, na mesma viagem e frente.")
        Text("Veículo novo", fontWeight = FontWeight.SemiBold, color = Palette.Text)
        Muted(vehicle?.let { "${it.label}${if (it.description.isNotBlank()) " · ${it.description}" else ""}" } ?: "Nenhum escolhido.")
        SecondaryButton(if (vehicle == null) "Escolher veículo" else "Trocar escolha", onClick = { picking = true }, enabled = vehicles.isNotEmpty())
        OutlinedTextField(
            value = place,
            onValueChange = { place = it.take(RouteRules.MAX_PLACE) },
            label = { Text("Local da troca") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = endText,
            onValueChange = { typed -> endText = typed.filter { it.isDigit() || it == '.' }.take(9) },
            label = { Text("Km de chegada do ${leg.vehicleLabel.substringBefore(" · ")}") },
            suffix = { Text("km") },
            singleLine = true,
            supportingText = { Text("Saiu com ${Rules.formatKm(leg.startKm)}.") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = startText,
            onValueChange = { typed -> startText = typed.filter { it.isDigit() || it == '.' }.take(9) },
            label = { Text("Km inicial do ${vehicle?.label?.substringBefore(" · ") ?: "veículo novo"}") },
            suffix = { Text("km") },
            singleLine = true,
            supportingText = {
                when {
                    startWarning != null -> Text("Atenção: $startWarning", color = Palette.Text)
                    vehicle != null && vehicle.mileage > 0 -> Text("Último registro do veículo: ${Rules.formatKm(vehicle.mileage)}.")
                }
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(),
        )
        if (tried && problem != null) Text(problem, color = Palette.Danger, fontSize = 13.sp)
        PrimaryButton(
            "Confirmar troca",
            loading = busy,
            enabled = !busy,
            onClick = {
                tried = true
                val chosen = vehicle
                if (problem != null || chosen == null || endKm == null || startKm == null) return@PrimaryButton
                busy = true
                scope.launch {
                    try {
                        onConfirm(chosen, place, endKm, startKm)
                    } finally {
                        busy = false
                    }
                }
            },
        )
        SecondaryButton("Cancelar troca", onClick = onCancel, enabled = !busy)
    }
    if (picking) {
        VehiclePickerDialog(vehicles, onPick = { vehicleId = it.id; picking = false }, onDismiss = { picking = false })
    }
}

/** Lista de veículos para escolher, com busca por placa, prefixo ou modelo (sem acento). */
@Composable
internal fun VehiclePickerDialog(vehicles: List<Vehicle>, onPick: (Vehicle) -> Unit, onDismiss: () -> Unit) {
    var query by remember { mutableStateOf("") }
    val needle = plain(query)
    val shown = vehicles.filter { needle.isEmpty() || plain("${it.label} ${it.description}").contains(needle) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Escolher veículo") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Buscar placa, prefixo ou modelo") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState())) {
                    if (shown.isEmpty()) Muted("Nenhum veículo encontrado.")
                    shown.take(60).forEach { vehicle ->
                        TextButton(onClick = { onPick(vehicle) }, modifier = Modifier.fillMaxWidth()) {
                            Text("${vehicle.label}${if (vehicle.description.isNotBlank()) " · ${vehicle.description}" else ""}", color = Palette.Text)
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

private fun plain(text: String): String =
    Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase().trim()

/** Texto pronto para colar no grupo do WhatsApp: o motorista só toca em Copiar. */
@Composable
private fun WhatsappTextDialog(text: String, onDismiss: () -> Unit) {
    val clipboard = LocalClipboardManager.current
    var copied by remember(text) { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Texto para o WhatsApp") },
        text = { Text(text, color = Palette.Text) },
        confirmButton = {
            TextButton(onClick = { clipboard.setText(AnnotatedString(text)); copied = true }) {
                Text(if (copied) "Copiado! Cole no grupo" else "Copiar")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Fechar") } },
    )
}
