package cafe

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.ktor.client.plugins.HttpSend
import io.ktor.client.plugins.plugin
import io.ktor.http.URLProtocol
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlin.test.*

class PrivacyTest {
    private fun HttpExchange.issue(token: String): String {
        check(requestHeaders.getFirst("X-Session-Mode") == "app")
        responseHeaders.add("Authorization", "Bearer $token")
        responseHeaders.add("X-Refresh-Token", "refresh-$token")
        return """{"user":{"id":"a","name":"A","role":"ADMIN"}}"""
    }

    private val source = File("src/commonMain/kotlin/cafe")
    @Test fun messagesComeOnlyFromResources() {
        val inline = Regex("[\\p{IsHan}]")
        val offenders = source.walk().filter { it.extension == "kt" && inline.containsMatchIn(it.readText()) }
            .map { it.name }.toList()
        assertTrue(offenders.isEmpty(), offenders.toString())
    }

    @Test fun sensitiveDraftNeverGoesToSavedState() {
        assertFalse(source.resolve("Registration.kt").readText().contains("rememberSaveable"))
    }

    @Test fun delayedHttpLoginCannotRestoreOrOverwriteActiveToken() {
        for (loginAgain in listOf(false, true)) runBlocking {
            val entered = CompletableDeferred<Unit>()
            val resume = CountDownLatch(1)
            val credential = CompletableDeferred<String?>()
            val revoked = CompletableDeferred<String?>()
            val threads = Executors.newFixedThreadPool(3)
            val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
            server.executor = threads
            val probe = LoginProbe()
            server.createContext("/") { exchange ->
                if (probe.challenge(exchange)) return@createContext
                val login = exchange.requestURI.path == StaffPaths.Login
                val slow = login && probe.open(exchange).password == "slow"
                if (slow) {
                    entered.complete(Unit)
                    resume.await(10, TimeUnit.SECONDS)
                }
                if (exchange.requestMethod == "GET") credential.complete(exchange.requestHeaders.getFirst("Authorization"))
                if (exchange.requestMethod == "DELETE") revoked.complete(exchange.requestHeaders.getFirst("Authorization"))
                val token = if (slow) "old" else "new"
                val body = if (login) exchange.issue(token)
                    else """{"code":"UNAUTHORIZED"}"""
                val bytes = body.toByteArray()
                exchange.sendResponseHeaders(if (login) 200 else 401, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            server.start()
            val transport = newTransport()
            try {
                val client = StaffApi("http://127.0.0.1:${server.address.port}", transport)
                val first = async { client.login("a", "slow") }
                withTimeout(5_000) { entered.await() }
                client.signOut()
                if (loginAgain) client.login("b", "fresh")
                resume.countDown()
                first.join()
                assertFailsWith<ApiException> { client.detail("example") }
                assertEquals(if (loginAgain) "Bearer new" else null, credential.await())
                assertTrue(first.isCancelled)
                assertEquals("Bearer old", withTimeout(5_000) { revoked.await() })
            } finally {
                resume.countDown()
                transport.close()
                server.stop(0)
                threads.shutdownNow()
            }
        }
    }

    @Test fun revokeTokenOnceEvenIfRemoteFails() = runBlocking {
        assertNull(platformUserAgent())
        assertEquals("CafeStaff-Android/1.2", StaffPlatform.ANDROID.userAgent("1.2"))
        assertEquals("CafeStaff-HarmonyOS/4", StaffPlatform.HARMONY.userAgent("4"))
        for (platform in StaffPlatform.entries) {
            for (bad in listOf(null, "1.2.3\r\nInvalid: value", "123456789")) {
                assertTrue(platform.userAgent(bad).endsWith("/unknown"))
            }
        }
        for (https in listOf(false, true)) verifySessionRequests(https)
    }

    private suspend fun verifySessionRequests(https: Boolean) {
        val preview = "https://staff.example.test"
        val received = LinkedBlockingQueue<Triple<String,String,String?>>()
        val origins = LinkedBlockingQueue<Pair<String, List<String>>>()
        val agents = LinkedBlockingQueue<List<String>>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val probe = LoginProbe()
        val expected = Login("user-ä", "sensitive-" + "🫘".repeat(85))
        val origin = if (https) preview else "http://127.0.0.1:${server.address.port}"
        server.createContext("/") { exchange ->
            origins.add(exchange.requestMethod to exchange.requestHeaders["Origin"].orEmpty())
            agents.add(exchange.requestHeaders["User-Agent"].orEmpty())
            if (probe.challenge(exchange)) return@createContext
            val path = exchange.requestURI.path
            received.put(Triple(exchange.requestMethod, path, exchange.requestHeaders.getFirst("Authorization")))
            val login = path.endsWith("/staff/sessions") && probe.open(exchange) == expected
            val body = when {
                login -> exchange.issue("fake")
                path == StaffPaths.Files -> """{"ref":"upload-test","uploadUrl":"$origin/mock-storage/test"}"""
                path == StaffPaths.file("upload-test") + "/link" ->
                    """{"url":"$origin/mock-storage/read","expiresAt":"2027-01-01T00:00:00Z"}"""
                path in listOf("/mock-storage/test", "/mock-storage/read", "/media/products/sun.png") -> "ok"
                else -> null
            }
            val bytes = (body ?: """{"code":"UNAUTHORIZED"}""").toByteArray()
            val status = if (body != null) 200 else if (path == StaffPaths.CurrentSession) 503 else 401
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
        val transport = newTransport(StaffPlatform.IOS.userAgent("1.2.3"))
        try {
            // Exercise the original HTTPS request builders while keeping all traffic on loopback.
            transport.plugin(HttpSend).intercept { request ->
                request.url.protocol = URLProtocol.HTTP
                request.url.host = "127.0.0.1"
                request.url.port = server.address.port
                execute(request)
            }
            val api = StaffApi(origin, transport)
            api.login(expected.account, expected.password)
            assertNull(received.remove().third)
            val image = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)
            val management = checkNotNull(api.management)
            assertEquals("upload-test", management.uploadLicense(image))
            assertEquals("Bearer fake", received.remove().third)
            assertEquals(Triple("PUT", "/mock-storage/test", null), received.remove())
            management.productImage("upload-test")
            assertEquals("Bearer fake", received.remove().third)
            assertEquals(Triple("GET", "/mock-storage/read", null), received.remove())
            management.productImage("sun")
            assertEquals(Triple("GET", "/media/products/sun.png", null), received.remove())
            api.signOut()
            api.signOut()
            val revoke = received.poll(2, TimeUnit.SECONDS)
            assertNotNull(revoke)
            assertEquals("DELETE", revoke.first)
            assertEquals("/api/v1/common/sessions/current", revoke.second)
            assertEquals("Bearer fake", revoke.third)
            assertFailsWith<ApiException> { api.detail("example") }
            val next = received.remove()
            assertEquals("GET", next.first)
            assertNull(next.third)
            val writes = if (https) listOf(origin) else emptyList()
            val read = "GET" to emptyList<String>()
            assertEquals(listOf(read, "POST" to writes, "POST" to writes,
                "PUT" to writes, read, read, read, "DELETE" to writes, read), origins.toList())
            assertEquals(List(origins.size) { listOf("CafeStaff-iOS/1.2.3") }, agents.toList())
        } finally {
            transport.close()
            server.stop(0)
        }
    }
}

class ExtendedProtectionTest {
    @Test fun workspaceDiagnosticNeverContainsCustomerAndTrackingDetails() {
        val repo = Sandbox()
        val tracking = "TEST-SENSITIVE"
        val workspace = repo.data.copy(orders = listOf(repo.paid.copy(trackingNo = tracking)))
        assertFalse(workspace.toString().contains(tracking))
        assertFalse(workspace.toString().contains(repo.buyer.name))
    }

    @Test fun transportRejectsRemotePlaintextAndCredentials() {
        val transport = newTransport()
        try {
            for (origin in listOf("http://example.com", "http://localhost.evil", "https://name@localhost", "https://example.com?token=x")) {
                assertFailsWith<IllegalArgumentException> { StaffApi(origin, transport) }
            }
            val observed = LinkedBlockingQueue<String>()
            val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
            server.createContext("/") { exchange ->
                observed.add(exchange.requestMethod + " " + exchange.requestURI.path)
                val bad = """{"publicKey":"AQID","challenge":"invalid"}""".toByteArray()
                exchange.sendResponseHeaders(200, bad.size.toLong())
                exchange.responseBody.use { it.write(bad) }
            }
            server.start()
            try {
                val client = StaffApi("http://127.0.0.1:${server.address.port}", transport)
                runBlocking { assertFailsWith<IllegalArgumentException> { client.login("a", "test") } }
                assertEquals(listOf("GET /api/v1/staff/login-challenge"), observed.toList())
            } finally { server.stop(0) }
        } finally { transport.close() }
    }
}
