package com.checkon.app.sync

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.checkon.app.CheckOnApp
import com.checkon.app.MainActivity
import com.checkon.app.R
import com.checkon.app.data.LocalAlert
import com.checkon.app.data.ManagerRules
import com.checkon.app.data.NotifyRules
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * Avisos no celular, de hora em hora, mesmo com o app fechado: rota esquecida aberta, veículo em uso sem checklist
 * hoje (funcionam sem internet) e NC aberta ou resolvida nos veículos que o motorista usa (quando há internet).
 * Sem Firebase: o próprio celular consulta. Cada aviso aparece uma vez só.
 */
class AlertsWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repository = (applicationContext as CheckOnApp).repository
        val userId = repository.currentUserId() ?: return Result.success()
        val prefs = applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val shownKey = "shown:$userId"
        val sinceKey = "since:$userId"
        val shown = prefs.getString(shownKey, "").orEmpty().split('\n').filter { it.isNotBlank() }

        val alerts = mutableListOf<LocalAlert>()
        try {
            alerts += repository.localAlerts(Instant.now(), ZoneId.systemDefault())
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // Arquivo ilegível ou sem espaço: tenta na próxima hora.
        }
        try {
            val response = repository.serverAlerts(prefs.getString(sinceKey, null))
            alerts += response.items.map(NotifyRules::fromServer)
            prefs.edit().putString(sinceKey, response.serverTime).apply()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // Sem internet ou sessão encerrada: os avisos de NC ficam para a próxima consulta (o "desde" não avança).
        }

        // Gestão: NC grave nova, trabalho fora da escala esperando resposta e rota esquecida aberta da equipe.
        val managerSinceKey = "gsince:$userId"
        try {
            repository.managerAlerts(prefs.getString(managerSinceKey, null))?.let { response ->
                alerts += response.items.map(ManagerRules::toLocalAlert)
                prefs.edit().putString(managerSinceKey, response.serverTime).apply()
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // Sem internet: tenta na próxima hora (o "desde" não avança).
        }

        val fresh = NotifyRules.fresh(alerts, shown.toSet())
        val delivered = fresh.filter { show(applicationContext, it) }
        if (delivered.isNotEmpty()) {
            prefs.edit().putString(shownKey, NotifyRules.remember(shown, delivered.map { it.key }).joinToString("\n")).apply()
        }
        return Result.success()
    }

    companion object {
        private const val PREFS = "checkon.alerts"
        const val CHANNEL = "avisos"

        /** Agenda a consulta de hora em hora (não duplica se já estiver agendada). */
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<AlertsWorker>(1, TimeUnit.HOURS).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("checkon-alerts", ExistingPeriodicWorkPolicy.KEEP, request)
        }

        /** Canal dos avisos (Android 8+): o motorista pode silenciar nas configurações do celular. */
        fun createChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val channel = NotificationChannel(CHANNEL, "Avisos da operação", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Rota esquecida aberta, checklist pendente e não conformidades. Para gestores: NC grave, trabalho fora da escala e rotas esquecidas da equipe."
            }
            context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }

        /** Mostra o aviso; false se o Android não deixou (permissão negada ou avisos desligados). */
        fun show(context: Context, alert: LocalAlert): Boolean {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                return false
            }
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled()) return false
            createChannel(context)
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val notification = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(alert.title)
                .setContentText(alert.text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(alert.text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            return try {
                manager.notify(alert.key.hashCode(), notification)
                true
            } catch (_: SecurityException) {
                false
            }
        }
    }
}
