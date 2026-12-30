@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.checkon.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.Assignment
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.LocalGasStation
import androidx.compose.material.icons.filled.ReportProblem
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Air
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.graphics.res.animatedVectorResource
import androidx.compose.animation.graphics.vector.AnimatedImageVector
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.R
import com.checkon.app.data.ApiException
import com.checkon.app.data.Draft
import com.checkon.app.data.RouteRules
import com.checkon.app.data.Rules
import com.checkon.app.data.Vehicle
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(vm: AppViewModel) {
    val sessionMessage by vm.sessionMessage.collectAsState()
    var companyCode by rememberSaveable { mutableStateOf(vm.repository.sessions.lastCompanyCode) }
    var matricula by rememberSaveable { mutableStateOf("") }
    // Perfil de gestão (supervisor, gestor, administrador, TST): a API pede também a senha do portal.
    var password by remember { mutableStateOf("") }
    var needPassword by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val matriculaFocus = remember { FocusRequester() }

    fun submit() {
        val code = Rules.normalizeCompanyCode(companyCode)
        val mat = matricula.trim()
        if (code.isEmpty() || mat.isEmpty()) {
            error = if (code.isEmpty()) "Informe o código da empresa." else "Informe a sua matrícula."
            return
        }
        if (needPassword && password.isEmpty()) {
            error = "Informe a senha do portal."
            return
        }
        error = null
        loading = true
        scope.launch {
            try {
                vm.login(code, mat, password.takeIf { needPassword })
                password = ""
            } catch (e: ApiException) {
                if (e.errorCode == "PASSWORD_REQUIRED") needPassword = true
                error = e.message
            } finally {
                loading = false
            }
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Palette.Background)
            // Fora do Scaffold: no Android 15 o app desenha atrás das barras do sistema.
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically),
    ) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            // Tema antes do login: quem usa o app à noite já entra no escuro.
            androidx.compose.foundation.layout.Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                ThemeButton(vm.themeSettings)
            }
            // Mesmo desenho do ícone do app (medidor em C com check) sobre o fundo azul-noite.
            Box(
                Modifier
                    .size(84.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF0F2A2A), Color(0xFF020617)))),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    animatedLogoPainter(),
                    contentDescription = "CHECK-ON",
                    modifier = Modifier.requiredSize(126.dp),
                )
            }
            Spacer(Modifier.height(10.dp))
            Text("CHECK-ON", fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
            Muted("Inspeção de veículos")
        }
        // Código da empresa lembrado do último acesso: o cursor já vai para a matrícula.
        LaunchedEffect(Unit) {
            if (companyCode.isNotBlank() && matricula.isEmpty()) runCatching { matriculaFocus.requestFocus() }
        }
        if (sessionMessage != null && error == null) Banner("Entre de novo", sessionMessage, Tone.Warning)
        OutlinedTextField(
            value = companyCode,
            onValueChange = { companyCode = it.uppercase().take(20) },
            label = { Text("Código da empresa") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { matriculaFocus.requestFocus() }),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = matricula,
            onValueChange = { matricula = it.take(40) },
            label = { Text("Matrícula") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { submit() }),
            modifier = Modifier.fillMaxWidth().focusRequester(matriculaFocus),
        )
        if (needPassword) {
            var showPassword by remember { mutableStateOf(false) }
            OutlinedTextField(
                value = password,
                onValueChange = { password = it.take(200) },
                label = { Text("Senha do portal") },
                supportingText = { Text("Seu perfil é de gestão: use a mesma senha do portal.") },
                singleLine = true,
                visualTransformation = if (showPassword) androidx.compose.ui.text.input.VisualTransformation.None else androidx.compose.ui.text.input.PasswordVisualTransformation(),
                trailingIcon = {
                    TextButton(onClick = { showPassword = !showPassword }) { Text(if (showPassword) "Ocultar" else "Mostrar") }
                },
                keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Password, autoCorrectEnabled = false, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { submit() }),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (error != null) Banner("Não foi possível entrar", error, Tone.Danger)
        PrimaryButton("Entrar", onClick = ::submit, loading = loading)
        Muted(
            "O acesso é criado pela sua empresa no portal CHECK-ON. Se não conseguir entrar, fale com o seu gestor.",
            Modifier.fillMaxWidth(),
        )
        // Atualização antes do login: quem está com o app antigo (ex.: sem o campo de senha) consegue atualizar
        // sem precisar entrar. A consulta da versão é pública; o download e a instalação são os mesmos da tela inicial.
        LaunchedEffect(Unit) { vm.checkForUpdate() }
        UpdateCard(vm)
        Box(Modifier.fillMaxWidth().padding(bottom = 24.dp)) { AppVersionFooter(vm) }
    }
}

@Composable
fun HomeScreen(
    vm: AppViewModel,
    onNewInspection: () -> Unit,
    onVehicle: (String) -> Unit,
    onQueue: () -> Unit,
    onResumeDraft: (vehicleId: String, templateId: String) -> Unit,
    onRoute: () -> Unit,
    onHistory: () -> Unit = {},
    onDamage: () -> Unit = {},
    onFuel: () -> Unit = {},
    onBreath: () -> Unit = {},
    onTeam: () -> Unit = {},
) {
    val session by vm.session.collectAsState()
    val routeLegs by vm.routes.collectAsState()
    val fieldReports by vm.fieldReports.collectAsState()
    val breathLog by vm.breathLog.collectAsState()
    val now = rememberNow()
    val bootstrap by vm.bootstrap.collectAsState()
    val queue by vm.queue.collectAsState()
    val history by vm.history.collectAsState()
    val online by vm.online.collectAsState()
    val syncing by vm.syncing.collectAsState()
    val syncProgress by vm.syncProgress.collectAsState()
    val loading by vm.loadingBootstrap.collectAsState()
    val bootstrapError by vm.bootstrapError.collectAsState()
    var confirmLogout by remember { mutableStateOf(false) }
    val pending = queue.count { it.state == "PENDING" }
    val rejected = queue.count { it.state == "REJECTED" }
    val user = session?.user
    // Inspeção começada e não concluída: lida sempre que a tela inicial aparece.
    var draft by remember { mutableStateOf<Draft?>(null) }
    LaunchedEffect(user?.id) { draft = vm.repository.readDraft() }
    val draftAvailable = draft?.let { d ->
        bootstrap?.vehicles?.any { it.id == d.vehicleId } == true && bootstrap?.templates?.any { it.id == d.templateId } == true
    } == true

    PullToRefreshBox(isRefreshing = loading, onRefresh = { vm.refreshBootstrap(); vm.syncNow() }, modifier = Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val hour = java.time.LocalTime.now().hour
            var pickAvatar by remember { mutableStateOf(false) }
            var avatarBusy by remember { mutableStateOf(false) }
            var avatarError by remember { mutableStateOf<String?>(null) }
            val avatarScope = rememberCoroutineScope()
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                AvatarBadge(bootstrap?.driver?.avatar, user?.name, onClick = { avatarError = null; pickAvatar = true })
                Text("${Rules.greeting(hour)}, ${user?.name?.substringBefore(' ') ?: ""}", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
            }
            if (pickAvatar) {
                AvatarPickerDialog(
                    current = bootstrap?.driver?.avatar,
                    name = user?.name,
                    busy = avatarBusy,
                    error = avatarError,
                    onPick = { emoji ->
                        avatarScope.launch {
                            avatarBusy = true
                            avatarError = vm.setAvatar(emoji)
                            avatarBusy = false
                            if (avatarError == null) pickAvatar = false
                        }
                    },
                    onDismiss = { pickAvatar = false },
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatusDot(if (!online) Palette.Warning else if (pending > 0) Palette.Info else Palette.Primary)
                Muted(
                    listOfNotNull(
                        user?.tenantName,
                        when {
                            !online -> "sem internet"
                            pending > 0 -> Rules.plural(pending, "envio na fila", "envios na fila")
                            bootstrap != null -> "sincronizado ${java.time.Instant.ofEpochMilli(bootstrap!!.downloadedAt).atZone(java.time.ZoneId.systemDefault()).toLocalTime().toString().take(5)}"
                            else -> null
                        },
                    ).joinToString(" · "),
                )
            }
            UpdateCard(vm)

            bootstrap?.let {
                if (Rules.isStale(it.downloadedAt, System.currentTimeMillis())) {
                    Banner(
                        "Dados desatualizados",
                        "Os veículos e checklists deste celular são de ${formatMillis(it.downloadedAt)}. " +
                            if (online) "Puxe a tela para baixo para atualizar." else "Eles são atualizados quando a internet voltar.",
                        Tone.Warning,
                    )
                }
            }
            if (!online) Banner("Sem internet", "Você pode fazer inspeções normalmente. Elas ficam guardadas no celular e são enviadas quando a conexão voltar.", Tone.Info)
            if (bootstrap == null) {
                Banner(
                    if (loading) "Baixando os dados..." else "Dados ainda não baixados",
                    bootstrapError ?: "Na primeira vez, o aplicativo precisa de internet para baixar os veículos e os checklists da empresa.",
                    if (bootstrapError != null) Tone.Danger else Tone.Info,
                )
            }

            draft?.takeIf { draftAvailable }?.let { d ->
                val (started, old) = Rules.draftStarted(d.startedAt, java.time.Instant.now(), java.time.ZoneId.systemDefault())
                AppCard(accent = if (old) Palette.Warning else Palette.Primary, onClick = { onResumeDraft(d.vehicleId, d.templateId) }) {
                    IconRow(Icons.Filled.EditNote, if (old) Palette.Warning else Palette.Primary) {
                        Column {
                            Text("Continuar inspeção", fontWeight = FontWeight.Bold, color = Palette.Text)
                            Muted("${d.vehicleLabel} · ${d.templateName} · ${Rules.plural(d.answers.size, "resposta salva", "respostas salvas")}")
                            if (started.isNotEmpty()) Muted(started)
                            // Rascunho esquecido: o veículo pode ter mudado desde então.
                            if (old) {
                                Text(
                                    "Começada há mais de ${Rules.OLD_DRAFT_HOURS} horas. Se o veículo já rodou desde então, descarte e faça uma nova.",
                                    color = Palette.Warning, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }
            }

            // Seu dia (opção B): anel com os passos, turno da escala e o botão do próximo passo.
            val today = java.time.LocalDate.now()
            val todayAssignment = com.checkon.app.data.RouteRules.assignmentFor(bootstrap?.assignment, today)
            val checklistToday = history.any { com.checkon.app.data.DayRules.isOn(it.completedAt, today) } ||
                queue.any { com.checkon.app.data.DayRules.isOn(it.payload.completedAt, today) }
            val routeState = RouteRules.state(routeLegs)
            val breath = bootstrap?.breath
            val breathState = breath?.let { com.checkon.app.data.BreathRules.state(com.checkon.app.data.BreathRules.merge(it.tests, breathLog), maxOf(now, java.time.Instant.now()), it.validHours) }
            val dayState = com.checkon.app.data.DayRules.day(
                checklistToday = checklistToday,
                routeToday = routeLegs.any { com.checkon.app.data.DayRules.isOn(it.startedAt, today) },
                routeOpen = routeState !is RouteRules.State.Idle,
                breathOk = breathState?.let { it == com.checkon.app.data.BreathRules.State.OK },
            )
            DayCard(
                dayState,
                todayAssignment,
                enabled = bootstrap != null,
                onChecklist = { draft?.takeIf { draftAvailable }?.let { onResumeDraft(it.vehicleId, it.templateId) } ?: onNewInspection() },
                onRoute = onRoute,
                scheduleVisible = bootstrap?.scheduleVisible != false,
                onBreath = onBreath,
            )
            // Discreto: a tela inicial pode ser vista por outras pessoas.
            if (breathState == com.checkon.app.data.BreathRules.State.BLOQUEADO) Banner("Fale com o seu gestor antes de dirigir", "Os detalhes estão na tela Bafômetro.", Tone.Danger)
            if (breathState != null) SecondaryButton("Bafômetro", icon = Icons.Filled.Air, onClick = onBreath)
            todayAssignment?.notes?.takeIf { it.isNotBlank() }?.let { Muted("Recado da escala: $it") }
            QuickActions(enabled = bootstrap != null, onInspection = onNewInspection, onDamage = onDamage, onFuel = onFuel, onRoute = onRoute)

            // CNH vencida ou perto de vencer (validade cadastrada no portal).
            com.checkon.app.data.VehicleRules.cnhLine(bootstrap?.driver)?.let {
                Banner(it.title, it.text, if (it.level == com.checkon.app.data.VehicleRules.Level.Danger) Tone.Danger else Tone.Warning)
            }

            // Sem escala hoje (folga): avisar que foi chamado para trabalhar; depois, se o gestor confirmou.
            WorkStatusCard(vm, bootstrap)

            // Supervisor (e gestor): a equipe do dia, com quem não começou, quem está em rota e as NCs.
            if (vm.repository.canSeeTeam()) {
                AppCard(accent = Palette.Primary, onClick = onTeam) {
                    IconRow(Icons.Filled.Groups, Palette.Primary) {
                        Column {
                            Text("Equipe de hoje", fontWeight = FontWeight.Bold, color = Palette.Text)
                            Muted("Quem fez checklist, quem saiu, quem não começou e as NCs abertas.")
                        }
                    }
                }
            }

            // Rota em andamento: o detalhe (destino, km de saída) continua aqui.
            if (RouteRules.state(routeLegs) !is RouteRules.State.Idle) RouteHomeCard(routeLegs, enabled = bootstrap != null, onClick = onRoute)
            FieldReportsCard(vm, fieldReports)

            AppCard(onClick = onHistory) {
                IconRow(Icons.Filled.History, Palette.Primary) {
                    Column {
                        Text("Meu histórico", fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted("Os checklists que você fez, em qualquer celular.")
                    }
                }
            }

            AppCard(onClick = onQueue) {
                IconRow(
                    icon = when {
                        rejected > 0 -> Icons.Filled.ErrorOutline
                        pending > 0 -> Icons.Filled.CloudUpload
                        else -> Icons.Filled.CloudDone
                    },
                    tint = when {
                        rejected > 0 -> Palette.Danger
                        pending > 0 -> Palette.Warning
                        else -> Palette.Primary
                    },
                ) {
                    Column {
                        Text(
                            when {
                                rejected > 0 -> Rules.plural(rejected, "inspeção recusada", "inspeções recusadas")
                                pending > 0 -> Rules.plural(pending, "inspeção aguardando envio", "inspeções aguardando envio")
                                else -> "Tudo enviado"
                            },
                            fontWeight = FontWeight.Bold, color = Palette.Text,
                        )
                        Muted(
                            when {
                                syncing -> Rules.syncingText(syncProgress)
                                rejected > 0 -> "Toque para ver o motivo."
                                pending > 0 && online -> "Toque para enviar agora."
                                pending > 0 -> "Serão enviadas quando houver internet."
                                else -> "Nenhuma inspeção pendente neste celular."
                            },
                        )
                    }
                }
            }

            if (history.isNotEmpty()) {
                SectionTitle("Últimas enviadas")
                history.take(3).forEach { SentInspectionCard(it) }
                if (history.size > 3) {
                    TextButton(onClick = onHistory, modifier = Modifier.fillMaxWidth()) {
                        Text("Ver todo o histórico", color = Palette.Primary, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            bootstrap?.let {
                Muted(
                    "${Rules.plural(it.vehicles.size, "veículo", "veículos")} e ${Rules.plural(it.templates.size, "checklist", "checklists")} no celular.\nAtualizado em ${formatMillis(it.downloadedAt)}. Puxe a tela para baixo para atualizar.",
                    Modifier.fillMaxWidth(),
                )
            }
            TextButton(onClick = { confirmLogout = true }, modifier = Modifier.fillMaxWidth()) {
                androidx.compose.material3.Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = null, tint = Palette.Text)
                Spacer(Modifier.size(8.dp))
                Text("Sair", color = Palette.Text, fontWeight = FontWeight.SemiBold)
            }
            AppVersionFooter(vm)
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Sair do aplicativo?") },
            text = {
                Text(
                    "Para entrar de novo, use o código da empresa e a sua matrícula." +
                        Rules.logoutWarning(pending, RouteRules.pending(vm.repository.routes.value).size),
                )
            },
            confirmButton = { TextButton(onClick = { confirmLogout = false; vm.logout() }) { Text("Sair", color = Palette.Danger) } },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("Cancelar") } },
        )
    }
}

@Composable
fun VehiclesScreen(vm: AppViewModel, onVehicle: (String) -> Unit) {
    val bootstrap by vm.bootstrap.collectAsState()
    var query by rememberSaveable { mutableStateOf("") }
    val loading by vm.loadingBootstrap.collectAsState()
    val allVehicles = bootstrap?.vehicles ?: emptyList()
    // Contratos: com mais de um, aparece o filtro e o nome do contrato em cada veículo.
    val units = Rules.vehicleUnits(allVehicles)
    val multipleUnits = units.size > 1
    var unitFilter by rememberSaveable { mutableStateOf<String?>(null) }
    if (unitFilter != null && units.none { it.first == unitFilter }) unitFilter = null
    // Última inspeção de cada veículo, contando as feitas neste celular que ainda não estão no download.
    val queue by vm.queue.collectAsState()
    val history by vm.history.collectAsState()
    val session by vm.session.collectAsState()
    val now = java.time.Instant.now()
    val zone = java.time.ZoneId.systemDefault()
    val inspected: Set<String> = Rules.inspectedTodayIds(allVehicles, queue, history, session?.user?.name, now, zone)
    var onlyPending by rememberSaveable { mutableStateOf(false) }
    val inUnit = allVehicles.filter { unitFilter == null || it.fleet?.unitId == unitFilter }
    val vehicles: List<Vehicle> = inUnit.filter {
        Rules.matchesVehicle(it, query) && (!onlyPending || it.id !in inspected)
    }
    val inspectedInUnit = inUnit.count { it.id in inspected }
    val ncCount = (bootstrap?.openNcs ?: emptyList()).groupingBy { it.vehicleId }.eachCount()

    PullToRefreshBox(isRefreshing = loading, onRefresh = { vm.refreshBootstrap() }, modifier = Modifier.fillMaxSize()) {
    androidx.compose.foundation.lazy.LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = ScreenPadding,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("Buscar placa, prefixo ou modelo") },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                trailingIcon = {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = { query = "" }) { Icon(Icons.Filled.Close, contentDescription = "Limpar busca") }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (multipleUnits) {
            item(key = "unit-filter") {
                androidx.compose.foundation.layout.Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    FilterChip(selected = unitFilter == null, onClick = { unitFilter = null }, label = { Text("Todos os contratos") })
                    units.forEach { (id, name) ->
                        FilterChip(selected = unitFilter == id, onClick = { unitFilter = if (unitFilter == id) null else id }, label = { Text(name) })
                    }
                }
            }
        }
        if (inUnit.isNotEmpty()) {
            item(key = "today-summary") {
                TodaySummary(inspectedInUnit, inUnit.size, onlyPending, onToggle = { onlyPending = !onlyPending })
            }
        }
        if (vehicles.isEmpty()) {
            val emptyText = when {
                allVehicles.isEmpty() -> "A empresa ainda não tem veículos ativos."
                query.isBlank() && onlyPending -> "Todos os veículos já foram inspecionados hoje."
                else -> "Nenhum veículo encontrado."
            }
            item { Muted(emptyText, Modifier.fillMaxWidth().padding(24.dp)) }
        }
        items(vehicles.size, key = { vehicles[it].id }) { index ->
            val vehicle = vehicles[index]
            val ncs = ncCount[vehicle.id] ?: 0
            AppCard(onClick = { onVehicle(vehicle.id) }) {
                Text(vehicle.label, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Palette.Text)
                Muted(
                    (vehicle.description.ifBlank { "Sem modelo" }) +
                        (vehicle.fleet?.let { " · ${it.name}" } ?: "") +
                        (if (multipleUnits) vehicle.fleet?.unit?.let { " · ${it.name}" } ?: "" else ""),
                )
                androidx.compose.foundation.layout.Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    StatusTag(vehicle.status)
                    if (vehicle.id in inspected) {
                        Tag("Inspecionado hoje", Tone.Info)
                    }
                    if (ncs > 0) Text(Rules.plural(ncs, "NC em aberto", "NCs em aberto"), color = Palette.Warning, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Rules.emNotice(vehicle.electromechanical)?.let { Tag(it.shortText, if (it.level == Rules.EmLevel.Danger) Tone.Danger else Tone.Warning) }
            }
        }
    }
    }
}

/**
 * "Hoje: 7 de 12 inspecionados" + filtro "Falta inspecionar (5)". Com fonte grande do sistema o
 * filtro desce para a linha de baixo em vez de espremer o texto.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun TodaySummary(inspected: Int, total: Int, onlyPending: Boolean, onToggle: () -> Unit) {
    androidx.compose.foundation.layout.FlowRow(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
    ) {
        Muted("Hoje: $inspected de $total inspecionados", Modifier.weight(1f).align(Alignment.CenterVertically))
        FilterChip(
            selected = onlyPending,
            onClick = onToggle,
            label = { Text("Falta inspecionar (${total - inspected})") },
            modifier = Modifier.align(Alignment.CenterVertically),
        )
    }
}

@Composable
fun CenteredMessage(title: String, text: String) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Banner(title, text, Tone.Warning)
    }
}

/**
 * Logo da tela de login com a mesma animação da abertura: o arco do medidor se preenche e o "V"
 * de ok é desenhado e dá um pulo. Roda uma vez ao abrir a tela.
 */
@OptIn(androidx.compose.animation.graphics.ExperimentalAnimationGraphicsApi::class)
@Composable
private fun animatedLogoPainter(): androidx.compose.ui.graphics.painter.Painter {
    val image = AnimatedImageVector.animatedVectorResource(R.drawable.ic_logo_animated)
    var atEnd by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { atEnd = true }
    return androidx.compose.animation.graphics.res.rememberAnimatedVectorPainter(image, atEnd)
}


/** Relatos de avaria e abastecimentos ainda no celular: aguardando envio ou recusados (com o motivo e o descarte). */
@Composable
private fun FieldReportsCard(vm: AppViewModel, items: List<com.checkon.app.data.FieldReport>) {
    if (items.isEmpty()) return
    val scope = rememberCoroutineScope()
    AppCard(accent = if (items.any { it.error != null }) Palette.Danger else Palette.Warning) {
        Text("Registros para enviar", fontWeight = FontWeight.Bold, color = Palette.Text)
        items.forEach { item ->
            Column {
                Text("${com.checkon.app.data.FieldRules.title(item)} · ${item.vehicleLabel}", color = Palette.Text)
                if (item.error != null) {
                    Text("Recusado: ${item.error}", color = Palette.Danger, fontSize = 13.sp)
                    TextButton(onClick = { scope.launch { vm.discardFieldReport(item.clientId) } }) { Text("Descartar", color = Palette.Danger) }
                } else {
                    Muted("Guardado no celular: vai assim que houver internet.")
                }
            }
        }
    }
}
