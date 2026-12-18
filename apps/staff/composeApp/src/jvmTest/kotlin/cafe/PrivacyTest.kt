package cafe

import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlin.test.*

class PrivacyTest {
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
            server.createContext("/") { exchange ->
                val login = exchange.requestMethod == "POST"
                val slow = login && exchange.requestBody.bufferedReader().use { it.readText() }.contains("slow")
                if (slow) {
                    entered.complete(Unit)
                    resume.await(10, TimeUnit.SECONDS)
                }
                if (exchange.requestMethod == "GET") credential.complete(exchange.requestHeaders.getFirst("Authorization"))
                if (exchange.requestMethod == "DELETE") revoked.complete(exchange.requestHeaders.getFirst("Authorization"))
                val token = if (slow) "old" else "new"
                val body = if (login) """{"token":"$token","user":{"id":"a","name":"A","role":"ADMIN"}}"""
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
        val received = LinkedBlockingQueue<Triple<String,String,String?>>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            val path = exchange.requestURI.path
            received.put(Triple(exchange.requestMethod, path, exchange.requestHeaders.getFirst("Authorization")))
            val login = path.endsWith("/staff/sessions")
            val body = if (login) """{"token":"fake","user":{"id":"a","name":"A","role":"ADMIN"}}"""
                else """{"code":"UNAUTHORIZED"}"""
            val bytes = body.toByteArray()
            exchange.sendResponseHeaders(if (login) 200 else 401, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
        val transport = newTransport()
        try {
            val api = StaffApi("http://127.0.0.1:${server.address.port}", transport)
            api.login("a", "test")
            assertNull(received.remove().third)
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
        } finally { transport.close() }
    }
}
