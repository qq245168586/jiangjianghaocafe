package cafe

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import cn.yuroast.staff.R

private const val OrderChannel = "staff-new-order"
private const val NoticeKey = "staff.notification.message"
private const val PermissionPrompt = "staff.notification.prompt"
private const val RequestCode = 0
private const val NoticeId = 1

internal class AndroidNotifications(private val activity: ComponentActivity) : NotificationHost {
    private val manager = checkNotNull(activity.getSystemService(NotificationManager::class.java))
    private val preferences = activity.getPreferences(Context.MODE_PRIVATE)
    private val ask = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { refresh() }

    private fun allowed() = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    override fun refresh() {
        val promptNeeded = !allowed() && !preferences.getBoolean(PermissionPrompt, false)
        val channelDisabled = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            manager.getNotificationChannel(OrderChannel)?.importance == NotificationManager.IMPORTANCE_NONE
        NotificationBridge.authorize(when {
            promptNeeded -> NotificationPermission.UNKNOWN
            allowed() && manager.areNotificationsEnabled() && !channelDisabled -> NotificationPermission.GRANTED
            else -> NotificationPermission.DENIED
        })
    }

    override fun request() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !allowed() &&
            (!preferences.getBoolean(PermissionPrompt, false) ||
                activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            preferences.edit().putBoolean(PermissionPrompt, true).apply()
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        refresh()
        if (NotificationBridge.permission.value == NotificationPermission.DENIED) {
            val settings = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}"))
            if (settings.resolveActivity(activity.packageManager) != null) activity.startActivity(settings)
        }
    }

    fun accept(intent: Intent) {
        val key = intent.getStringExtra(NoticeKey) ?: return
        intent.removeExtra(NoticeKey)
        NotificationBridge.tap(key)
    }

    @Suppress("DEPRECATION")
    override fun show(messageId: String, title: String, body: String) {
        if (!allowed()) return refresh()
        val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val label = activity.getString(R.string.order_notifications)
            manager.createNotificationChannel(NotificationChannel(OrderChannel, label, NotificationManager.IMPORTANCE_HIGH))
            Notification.Builder(activity, OrderChannel)
        } else Notification.Builder(activity).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL)
        val route = Intent(activity, MainActivity::class.java)
            .setAction(OrderChannel + messageId)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(NoticeKey, messageId)
        val tap = PendingIntent.getActivity(activity, RequestCode, route,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notice = notification.setContentTitle(title).setContentText(body)
            .setSmallIcon(R.drawable.ic_bean).setAutoCancel(true).setContentIntent(tap)
            .setVisibility(Notification.VISIBILITY_PRIVATE).build()
        try {
            manager.notify(messageId, NoticeId, notice)
        } catch (_: SecurityException) {
            refresh()
        }
    }

    override fun clear() { manager.cancelAll() }
}
