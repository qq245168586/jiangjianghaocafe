package cafe

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent

class MainActivity : ComponentActivity() {
    private lateinit var notifications: AndroidNotifications

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        deviceSessionVault = AndroidSessionVault(applicationContext)
        installStaffFiles(this)
        notifications = AndroidNotifications(this)
        NotificationBridge.attach(notifications)
        if (savedInstanceState == null) notifications.accept(intent)
        setContent { App() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        notifications.accept(intent)
    }

    override fun onResume() {
        super.onResume()
        NotificationBridge.resume()
    }

    override fun onDestroy() {
        NotificationBridge.detach(notifications)
        super.onDestroy()
    }
}
