package com.checkon.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Insights
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.ReportProblem
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Place
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Abas da barra de baixo: rota da tela, nome e ícone. */
val BOTTOM_TABS: List<Triple<String, String, ImageVector>> = listOf(
    Triple("home", "Início", Icons.Filled.Home),
    Triple("route", "Rota", Icons.Filled.Place),
    Triple("schedule", "Escala", Icons.Filled.CalendarMonth),
    Triple("history", "Histórico", Icons.Filled.History),
)

/**
 * Abas de supervisor, gestor, administrador e TST: o app abre no painel de gerência (não na tela de checklist do
 * motorista). As inspeções e rotas dele continuam num atalho do painel.
 */
val MANAGER_TABS: List<Triple<String, String, ImageVector>> = listOf(
    Triple("gestao", "Painel", Icons.Filled.Insights),
    Triple("team", "Equipe", Icons.Filled.Groups),
    Triple("gestao/escala", "Escala", Icons.Filled.CalendarMonth),
    Triple("gestao/ncs", "NCs", Icons.Filled.ReportProblem),
)

/** Barra de navegação flutuante (opção B), com o nome embaixo de cada ícone. */
@Composable
fun BottomTabs(current: String?, tabs: List<Triple<String, String, ImageVector>> = BOTTOM_TABS, onSelect: (String) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .clip(RoundedCornerShape(26.dp))
            .background(Palette.Surface)
            .border(1.dp, Palette.Border, RoundedCornerShape(26.dp))
            .padding(6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        tabs.forEach { (route, label, icon) ->
            val selected = route == current
            Column(
                Modifier
                    .weight(1f)
                    .height(58.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(if (selected) Palette.Primary else Palette.Surface)
                    .clickable(role = Role.Tab, onClickLabel = label) { if (!selected) onSelect(route) },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                val tint = if (selected) Palette.contentOn(Palette.Primary) else Palette.Muted
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
                Text(label, fontSize = 11.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, color = tint)
            }
        }
    }
}
