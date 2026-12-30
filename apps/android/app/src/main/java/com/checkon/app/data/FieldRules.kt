package com.checkon.app.data

import java.time.Instant
import java.util.UUID

/** Relato de avaria e abastecimento: regras puras (sem Android), testadas no JVM. Quem decide é a API. */
object FieldRules {
    const val AVARIA = "AVARIA"
    const val ABASTECIMENTO = "ABASTECIMENTO"
    const val BAFOMETRO = "BAFOMETRO"
    const val MAX_PHOTOS = 3
    const val MAX_DESCRIPTION = 1000

    /** Tipos de avaria (mesmos códigos da API). */
    val CATEGORIES = linkedMapOf(
        "PNEU" to "Pneu",
        "FREIO" to "Freio",
        "ELETRICA" to "Luz no painel / parte elétrica",
        "MECANICA" to "Motor / mecânica",
        "LATARIA" to "Lataria / batida",
        "VIDRO" to "Vidro / retrovisor",
        "OUTRO" to "Outro problema",
    )

    /** Combustíveis (mesmos códigos da API). */
    val FUEL_TYPES = linkedMapOf(
        "DIESEL_S10" to "Diesel S10",
        "DIESEL" to "Diesel",
        "GASOLINA" to "Gasolina",
        "ETANOL" to "Etanol",
        "GNV" to "GNV",
        "ARLA" to "Arla 32",
    )

    /** "45,5" ou "45.5" vira 45.5; "1.234,56" vira 1234.56. Texto que não é número: null. */
    fun parseDecimal(text: String): Double? {
        val clean = text.trim().replace(" ", "")
        if (clean.isEmpty()) return null
        val normalized = if (clean.contains(',')) clean.replace(".", "").replace(',', '.') else clean
        return normalized.toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 }
    }

    fun damageProblem(vehicle: Vehicle?, category: String?, description: String, canRun: Boolean?): String? = when {
        vehicle == null -> "Escolha o veículo."
        category == null -> "Escolha o tipo do problema."
        description.trim().length < 3 -> "Descreva o problema."
        canRun == null -> "Responda se o veículo pode continuar rodando."
        else -> null
    }

    /** Preço por litro fora da faixa de combustível no Brasil (R$ 2 a R$ 15): provável número digitado errado. Só avisa. */
    fun oddPricePerLiter(cost: Double, liters: Double): Boolean = liters > 0 && (cost / liters < 2.0 || cost / liters > 15.0)

    fun fuelProblem(vehicle: Vehicle?, km: Int?, liters: Double?, cost: Double?, costText: String): String? = when {
        vehicle == null -> "Escolha o veículo."
        km == null -> "Informe o km do painel."
        liters == null || liters < 0.1 -> "Informe os litros abastecidos."
        liters > 2000 -> "Litros acima do possível. Confira o número."
        costText.isNotBlank() && cost == null -> "Valor inválido. Use só números (ex.: 280,40)."
        cost != null && cost > 100_000 -> "Valor alto demais. Confira o número."
        else -> null
    }

    fun damage(vehicle: Vehicle, category: String, description: String, canRun: Boolean, photos: List<String>, now: Instant, clientId: String = UUID.randomUUID().toString()) =
        FieldReport(
            clientId = clientId,
            kind = AVARIA,
            vehicleId = vehicle.id,
            vehicleLabel = vehicle.label,
            createdAt = now.toString(),
            category = category,
            description = description.replace(Regex("\\s+"), " ").trim().take(MAX_DESCRIPTION),
            canRun = canRun,
            localPhotos = photos.take(MAX_PHOTOS),
        )

    fun fuel(vehicle: Vehicle, km: Int, liters: Double, cost: Double?, fuelType: String?, station: String, fullTank: Boolean, photo: String?, now: Instant, clientId: String = UUID.randomUUID().toString()) =
        FieldReport(
            clientId = clientId,
            kind = ABASTECIMENTO,
            vehicleId = vehicle.id,
            vehicleLabel = vehicle.label,
            createdAt = now.toString(),
            odometerKm = km,
            liters = liters,
            totalCost = cost,
            fuelType = fuelType,
            station = station.replace(Regex("\\s+"), " ").trim().take(120).ifEmpty { null },
            fullTank = fullTank,
            localPhotos = listOfNotNull(photo),
        )

    /** Para enviar: os que o servidor ainda não recusou. */
    fun pending(items: List<FieldReport>): List<FieldReport> = items.filter { it.error == null }

    /** Fotos que ainda faltam subir. */
    fun photosToUpload(item: FieldReport): List<String> = item.localPhotos.filter { it !in item.uploaded }

    fun damagePayload(item: FieldReport) = DamageReportPayload(
        clientId = item.clientId,
        vehicleId = item.vehicleId,
        category = item.category ?: "OUTRO",
        description = item.description ?: "",
        canRun = item.canRun ?: true,
        photoUrls = item.localPhotos.mapNotNull { item.uploaded[it] },
        reportedAt = item.createdAt,
    )

    fun fuelPayload(item: FieldReport) = FuelRecordPayload(
        clientId = item.clientId,
        vehicleId = item.vehicleId,
        odometerKm = item.odometerKm ?: 0,
        liters = item.liters ?: 0.0,
        totalCost = item.totalCost,
        fuelType = item.fuelType,
        station = item.station,
        fullTank = item.fullTank,
        photoUrl = item.localPhotos.firstOrNull()?.let { item.uploaded[it] },
        filledAt = item.createdAt,
    )

    /** "Pneu" para avaria, "45,5 L" para abastecimento: a linha da fila de envio. */
    fun title(item: FieldReport): String = when (item.kind) {
        AVARIA -> "Avaria: ${CATEGORIES[item.category] ?: "Outro problema"}"
        // Sem o resultado: a tela inicial pode ser vista por outras pessoas.
        BAFOMETRO -> "Bafômetro"
        else -> "Abastecimento: ${"%.2f".format(java.util.Locale.forLanguageTag("pt-BR"), item.liters ?: 0.0)} L"
    }
}
