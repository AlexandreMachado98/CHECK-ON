package com.checkon.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Assignment
import androidx.compose.material.icons.filled.Air
import androidx.compose.material.icons.filled.LocalGasStation
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.ReportProblem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.DayRules
import com.checkon.app.data.TodayAssignment

/**
 * "Seu dia" (opção B): anel com os passos feitos, o turno e o veículo da escala, os três passos (checklist, rota, fim
 * do turno) e o botão do próximo passo.
 */
@Composable
fun DayCard(day: DayRules.Day, assignment: TodayAssignment?, enabled: Boolean, onChecklist: () -> Unit, onRoute: () -> Unit, scheduleVisible: Boolean = true, onBreath: () -> Unit = {}) {
    AppCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            ProgressRing(day.done, day.steps.size)
            Column(Modifier.weight(1f)) {
                Text(if (assignment != null) "SEU TURNO" else "SEU DIA", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Palette.PrimaryDark, letterSpacing = 1.sp)
                val shift = assignment?.let { a -> if (a.shiftStart != null && a.shiftEnd != null) "${a.shiftStart}–${a.shiftEnd}" else null }
                Text(shift ?: DayRules.title(day.next == null, scheduleVisible, java.time.LocalDate.now()), fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
                val details = listOfNotNull(assignment?.vehicleLabel, assignment?.workFrontName ?: assignment?.destinationName)
                if (details.isNotEmpty()) Muted(details.joinToString("\n"))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            day.steps.forEachIndexed { i, step ->
                val done = step in day.finished
                val current = step == day.next
                Box(
                    Modifier
                        .weight(1f)
                        .height(36.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (current) Palette.PrimarySoft else Palette.Background)
                        .border(1.dp, if (current) Palette.Primary else Palette.Border, RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "${if (done) "✓" else (i + 1).toString()} · ${if (day.steps.size > 3) step.short else step.label}",
                        fontSize = if (day.steps.size > 3) 10.5.sp else 12.sp,
                        fontWeight = if (current || done) FontWeight.Bold else FontWeight.Medium,
                        color = if (current) Palette.PrimaryDark else if (done) Palette.Text else Palette.Muted,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                    )
                }
            }
        }
        val action = DayRules.action(day)
        PrimaryButton(
            action,
            onClick = {
                when (day.next) {
                    DayRules.Step.BAFOMETRO -> onBreath()
                    DayRules.Step.CHECKLIST -> onChecklist()
                    else -> onRoute()
                }
            },
            icon = when (day.next) {
                DayRules.Step.BAFOMETRO -> Icons.Filled.Air
                DayRules.Step.CHECKLIST -> Icons.AutoMirrored.Filled.Assignment
                else -> Icons.Filled.Place
            },
            enabled = enabled && day.next != null,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun ProgressRing(done: Int, total: Int) {
    val track = Palette.Border
    val fill = Palette.Primary
    Box(Modifier.size(96.dp).semantics { contentDescription = "Passo $done de $total do dia" }, contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(96.dp)) {
            val stroke = Stroke(width = 11.dp.toPx(), cap = StrokeCap.Round)
            val inset = 6.dp.toPx()
            val arcSize = androidx.compose.ui.geometry.Size(size.width - inset * 2, size.height - inset * 2)
            val topLeft = androidx.compose.ui.geometry.Offset(inset, inset)
            drawArc(track, startAngle = 0f, sweepAngle = 360f, useCenter = false, topLeft = topLeft, size = arcSize, style = stroke)
            if (done > 0) drawArc(fill, startAngle = -90f, sweepAngle = 360f * done / total, useCenter = false, topLeft = topLeft, size = arcSize, style = stroke)
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("$done/$total", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
            Text("passos", fontSize = 11.sp, color = Palette.Muted)
        }
    }
}

/** Atalhos redondos: nova inspeção, avaria, abastecimento e rota. */
@Composable
fun QuickActions(enabled: Boolean, onInspection: () -> Unit, onDamage: () -> Unit, onFuel: () -> Unit, onRoute: () -> Unit) {
    Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
        QuickAction("Inspeção", Icons.AutoMirrored.Filled.Assignment, Palette.Primary, enabled, onInspection)
        QuickAction("Rota", Icons.Filled.Place, Palette.Info, enabled, onRoute)
        QuickAction("Avaria", Icons.Filled.ReportProblem, Palette.Danger, enabled, onDamage)
        QuickAction("Abastecer", Icons.Filled.LocalGasStation, Palette.Warning, enabled, onFuel)
    }
}

@Composable
private fun QuickAction(label: String, icon: ImageVector, tint: androidx.compose.ui.graphics.Color, enabled: Boolean, onClick: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier.clip(RoundedCornerShape(16.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(4.dp),
    ) {
        Box(
            Modifier.size(60.dp).clip(RoundedCornerShape(20.dp)).background(Palette.Surface).border(1.dp, Palette.Border, RoundedCornerShape(20.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = if (enabled) tint else Palette.Muted, modifier = Modifier.size(26.dp))
        }
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
    }
}

/** Ponto de situação (sincronizado, sem internet). */
@Composable
fun StatusDot(color: androidx.compose.ui.graphics.Color) {
    Box(Modifier.size(8.dp).clip(CircleShape).background(color))
}
