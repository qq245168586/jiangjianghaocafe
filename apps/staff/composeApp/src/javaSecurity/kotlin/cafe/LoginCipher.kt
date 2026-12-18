package cafe

import java.security.KeyFactory
import java.security.SecureRandom
import java.security.interfaces.RSAPublicKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec

private const val MinModulusBits = 2048
private val random = SecureRandom()
// Explicit MGF1 is necessary because the default SHA-1 on some Android providers is not JOSE.
private val oaep = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT)

internal actual fun encryptLogin(spki: ByteArray, aad: ByteArray, plaintext: ByteArray): LoginCiphertext {
    val receiver = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(spki)) as RSAPublicKey
    require(receiver.modulus.bitLength() >= MinModulusBits)
    val key = ByteArray(LoginKeyBytes).also(random::nextBytes)
    try {
        val iv = ByteArray(LoginNonceBytes).also(random::nextBytes)
        val rsa = Cipher.getInstance("RSA/ECB/OAEPPadding")
        rsa.init(Cipher.ENCRYPT_MODE, receiver, oaep)
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(LoginTagBytes * Byte.SIZE_BITS, iv))
        aes.updateAAD(aad)
        return LoginCiphertext(rsa.doFinal(key), iv, aes.doFinal(plaintext))
    } finally {
        key.fill(0)
    }
}
