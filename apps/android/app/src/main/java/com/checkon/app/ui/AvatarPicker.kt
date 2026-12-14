package com.checkon.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.checkon.app.data.AVATARS
import com.checkon.app.data.initials

/** Emoji de perfil, ou as iniciais quando a pessoa ainda não escolheu. */
@Composable
fun AvatarBadge(emoji: String?, name: String?, size: Dp = 44.dp, onClick: (() -> Unit)? = null) {
    val base = Modifier.size(size).background(Palette.PrimarySoft, CircleShape).border(1.dp, Palette.Border, CircleShape)
    Box(
        (if (onClick != null) base.clickable(onClick = onClick) else base).semantics { contentDescription = "Seu emoji de perfil. Toque para trocar." },
        contentAlignment = Alignment.Center,
    ) {
        if (emoji != null) Text(emoji, fontSize = (size.value * 0.55f).sp)
        else Text(initials(name), fontSize = (size.value * 0.36f).sp, fontWeight = FontWeight.Bold, color = Palette.PrimaryDark)
    }
}

/** Escolha do emoji de perfil (o mesmo aparece no portal e no crachá). */
@Composable
fun AvatarPickerDialog(current: String?, name: String?, busy: Boolean, error: String?, onPick: (String?) -> Unit, onDismiss: () -> Unit) {
    val options: List<String?> = listOf<String?>(null) + AVATARS
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Seu emoji de perfil") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Muted("Aparece no app, no portal e no crachá, no lugar de foto.")
                options.chunked(6).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        row.forEach { option ->
                            val selected = option == current
                            Box(
                                Modifier
                                    .weight(1f)
                                    .aspectRatio(1f)
                                    .background(if (selected) Palette.PrimarySoft else Palette.Surface, RoundedCornerShape(10.dp))
                                    .border(if (selected) 2.dp else 1.dp, if (selected) Palette.Primary else Palette.Border, RoundedCornerShape(10.dp))
                                    .clickable(enabled = !busy) { onPick(option) }
                                    .semantics { contentDescription = option ?: "Sem emoji, mostrar as iniciais" },
                                contentAlignment = Alignment.Center,
                            ) {
                                if (option != null) Text(option, fontSize = 22.sp)
                                else Text(initials(name), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Palette.PrimaryDark)
                            }
                        }
                        repeat(6 - row.size) { Box(Modifier.weight(1f)) }
                    }
                }
                error?.let { Text(it, color = Palette.Danger, fontSize = 13.sp) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Fechar") } },
    )
}
