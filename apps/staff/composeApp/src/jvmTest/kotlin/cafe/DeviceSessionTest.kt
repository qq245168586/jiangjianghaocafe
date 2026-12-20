package cafe

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.ktor.client.plugins.HttpSend
import io.ktor.client.plugins.plugin
import io.ktor.client.utils.HttpResponseReceived
import io.ktor.http.URLProtocol
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlin.test.*

private const val Origin = "https://staff.example.test"
private const val Refresh = "/api/v1/common/sessions/refresh"
private const val RefreshHeader = "X-Refresh-Token"
private const val Mode = "X-Session-Mode"
private const val UserData = """{"id":"owner","name":"Owner","role":"ADMIN"}"""

private class TestVault : SessionVault {
    private val saved = ConcurrentHashMap<String,String>()
    override fun read(origin: String) = saved[origin]
    override fun save(origin: String, value: String) { saved[origin] = value }
    override fun clear(origin: String) { saved.remove(origin) }
}

/** Only synthetic token markers go through this in-process loopback transport. */
private class DeviceServer : AutoCloseable {
    val transport = newTransport(StaffPlatform.ANDROID.userAgent("1.0"))
    val vault = TestVault()
    val api = StaffApi(Origin, transport, vault)
    private val pool = Executors.newFixedThreadPool(8)
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    private val probe = LoginProbe()
    private val grants = AtomicInteger()
    val rotations = AtomicInteger()
    val requests = ConcurrentLinkedQueue<String>()
    val revoked = ConcurrentLinkedQueue<String>()
    val failures = ConcurrentLinkedQueue<Throwable>()
    var refreshStatus = 200
    var rejectFirstRevoke = false
    var denyAll = false
    var badLogin = false
    var modeForWrite = 401
    var beforeRefresh: () -> Unit = {}

    init {
        server.executor = pool
        server.createContext("/") { exchange ->
            try { dispatch(exchange) }
            catch (e: Throwable) { failures.add(e); exchange.close() }
        }
        server.start()
        transport.plugin(HttpSend).intercept { request ->
            request.url.protocol = URLProtocol.HTTP
            request.url.host = "127.0.0.1"
            request.url.port = server.address.port
            execute(request)
        }
    }

    private fun dispatch(exchange: HttpExchange) = with(exchange) {
        val path = requestURI.path
        val credential = requestHeaders.getFirst("Authorization")
        val refresh = requestHeaders.getFirst(RefreshHeader)
        val mode = requestHeaders.getFirst(Mode)
        if (path != Refresh) check(refresh == null)
        fun reply(status: Int, body: String = """{"code":"UNAUTHORIZED"}""") {
            val bytes = body.toByteArray()
            sendResponseHeaders(status, bytes.size.toLong())
            responseBody.use { it.write(bytes) }
        }
        fun issue() {
            val id = grants.incrementAndGet()
            if (!badLogin) {
                responseHeaders.add("Authorization", "Bearer header.$id.access")
                responseHeaders.add(RefreshHeader, "rotate-$id")
            }
            reply(200, if (badLogin) """{"token":"ignored","user":$UserData}""" else """{"user":$UserData}""")
        }
        if (probe.challenge(this)) return@with
        if (path == StaffPaths.Login || path == Refresh) {
            check(mode == "app" && credential == null && requestMethod == "POST")
            check(requestHeaders.getFirst("Origin") == Origin)
            if (path == StaffPaths.Login) {
                probe.open(this)
                issue()
            } else {
                check(requestBody.readBytes().isEmpty())
                check(refresh == "rotate-" + grants.get())
                rotations.incrementAndGet()
                beforeRefresh()
                if (refreshStatus != 200) reply(refreshStatus) else issue()
            }
            return@with
        }
        check(mode == null)
        if (path == StaffPaths.CurrentSession) {
            check(requestMethod == "DELETE")
            revoked.add(checkNotNull(credential))
            reply(if (rejectFirstRevoke && revoked.size == 1) 401 else 200, "{}")
            return@with
        }
        requests.add(path)
        when {
            path == StaffPaths.read("msg") && modeForWrite == 500 -> reply(500, """{"code":"INVALID_STATUS"}""")
            path == StaffPaths.read("msg") && modeForWrite == 403 -> reply(403)
            denyAll || credential == "Bearer header.1.access" -> reply(401)
            credential != "Bearer header." + grants.get() + ".access" -> reply(401)
            path == StaffPaths.Profile -> reply(200, UserData)
            path == StaffPaths.read("msg") -> reply(200,"""{"id":"msg","state":"READ","version":1}""")
            path == StaffPaths.device("phone") -> {
                responseHeaders.add("X-Push-Transport","apns")
                reply(200,"""{"id":"phone","state":"BOUND","version":1}""")
            }
            else -> reply(200,"[]")
        }
    }

    override fun close() {
        transport.close()
        server.stop(0)
        pool.shutdownNow()
        failures.peek()?.let { throw it }
    }
}

class DeviceSessionTest {
    @Test fun sharedProtocolDoesNotDependOnNativeStorage() = runBlocking {
        val unavailable = object : SessionVault {
            override fun read(origin: String): String? = error("locked")
            override fun save(origin: String, value: String) = error("locked")
            override fun clear(origin: String) = error("locked")
        }
        for (storage in listOf(null, unavailable)) DeviceServer().use { f ->
            val app = StaffApi(Origin, f.transport, storage)
            assertNull(app.restore())
            val actor = app.login("owner", "secret")
            assertEquals(actor, app.profile())
            assertEquals(1, f.rotations.get())
            app.signOut()
            withTimeout(3_000) { while (f.revoked.isEmpty()) delay(10) }
            assertNull(app.restore())
        }
    }

    @Test fun logoutAfterServerRestartRevokesOnlyTheCapturedGrant() = runBlocking {
        DeviceServer().use { f ->
            f.rejectFirstRevoke = true
            f.api.login("owner","secret")
            f.api.signOut()
            assertNull(f.vault.read(Origin))
            withTimeout(3_000) { while (f.revoked.size < 2) delay(10) }
            assertEquals(listOf("Bearer header.1.access","Bearer header.2.access"), f.revoked.toList())
            assertEquals(1, f.rotations.get())
            assertNull(f.vault.read(Origin))
            assertNull(f.api.restore())
        }
    }

    @Test fun appModeOnLocalGoRotatesAndRevokesWithoutPersistingLoopback() {
        val origin = System.getenv("CAFE_TEST_API").orEmpty()
        org.junit.Assume.assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val http = newTransport(StaffPlatform.HARMONY.userAgent("1.0"))
            val vault = TestVault()
            val token = CompletableDeferred<String>()
            val revoked = CompletableDeferred<Boolean>()
            http.monitor.subscribe(HttpResponseReceived) { response ->
                when (response.call.request.url.encodedPath) {
                    StaffPaths.Login -> response.headers[RefreshHeader]?.let { token.complete(it) }
                    StaffPaths.CurrentSession -> revoked.complete(response.status.value in 200..299)
                }
            }
            try {
                val app = StaffApi(origin, http, vault)
                val actor = app.login("orders", checkNotNull(System.getenv("CAFE_ORDER_PASSWORD")))
                assertNull(vault.read(origin))
                assertNull(app.management)
                assertTrue(app.load().customers.isEmpty())
                val mode = DeviceSessions(origin, http, vault)
                val first = withTimeout(2_000) { token.await() }
                val rotated = mode.rotate(first)
                assertEquals(actor,rotated.user)
                assertTrue(rotated.access.count { it == '.' } == 4)
                val current = checkNotNull(rotated.refresh)
                assertTrue(first != current)
                assertEquals(Errors.Auth, assertFailsWith<ApiException> { mode.rotate(first) }.code)
                app.signOut()
                assertTrue(withTimeout(2_000) { revoked.await() })
                assertEquals(Errors.Auth, assertFailsWith<ApiException> { mode.rotate(current) }.code)
            } finally { http.close() }
        }
    }

    @Test fun controllerReopensWorkspaceWithoutAnotherPassword() = runBlocking {
        DeviceServer().use { f ->
            val actor = f.api.login("owner","secret")
            val app = StaffApi(Origin, f.transport, f.vault)
            val controller = WorkspaceController(app, this, Origin)
            controller.restore()
            withTimeout(3_000) { while (controller.busy) delay(10) }
            assertTrue(controller.loaded)
            assertFalse(controller.restoring)
            assertEquals(actor,controller.user)
            controller.signOut()
            assertNull(controller.user)
            assertNull(f.vault.read(Origin))
        }
    }

    @Test fun savedRefreshIsOriginScopedRotatesAndRevokes() = runBlocking {
        DeviceServer().use { f ->
            val user = f.api.login("owner", "secret")
            assertEquals("rotate-1",f.vault.read(Origin))
            assertNull(StaffApi("https://other.example.test", f.transport, f.vault).restore())
            val reopened = StaffApi(Origin, f.transport, f.vault)
            assertEquals(user, reopened.restore())
            assertEquals("rotate-2",f.vault.read(Origin))
            assertEquals(user,reopened.profile())
            reopened.signOut()
            assertNull(f.vault.read(Origin))
            withTimeout(2_000) { while (f.revoked.isEmpty()) delay(10) }
            assertEquals("Bearer header.2.access", f.revoked.poll())
            assertNull(reopened.restore())
        }
    }

    @Test fun snapshotMergesRefreshAndKeepsPushHandle() = runBlocking {
        DeviceServer().use { f ->
            f.api.login("owner","secret")
            val manager = assertNotNull(f.api.management)
            f.api.load()
            assertEquals(1, f.rotations.get())
            assertSame(manager,f.api.management)
            assertTrue(manager.bind(PushDevice("phone","ios","synthetic")))
            assertTrue(manager.categories().isEmpty())
            assertEquals(1,f.rotations.get())
        }
    }

    @Test fun writeRetriesOnlySingleUnauthorizedAndRejectsStaleHandle() = runBlocking {
        DeviceServer().use { f ->
            f.api.login("owner","secret")
            val manager = assertNotNull(f.api.management)
            for (status in listOf(500,403)) {
                f.modeForWrite = status
                assertFailsWith<ApiException> { f.api.markRead("msg") }
                assertEquals(1, f.requests.size)
                assertEquals(0, f.rotations.get())
                f.requests.clear()
            }
            f.modeForWrite = 401
            f.api.markRead("msg")
            assertEquals(2,f.requests.size)
            assertEquals(1,f.rotations.get())
            f.denyAll = true
            assertFailsWith<ApiException> { f.api.profile() }
            assertEquals(2,f.rotations.get())
            assertNull(f.vault.read(Origin))
            assertFailsWith<ApiException> { manager.categories() }
            assertNull(f.api.management)
        }
    }

    @Test fun definitiveRejectionClearsOnlyRefreshButTemporaryErrorsRetainIt() = runBlocking {
        DeviceServer().use { f ->
            f.badLogin = true
            assertFailsWith<ApiException> { f.api.login("owner","secret") }
            assertNull(f.vault.read(Origin))
            f.badLogin = false
            f.api.login("owner","secret")
            val reopened = StaffApi(Origin, f.transport, f.vault)
            f.refreshStatus = 503
            assertFails { reopened.restore() }
            assertNotNull(f.vault.read(Origin))
            f.refreshStatus = 401
            assertNull(reopened.restore())
            assertNull(f.vault.read(Origin))
        }
    }

    @Test fun logoutDuringRefreshCannotRestoreOrRewriteTheVault() = runBlocking {
        DeviceServer().use { f ->
            f.api.login("owner","secret")
            val entered = CompletableDeferred<Unit>()
            val resume = java.util.concurrent.CountDownLatch(1)
            f.beforeRefresh = {
                entered.complete(Unit)
                resume.await(4, java.util.concurrent.TimeUnit.SECONDS)
            }
            val pending = async { runCatching { f.api.profile() } }
            withTimeout(3_000) { entered.await() }
            f.api.signOut()
            resume.countDown()
            assertTrue(pending.await().isFailure)
            assertNull(f.api.management)
            assertNull(f.vault.read(Origin))
        }
    }
}
