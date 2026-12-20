package cafe

import io.ktor.client.HttpClient
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlin.time.TimeSource

/** Only refresh credentials are accepted by the platform vault. */
interface SessionVault {
    fun read(origin: String): String?
    fun save(origin: String, value: String)
    fun clear(origin: String)
}

internal var deviceSessionVault: SessionVault? = null
private const val ModeHeader = "X-Session-Mode"
private const val AppMode = "app"
private const val RefreshHeader = "X-Refresh-Token"
private const val Bearer = "Bearer "
private const val RetryDelayMs = 2_000L
private val HeaderValue = Regex("""[a-zA-Z0-9_.~+/=-]+""")

@Serializable private class DeviceUser(val user: User)

/** Each rotation issues a distinct object even if the user remains unchanged. */
internal class Grant(val user: User, val access: String, val refresh: String) {
    override fun toString() = Copy.masked
}

/** One renewal per captured grant, including the parallel requests in a workspace snapshot. */
internal class RenewalGate {
    private val mutex = Mutex()
    private var failedAt: TimeSource.Monotonic.ValueTimeMark? = null

    suspend fun run(block: suspend () -> Grant): Grant = mutex.withLock {
        check(failedAt?.elapsedNow()?.inWholeMilliseconds?.let { it >= RetryDelayMs } != false)
        // If a product image scrolls out of view, finish storing the rotated token anyway.
        // The original caller remains cancellable and must recheck the current session.
        withContext(NonCancellable) {
            try { block() }
            catch (e: Exception) {
                if (e !is ApiException) failedAt = TimeSource.Monotonic.markNow()
                throw e
            }
        }
    }
}

internal class DeviceSessions(
    private val origin: String, private val http: HttpClient, vault: SessionVault?,
) {
    // The vault only extends a session across process launches. A missing or
    // locked vault must never change the protocol or cause plaintext storage.
    private val store = vault?.takeIf { origin.startsWith("https:") }

    private inline fun <T> withStore(action: SessionVault.() -> T): T? =
        try { store?.action() } catch (_: Exception) { null }

    fun stored() = withStore { read(origin) }?.takeIf(HeaderValue::matches)
    fun remember(grant: Grant) { withStore { save(origin, grant.refresh) } }
    fun forget() { withStore { clear(origin) } }

    suspend fun login(body: String) = issue(StaffPaths.Login, body, null)
    suspend fun rotate(previous: String) = issue(StaffPaths.Refresh, null, previous)

    private suspend fun issue(path: String, envelope: String?, previous: String?): Grant {
        val response = http.post(origin + path) {
            writeOrigin(origin)
            header(ModeHeader, AppMode)
            if (envelope != null) {
                contentType(ContentType.Application.Json)
                setBody(envelope)
            }
            if (previous != null) header(RefreshHeader, previous)
        }
        val payload = response.bodyAsText()
        when (response.status) {
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden -> throw ApiException(Errors.Auth)
            HttpStatusCode.BadRequest -> throw ApiException(Errors.Invalid)
            else -> check(response.status.isSuccess())
        }
        val auth = response.headers.getAll(HttpHeaders.Authorization)?.singleOrNull()
        val refresh = response.headers.getAll(RefreshHeader)?.singleOrNull()
        if (auth == null || !auth.startsWith(Bearer) || refresh == null || refresh == previous ||
            !HeaderValue.matches(refresh) || !HeaderValue.matches(auth.removePrefix(Bearer))) {
            throw ApiException(Errors.Auth)
        }
        val user = Json.decodeFromString<DeviceUser>(payload).user
        return Grant(user, auth.removePrefix(Bearer), refresh)
    }
}
