package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.AccessCredentials
import com.checkon.app.data.AccessPayload
import com.checkon.app.data.AccessRole
import com.checkon.app.data.AdminOptions
import com.checkon.app.data.AdminPlan
import com.checkon.app.data.AdminPlanList
import com.checkon.app.data.AdminRules
import com.checkon.app.data.AdminVehicle
import com.checkon.app.data.AdminVehicleList
import com.checkon.app.data.ApiException
import com.checkon.app.data.ClearPayload
import com.checkon.app.data.EmployeeForm
import com.checkon.app.data.EmployeePayload
import com.checkon.app.data.EmployeeScalePayload
import com.checkon.app.data.AccessUpdatePayload
import com.checkon.app.data.EmInspectionPayload
import com.checkon.app.data.EmReleasePayload
import com.checkon.app.data.EmVehicle
import com.checkon.app.data.ExpirationPayload
import com.checkon.app.data.FrontMovePayload
import com.checkon.app.data.NcUpdatePayload
import com.checkon.app.data.PanelExpiration
import com.checkon.app.data.Person
import com.checkon.app.data.PlanFormPayload
import com.checkon.app.data.PlanMemberPayload
import com.checkon.app.data.PlanPayload
import com.checkon.app.data.PlanPerson
import com.checkon.app.data.PlanSummary
import com.checkon.app.data.ScheduleVersion
import com.checkon.app.data.TeamRules
import com.checkon.app.data.VehiclePayload
import com.checkon.app.data.Rules
import kotlinx.coroutines.launch
import java.time.YearMonth

private fun problemOf(e: ApiException) = if (e.offline) "Sem internet. Tente de novo." else e.message ?: "Não foi possível concluir."

/** Opções em fichas (toque marca e desmarca). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChoiceChips(options: List<Pair<String, String>>, selected: Set<String>, onToggle: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { (id, label) -> FilterChip(selected = id in selected, onClick = { onToggle(id) }, label = { Text(label) }) }
    }
}

@Composable
private fun Field(label: String, value: String, onChange: (String) -> Unit, number: Boolean = false, max: Int = 120) {
    OutlinedTextField(
        value = value,
        onValueChange = { v -> onChange((if (number) v.filter { it.isDigit() } else v).take(max)) },
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = if (number) KeyboardOptions(keyboardType = KeyboardType.Number) else KeyboardOptions.Default,
        modifier = Modifier.fillMaxWidth(),
    )
}

/** Formulário em tela cheia com rolagem, aviso de erro e botão de salvar no fim. */
@Composable
private fun FormColumn(error: String?, onDismissError: () -> Unit, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        error?.let { Banner("Atenção", it, Tone.Warning, onDismiss = onDismissError) }
        content()
    }
}

// ---------------- Acesso ----------------

/** Login criado ou senha nova: mostra o que a pessoa usa para entrar (a senha provisória só aparece agora). */
@Composable
internal fun CredentialsDialog(title: String, c: AccessCredentials, onClose: () -> Unit) {
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Código da empresa: ${c.companyCode}", color = Palette.Text)
                c.matricula?.let { Text("Matrícula: $it", color = Palette.Text) }
                c.email?.let { Text("E-mail do portal: $it", color = Palette.Text) }
                if (c.temporaryPassword != null) {
                    Text("Senha provisória: ${c.temporaryPassword}", color = Palette.Text, fontWeight = FontWeight.Bold)
                    Muted("Anote e passe à pessoa: ela troca a senha no primeiro acesso. Esta senha não aparece de novo.")
                } else {
                    Muted("Motorista entra no aplicativo só com o código da empresa e a matrícula.")
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Fechar") } },
    )
}

/** Libera o acesso de um colaborador (perfil e, para quem usa o portal, o e-mail). */
@Composable
internal fun AccessDialog(vm: AppViewModel, person: Person, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var roles by remember { mutableStateOf<List<AccessRole>>(emptyList()) }
    var roleId by remember { mutableStateOf<String?>(null) }
    var email by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var created by remember { mutableStateOf<AccessCredentials?>(null) }
    LaunchedEffect(Unit) {
        try {
            roles = vm.repository.admin.accessRoles()
            roleId = roles.firstOrNull { it.name == "MOTORISTA" }?.id ?: roles.firstOrNull()?.id
        } catch (e: ApiException) {
            error = problemOf(e)
        }
    }
    created?.let { c -> CredentialsDialog("Acesso liberado", c) { onDone(true) }; return }
    val portal = roles.firstOrNull { it.id == roleId }?.name?.let { it != "MOTORISTA" } == true
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Liberar acesso") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted(listOfNotNull(person.name, person.matricula?.let { "matrícula $it" }).joinToString(" · "))
                if (person.matricula.isNullOrBlank()) Text("Cadastre a matrícula antes: ela é o login no aplicativo.", color = Palette.Danger, fontSize = 13.sp)
                ChoiceChips(roles.map { it.id to it.label }, setOfNotNull(roleId)) { roleId = it }
                if (portal) Field("E-mail (opcional, para o portal)", email, { email = it.trim() })
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving && roleId != null, onClick = {
                saving = true
                scope.launch {
                    try {
                        created = vm.repository.admin.createAccess(AccessPayload(person.id, roleId!!, email.ifBlank { null }?.takeIf { portal })).credentials
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Liberando..." else "Liberar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Gera uma senha provisória para quem esqueceu (gestor, supervisor, TST: motorista não tem senha). */
@Composable
internal fun ResetPasswordDialog(vm: AppViewModel, person: Person, userId: String, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<AccessCredentials?>(null) }
    result?.let { c -> CredentialsDialog("Senha nova de ${person.name}", c, onDone); return }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone() },
        title = { Text("Redefinir senha") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Gerar uma senha provisória para ${person.name}? A senha atual deixa de valer e a pessoa troca no próximo acesso.", color = Palette.Text)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                saving = true
                scope.launch {
                    try {
                        result = vm.repository.admin.resetPassword(userId).credentials
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Gerando..." else "Gerar senha") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = onDone) { Text("Cancelar") } },
    )
}

/**
 * Acesso que já existe: trocar o perfil, bloquear/desbloquear e (gestor, supervisor, TST) gerar senha nova.
 * Motorista entra só com o código da empresa e a matrícula: não tem senha.
 */
@Composable
internal fun AccessEditDialog(vm: AppViewModel, person: Person, onDone: (Boolean) -> Unit) {
    val access = person.access ?: return
    val userId = access.userId ?: return
    val scope = rememberCoroutineScope()
    var roles by remember { mutableStateOf<List<AccessRole>>(emptyList()) }
    var roleId by remember { mutableStateOf<String?>(null) }
    var active by remember { mutableStateOf(access.active) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var resetting by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        try {
            roles = vm.repository.admin.accessRoles()
            roleId = roles.firstOrNull { it.label == access.role }?.id
        } catch (e: ApiException) {
            error = problemOf(e)
        }
    }
    if (resetting) { ResetPasswordDialog(vm, person, userId) { resetting = false }; return }
    val original = roles.firstOrNull { it.label == access.role }?.id
    val driver = roles.firstOrNull { it.id == roleId }?.name == "MOTORISTA"
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Acesso de ${person.name}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionTitle("Perfil")
                ChoiceChips(roles.map { it.id to it.label }, setOfNotNull(roleId)) { roleId = it }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (active) "Acesso liberado" else "Acesso bloqueado (não entra no app nem no portal)", color = Palette.Text, modifier = Modifier.weight(1f))
                    Switch(checked = active, onCheckedChange = { active = it })
                }
                if (!driver && access.role != "Motorista") TextButton(onClick = { resetting = true }) { Text("Gerar senha nova") }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving && (roleId != original || active != access.active), onClick = {
                saving = true
                scope.launch {
                    try {
                        vm.repository.admin.updateAccess(userId, AccessUpdatePayload(roleId = roleId?.takeIf { it != original }, isActive = active.takeIf { it != access.active }))
                        onDone(true)
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Fechar") } },
    )
}

// ---------------- Eletromecânica (laudo) ----------------

/** Situação da eletromecânica na ficha do veículo, com laudo e liberação provisória (gestor e administrador). */
@Composable
internal fun EmCard(vm: AppViewModel, vehicleId: String, canEdit: Boolean, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<EmVehicle?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var recording by remember { mutableStateOf(false) }
    var releasing by remember { mutableStateOf(false) }
    var ending by remember { mutableStateOf(false) }
    LaunchedEffect(vehicleId, reload) { data = runCatching { vm.repository.admin.emVehicle(vehicleId) }.getOrNull() }
    val d = data ?: return
    val tone = when (d.em.state) { "VENCIDA" -> Palette.Danger; "VENCE_EM_BREVE", "LIBERADA" -> Palette.Warning; else -> null }
    AppCard(accent = tone) {
        Text(AdminRules.emLabel(d.em.state), fontWeight = FontWeight.Bold, color = Palette.Text)
        Muted(
            listOfNotNull(
                d.em.expiresAt?.let { "laudo vale até ${TeamRules.dayBr(it)}" },
                d.em.releasedUntil?.let { "liberado até ${TeamRules.dayBr(it)}" },
                d.inspections.firstOrNull()?.provider,
            ).joinToString(" · ").ifBlank { "Nenhum laudo registrado." },
        )
        if (canEdit) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(onClick = { recording = true }) { Text("Registrar laudo") }
                if (d.em.releasedUntil != null) TextButton(onClick = { ending = true }) { Text("Encerrar liberação") }
                else if (d.em.state == "VENCIDA" || d.em.state == "VENCE_EM_BREVE") TextButton(onClick = { releasing = true }) { Text("Liberar provisoriamente") }
            }
        }
    }
    if (recording) EmInspectionDialog(vm, vehicleId) { ok -> recording = false; if (ok) { reload++; onChanged() } }
    if (releasing) EmReleaseDialog(vm, vehicleId, d.releaseMaxDays) { ok -> releasing = false; if (ok) { reload++; onChanged() } }
    if (ending) {
        ConfirmDeleteDialog("Encerrar liberação", "Encerrar a liberação provisória? Com a eletromecânica vencida, o veículo volta a ficar bloqueado.", { vm.repository.admin.emEndRelease(vehicleId) }) { ok ->
            ending = false
            if (ok) scope.launch { reload++; onChanged() }
        }
    }
}

/** Novo laudo eletromecânico: data da inspeção, validade escrita no laudo, oficina e número. */
@Composable
internal fun EmInspectionDialog(vm: AppViewModel, vehicleId: String, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var performed by remember { mutableStateOf(java.time.LocalDate.now().toString()) }
    var expires by remember { mutableStateOf("") }
    var provider by remember { mutableStateOf("") }
    var number by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Laudo eletromecânico") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Field("Feito em (AAAA-MM-DD)", performed, { performed = it }, max = 10)
                Field("Vale até (AAAA-MM-DD, como no laudo)", expires, { expires = it }, max = 10)
                Field("Oficina (opcional)", provider, { provider = it }, max = 120)
                Field("Número do laudo (opcional)", number, { number = it }, max = 60)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val p = AdminRules.day(performed).getOrNull()
                val e = AdminRules.day(expires).getOrNull()
                error = when {
                    p == null -> "Informe a data em que a inspeção foi feita (AAAA-MM-DD)."
                    e == null -> "Informe a validade escrita no laudo (AAAA-MM-DD)."
                    e <= p -> "A validade precisa ser depois da data da inspeção."
                    else -> null
                }
                if (error != null || p == null || e == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.admin.emInspection(EmInspectionPayload(vehicleId, p, e, provider.trim().ifBlank { null }, number.trim().ifBlank { null }))
                        onDone(true)
                    } catch (ex: ApiException) {
                        error = problemOf(ex)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Registrar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Liberação provisória com a eletromecânica vencida: até quando e por quê. */
@Composable
private fun EmReleaseDialog(vm: AppViewModel, vehicleId: String, maxDays: Int, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var until by remember { mutableStateOf(java.time.LocalDate.now().plusDays(7).toString()) }
    var reason by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Liberar provisoriamente") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted("No máximo $maxDays dias. Quem libera assume a responsabilidade.")
                Field("Liberado até (AAAA-MM-DD)", until, { until = it }, max = 10)
                Field("Por que pode circular", reason, { reason = it }, max = 1000)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val u = AdminRules.day(until).getOrNull()
                error = when {
                    u == null -> "Data inválida (use AAAA-MM-DD)."
                    reason.trim().length < 10 -> "Explique por que o veículo pode circular (pelo menos 10 caracteres)."
                    else -> null
                }
                if (error != null || u == null) return@TextButton
                saving = true
                scope.launch {
                    try {
                        vm.repository.admin.emRelease(vehicleId, EmReleasePayload(u, reason.trim()))
                        onDone(true)
                    } catch (ex: ApiException) {
                        error = problemOf(ex)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Liberar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

// ---------------- Colaborador ----------------

/** Cadastro rápido de colaborador: nome, matrícula, função, telefone, admissão, CNH, contratos e ativo. */
@Composable
fun EmployeeFormScreen(vm: AppViewModel, id: String?, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    var loaded by remember { mutableStateOf(id == null) }
    var name by remember { mutableStateOf("") }
    var matricula by remember { mutableStateOf("") }
    var jobTitle by remember { mutableStateOf("MOTORISTA") }
    var phone by remember { mutableStateOf("") }
    var admission by remember { mutableStateOf("") }
    var cnhNumber by remember { mutableStateOf("") }
    var cnhCategory by remember { mutableStateOf("") }
    var cnhExpires by remember { mutableStateOf("") }
    var active by remember { mutableStateOf(true) }
    val units = remember { mutableStateListOf<String>() }
    var scale by remember { mutableStateOf<String?>(null) }
    var relief by remember { mutableStateOf(false) }
    var loadedScale by remember { mutableStateOf<Pair<String?, Boolean>>(null to false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    LaunchedEffect(id) {
        try {
            val o = vm.repository.admin.options()
            options = o
            if (id != null) {
                val e: EmployeeForm = vm.repository.admin.employee(id)
                name = e.name; matricula = e.matricula.orEmpty(); jobTitle = e.jobTitle.orEmpty(); phone = e.phone.orEmpty()
                admission = e.admissionDate.orEmpty(); cnhNumber = e.cnhNumber.orEmpty(); cnhCategory = e.cnhCategory.orEmpty()
                cnhExpires = e.cnhExpiresAt.orEmpty(); active = e.isActive
                units.clear(); units.addAll(e.unitIds)
                scale = e.workScale; relief = e.isRelief; loadedScale = e.workScale to e.isRelief
            } else if (o.units.size == 1) {
                units.add(o.units.first().id)
            }
            loaded = true
        } catch (e: ApiException) {
            error = problemOf(e)
        }
    }
    FormColumn(error, { error = null }) {
        if (!loaded) { Muted("Carregando..."); return@FormColumn }
        Field("Nome completo", name, { name = it })
        Field("Matrícula (login no app)", matricula, { matricula = it.trim() }, max = 30)
        Field("Função", jobTitle, { jobTitle = it.uppercase() }, max = 60)
        options?.jobFunctions?.takeIf { it.isNotEmpty() }?.let { list ->
            ChoiceChips(list.take(12).map { it to it.lowercase().replaceFirstChar { c -> c.uppercase() } }, setOf(jobTitle)) { jobTitle = it }
        }
        Field("Telefone", phone, { phone = it }, number = true, max = 13)
        Field("Admissão (AAAA-MM-DD)", admission, { admission = it }, max = 10)
        Field("CNH: número", cnhNumber, { cnhNumber = it }, number = true, max = 15)
        Field("CNH: categoria (ex.: D)", cnhCategory, { cnhCategory = it.uppercase() }, max = 3)
        Field("CNH: validade (AAAA-MM-DD)", cnhExpires, { cnhExpires = it }, max = 10)
        options?.units?.takeIf { it.size > 1 }?.let { list ->
            SectionTitle("Contratos")
            ChoiceChips(list.map { it.id to it.name }, units.toSet()) { u -> if (u in units) units.remove(u) else units.add(u) }
        }
        SectionTitle("Escala de trabalho")
        ChoiceChips(listOf("" to "Sem escala") + options?.scales.orEmpty().map { it.code to it.code.replace("X", "x") }, setOf(scale ?: "")) { scale = it.ifBlank { null } }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Folguista (cobre as folgas da equipe)", color = Palette.Text, modifier = Modifier.weight(1f))
            Switch(checked = relief, onCheckedChange = { relief = it })
        }
        if (id != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Ativo (desligado some das listas e da escala)", color = Palette.Text, modifier = Modifier.weight(1f))
                Switch(checked = active, onCheckedChange = { active = it })
            }
        }
        PrimaryButton(if (id == null) "Cadastrar colaborador" else "Salvar", loading = saving, enabled = !saving, modifier = Modifier.fillMaxWidth(), onClick = {
            val dates = listOf(admission, cnhExpires).map { AdminRules.day(it) }
            error = when {
                name.trim().length < 3 -> "Escreva o nome completo."
                dates.any { it.isFailure } -> "Data inválida (use AAAA-MM-DD, ex.: 2026-12-16)."
                else -> null
            }
            if (error != null) return@PrimaryButton
            val payload = EmployeePayload(
                name = name.trim(),
                // Na edição, matrícula vazia apaga (vai como texto vazio); no cadastro, não vai.
                matricula = if (id != null) matricula.trim() else matricula.ifBlank { null },
                jobTitle = jobTitle.trim().ifBlank { null },
                phone = phone.ifBlank { null },
                admissionDate = dates[0].getOrNull(),
                cnhNumber = cnhNumber.ifBlank { null },
                cnhCategory = cnhCategory.ifBlank { null },
                cnhExpiresAt = dates[1].getOrNull(),
                unitIds = units.toList().takeIf { it.isNotEmpty() },
                isActive = if (id != null) active else null,
            )
            saving = true
            scope.launch {
                try {
                    val saved = if (id == null) vm.repository.admin.createEmployee(payload).id else id.also { vm.repository.admin.updateEmployee(it, payload) }
                    if ((scale to relief) != loadedScale) vm.repository.admin.setEmployeeScale(saved, EmployeeScalePayload(scale, relief))
                    onDone()
                } catch (e: ApiException) {
                    error = problemOf(e)
                } finally {
                    saving = false
                }
            }
        })
    }
}

// ---------------- Veículos ----------------

/** Cadastro de veículos: busca, ativos e inativos; toque edita. */
@Composable
fun VehicleAdminScreen(vm: AppViewModel, onEdit: (String?) -> Unit) {
    var search by remember { mutableStateOf("") }
    ManagerLoader<AdminVehicleList>("Veículos", { vm.repository.admin.vehicles() }) { list ->
        item { PrimaryButton("Novo veículo", onClick = { onEdit(null) }, modifier = Modifier.fillMaxWidth()) }
        item { OutlinedTextField(value = search, onValueChange = { search = it.take(20) }, label = { Text("Buscar placa ou prefixo") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
        val q = search.trim().uppercase()
        val shown = list.items.filter { q.isEmpty() || it.plate.contains(q) || it.prefix.orEmpty().uppercase().contains(q) }
        if (shown.isEmpty()) item { Muted("Nenhum veículo.") }
        items(shown, key = { it.id }) { v ->
            AppCard(onClick = { onEdit(v.id) }) {
                Text(listOfNotNull(v.plate, v.prefix).joinToString(" · "), fontWeight = FontWeight.Bold, color = Palette.Text)
                Muted(listOfNotNull(v.fleet, listOfNotNull(v.brand, v.model).joinToString(" ").ifBlank { null }, v.year?.toString()).joinToString(" · "))
                if (!v.isActive) Tag("inativo", Tone.Muted)
            }
        }
    }
}

/** Novo veículo ou edição: placa, prefixo, frota, marca, modelo, ano, vencimentos e ativo. */
@Composable
fun VehicleFormScreen(vm: AppViewModel, id: String?, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var plate by remember { mutableStateOf("") }
    var prefix by remember { mutableStateOf("") }
    var fleetId by remember { mutableStateOf<String?>(null) }
    var brand by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var crlv by remember { mutableStateOf("") }
    var insurance by remember { mutableStateOf("") }
    var tachograph by remember { mutableStateOf("") }
    var active by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    LaunchedEffect(id) {
        try {
            val o = vm.repository.admin.options()
            options = o
            val v: AdminVehicle? = id?.let { vid -> vm.repository.admin.vehicles().items.firstOrNull { it.id == vid } }
            if (v != null) {
                plate = v.plate; prefix = v.prefix.orEmpty(); fleetId = v.fleetId; brand = v.brand.orEmpty(); model = v.model.orEmpty()
                year = v.year?.toString().orEmpty(); crlv = v.crlvExpiresAt.orEmpty(); insurance = v.insuranceExpiresAt.orEmpty()
                tachograph = v.tachographExpiresAt.orEmpty(); active = v.isActive
            } else if (o.fleets.size == 1) {
                fleetId = o.fleets.first().id
            }
            loaded = true
        } catch (e: ApiException) {
            error = problemOf(e)
        }
    }
    FormColumn(error, { error = null }) {
        if (!loaded) { Muted("Carregando..."); return@FormColumn }
        Field("Placa", plate, { plate = it.uppercase() }, max = 8)
        Field("Prefixo (opcional)", prefix, { prefix = it }, max = 20)
        SectionTitle("Frota")
        ChoiceChips(options?.fleets.orEmpty().map { it.id to (it.name + (it.unit?.let { u -> " · $u" } ?: "")) }, setOfNotNull(fleetId)) { fleetId = it }
        Field("Marca", brand, { brand = it }, max = 40)
        Field("Modelo", model, { model = it }, max = 60)
        Field("Ano", year, { year = it }, number = true, max = 4)
        Field("CRLV vence em (AAAA-MM-DD)", crlv, { crlv = it }, max = 10)
        Field("Seguro vence em (AAAA-MM-DD)", insurance, { insurance = it }, max = 10)
        Field("Tacógrafo vence em (AAAA-MM-DD)", tachograph, { tachograph = it }, max = 10)
        if (id != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Ativo (inativo sai das listas do app)", color = Palette.Text, modifier = Modifier.weight(1f))
                Switch(checked = active, onCheckedChange = { active = it })
            }
        }
        PrimaryButton(if (id == null) "Cadastrar veículo" else "Salvar", loading = saving, enabled = !saving, modifier = Modifier.fillMaxWidth(), onClick = {
            val p = AdminRules.plate(plate)
            val dates = listOf(crlv, insurance, tachograph).map { AdminRules.day(it) }
            error = when {
                p == null -> "Placa inválida (ex.: ABC1D23 ou ABC1234)."
                fleetId == null -> "Escolha a frota."
                dates.any { it.isFailure } -> "Data inválida (use AAAA-MM-DD)."
                year.isNotBlank() && (year.toInt() < 1980 || year.toInt() > YearMonth.now().year + 1) -> "Ano inválido."
                else -> null
            }
            if (error != null || p == null) return@PrimaryButton
            val payload = VehiclePayload(
                plate = p,
                fleetId = fleetId!!,
                // Na edição, vazio apaga (vai como texto vazio); no cadastro, não vai.
                prefix = if (id != null) prefix.trim() else prefix.trim().ifBlank { null },
                brand = if (id != null) brand.trim() else brand.trim().ifBlank { null },
                model = if (id != null) model.trim() else model.trim().ifBlank { null },
                year = year.toIntOrNull(),
                crlvExpiresAt = dates[0].getOrNull(),
                insuranceExpiresAt = dates[1].getOrNull(),
                tachographExpiresAt = dates[2].getOrNull(),
                isActive = if (id != null) active else null,
            )
            saving = true
            scope.launch {
                try {
                    if (id == null) vm.repository.admin.createVehicle(payload) else vm.repository.admin.updateVehicle(id, payload)
                    onDone()
                } catch (e: ApiException) {
                    error = problemOf(e)
                } finally {
                    saving = false
                }
            }
        })
    }
}

// ---------------- Vencimentos ----------------

/** Corrige a data de um vencimento (renovou a CNH, o CRLV...). */
@Composable
internal fun ExpirationDateDialog(vm: AppViewModel, item: PanelExpiration, onDone: (String?) -> Unit) {
    val scope = rememberCoroutineScope()
    var day by remember { mutableStateOf(item.expiresAt.take(10)) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(null) },
        title = { Text(item.label) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Muted(item.subject.name)
                Field("Nova validade (AAAA-MM-DD)", day, { day = it }, max = 10)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val d = AdminRules.day(day).getOrNull()
                if (d == null) { error = "Data inválida (use AAAA-MM-DD)."; return@TextButton }
                saving = true
                scope.launch {
                    try {
                        vm.repository.admin.setExpiration(ExpirationPayload(item.subject.type, item.subject.id, item.kind, d, item.refId))
                        onDone("${item.label} de ${item.subject.name}: nova validade ${TeamRules.dayBr(d)}.")
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(null) }) { Text("Cancelar") } },
    )
}

// ---------------- NC ----------------

/** Muda a gravidade da NC (a situação muda pelo registro da tratativa). */
@Composable
internal fun NcSeverityDialog(vm: AppViewModel, id: String, current: String, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var severity by remember { mutableStateOf(current) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text("Gravidade da NC") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ChoiceChips(listOf("LOW" to "Baixa", "MEDIUM" to "Média", "HIGH" to "Alta", "CRITICAL" to "Crítica"), setOf(severity)) { severity = it }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving && severity != current, onClick = {
                saving = true
                scope.launch {
                    try {
                        vm.repository.admin.updateNc(id, NcUpdatePayload(severity = severity))
                        onDone(true)
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

/** Confirmação de uma exclusão sem volta (inspeção, viagem, plano). */
@Composable
internal fun ConfirmDeleteDialog(title: String, text: String, action: suspend () -> Unit, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(false) },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(text, color = Palette.Text)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true
                scope.launch {
                    try {
                        action()
                        onDone(true)
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        busy = false
                    }
                }
            }) { Text(if (busy) "Excluindo..." else "Excluir", color = Palette.Danger) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

// ---------------- Manutenção ----------------

/** Planos de manutenção preventiva: intervalo em km (e dias), aviso antes e frota. */
@Composable
fun MaintenancePlansScreen(vm: AppViewModel) {
    var reload by remember { mutableIntStateOf(0) }
    var editing by remember { mutableStateOf<AdminPlan?>(null) }
    var creating by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<AdminPlan?>(null) }
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    LaunchedEffect(Unit) { options = runCatching { vm.repository.admin.options() }.getOrNull() }
    key(reload) {
        ManagerLoader<AdminPlanList>("Planos de manutenção", { vm.repository.admin.plans() }) { list ->
            item { PrimaryButton("Novo plano", onClick = { creating = true }, modifier = Modifier.fillMaxWidth()) }
            if (list.items.isEmpty()) item { Muted("Nenhum plano cadastrado.") }
            items(list.items, key = { it.id }) { p ->
                AppCard {
                    Text(p.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted(listOfNotNull("a cada ${p.intervalKm} km", p.intervalDays?.let { "ou $it dias" }, "aviso ${p.warnBeforeKm} km antes", p.fleet ?: "todas as frotas").joinToString(" · "))
                    if (p.canEdit) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { editing = p }) { Text("Editar") }
                            TextButton(onClick = { removing = p }) { Text("Excluir", color = Palette.Danger) }
                        }
                    }
                }
            }
        }
    }
    if (creating || editing != null) {
        PlanFormDialog(vm, editing, options) { changed ->
            creating = false; editing = null
            if (changed) reload++
        }
    }
    removing?.let { p ->
        ConfirmDeleteDialog("Excluir plano", "Excluir o plano \"${p.name}\"? O histórico de manutenções feitas continua.", { vm.repository.admin.removePlan(p.id) }) { ok ->
            removing = null
            if (ok) reload++
        }
    }
}

@Composable
private fun PlanFormDialog(vm: AppViewModel, plan: AdminPlan?, options: AdminOptions?, onDone: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(plan?.name.orEmpty()) }
    var km by remember { mutableStateOf(plan?.intervalKm?.toString().orEmpty()) }
    var days by remember { mutableStateOf(plan?.intervalDays?.toString().orEmpty()) }
    var warn by remember { mutableStateOf((plan?.warnBeforeKm ?: 1000).toString()) }
    var fleetId by remember { mutableStateOf(plan?.fleetId) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!saving) onDone(false) },
        title = { Text(if (plan == null) "Novo plano" else "Editar plano") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Field("Nome (ex.: Troca de óleo)", name, { name = it }, max = 80)
                Field("A cada quantos km", km, { km = it }, number = true, max = 7)
                Field("Ou a cada quantos dias (opcional)", days, { days = it }, number = true, max = 4)
                Field("Avisar quantos km antes", warn, { warn = it }, number = true, max = 6)
                SectionTitle("Frota")
                ChoiceChips(listOf("" to "Todas") + options?.fleets.orEmpty().map { it.id to it.name }, setOf(fleetId ?: "")) { fleetId = it.ifBlank { null } }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                val k = km.toIntOrNull()
                val w = warn.toIntOrNull() ?: 0
                error = when {
                    name.trim().length < 3 -> "Escreva o nome do plano."
                    k == null || k < 100 -> "Informe o intervalo em km (mínimo 100)."
                    w >= k -> "O aviso precisa ser menor que o intervalo."
                    else -> null
                }
                if (error != null || k == null) return@TextButton
                val payload = PlanFormPayload(name.trim(), k, days.toIntOrNull(), w, fleetId)
                saving = true
                scope.launch {
                    try {
                        if (plan == null) vm.repository.admin.createPlan(payload) else vm.repository.admin.updatePlan(plan.id, payload)
                        onDone(true)
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        saving = false
                    }
                }
            }) { Text(if (saving) "Salvando..." else "Salvar") }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = { onDone(false) }) { Text("Cancelar") } },
    )
}

// ---------------- Escala: ferramentas ----------------

private fun monthLabel(month: String) = "${month.drop(5)}/${month.take(4)}"

/** Ferramentas da escala do mês: gerar automática, limpar, mudar de frente e voltar uma versão anterior. */
@Composable
fun ScheduleToolsScreen(vm: AppViewModel, onGenerate: (String) -> Unit) {
    val now = YearMonth.now().toString()
    var month by remember { mutableStateOf(now) }
    var reload by remember { mutableIntStateOf(0) }
    var done by remember { mutableStateOf<String?>(null) }
    var clearing by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf(false) }
    var restoring by remember { mutableStateOf<ScheduleVersion?>(null) }
    key(month, reload) {
        ManagerLoader<List<ScheduleVersion>>("Escala", { vm.repository.admin.versions(month) }) { versions ->
            done?.let { item { Banner("Pronto", it, Tone.Success, onDismiss = { done = null }) } }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(now, AdminRules.nextMonth(now)).forEach { m ->
                        FilterChip(selected = month == m, onClick = { month = m }, label = { Text(monthLabel(m)) })
                    }
                }
            }
            item {
                AppCard {
                    Text("Gerar a escala de ${monthLabel(month)}", fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("Escolha as frentes, a equipe e os folguistas: o sistema monta as folgas dentro da lei, mostra a prévia e só grava quando você confirmar.")
                    PrimaryButton("Gerar escala automática", onClick = { onGenerate(month) }, modifier = Modifier.fillMaxWidth())
                }
            }
            item {
                AppCard {
                    Text("Mudar de frente", fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("Passa colaboradores para outra frente nos dias de escala do mês (os horários não mudam).")
                    SecondaryButton("Mudar de frente", onClick = { moving = true }, modifier = Modifier.fillMaxWidth())
                }
            }
            item {
                AppCard {
                    Text("Limpar a escala", fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted("Apaga os dias do mês (toda ou de uma frente). Antes, o sistema guarda uma cópia: dá para restaurar abaixo.")
                    SecondaryButton("Limpar escala", onClick = { clearing = true }, modifier = Modifier.fillMaxWidth())
                }
            }
            item { SectionTitle("Versões guardadas de ${monthLabel(month)}") }
            if (versions.isEmpty()) item { Muted("Nenhuma cópia guardada neste mês.") }
            items(versions, key = { it.id }) { v ->
                AppCard {
                    Text(v.label.ifBlank { v.reason }, color = Palette.Text, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Muted(listOfNotNull(TeamRules.dayBr(v.createdAt.take(10)), v.createdByName, "${v.rowCount} dias", v.restoredAt?.let { "já restaurada" }).joinToString(" · "))
                    TextButton(onClick = { restoring = v }) { Text("Restaurar esta versão") }
                }
            }
        }
    }
    if (clearing) ClearScheduleDialog(vm, month) { msg -> clearing = false; if (msg != null) { done = msg; reload++ } }
    if (moving) MoveFrontDialog(vm, month) { msg -> moving = false; if (msg != null) done = msg }
    restoring?.let { v ->
        val scope = rememberCoroutineScope()
        var busy by remember { mutableStateOf(false) }
        var error by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!busy) restoring = null },
            title = { Text("Restaurar escala") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Voltar a escala para \"${v.label.ifBlank { v.reason }}\"? A escala atual é guardada antes (dá para desfazer).", color = Palette.Text)
                    error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            val r = vm.repository.admin.restore(v.id)
                            restoring = null
                            done = "Escala restaurada: ${r.restored} dias de volta."
                            reload++
                        } catch (e: ApiException) {
                            error = problemOf(e)
                        } finally {
                            busy = false
                        }
                    }
                }) { Text(if (busy) "Restaurando..." else "Restaurar") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { restoring = null }) { Text("Cancelar") } },
        )
    }
}

@Composable
private fun ClearScheduleDialog(vm: AppViewModel, month: String, onDone: (String?) -> Unit) {
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    var frontId by remember { mutableStateOf("") }
    var from by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { options = runCatching { vm.repository.admin.options() }.getOrNull() }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(null) },
        title = { Text("Limpar escala de ${monthLabel(month)}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionTitle("Frente")
                ChoiceChips(listOf("" to "Todas") + options?.fronts.orEmpty().map { it.id to it.name }, setOf(frontId)) { frontId = it }
                Field("A partir do dia (AAAA-MM-DD, opcional)", from, { from = it }, max = 10)
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                val d = AdminRules.day(from)
                if (d.isFailure) { error = "Data inválida (use AAAA-MM-DD)."; return@TextButton }
                busy = true
                scope.launch {
                    try {
                        val r = vm.repository.admin.clear(ClearPayload(month, d.getOrNull(), frontId.ifBlank { null }))
                        onDone("Escala limpa: ${r.removed} dias apagados. A cópia ficou guardada em Versões.")
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        busy = false
                    }
                }
            }) { Text(if (busy) "Limpando..." else "Limpar", color = Palette.Danger) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { onDone(null) }) { Text("Cancelar") } },
    )
}

@Composable
private fun MoveFrontDialog(vm: AppViewModel, month: String, onDone: (String?) -> Unit) {
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    var people by remember { mutableStateOf<List<Person>>(emptyList()) }
    val chosen = remember { mutableStateListOf<String>() }
    var frontId by remember { mutableStateOf<String?>(null) }
    var from by remember { mutableStateOf("") }
    var search by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        try {
            options = vm.repository.admin.options()
            people = vm.repository.people().items
        } catch (e: ApiException) {
            error = problemOf(e)
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(null) },
        title = { Text("Mudar de frente") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionTitle("Nova frente")
                ChoiceChips(options?.fronts.orEmpty().map { it.id to it.name }, setOfNotNull(frontId)) { frontId = it }
                Field("A partir do dia (AAAA-MM-DD, opcional)", from, { from = it }, max = 10)
                SectionTitle("Quem muda (${chosen.size})")
                Field("Buscar pelo nome", search, { search = it }, max = 40)
                val q = search.trim().lowercase()
                people.filter { it.id in chosen || (q.isNotEmpty() && it.name.lowercase().contains(q)) }.take(30).forEach { p ->
                    FilterChip(selected = p.id in chosen, onClick = { if (p.id in chosen) chosen.remove(p.id) else chosen.add(p.id) }, label = { Text(p.name) })
                }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                val d = AdminRules.day(from)
                error = when {
                    frontId == null -> "Escolha a nova frente."
                    chosen.isEmpty() -> "Escolha quem muda de frente."
                    d.isFailure -> "Data inválida (use AAAA-MM-DD)."
                    else -> null
                }
                if (error != null) return@TextButton
                busy = true
                scope.launch {
                    try {
                        val r = vm.repository.admin.moveFront(FrontMovePayload(chosen.toList(), month, frontId!!, d.getOrNull()))
                        onDone("${chosen.size} colaborador(es) na frente ${r.front}: ${r.days} dias alterados.")
                    } catch (e: ApiException) {
                        error = problemOf(e)
                    } finally {
                        busy = false
                    }
                }
            }) { Text(if (busy) "Salvando..." else "Mudar") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { onDone(null) }) { Text("Cancelar") } },
    )
}

// ---------------- Escala: gerar ----------------

/** Papel da pessoa na escala gerada. */
private enum class PlanRole { FIXO, FOLGUISTA, FORA }

private data class PlanEdit(val role: PlanRole, val frontId: String?, val scale: String, val start: String, val end: String)

/**
 * Escala automática do mês em 3 passos (o mesmo motor do portal): 1) frentes; 2) equipe fixa (escala e horário de
 * cada um) e folguistas; 3) prévia com furos e alertas da lei, e a gravação (com justificativa se houver alerta).
 */
@Composable
fun SchedulePlanScreen(vm: AppViewModel, month: String, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var step by remember { mutableIntStateOf(0) }
    var options by remember { mutableStateOf<AdminOptions?>(null) }
    val fronts = remember { mutableStateListOf<String>() }
    var from by remember { mutableStateOf("") }
    var keepManual by remember { mutableStateOf(false) }
    var people by remember { mutableStateOf<List<PlanPerson>>(emptyList()) }
    val edits = remember { mutableStateMapOf<String, PlanEdit>() }
    var search by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<PlanSummary?>(null) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        try { options = vm.repository.admin.options() } catch (e: ApiException) { error = problemOf(e) }
    }
    val scales = options?.scales.orEmpty().filter { it.automatic }

    fun payload(confirm: Boolean): PlanPayload {
        val fixed = edits.filter { it.value.role == PlanRole.FIXO }
        return PlanPayload(
            month = month,
            workFrontIds = fronts.toList(),
            members = fixed.map { (id, e) -> PlanMemberPayload(id, e.frontId ?: fronts.first(), e.scale, e.start, e.end) },
            reliefIds = edits.filter { it.value.role == PlanRole.FOLGUISTA }.keys.toList(),
            from = AdminRules.day(from).getOrNull(),
            keepManual = keepManual,
            confirm = confirm,
            acceptRisk = confirm && preview?.issues?.isNotEmpty() == true,
            riskNote = note.trim().ifBlank { null }?.takeIf { confirm && preview?.issues?.isNotEmpty() == true },
        )
    }

    FormColumn(error, { error = null }) {
        saved?.let {
            Banner("Escala gravada", it, Tone.Success)
            PrimaryButton("Voltar", onClick = onDone, modifier = Modifier.fillMaxWidth())
            return@FormColumn
        }
        Text("Escala de ${monthLabel(month)} · passo ${step + 1} de 3", fontWeight = FontWeight.Bold, color = Palette.Text)
        when (step) {
            0 -> {
                SectionTitle("1. Frentes")
                Muted("O folguista circula entre as frentes escolhidas, cobrindo a folga de quem estiver de folga.")
                ChoiceChips(options?.fronts.orEmpty().map { it.id to it.name }, fronts.toSet()) { f -> if (f in fronts) fronts.remove(f) else fronts.add(f) }
                Field("Refazer a partir do dia (AAAA-MM-DD, opcional)", from, { from = it }, max = 10)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Manter os dias ajustados à mão", color = Palette.Text, modifier = Modifier.weight(1f))
                    Switch(checked = keepManual, onCheckedChange = { keepManual = it })
                }
                PrimaryButton("Avançar", loading = busy, enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                    error = when {
                        fronts.isEmpty() -> "Escolha pelo menos uma frente de trabalho."
                        AdminRules.day(from).isFailure -> "Data inválida (use AAAA-MM-DD)."
                        else -> null
                    }
                    if (error != null) return@PrimaryButton
                    busy = true
                    scope.launch {
                        try {
                            val team = vm.repository.admin.planTeam(month, fronts.toList())
                            people = team.people
                            edits.clear()
                            team.people.forEach { p ->
                                val inFront = p.frontId != null
                                val role = when {
                                    inFront && p.relief -> PlanRole.FOLGUISTA
                                    inFront -> PlanRole.FIXO
                                    else -> PlanRole.FORA
                                }
                                edits[p.id] = PlanEdit(role, p.frontId ?: fronts.first(), p.scale, p.start, p.end)
                            }
                            step = 1
                        } catch (e: ApiException) {
                            error = problemOf(e)
                        } finally {
                            busy = false
                        }
                    }
                })
            }
            1 -> {
                SectionTitle("2. Equipe e folguistas")
                val fixed = edits.count { it.value.role == PlanRole.FIXO }
                val relief = edits.count { it.value.role == PlanRole.FOLGUISTA }
                Muted("${Rules.plural(fixed, "fixo", "fixos")} e ${Rules.plural(relief, "folguista", "folguistas")}. Sem folguista, nas folgas o horário fica sem ninguém. Busque para incluir outras pessoas.")
                Field("Buscar pelo nome para incluir", search, { search = it }, max = 40)
                val q = search.trim().lowercase()
                people.filter { (edits[it.id]?.role ?: PlanRole.FORA) != PlanRole.FORA || (q.isNotEmpty() && it.name.lowercase().contains(q)) }.forEach { p ->
                    val e = edits[p.id] ?: return@forEach
                    AppCard(accent = if (e.role == PlanRole.FOLGUISTA) Palette.Primary else null) {
                        Text(p.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                        ChoiceChips(listOf("FIXO" to "Fixo", "FOLGUISTA" to "Folguista", "FORA" to "Fora"), setOf(e.role.name)) { r -> edits[p.id] = e.copy(role = PlanRole.valueOf(r)) }
                        if (e.role == PlanRole.FIXO) {
                            if (fronts.size > 1) ChoiceChips(options?.fronts.orEmpty().filter { it.id in fronts }.map { it.id to it.name }, setOfNotNull(e.frontId)) { f -> edits[p.id] = e.copy(frontId = f) }
                            ChoiceChips(scales.map { it.code to it.code.replace("X", "x") }, setOf(e.scale)) { s -> edits[p.id] = e.copy(scale = s) }
                            if (p.registeredScale != null && p.registeredScale != e.scale) Muted("Cadastro: ${p.registeredScale.replace("X", "x")} (passa a ${e.scale.replace("X", "x")})")
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(value = e.start, onValueChange = { edits[p.id] = e.copy(start = it.take(5)) }, label = { Text("Início") }, singleLine = true, modifier = Modifier.weight(1f))
                                OutlinedTextField(value = e.end, onValueChange = { edits[p.id] = e.copy(end = it.take(5)) }, label = { Text("Fim") }, singleLine = true, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryButton("Voltar", onClick = { step = 0 }, modifier = Modifier.weight(1f))
                    PrimaryButton("Ver prévia", loading = busy, enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                        val bad = edits.entries.firstOrNull { it.value.role == PlanRole.FIXO && (!AdminRules.time(it.value.start) || !AdminRules.time(it.value.end)) }
                        error = when {
                            fixed == 0 -> "Coloque pelo menos uma pessoa fixa na equipe."
                            bad != null -> "Horário inválido de ${people.firstOrNull { it.id == bad.key }?.name ?: "alguém"} (use HH:MM)."
                            else -> null
                        }
                        if (error != null) return@PrimaryButton
                        busy = true
                        scope.launch {
                            try {
                                preview = vm.repository.admin.plan(payload(confirm = false))
                                note = ""
                                step = 2
                            } catch (e: ApiException) {
                                error = problemOf(e)
                            } finally {
                                busy = false
                            }
                        }
                    })
                }
            }
            else -> {
                val p = preview ?: return@FormColumn
                SectionTitle("3. Prévia (nada gravado ainda)")
                Muted("De ${TeamRules.dayBr(p.from)} a ${TeamRules.dayBr(p.to)}.")
                when {
                    p.gapCount == 0 -> Banner("Cobertura", "Todos os horários cobertos.", Tone.Success)
                    else -> Banner(
                        "Cobertura",
                        "${Rules.plural(p.gapCount, "vaga", "vagas")} sem ninguém no mês" + (p.extraReliefNeeded?.takeIf { it > 0 }?.let { ". Precisa de mais ${Rules.plural(it, "folguista", "folguistas")} para cobrir tudo." } ?: "."),
                        Tone.Warning,
                    )
                }
                p.gaps.take(8).forEach { g -> Muted("${TeamRules.dayBr(g.day)} · ${g.front} ${g.letter}: falta ${g.missing}") }
                if (p.issues.isNotEmpty()) {
                    Banner("Alertas da lei", "${Rules.plural(p.issues.size, "alerta", "alertas")}. Para gravar assim, escreva a justificativa.", Tone.Danger)
                    p.issues.take(10).forEach { Text("• $it", color = Palette.Danger, fontSize = 13.sp) }
                    Field("Justificativa (quem grava assume o risco)", note, { note = it }, max = 500)
                }
                SectionTitle("Pessoas")
                p.rows.forEach { r ->
                    Text("${r.name}${if (r.relief) " (folguista)" else ""}", color = Palette.Text, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Muted(listOfNotNull(r.front, r.scale?.replace("X", "x"), Rules.plural(r.workDays, "dia de trabalho", "dias de trabalho"), Rules.plural(r.sundaysOff, "domingo de folga", "domingos de folga")).joinToString(" · "))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryButton("Ajustar", onClick = { step = 1 }, modifier = Modifier.weight(1f))
                    PrimaryButton("Gravar escala", loading = busy, enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                        if (p.issues.isNotEmpty() && !AdminRules.riskNoteOk(note)) {
                            error = "Escreva a justificativa (pelo menos 10 letras) para gravar com alerta da lei."
                            return@PrimaryButton
                        }
                        busy = true
                        scope.launch {
                            try {
                                val r = vm.repository.admin.plan(payload(confirm = true))
                                saved = "${r.written} dias de trabalho gravados para ${r.rows.size} pessoas." +
                                    (if (r.gapCount > 0) " Atenção: ${Rules.plural(r.gapCount, "vaga", "vagas")} sem ninguém." else "") +
                                    " Para os colaboradores verem, lance a escala no app na tela Escala."
                            } catch (e: ApiException) {
                                error = problemOf(e)
                            } finally {
                                busy = false
                            }
                        }
                    })
                }
            }
        }
    }
}
