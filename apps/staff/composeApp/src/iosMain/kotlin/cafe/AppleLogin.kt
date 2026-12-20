@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class, androidx.compose.ui.ExperimentalComposeUiApi::class)

package cafe

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.UIKitInteropProperties
import androidx.compose.ui.viewinterop.UIKitView
import platform.UIKit.UIView

interface AppleLoginHost {
    fun create(fields: AppleLoginFields): UIView
    fun update(view: UIView, busy: Boolean, clear: Boolean)
    fun save(origin: String, account: String, password: String)
}

class AppleLoginFields internal constructor(
    val origin: String,
    private val change: (String, String, Boolean) -> Unit,
    private val signIn: () -> Unit,
) {
    val accountId = A11y.Account
    val passwordId = A11y.Password
    val accountHint = Copy.account
    val passwordHint = Copy.password
    val show = Copy.showPassword
    val hide = Copy.hidePassword
    val remember = Copy.rememberPassword
    val fill = Copy.fillPassword
    val forget = Copy.forgetPassword
    val unlock = Copy.unlockPassword
    val unavailable = Copy.passwordUnavailable
    val confirm = Copy.acknowledgePassword
    fun edited(account: String, password: String, remember: Boolean) = change(account, password, remember)
    fun submit() = signIn()
}

val applePasswordSaveFailure = Copy.passwordSaveFailure
val applePasswordAcknowledge = Copy.acknowledgePassword

fun installSessionVault(vault: SessionVault) {
    deviceSessionVault = vault
}

fun installAppleLogin(host: AppleLoginHost) {
    loginInputHost = object : LoginInputHost {
        @Composable override fun Fields(origin: String, busy: Boolean, clear: Boolean,
            changed: (String, String, Boolean) -> Unit, submit: () -> Unit) {
            val latestSubmit by rememberUpdatedState(submit)
            val latestChange by rememberUpdatedState(changed)
            val local = origin.startsWith("https:")
            UIKitView(
                factory = {
                    host.create(AppleLoginFields(origin, { name, password, save ->
                        latestChange(name, password, save)
                    }, { latestSubmit() }))
                },
                modifier = Modifier.fillMaxWidth().height(if (local) 174.dp else 126.dp),
                update = { host.update(it, busy, clear) },
                properties = UIKitInteropProperties(isNativeAccessibilityEnabled = true),
            )
        }

        override fun save(origin: String, account: String, password: String) =
            host.save(origin, account, password)
    }
}
