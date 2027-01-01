package com.checkon.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.WeekDay
import com.checkon.app.data.WeekSchedule
import java.time.LocalDate
import kotlinx.coroutines.launch

private val WEEKDAYS = listOf("SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM")

/** Minutos do dia de "HH:MM". */
private fun minutes(t: String?): Int? = t?.takeIf { it.length >= 5 }?.let { it.substring(0, 2).toIntOrNull()?.times(60)?.plus(it.substring(3, 5).toIntOrNull() ?: 0) }

/**
 * Minha semana (opção B): os sete dias com o turno numa linha do tempo (00h–24h), as folgas e as horas da semana
 * em relação ao limite da lei. Setas trocam de semana.
 */
@Composable
fun ScheduleScreen(vm: AppViewModel) {
    var start by remember { mutableStateOf<String?>(null) }
    var week by remember { mutableStateOf(vm.repository.lastWeek) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var acknowledging by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(start) {
        loading = true
        error = null
        try {
            week = vm.repository.myWeek(start)
        } catch (e: Exception) {
            error = e.message ?: "Não foi possível carregar a escala. Confira a internet."
        } finally {
            loading = false
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Minha semana", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
                week?.let { Muted(rangeText(it)) }
            }
            IconButton(onClick = { week?.let { start = LocalDate.parse(it.from).minusDays(7).toString() } }, enabled = week != null && !loading) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Semana anterior", tint = Palette.Text)
            }
            IconButton(onClick = { week?.let { start = LocalDate.parse(it.from).plusDays(7).toString() } }, enabled = week != null && !loading) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Próxima semana", tint = Palette.Text)
            }
        }

        error?.let { Banner("Escala indisponível", it, Tone.Warning) }
        if (week == null && loading) Muted("Carregando a escala…")

        if (week?.hidden == true) {
            Banner("Escala ainda não lançada", "O gestor ainda não lançou a escala desta semana no aplicativo. Quando lançar, seus dias de trabalho e folgas aparecem aqui.", Tone.Info)
        }
        week?.takeIf { !it.hidden && it.changes.isNotEmpty() }?.let { w ->
            ChangesCard(w, saving = acknowledging) {
                acknowledging = true
                scope.launch {
                    try { week = vm.repository.acknowledgeWeek(w) } finally { acknowledging = false }
                }
            }
        }
        week?.takeIf { !it.hidden }?.let { w ->
            val changed = w.changes.map { it.day }.toSet()
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                w.days.forEachIndexed { i, d ->
                    val today = d.day == w.today
                    // Dia de trabalho em destaque (verde); folga apagada; hoje preenchido (com a borda grossa se for trabalho).
                    val bg = when {
                        today -> Palette.Primary
                        d.working -> Palette.PrimarySoft
                        d.absence -> Palette.WarningSoft
                        else -> Palette.Background
                    }
                    Column(
                        Modifier
                            .weight(1f)
                            .height(70.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(bg)
                            // Dia que o gestor mudou desde a última consulta: borda laranja até o "Entendi".
                            .border(
                                if (d.working || d.day in changed) 2.dp else 1.dp,
                                when {
                                    d.day in changed -> Palette.Warning
                                    d.working || today -> Palette.Primary
                                    else -> Palette.Border
                                },
                                RoundedCornerShape(16.dp),
                            ),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        val fg = when {
                            today -> Palette.contentOn(Palette.Primary)
                            d.working -> Palette.PrimaryDark
                            else -> Palette.Muted
                        }
                        Text(WEEKDAYS.getOrElse(i) { "" }, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = fg)
                        Text(d.day.takeLast(2).trimStart('0'), fontSize = 19.sp, fontWeight = FontWeight.Bold, color = fg)
                        // Sigla do dia como na escala da empresa (T1, F, FE...); sem sigla, o texto padrão.
                        Text(d.code ?: if (d.working) "Trab." else "Folga", fontSize = 10.sp, fontWeight = if (d.working || d.absence) FontWeight.Bold else FontWeight.Normal, color = fg, maxLines = 1)
                    }
                }
            }

            AppCard {
                w.days.forEachIndexed { i, d ->
                    // Turno da véspera que virou a meia-noite (ex.: 19:00–07:00): a madrugada aparece neste dia.
                    val carry = w.days.getOrNull(i - 1)?.takeIf { it.working }?.let { p ->
                        val s = minutes(p.shiftStart)
                        val e = minutes(p.shiftEnd)
                        if (s != null && e != null && e < s) e else null
                    }
                    DayLine(WEEKDAYS.getOrElse(i) { "" } + " " + d.day.takeLast(2).trimStart('0'), d, d.day == w.today, carry)
                }
                Row(Modifier.fillMaxWidth().padding(start = 62.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    listOf("00h", "06h", "12h", "18h", "24h").forEach { Text(it, fontSize = 10.sp, color = Palette.Muted) }
                }
            }

            // Legenda das siglas que aparecem na semana (as da empresa, com a descrição da legenda do portal).
            val siglas = w.days.mapNotNull { d -> d.code?.let { it to (d.codeLabel ?: if (d.working) d.shiftStart?.let { s -> "$s–${d.shiftEnd}" } else null) } }.distinctBy { it.first }
            if (siglas.isNotEmpty()) AppCard {
                Text("Siglas da semana", fontSize = 13.sp, color = Palette.Muted)
                siglas.forEach { (code, label) ->
                    val day = w.days.first { it.code == code }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 6.dp)) {
                        CodeBadge(code, day)
                        Text(label ?: if (day.working) "Trabalho" else "Folga", fontSize = 14.sp, color = Palette.Text)
                    }
                }
            }

            AppCard {
                Text("Horas na semana", fontSize = 13.sp, color = Palette.Muted)
                val over = w.hours > w.limit
                Text(
                    "${formatHours(w.hours)} de ${w.limit} h",
                    fontSize = 22.sp, fontWeight = FontWeight.Bold, color = if (over) Palette.Danger else Palette.Text,
                )
                // Sem contar folgas: numa 4x2 a semana pode ter 3 dias sem escala e isso parece "folga 3x na semana".
                val worked = w.days.count { it.working }
                Muted(
                    if (over) "Acima do limite da semana: fale com o gestor."
                    else listOfNotNull(
                        w.scale?.let { "Escala ${it.lowercase()}" },
                        "$worked ${if (worked == 1) "dia" else "dias"} de trabalho nesta semana",
                    ).joinToString(" · "),
                )
            }

            w.days.firstOrNull { it.day == w.today }?.notes?.takeIf { it.isNotBlank() }?.let { Banner("Recado da escala de hoje", it, Tone.Info) }
        }
    }
}

private fun rangeText(w: WeekSchedule): String {
    val from = LocalDate.parse(w.from)
    val to = LocalDate.parse(w.to)
    return "%02d/%02d a %02d/%02d".format(from.dayOfMonth, from.monthValue, to.dayOfMonth, to.monthValue)
}

private fun formatHours(h: Double): String = if (h % 1.0 == 0.0) "${h.toInt()} h" else "${"%.1f".format(h).replace('.', ',')} h"

/** "Sua escala mudou": o que o gestor mudou desde a última consulta, dia a dia (como era e como ficou). */
@Composable
private fun ChangesCard(w: WeekSchedule, saving: Boolean, onAcknowledge: () -> Unit) {
    AppCard(accent = Palette.Warning) {
        Text("Sua escala mudou", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
        Muted("Desde a sua última consulta, o gestor mudou ${if (w.changes.size == 1) "este dia" else "estes dias"}:")
        w.changes.forEach { c ->
            val i = w.days.indexOfFirst { it.day == c.day }
            val label = WEEKDAYS.getOrElse(i) { "" } + " " + c.day.takeLast(2).trimStart('0')
            Column(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                Text(label, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Palette.Text)
                Text("Era: ${c.before}", fontSize = 13.sp, color = Palette.Muted)
                Text("Agora: ${c.after}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Palette.Text)
            }
        }
        SecondaryButton("Entendi", onClick = onAcknowledge, loading = saving, enabled = !saving, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
    }
}

/** Sigla do dia num quadradinho com a cor do tipo: trabalho (verde), ausência (amarelo) ou folga (cinza). */
@Composable
private fun CodeBadge(code: String, d: WeekDay) {
    val bg = when {
        d.working -> Palette.PrimarySoft
        d.absence -> Palette.WarningSoft
        else -> Palette.Border
    }
    val fg = if (d.working) Palette.PrimaryDark else Palette.Text
    Box(Modifier.widthIn(min = 38.dp).clip(RoundedCornerShape(6.dp)).background(bg).padding(horizontal = 6.dp, vertical = 3.dp), contentAlignment = Alignment.Center) {
        Text(code, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = fg, maxLines = 1)
    }
}

@Composable
private fun DayLine(label: String, d: WeekDay, today: Boolean, carry: Int? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().height(46.dp)) {
        Text(label, fontSize = 13.sp, fontWeight = if (today) FontWeight.Bold else FontWeight.SemiBold, color = if (today) Palette.PrimaryDark else Palette.Text, modifier = Modifier.width(62.dp))
        BoxWithConstraints(Modifier.weight(1f).height(26.dp).clip(RoundedCornerShape(9.dp)).background(Palette.Background)) {
            val s = minutes(d.shiftStart)
            val e = minutes(d.shiftEnd)
            if (carry != null && carry > 0) {
                Box(Modifier.width(maxWidth * (carry / 1440f)).fillMaxHeight().clip(RoundedCornerShape(9.dp)).background(Palette.PrimarySoft))
            }
            when {
                !d.working && carry != null -> Text(
                    "Folga (fim do turno da véspera)", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Palette.Muted, maxLines = 1,
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 8.dp),
                )
                !d.working -> Box(Modifier.fillMaxSize().background(if (d.absence) Palette.WarningSoft else Palette.Border), contentAlignment = Alignment.CenterStart) {
                    // Ausência marcada (férias, atestado...) aparece com o nome; senão, a folga (com a descrição da empresa).
                    val text = listOfNotNull(d.code, d.codeLabel ?: if (d.absence) null else "Folga").distinct().joinToString(" · ").ifBlank { "Folga" }
                    Text(text, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (d.absence) Palette.Text else Palette.Muted, maxLines = 1, modifier = Modifier.padding(start = 8.dp))
                }
                s == null || e == null -> Box(Modifier.fillMaxSize().background(Palette.PrimarySoft), contentAlignment = Alignment.CenterStart) {
                    Text(d.vehicleLabel ?: "Escalado", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Palette.PrimaryDark, modifier = Modifier.padding(start = 8.dp))
                }
                else -> {
                    // Turno que vira a meia-noite: desenha até o fim do dia.
                    val end = if (e <= s) 24 * 60 else e
                    val left = maxWidth * (s / 1440f)
                    val width = maxWidth * ((end - s) / 1440f)
                    val text = listOfNotNull(d.code, "${d.shiftStart}–${d.shiftEnd}").joinToString(" · ")
                    // Barra curta (ou turno no fim do dia): o horário vai fora da barra, do lado com espaço, sem cortar.
                    val inside = width >= if (d.code != null) 110.dp else 84.dp
                    Box(
                        Modifier.offset(x = left).width(width).fillMaxHeight().clip(RoundedCornerShape(9.dp)).background(if (today) Palette.Primary else Palette.PrimarySoft),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        if (inside) Text(
                            text,
                            fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1,
                            color = if (today) Palette.contentOn(Palette.Primary) else Palette.PrimaryDark,
                            modifier = Modifier.padding(start = 6.dp),
                        )
                    }
                    if (!inside) {
                        val before = s >= 720
                        Box(
                            Modifier.offset(x = if (before) 0.dp else left + width).width(if (before) left else maxWidth - left - width).fillMaxHeight(),
                            contentAlignment = if (before) Alignment.CenterEnd else Alignment.CenterStart,
                        ) {
                            Text(text, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1, color = Palette.Text, modifier = Modifier.padding(horizontal = 4.dp))
                        }
                    }
                }
            }
        }
    }
}
