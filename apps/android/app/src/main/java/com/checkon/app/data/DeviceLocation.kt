package com.checkon.app.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/** Localização do celular, sempre "melhor esforço": sem permissão, sem sinal ou demorando, segue sem ela. */
object DeviceLocation {
    fun hasPermission(context: Context) =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** Última localização conhecida do celular, até [maxAgeMs] atrás. Sem permissão ou sem sinal: null. */
    @SuppressLint("MissingPermission")
    fun last(context: Context, maxAgeMs: Long = 30 * 60 * 1000): Location? {
        if (!hasPermission(context)) return null
        val manager = context.getSystemService(LocationManager::class.java) ?: return null
        val limit = System.currentTimeMillis() - maxAgeMs
        return runCatching {
            manager.getProviders(true)
                .mapNotNull { manager.getLastKnownLocation(it) }
                .filter { it.time >= limit }
                .maxByOrNull { it.time }
        }.getOrNull()
    }

    /**
     * Ponto de agora (saída ou chegada da rota): pede uma leitura nova por até [timeoutMs] (Android 11+); sem ela, usa a
     * última conhecida de até 5 minutos. Nunca segura o motorista mais que isso.
     */
    @SuppressLint("MissingPermission")
    suspend fun current(context: Context, timeoutMs: Long = 4_000): Location? {
        if (!hasPermission(context)) return null
        val manager = context.getSystemService(LocationManager::class.java) ?: return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val provider = listOf(LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
                .firstOrNull { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
            if (provider != null) {
                val fresh = withTimeoutOrNull(timeoutMs) {
                    suspendCancellableCoroutine<Location?> { cont ->
                        val signal = CancellationSignal()
                        cont.invokeOnCancellation { signal.cancel() }
                        runCatching {
                            manager.getCurrentLocation(provider, signal, context.mainExecutor) { location -> if (cont.isActive) cont.resume(location) }
                        }.onFailure { if (cont.isActive) cont.resume(null) }
                    }
                }
                if (fresh != null) return fresh
            }
        }
        return last(context, maxAgeMs = 5 * 60 * 1000)
    }
}
