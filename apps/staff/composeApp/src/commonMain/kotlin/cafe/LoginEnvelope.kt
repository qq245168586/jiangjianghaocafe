package cafe

import kotlin.io.encoding.Base64
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
internal class LoginChallenge(val challenge: String, val publicKey: String)

@Serializable
internal class LoginEnvelope(val envelope: String)

private val compact = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)
private val challengeShape = Regex("[A-Za-z0-9_-]{43}")
private const val ChallengeBytes = 32
private const val MaxPublicKeyChars = 2048
private const val MinWrappedKeyBytes = 256
internal const val LoginKeyBytes = 32
internal const val LoginNonceBytes = 12
internal const val LoginTagBytes = 16

@Serializable
private class LoginHeader(val kid: String) {
    val alg = "RSA-OAEP-256"
    val enc = "A256GCM"
    val typ = "login+jwe"
}
private val encoder = Json { encodeDefaults = true }

/** Each platform generates a fresh CEK + nonce and authenticates the exact compact header. */
internal class LoginCiphertext(val wrappedKey: ByteArray, val nonce: ByteArray, val ciphertextAndTag: ByteArray)
internal expect fun encryptLogin(spki: ByteArray, aad: ByteArray, plaintext: ByteArray): LoginCiphertext

internal fun Login.seal(recipient: LoginChallenge): LoginEnvelope {
    val kid = recipient.challenge
    require(challengeShape.matches(kid) && compact.decode(kid).size == ChallengeBytes)
    require(recipient.publicKey.length in 1..MaxPublicKeyChars)
    val spki = Base64.decode(recipient.publicKey)
    val protected = compact.encode(encoder.encodeToString(LoginHeader(kid)).encodeToByteArray())
    val payload = encoder.encodeToString(this).encodeToByteArray()
    val sealed = try {
        encryptLogin(spki, protected.encodeToByteArray(), payload)
    } finally {
        payload.fill(0)
    }
    require(sealed.wrappedKey.size >= MinWrappedKeyBytes && sealed.nonce.size == LoginNonceBytes)
    val bytes = sealed.ciphertextAndTag
    require(bytes.size == payload.size + LoginTagBytes)
    return LoginEnvelope(listOf(protected, compact.encode(sealed.wrappedKey), compact.encode(sealed.nonce),
        compact.encode(bytes, 0, payload.size), compact.encode(bytes, payload.size, bytes.size)).joinToString("."))
}
