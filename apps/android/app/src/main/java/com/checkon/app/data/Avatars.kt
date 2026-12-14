package com.checkon.app.data

import kotlinx.serialization.Serializable

/** Emojis de perfil (a mesma lista da API e do portal). Nada de foto: sem dados sensíveis. */
val AVATARS = listOf(
    "🙂", "😎", "🤠", "🧔", "👷", "👨‍🔧", "👩‍🔧", "🧑‍💼",
    "🚚", "🚛", "🚐", "🚗", "🛻", "🚜", "🏍️", "🚌",
    "🦁", "🐯", "🐺", "🦅", "🐻", "🐴", "🐶", "🐱",
    "⚽", "🎸", "⭐", "🔥", "⚡", "🌵", "☀️", "🌙",
)

/** Iniciais do nome (primeiro e último), quando a pessoa ainda não escolheu um emoji. */
fun initials(name: String?): String {
    val parts = name.orEmpty().trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (parts.isEmpty()) return "?"
    val last = if (parts.size > 1) parts.last().take(1) else ""
    return (parts.first().take(1) + last).uppercase()
}

@Serializable
data class AvatarPayload(val avatar: String?)
