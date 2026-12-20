package cafe

import androidx.test.platform.app.InstrumentationRegistry
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import java.net.InetAddress
import java.net.ServerSocket
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assume.assumeTrue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AndroidTransportTest {
    @Test fun authResponsesRemainVisibleAndRedirectsAreNotFollowed() = runBlocking {
        val http = newTransport()
        try {
            ServerSocket(0, 2, InetAddress.getByName("127.0.0.1")).use { server ->
                server.soTimeout = 5_000
                val origin = "http://127.0.0.1:${server.localPort}"
                val replies = async(Dispatchers.IO) {
                    for (code in listOf("401 Unauthorized", "307 Temporary Redirect")) {
                        server.accept().use { socket ->
                            socket.soTimeout = server.soTimeout
                            val input = socket.getInputStream().bufferedReader()
                            while (!input.readLine().isNullOrEmpty()) { /* consume the request headers */ }
                            val location = if (code.startsWith("307")) "Location: $origin/forbidden\r\n" else ""
                            val message = "HTTP/1.1 $code\r\n${location}Connection: close\r\nContent-Length: 2\r\n\r\n{}"
                            socket.getOutputStream().write(message.encodeToByteArray())
                        }
                    }
                }
                val rejected = http.post(origin + StaffPaths.Refresh)
                assertEquals(HttpStatusCode.Unauthorized, rejected.status)
                assertEquals("{}", rejected.bodyAsText())
                val redirect = http.get(origin + StaffPaths.Profile) { bearerAuth("test-only") }
                assertEquals(HttpStatusCode.TemporaryRedirect, redirect.status)
                replies.await()
            }
        } finally {
            http.close()
        }
    }

    @Test fun challengeUsesConfiguredHttpsOrigin() {
        // Only opt in by explicitly naming the HTTPS origin already compiled into this APK.
        val expected = InstrumentationRegistry.getArguments().getString("testOrigin")
        assumeTrue(expected == API_ORIGIN && API_ORIGIN.startsWith("https:") && ALLOWED_ORIGIN.matches(API_ORIGIN))
        val http = newTransport()
        try {
            runBlocking {
                val reply = http.get(API_ORIGIN + StaffPaths.Challenge)
                assertEquals(HttpStatusCode.OK, reply.status)
                val challenge = Json.decodeFromString<LoginChallenge>(reply.bodyAsText())
                assertTrue(challenge.publicKey.isNotBlank() && challenge.challenge.isNotBlank())
            }
        } finally {
            http.close()
        }
    }
}
