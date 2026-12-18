package cafe

import androidx.compose.ui.window.ComposeArkUIViewController
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.coroutines.initMainHandler
import kotlin.experimental.ExperimentalNativeApi
import platform.ArkTS.ArkTS_Napi_NativeModule.napi_env
import platform.ArkTS.ArkTS_Napi_NativeModule.napi_value

@OptIn(ExperimentalForeignApi::class, ExperimentalNativeApi::class)
@CName("CafeController")
fun CafeController(env: napi_env): napi_value {
    initMainHandler(env)
    return ComposeArkUIViewController(env) { App() }
}
