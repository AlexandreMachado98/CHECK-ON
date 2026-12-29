package com.checkon.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.BreathConfig
import com.checkon.app.data.BreathMoment
import com.checkon.app.data.BreathRules
import com.checkon.app.data.FieldReport
import com.checkon.app.data.FieldRules
import com.checkon.app.data.Rules
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

private const val NO_SPACE_BREATH = "O celular está sem espaço para guardar. Libere espaço (fotos e vídeos antigos) e tente de novo."

private fun mgL(value: Double): String {
    val digits = if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) 3 else 2
    return "%.${digits}f mg/L".format(java.util.Locale.forLanguageTag("pt-BR"), value)
}

private fun hourOf(instant: Instant): String = instant.atZone(ZoneId.systemDefault()).toLocalTime().toString().take(5)

/** A hora de agora, atualizada a cada 20 s: a espera do novo teste e a validade mudam com a tela aberta. */
@Composable
internal fun rememberNow(): Instant {
    var now by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(20_000)
            now = Instant.now()
        }
    }
    return now
}

/** Aviso do bafômetro na tela da rota. Discreto: não mostra o resultado. */
@Composable
internal fun BreathNotice(gate: BreathRules.Gate, pending: Boolean, onOpen: () -> Unit) {
    if (gate == BreathRules.Gate.FREE) return
    if (pending) {
        Banner(
            "Falta o teste do bafômetro",
            if (gate == BreathRules.Gate.BLOCK) "Registre o teste para iniciar a rota." else "Registre o teste antes de sair.",
            Tone.Warning,
        )
    } else {
        Banner("Não inicie a rota agora", "Fale com o seu gestor. Os detalhes estão na tela Bafômetro.", Tone.Danger)
    }
    PrimaryButton("Abrir o bafômetro", onClick = onOpen, modifier = Modifier.fillMaxWidth())
}

/**
 * Bafômetro do início do turno: a situação de agora, o registro do teste (resultado, foto do visor e assinatura) ou o
 * motivo de não ter feito. Funciona sem internet: fica guardado e vai depois.
 */
@Composable
fun BreathScreen(vm: AppViewModel, onApproved: () -> Unit) {
    val bootstrap by vm.bootstrap.collectAsState()
    val log by vm.breathLog.collectAsState()
    val now = rememberNow()
    val config = bootstrap?.breath

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (config == null) {
            Banner("Bafômetro desligado", "A sua empresa não usa o bafômetro no aplicativo.", Tone.Info)
            return@Column
        }
        val tests = BreathRules.merge(config.tests, log)
        // O registro recém-guardado pode ser alguns segundos mais novo que o relógio da tela.
        val moment = maxOf(now, Instant.now())
        val state = BreathRules.state(tests, moment, config.validHours)
        val away = BreathRules.decided(tests, moment, config.validHours)?.decision == BreathRules.AFASTADO
        val retestAt = BreathRules.retestAt(tests, moment)
        var again by rememberSaveable { mutableStateOf(false) }

        StatusCard(vm, config, tests, state, away, retestAt, moment)
        when {
            away -> Unit
            retestAt != null -> Unit
            state == BreathRules.State.OK && !again -> SecondaryButton("Registrar outro teste", onClick = { again = true })
            else -> BreathForm(vm, config, onSaved = { item ->
                again = false
                if (BreathRules.moment(item, config.limitMgL).status == BreathRules.APROVADO) onApproved()
            })
        }
        if (tests.isNotEmpty()) {
            AppCard {
                Text("Seus registros recentes", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
                tests.asReversed().forEach { t ->
                    Muted("${formatDateTime(t.testedAt)} · ${t.resultMgL?.let(::mgL) ?: "não realizado"}")
                }
            }
        }
    }
}

@Composable
private fun StatusCard(vm: AppViewModel, config: BreathConfig, tests: List<BreathMoment>, state: BreathRules.State, away: Boolean, retestAt: Instant?, now: Instant) {
    val last = BreathRules.last(tests, now, config.validHours)
    val loading by vm.loadingBootstrap.collectAsState()
    when {
        state == BreathRules.State.OK && last != null -> Banner(
            if (last.status == BreathRules.APROVADO) "Teste aprovado" else "Liberado pelo gestor",
            "Vale até ${hourOf(BreathRules.validUntil(last, config.validHours))}. Boa viagem.",
            Tone.Success,
        )
        state == BreathRules.State.BLOQUEADO -> {
            Banner(
                "Não dirija agora",
                when {
                    away -> "O gestor afastou você da direção hoje. Fale com ele."
                    retestAt != null -> "Fale com o seu gestor. Você pode repetir o teste a partir das ${hourOf(retestAt)}."
                    else -> "Fale com o seu gestor ou repita o teste abaixo."
                },
                Tone.Danger,
            )
            SecondaryButton("Atualizar a situação", loading = loading, onClick = { vm.syncNow(); vm.refreshBootstrap() })
        }
        last != null -> {
            Banner("Teste não realizado", "O gestor precisa decidir. Se conseguir fazer o teste, registre abaixo.", Tone.Warning)
            SecondaryButton("Atualizar a situação", loading = loading, onClick = { vm.syncNow(); vm.refreshBootstrap() })
        }
        else -> Muted("Faça o teste antes de dirigir. Ele vale por ${config.validHours} horas.")
    }
}

@Composable
private fun BreathForm(vm: AppViewModel, config: BreathConfig, onSaved: (FieldReport) -> Unit) {
    val session by vm.session.collectAsState()
    var done by rememberSaveable { mutableStateOf(true) }
    var deviceId by rememberSaveable { mutableStateOf<String?>(null) }
    var resultText by rememberSaveable { mutableStateOf("") }
    var testNumber by rememberSaveable { mutableStateOf("") }
    var photo by rememberSaveable { mutableStateOf<String?>(null) }
    var reason by rememberSaveable { mutableStateOf<String?>(null) }
    var note by rememberSaveable { mutableStateOf("") }
    var strokes by rememberSaveable { mutableStateOf(listOf<List<Float>>()) }
    var tried by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val takePhoto = rememberPhotoTaker(
        vm,
        onAdded = {
            vm.repository.photos.delete(photo)
            photo = it
        },
        onFailed = { message = it },
    )
    val device = config.devices.firstOrNull { it.id == deviceId } ?: config.devices.singleOrNull()
    val result = FieldRules.parseDecimal(resultText)
    val signed = Rules.hasSignature(strokes)
    val problem = if (done) BreathRules.testProblem(device, result, photo, signed) else BreathRules.missedProblem(reason, note, signed)

    fun save() {
        if (busy) return
        busy = true
        scope.launch {
            var signature: String? = null
            try {
                signature = vm.repository.photos.saveSignature(strokes)
                val item = if (done) {
                    BreathRules.test(device!!, result!!, testNumber, photo!!, signature, Instant.now())
                } else {
                    BreathRules.missed(reason!!, note, signature, Instant.now())
                }
                if (vm.addBreathTest(item, config.limitMgL)) {
                    if (!done) vm.repository.photos.delete(photo)
                    onSaved(item)
                } else {
                    vm.repository.photos.delete(signature)
                    message = NO_SPACE_BREATH
                }
            } catch (e: java.io.IOException) {
                vm.repository.photos.delete(signature)
                message = NO_SPACE_BREATH
            } finally {
                busy = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        message?.let { Banner("Atenção", it, Tone.Danger, onDismiss = { message = null }) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = done, onClick = { done = true; tried = false }, label = { Text("Fiz o teste") })
            FilterChip(selected = !done, onClick = { done = false; tried = false }, label = { Text("Não fiz o teste") })
        }

        if (done) {
            AppCard(accent = if (tried && device == null) Palette.Danger else null) {
                Text("Aparelho", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
                if (config.devices.isEmpty()) Muted("Nenhum aparelho cadastrado. Avise o gestor e, se não puder fazer o teste, toque em \"Não fiz o teste\".")
                config.devices.forEach { d ->
                    Row(Modifier.fillMaxWidth().clickable { deviceId = d.id }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = device?.id == d.id, onClick = { deviceId = d.id })
                        Column {
                            Text(d.label, color = Palette.Text)
                            if (d.calibrationExpired) Text("Calibração vencida: avise o gestor.", color = Palette.Warning, fontSize = 13.sp)
                        }
                    }
                }
            }
            AppCard(accent = if (tried && result == null) Palette.Danger else null) {
                OutlinedTextField(
                    value = resultText,
                    onValueChange = { resultText = it.take(6) },
                    label = { Text("Resultado (mg/L)") },
                    placeholder = { Text("0,00") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = testNumber,
                    onValueChange = { testNumber = it.take(40) },
                    label = { Text("Nº do teste (se o aparelho mostrar)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            AppCard(accent = if (tried && photo == null) Palette.Danger else null) {
                Text("Foto do visor ou do comprovante", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
                photo?.let { path -> SmallThumb(path, onRemove = { vm.repository.photos.delete(path); photo = null }) }
                SecondaryButton(if (photo == null) "Tirar foto" else "Tirar outra", icon = Icons.Filled.PhotoCamera, onClick = takePhoto)
            }
        } else {
            AppCard(accent = if (tried && reason == null) Palette.Danger else null) {
                Text("Por que não fez o teste?", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
                BreathRules.REASONS.forEach { (code, label) ->
                    Row(Modifier.fillMaxWidth().clickable { reason = code }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = reason == code, onClick = { reason = code })
                        Text(label, color = Palette.Text)
                    }
                }
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it.take(500) },
                    label = { Text(if (reason == "OUTRO") "Escreva o motivo" else "Observação (opcional)") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        SignatureCard(
            signerName = session?.user?.name ?: "",
            strokes = strokes,
            highlighted = tried && !signed,
            onChange = { strokes = it },
            hint = "Assine com o dedo no quadro abaixo.",
            statement = if (done) "Ao assinar, confirmo que fiz o teste e que o resultado informado é o do aparelho." else "Ao assinar, confirmo que não fiz o teste pelo motivo informado.",
        )
        if (tried && problem != null) Text(problem, color = Palette.Danger, fontSize = 13.sp)
        PrimaryButton(
            if (done) "Guardar o teste" else "Guardar o registro",
            loading = busy,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                tried = true
                if (problem == null) confirm = true
            },
        )
    }

    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Confira antes de guardar") },
            text = {
                Text(
                    if (done) "Resultado: ${mgL(result ?: 0.0)}\n\nÉ igual ao do visor? Depois de guardar, só o gestor pode corrigir."
                    else "Motivo: ${BreathRules.REASONS[reason] ?: ""}\n\nDepois de guardar, o gestor recebe o registro e decide.",
                )
            },
            confirmButton = { TextButton(onClick = { confirm = false; if (problem == null) save() }) { Text("Guardar") } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Voltar") } },
        )
    }
}
