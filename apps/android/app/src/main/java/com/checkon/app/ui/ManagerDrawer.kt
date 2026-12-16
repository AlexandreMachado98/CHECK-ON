package com.checkon.app.ui

import com.checkon.app.data.ManagerRules
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Insights
import androidx.compose.material.icons.filled.LocalGasStation
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Recommend
import androidx.compose.material.icons.filled.ReportProblem
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Timeline
import androidx.compose.material.icons.filled.Today
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.BuildConfig
import com.checkon.app.data.WorkStatusRules
import kotlinx.coroutines.launch

/** Item do menu lateral: título, ícone e a rota da tela. */
private data class DrawerEntry(val label: String, val icon: ImageVector, val route: String, val panelOnly: Boolean = false)

/** Telas do gestor no menu lateral, nos mesmos grupos do painel. */
private val DRAWER_GROUPS: List<Pair<String, List<DrawerEntry>>> = listOf(
    "Operação" to listOf(
        DrawerEntry("Painel", Icons.Filled.Insights, "gestao"),
        DrawerEntry("Equipe de hoje", Icons.Filled.Groups, "team"),
        DrawerEntry("Movimento do dia", Icons.Filled.Today, "gestao/dia"),
        DrawerEntry("Escala", Icons.Filled.CalendarMonth, "gestao/escala"),
        DrawerEntry("Trabalho fora da escala", Icons.Filled.EventBusy, "gestao/extras"),
        DrawerEntry("Desempenho", Icons.Filled.Timeline, "gestao/desempenho"),
        DrawerEntry("Inspeções", Icons.Filled.FactCheck, "gestao/inspecoes"),
        DrawerEntry("Rotas", Icons.Filled.Route, "gestao/rotas"),
    ),
    "Frota" to listOf(
        DrawerEntry("Frota", Icons.Filled.DirectionsCar, "gestao/frota"),
        DrawerEntry("Km por veículo", Icons.Filled.Speed, "gestao/km-veiculos"),
        DrawerEntry("Manutenção", Icons.Filled.Build, "gestao/manutencao"),
        DrawerEntry("Cadastro de veículos", Icons.Filled.DirectionsCar, "gestao/veiculos", panelOnly = true),
        DrawerEntry("Abastecimentos", Icons.Filled.LocalGasStation, "gestao/abastecimentos"),
    ),
    "Qualidade e pessoas" to listOf(
        DrawerEntry("Não conformidades", Icons.Filled.ReportProblem, "gestao/ncs"),
        DrawerEntry("Vencimentos", Icons.Filled.Warning, "gestao/vencimentos"),
        DrawerEntry("Colaboradores", Icons.Filled.Person, "gestao/colaboradores"),
        DrawerEntry("Avaliações", Icons.Filled.Star, "gestao/avaliacoes"),
        DrawerEntry("Sugestões", Icons.Filled.Recommend, "gestao/sugestoes"),
        DrawerEntry("Meu trabalho", Icons.Filled.FactCheck, "home"),
    ),
)

/**
 * Menu lateral do gestor: todas as telas (em grupos) e as configurações do app (tema, emoji de perfil, senha,
 * procurar atualização e sair).
 */
@Composable
fun ManagerDrawer(vm: AppViewModel, current: String?, onNavigate: (String) -> Unit, onPassword: () -> Unit) {
    val session by vm.session.collectAsState()
    val bootstrap by vm.bootstrap.collectAsState()
    val themeMode by vm.themeSettings.mode.collectAsState()
    val user = session?.user
    var theme by remember { mutableStateOf(false) }
    var pickAvatar by remember { mutableStateOf(false) }
    var avatarBusy by remember { mutableStateOf(false) }
    var avatarError by remember { mutableStateOf<String?>(null) }
    var confirmLogout by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    ModalDrawerSheet(drawerContainerColor = Palette.Surface) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(horizontal = 12.dp)) {
                AvatarBadge(bootstrap?.driver?.avatar, user?.name, onClick = { avatarError = null; pickAvatar = true })
                Column {
                    Text(user?.name ?: "", fontWeight = FontWeight.Bold, color = Palette.Text, fontSize = 16.sp)
                    Muted(listOfNotNull(user?.role?.let { WorkStatusRules.roleLabel(it) }, user?.tenantName?.takeIf { it.isNotBlank() }).joinToString(" · "))
                }
            }
            DRAWER_GROUPS.forEach { (title, entries) ->
                HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.Border)
                Text(title.uppercase(), color = Palette.Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                entries.filter { !it.panelOnly || ManagerRules.isPanelManager(user?.role) }.forEach { e ->
                    NavigationDrawerItem(
                        label = { Text(e.label) },
                        icon = { Icon(e.icon, contentDescription = null) },
                        selected = current == e.route,
                        onClick = { onNavigate(e.route) },
                    )
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.Border)
            Text("CONFIGURAÇÕES DO APP", color = Palette.Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            NavigationDrawerItem(label = { Text("Tema: ${themeMode.label}") }, icon = { Icon(Icons.Filled.DarkMode, contentDescription = null) }, selected = false, onClick = { theme = true })
            NavigationDrawerItem(label = { Text("Emoji de perfil") }, icon = { Icon(Icons.Filled.Face, contentDescription = null) }, selected = false, onClick = { avatarError = null; pickAvatar = true })
            NavigationDrawerItem(label = { Text("Trocar senha") }, icon = { Icon(Icons.Filled.Lock, contentDescription = null) }, selected = false, onClick = onPassword)
            NavigationDrawerItem(
                label = { Text("Procurar atualização · versão ${BuildConfig.VERSION_NAME}") },
                icon = { Icon(Icons.Filled.SystemUpdate, contentDescription = null) },
                selected = false,
                onClick = { vm.checkForUpdate(manual = true); onNavigate("gestao") },
            )
            NavigationDrawerItem(label = { Text("Sair", color = Palette.Danger) }, icon = { Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = null, tint = Palette.Danger) }, selected = false, onClick = { confirmLogout = true })
        }
    }

    if (theme) ThemeDialog(current = themeMode, onSelect = { vm.themeSettings.set(it); theme = false }, onDismiss = { theme = false })
    if (pickAvatar) {
        AvatarPickerDialog(
            current = bootstrap?.driver?.avatar,
            name = user?.name,
            busy = avatarBusy,
            error = avatarError,
            onPick = { emoji ->
                scope.launch {
                    avatarBusy = true
                    avatarError = vm.setAvatar(emoji)
                    avatarBusy = false
                    if (avatarError == null) pickAvatar = false
                }
            },
            onDismiss = { pickAvatar = false },
        )
    }
    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Sair do aplicativo?") },
            text = { Text("Para entrar de novo, use o código da empresa, a matrícula e a sua senha do portal.") },
            confirmButton = { TextButton(onClick = { confirmLogout = false; vm.logout() }) { Text("Sair", color = Palette.Danger) } },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("Cancelar") } },
        )
    }
}
