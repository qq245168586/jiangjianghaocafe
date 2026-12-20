package cafe

import cn.yuroast.staff.BuildConfig

internal actual fun platformUserAgent(): String? = StaffPlatform.ANDROID.userAgent(BuildConfig.VERSION_NAME)
