package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.PeopleList
import com.checkon.app.data.Person
import com.checkon.app.data.TeamRules
import com.checkon.app.data.VehicleKmReport

/** Colaboradores: busca, função, telefone, CNH e acesso; toque abre a ficha (escala, rota de hoje, inspeções). */
@Composable
fun ManagerPeopleScreen(vm: AppViewModel, onPerson: (String) -> Unit, onNew: () -> Unit = {}, onEdit: (String) -> Unit = {}) {
    var search by remember { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("TODOS") }
    // Gestor e administrador: cadastram, editam, liberam acesso e geram senha nova (como no portal).
    val canAdmin = ManagerRules.isPanelManager(vm.session.value?.user?.role)
    var reload by remember { mutableIntStateOf(0) }
    var granting by remember { mutableStateOf<Person?>(null) }
    var resetting by remember { mutableStateOf<Person?>(null) }
    key(reload) { ManagerLoader<PeopleList>("Colaboradores", { vm.repository.people() }) { p ->
        if (canAdmin) item { PrimaryButton("Novo colaborador", onClick = onNew, modifier = Modifier.fillMaxWidth()) }
        item {
            OutlinedTextField(value = search, onValueChange = { search = it.take(40) }, label = { Text("Buscar pelo nome ou matrícula") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item {
            val cnhIssues = p.items.count { it.cnh.state == "VENCIDA" || it.cnh.state == "VENCE_EM_BREVE" }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = filter == "TODOS", onClick = { filter = "TODOS" }, label = { Text("Todos (${p.items.size})") })
                FilterChip(selected = filter == "CNH", onClick = { filter = "CNH" }, label = { Text("CNH vencendo ($cnhIssues)") })
                FilterChip(selected = filter == "SEM_ACESSO", onClick = { filter = "SEM_ACESSO" }, label = { Text("Sem acesso (${p.items.count { it.access == null }})") })
            }
        }
        val q = search.trim().lowercase()
        val shown = p.items.filter {
            (q.isEmpty() || it.name.lowercase().contains(q) || it.matricula.orEmpty().lowercase().contains(q)) &&
                when (filter) {
                    "CNH" -> it.cnh.state == "VENCIDA" || it.cnh.state == "VENCE_EM_BREVE"
                    "SEM_ACESSO" -> it.access == null
                    else -> true
                }
        }
        if (shown.isEmpty()) item { Muted("Ninguém encontrado.") }
        items(shown, key = { it.id }) { x ->
            AppCard(accent = if (x.cnh.state == "VENCIDA") Palette.Danger else null, onClick = { onPerson(x.id) }) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    AvatarBadge(x.avatar, x.name, size = 36.dp)
                    Column(Modifier.weight(1f)) {
                        Text(x.name, fontWeight = FontWeight.Bold, color = Palette.Text)
                        Muted(listOfNotNull(x.matricula, x.jobTitle, x.workScale?.let { "escala $it" }, if (x.relief) "folguista" else null).joinToString(" · "))
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    when (x.cnh.state) {
                        "VENCIDA" -> Tag("CNH vencida", Tone.Danger)
                        "VENCE_EM_BREVE" -> Tag("CNH vence ${x.cnh.expiresAt?.let { TeamRules.dayBr(it) } ?: ""}", Tone.Warning)
                        "EM_DIA" -> Tag("CNH ${x.cnh.category ?: ""} em dia".replace("  ", " "), Tone.Success)
                        else -> Tag("CNH sem validade", Tone.Muted)
                    }
                    Tag(x.access?.let { if (it.active) it.role else "acesso bloqueado" } ?: "sem acesso", if (x.access?.active == true) Tone.Info else Tone.Muted)
                }
                ManagerRules.formatPhone(x.phone)?.let { Text(it, color = Palette.Text, fontSize = 14.sp) }
                if (canAdmin) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        TextButton(onClick = { onEdit(x.id) }) { Text("Editar") }
                        val access = x.access
                        when {
                            access == null -> TextButton(onClick = { granting = x }) { Text("Liberar acesso") }
                            access.userId != null && access.role != "Motorista" -> TextButton(onClick = { resetting = x }) { Text("Senha nova") }
                        }
                    }
                }
            }
        }
    } }
    granting?.let { x -> AccessDialog(vm, x) { changed -> granting = null; if (changed) reload++ } }
    resetting?.let { x -> x.access?.userId?.let { uid -> ResetPasswordDialog(vm, x, uid) { resetting = null } } }
}

/** Km por veículo em 7, 30 ou 90 dias: viagens, motoristas, litros, gasto e consumo. */
@Composable
fun ManagerVehicleKmScreen(vm: AppViewModel, onVehicle: (String) -> Unit) {
    var days by rememberSaveable { mutableIntStateOf(30) }
    key(days) {
        ManagerLoader<VehicleKmReport>("Km por veículo", { vm.repository.vehicleKm(days) }) { r ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(7, 30, 90).forEach { d -> FilterChip(selected = days == d, onClick = { days = d }, label = { Text("$d dias") }) }
                }
            }
            item { Muted("Frota: ${ManagerRules.formatKm(r.totalKm)} rodados nos últimos ${r.days} dias") }
            items(r.items, key = { it.id }) { v ->
                AppCard(onClick = { onVehicle(v.id) }) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(v.label, fontWeight = FontWeight.Bold, color = Palette.Text, modifier = Modifier.weight(1f))
                        Text(ManagerRules.formatKm(v.kmDriven), fontWeight = FontWeight.Bold, color = if (v.kmDriven > 0) Palette.Text else Palette.Muted)
                    }
                    Muted("${v.trips} trecho${if (v.trips == 1) "" else "s"} de rota · hodômetro ${ManagerRules.formatKm(v.mileage)}")
                    if (v.drivers.isNotEmpty()) Text("Motoristas: ${v.drivers.joinToString(", ")}", color = Palette.Text, fontSize = 13.sp)
                    if (v.liters > 0) {
                        Text(
                            "${ManagerRules.liters(v.liters)} · ${ManagerRules.money(v.fuelCost)}" + (v.kmPerLiter?.let { " · " + "%.1f km/L".format(java.util.Locale.US, it).replace(".", ",") } ?: ""),
                            color = Palette.Text,
                            fontSize = 13.sp,
                        )
                    }
                }
            }
        }
    }
}
