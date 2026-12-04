package com.checkon.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.OpenNc
import com.checkon.app.data.Vehicle
import com.checkon.app.data.VehicleRules

/**
 * Situação do veículo antes de sair: bloqueio, laudo, NCs abertas e manutenção vencida ou próxima. Veículo bloqueado
 * com [onAcknowledge]: o motorista marca que está ciente para seguir (a decisão de rodar continua sendo dele e do gestor).
 */
@Composable
fun VehicleSituationCard(
    vehicle: Vehicle,
    openNcs: List<OpenNc>,
    acknowledged: Boolean = false,
    highlightAck: Boolean = false,
    onAcknowledge: ((Boolean) -> Unit)? = null,
) {
    val lines = VehicleRules.situation(vehicle, openNcs)
    val worst = lines.minByOrNull { it.level.ordinal }?.level
    AppCard(accent = when (worst) { VehicleRules.Level.Danger -> Palette.Danger; VehicleRules.Level.Warning -> Palette.Warning; else -> Palette.Primary }) {
        Text("Situação do ${vehicle.label}", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
        if (lines.isEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Dot(VehicleRules.Level.Ok)
                Text("Liberado, sem pendências.", color = Palette.Text)
            }
        }
        lines.forEach { line ->
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.padding(top = 6.dp)) { Dot(line.level) }
                Column {
                    Text(line.title, fontWeight = FontWeight.Bold, color = Palette.Text)
                    Muted(line.text)
                }
            }
        }
        if (onAcknowledge != null && VehicleRules.blocked(vehicle)) {
            Row(Modifier.fillMaxWidth().clickable { onAcknowledge(!acknowledged) }, verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = acknowledged, onCheckedChange = onAcknowledge)
                Text("Estou ciente e vou sair mesmo assim", color = if (highlightAck && !acknowledged) Palette.Danger else Palette.Text)
            }
        }
    }
}

@Composable
private fun Dot(level: VehicleRules.Level) {
    val color = when (level) {
        VehicleRules.Level.Danger -> Palette.Danger
        VehicleRules.Level.Warning -> Palette.Warning
        VehicleRules.Level.Ok -> Palette.Primary
    }
    Box(Modifier.size(10.dp).clip(CircleShape).background(color))
}
