package nl.boschtv.tv.data

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.*
import nl.boschtv.tv.App
import nl.boschtv.tv.R
import nl.boschtv.tv.player.LiveActivity
import java.util.concurrent.TimeUnit

object LiveReminder {
    fun id(profile: Long, event: LiveHighlight) = "live-reminder:$profile:${LiveChannels.key(event.channel)}:${event.programme.start}"
    fun set(context: Context, profile: Long, event: LiveHighlight) {
        val p = event.programme
        val request = OneTimeWorkRequestBuilder<LiveReminderWorker>()
            .setInitialDelay((p.start - System.currentTimeMillis()).coerceAtLeast(0), TimeUnit.MILLISECONDS)
            .setInputData(workDataOf("profile" to profile, "name" to LiveChannels.key(event.channel), "guide" to event.channel.epgId.orEmpty(), "title" to p.title, "stop" to p.stop))
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(id(profile, event), ExistingWorkPolicy.REPLACE, request)
    }
}

class LiveReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        if (System.currentTimeMillis() >= inputData.getLong("stop", 0)) return Result.success()
        val c = (applicationContext as App).container
        if (c.profiles.id() != inputData.getLong("profile", -1)) return Result.success()
        val all = c.db.channels().all()
        val name = inputData.getString("name").orEmpty()
        val guide = inputData.getString("guide").orEmpty()
        val matches = all.filter { guide.isNotBlank() && it.epgId == guide }.ifEmpty { all.filter { LiveChannels.key(it) == name } }
        val bundles = LiveChannels.bundles(matches)
        if (bundles.size != 1) return Result.success()
        val ch = LiveChannels.variants(bundles.first()).first()
        val manager = applicationContext.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("live-reminders", applicationContext.getString(R.string.tv_guide), NotificationManager.IMPORTANCE_HIGH))
        if (!NotificationManagerCompat.from(applicationContext).areNotificationsEnabled()) return Result.success()
        val notificationId = id.hashCode()
        val intent = Intent(applicationContext, LiveActivity::class.java).putExtra("stationName", LiveChannels.key(ch)).putExtra("stationGuide", ch.epgId.orEmpty())
        val tap = PendingIntent.getActivity(applicationContext, notificationId, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(applicationContext, "live-reminders")
            .setSmallIcon(R.drawable.ic_logo).setContentTitle(inputData.getString("title"))
            .setContentText(LiveChannels.name(ch.name)).setContentIntent(tap).setAutoCancel(true)
            .setTimeoutAfter((inputData.getLong("stop", 0) - System.currentTimeMillis()).coerceAtLeast(1))
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).build()
        try { manager.notify(notificationId, notification) } catch (_: SecurityException) { }
        return Result.success()
    }
}
