package cafe

import com.sun.net.httpserver.HttpExchange
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.spec.MGF1ParameterSpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.*

/** A disposable recipient. Wire assertions never print passwords, envelopes or session tokens. */
internal class LoginProbe {
    private val keys = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
    private val valid = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val decoder = Base64.getUrlDecoder()

    fun challenge(exchange: HttpExchange): Boolean {
        if (!exchange.requestURI.path.endsWith("/staff/login-challenge")) return false
        check(exchange.requestMethod == "GET" && exchange.requestURI.query == null)
        check(exchange.requestHeaders.getFirst("Authorization") == null)
        val nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(SecureRandom().generateSeed(32))
        valid.add(nonce)
        val spki = Base64.getEncoder().encodeToString(keys.public.encoded)
        val response = """{"publicKey":"$spki","challenge":"$nonce"}""".toByteArray()
        exchange.sendResponseHeaders(200, response.size.toLong())
        exchange.responseBody.use { it.write(response) }
        return true
    }

    fun open(exchange: HttpExchange): Login {
        check(exchange.requestURI.path.endsWith("/staff/sessions") && exchange.requestURI.query == null)
        check(exchange.requestHeaders.getFirst("Authorization") == null)
        val raw = exchange.requestBody.bufferedReader().use { it.readText() }
        val body = Json.parseToJsonElement(raw).jsonObject
        check(body.keys == setOf("envelope"))
        val parts = body.getValue("envelope").jsonPrimitive.content.split('.')
        check(parts.size == 5 && parts.all { it.matches(Regex("[A-Za-z0-9_-]+")) })
        val header = Json.parseToJsonElement(decoder.decode(parts[0]).decodeToString()).jsonObject
        check(header.keys == setOf("alg", "enc", "kid", "typ"))
        check(header.getValue("alg").jsonPrimitive.content == "RSA-OAEP-256")
        check(header.getValue("enc").jsonPrimitive.content == "A256GCM")
        check(header.getValue("typ").jsonPrimitive.content == "login+jwe")
        check(valid.remove(header.getValue("kid").jsonPrimitive.content))
        val rsa = Cipher.getInstance("RSA/ECB/OAEPPadding")
        rsa.init(Cipher.DECRYPT_MODE, keys.private, OAEPParameterSpec("SHA-256", "MGF1",
            MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT))
        val key = rsa.doFinal(decoder.decode(parts[1]))
        val iv = decoder.decode(parts[2])
        val tag = decoder.decode(parts[4])
        check(key.size == 32 && iv.size == 12 && tag.size == 16)
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        aes.updateAAD(parts[0].encodeToByteArray())
        val payload = aes.doFinal(decoder.decode(parts[3]) + tag).decodeToString()
        return Json.decodeFromString<Login>(payload)
    }
}
