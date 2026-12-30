package com.checkon.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material3.Checkbox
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.FieldRules
import com.checkon.app.data.Photos
import com.checkon.app.data.Rules
import com.checkon.app.data.Vehicle
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant

private const val NO_SPACE_FIELD = "O celular está sem espaço para guardar. Libere espaço (fotos e vídeos antigos) e tente de novo."

/**
 * Fotos tiradas na tela (até [max]): abre a câmera, reduz a foto e devolve os caminhos. A foto em andamento sobrevive
 * ao Android fechar o app enquanto a câmera está aberta.
 */
@Composable
internal fun rememberPhotoTaker(vm: AppViewModel, onAdded: (String) -> Unit, onFailed: (String) -> Unit): () -> Unit {
    val scope = rememberCoroutineScope()
    var pending by rememberSaveable { mutableStateOf<String?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val path = pending ?: return@rememberLauncherForActivityResult
        pending = null
        if (!ok) {
            vm.repository.photos.delete(path)
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            val finished = vm.repository.photos.finish(File(path))
            if (finished != null) onAdded(finished) else onFailed("A foto não foi guardada (o celular pode estar sem espaço). Tente de novo.")
        }
    }
    return {
        val (file, uri) = vm.repository.photos.newCaptureTarget()
        pending = file.path
        try {
            camera.launch(uri)
        } catch (_: Exception) {
            pending = null
            file.delete()
            onFailed("Não foi possível abrir a câmera deste celular.")
        }
    }
}

@Composable
internal fun SmallThumb(path: String, onRemove: () -> Unit) {
    val targetPx = with(LocalDensity.current) { 80.dp.roundToPx() }
    var bitmap by remember(path) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(path) { bitmap = Photos.decodeThumbnail(path, targetPx)?.asImageBitmap() }
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(80.dp).clip(RoundedCornerShape(10.dp)).background(Palette.Border)) {
            bitmap?.let { Image(it, contentDescription = "Foto", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) }
        }
        TextButton(onClick = onRemove) { Text("Remover", fontSize = 12.sp, color = Palette.Danger) }
    }
}

/** Escolha do veículo (o último usado vem marcado). */
@Composable
private fun VehicleChoice(vehicles: List<Vehicle>, picked: Vehicle?, highlighted: Boolean, onPick: () -> Unit) {
    AppCard(accent = if (highlighted && picked == null) Palette.Danger else null) {
        Text("Veículo", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
        Muted(picked?.let { "${it.label}${if (it.description.isNotBlank()) " · ${it.description}" else ""}" } ?: if (vehicles.isEmpty()) "Os veículos ainda não foram baixados. Volte à tela inicial e atualize." else "Escolha o veículo.")
        SecondaryButton(if (picked == null) "Escolher veículo" else "Trocar veículo", onClick = onPick, enabled = vehicles.isNotEmpty())
    }
}

/** O veículo da rota em andamento ou do último registro: o motorista quase sempre fala do veículo que está usando. */
@Composable
private fun defaultVehicleId(vm: AppViewModel): String? {
    val legs by vm.routes.collectAsState()
    return legs.lastOrNull()?.vehicleId
}

/**
 * Relato de avaria a qualquer hora (fora do checklist): tipo, descrição, se o veículo pode rodar e até 3 fotos.
 * Vira uma NC no portal assim que chega (sem internet, fica guardado e vai depois).
 */
@Composable
fun DamageScreen(vm: AppViewModel, onDone: () -> Unit) {
    val bootstrap by vm.bootstrap.collectAsState()
    val vehicles = bootstrap?.vehicles ?: emptyList()
    val suggested = defaultVehicleId(vm)
    var vehicleId by rememberSaveable { mutableStateOf<String?>(null) }
    val vehicle = vehicles.firstOrNull { it.id == (vehicleId ?: suggested) }
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    var description by rememberSaveable { mutableStateOf("") }
    var canRun by rememberSaveable { mutableStateOf<Boolean?>(null) }
    var photos by rememberSaveable { mutableStateOf(listOf<String>()) }
    var picking by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val takePhoto = rememberPhotoTaker(vm, onAdded = { photos = photos + it }, onFailed = { message = it })
    val problem = FieldRules.damageProblem(vehicle, category, description, canRun)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Muted("Use para um problema encontrado fora do checklist (pneu furado, batida, luz no painel...). O gestor recebe na hora como não conformidade.")
        message?.let { Banner("Atenção", it, Tone.Danger, onDismiss = { message = null }) }
        VehicleChoice(vehicles, vehicle, tried, onPick = { picking = true })

        AppCard(accent = if (tried && category == null) Palette.Danger else null) {
            Text("Tipo do problema", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            FieldRules.CATEGORIES.forEach { (code, label) ->
                Row(Modifier.fillMaxWidth().clickable { category = code }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = category == code, onClick = { category = code })
                    Text(label, color = Palette.Text)
                }
            }
        }

        AppCard(accent = if (tried && description.trim().length < 3) Palette.Danger else null) {
            OutlinedTextField(
                value = description,
                onValueChange = { description = it.take(FieldRules.MAX_DESCRIPTION) },
                label = { Text("O que aconteceu?") },
                minLines = 3,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        AppCard(accent = if (tried && canRun == null) Palette.Danger else if (canRun == false) Palette.Danger else null) {
            Text("O veículo pode continuar rodando com segurança?", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            Row(Modifier.fillMaxWidth().clickable { canRun = true }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = canRun == true, onClick = { canRun = true })
                Text("Sim, pode rodar", color = Palette.Text)
            }
            Row(Modifier.fillMaxWidth().clickable { canRun = false }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = canRun == false, onClick = { canRun = false })
                Text("Não, não deve rodar", color = Palette.Text)
            }
            if (canRun == false) Muted("O gestor recebe como não conformidade crítica (o veículo pode ser bloqueado).")
        }

        AppCard {
            Text("Fotos (até ${FieldRules.MAX_PHOTOS})", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            if (photos.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    photos.forEach { path -> SmallThumb(path, onRemove = { vm.repository.photos.delete(path); photos = photos - path }) }
                }
            }
            if (photos.size < FieldRules.MAX_PHOTOS) SecondaryButton("Tirar foto", icon = Icons.Filled.PhotoCamera, onClick = takePhoto)
        }

        if (tried && problem != null) Text(problem, color = Palette.Danger, fontSize = 13.sp)
        PrimaryButton(
            "Enviar relato",
            loading = busy,
            enabled = !busy,
            onClick = {
                tried = true
                if (problem != null || vehicle == null || category == null || canRun == null) return@PrimaryButton
                busy = true
                scope.launch {
                    val item = FieldRules.damage(vehicle, category!!, description, canRun!!, photos, Instant.now())
                    if (vm.addFieldReport(item)) onDone() else message = NO_SPACE_FIELD
                    busy = false
                }
            },
        )
    }

    if (picking) VehiclePickerDialog(vehicles, onPick = { vehicleId = it.id; picking = false }, onDismiss = { picking = false })
}

/**
 * Abastecimento: km do painel, litros, valor, combustível e a foto do cupom. O portal calcula o consumo (km/l)
 * entre dois tanques cheios do mesmo veículo.
 */
@Composable
fun FuelScreen(vm: AppViewModel, onDone: () -> Unit) {
    val bootstrap by vm.bootstrap.collectAsState()
    val vehicles = bootstrap?.vehicles ?: emptyList()
    val suggested = defaultVehicleId(vm)
    var vehicleId by rememberSaveable { mutableStateOf<String?>(null) }
    val vehicle = vehicles.firstOrNull { it.id == (vehicleId ?: suggested) }
    var kmText by rememberSaveable { mutableStateOf("") }
    var litersText by rememberSaveable { mutableStateOf("") }
    var costText by rememberSaveable { mutableStateOf("") }
    var fuelType by rememberSaveable { mutableStateOf<String?>(null) }
    var station by rememberSaveable { mutableStateOf("") }
    var fullTank by rememberSaveable { mutableStateOf(true) }
    var photo by rememberSaveable { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val takePhoto = rememberPhotoTaker(vm, onAdded = { path -> photo?.let { vm.repository.photos.delete(it) }; photo = path }, onFailed = { message = it })
    val km = Rules.parseKm(kmText)
    val liters = FieldRules.parseDecimal(litersText)
    val cost = FieldRules.parseDecimal(costText)
    val problem = FieldRules.fuelProblem(vehicle, km, liters, cost, costText)
    val kmWarning = vehicle?.let { Rules.kmWarning(km, it.mileage) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        message?.let { Banner("Atenção", it, Tone.Danger, onDismiss = { message = null }) }
        VehicleChoice(vehicles, vehicle, tried, onPick = { picking = true })
        vehicle?.let { VehicleSituationCard(it, bootstrap?.openNcs ?: emptyList()) }

        AppCard {
            OutlinedTextField(
                value = kmText,
                onValueChange = { typed -> kmText = typed.filter { it.isDigit() || it == '.' }.take(9) },
                label = { Text("Km do painel") },
                suffix = { Text("km") },
                singleLine = true,
                isError = tried && km == null,
                supportingText = {
                    when {
                        kmWarning != null -> Text("Atenção: $kmWarning", color = Palette.Text)
                        (vehicle?.mileage ?: 0) > 0 -> Text("Último registro do veículo: ${Rules.formatKm(vehicle?.mileage ?: 0)}.")
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = litersText,
                onValueChange = { typed -> litersText = typed.filter { it.isDigit() || it == ',' || it == '.' }.take(8) },
                label = { Text("Litros") },
                suffix = { Text("L") },
                singleLine = true,
                isError = tried && (liters == null || liters < 0.1),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = costText,
                onValueChange = { typed -> costText = typed.filter { it.isDigit() || it == ',' || it == '.' }.take(10) },
                label = { Text("Valor total (opcional)") },
                prefix = { Text("R$ ") },
                singleLine = true,
                isError = tried && costText.isNotBlank() && cost == null,
                supportingText = {
                    if (liters != null && liters > 0 && cost != null) {
                        val price = "%.2f".format(java.util.Locale.forLanguageTag("pt-BR"), cost / liters)
                        // Preço por litro fora do normal quase sempre é vírgula esquecida (2804 em vez de 280,40).
                        if (FieldRules.oddPricePerLiter(cost, liters)) Text("Atenção: R$ $price por litro. Confira o valor e os litros.", color = Palette.Text)
                        else Text("R$ $price por litro")
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(Modifier.fillMaxWidth().clickable { fullTank = !fullTank }, verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = fullTank, onCheckedChange = { fullTank = it })
                Column {
                    Text("Completei o tanque", color = Palette.Text)
                    Muted("O consumo (km/l) é calculado entre dois tanques cheios.")
                }
            }
        }

        AppCard {
            Text("Combustível (opcional)", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            FieldRules.FUEL_TYPES.forEach { (code, label) ->
                Row(Modifier.fillMaxWidth().clickable { fuelType = if (fuelType == code) null else code }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = fuelType == code, onClick = { fuelType = code })
                    Text(label, color = Palette.Text)
                }
            }
            OutlinedTextField(
                value = station,
                onValueChange = { station = it.take(120) },
                label = { Text("Posto (opcional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        AppCard {
            Text("Foto do cupom (opcional)", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            photo?.let { path -> SmallThumb(path, onRemove = { vm.repository.photos.delete(path); photo = null }) }
            SecondaryButton(if (photo == null) "Tirar foto do cupom" else "Tirar outra", icon = Icons.Filled.PhotoCamera, onClick = takePhoto)
        }

        if (tried && problem != null) Text(problem, color = Palette.Danger, fontSize = 13.sp)
        PrimaryButton(
            "Registrar abastecimento",
            loading = busy,
            enabled = !busy,
            onClick = {
                tried = true
                if (problem != null || vehicle == null || km == null || liters == null) return@PrimaryButton
                busy = true
                scope.launch {
                    val item = FieldRules.fuel(vehicle, km, liters, cost, fuelType, station, fullTank, photo, Instant.now())
                    if (vm.addFieldReport(item)) onDone() else message = NO_SPACE_FIELD
                    busy = false
                }
            },
        )
    }

    if (picking) VehiclePickerDialog(vehicles, onPick = { vehicleId = it.id; picking = false }, onDismiss = { picking = false })
}
