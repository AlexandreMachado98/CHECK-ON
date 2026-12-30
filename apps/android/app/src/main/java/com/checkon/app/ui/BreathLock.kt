package com.checkon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Air
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.BreathRules
import java.time.Instant

/**
 * Checklist só depois do bafômetro: com a empresa usando o teste e ele pendente (não feito ou vencido) ou bloqueado
 * (acima do limite, afastado), mostra o aviso no lugar da tela do checklist. Aprovado o teste, a tela volta sozinha.
 * Discreto: não mostra o resultado, só o que fazer.
 */
@Composable
fun BreathLock(vm: AppViewModel, onBreath: () -> Unit, content: @Composable () -> Unit) {
    val bootstrap by vm.bootstrap.collectAsState()
    val breathLog by vm.breathLog.collectAsState()
    val lock = BreathRules.checklistLock(bootstrap?.breath, breathLog, maxOf(rememberNow(), Instant.now()))
    if (lock == null) {
        content()
        return
    }
    val blocked = lock == BreathRules.State.BLOQUEADO
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Filled.Air, contentDescription = null, tint = if (blocked) Palette.Danger else Palette.Info, modifier = Modifier.padding(top = 24.dp).size(56.dp))
        Text(
            if (blocked) "Fale com o seu gestor antes do checklist" else "Primeiro o bafômetro",
            fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Palette.Text, textAlign = TextAlign.Center,
        )
        Text(
            if (blocked) "O checklist fica liberado quando o gestor liberar ou quando um novo teste for aprovado. Os detalhes estão na tela Bafômetro."
            else "A empresa pede o teste do bafômetro antes do checklist. Faça o teste e o checklist abre em seguida.",
            fontSize = 15.sp, lineHeight = 21.sp, color = Palette.Muted, textAlign = TextAlign.Center,
        )
        PrimaryButton(if (blocked) "Ver o bafômetro" else "Fazer o bafômetro", onClick = onBreath, icon = Icons.Filled.Air, danger = blocked)
    }
}
