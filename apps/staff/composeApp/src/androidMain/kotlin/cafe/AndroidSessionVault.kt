package cafe

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** One non-exportable key per HTTPS origin. Only the IV and sealed refresh token touch disk. */
internal class AndroidSessionVault(context: Context) : SessionVault {
    private val app = context.applicationContext

    private companion object {
        const val KeyProvider = "AndroidKeyStore"
        const val RecordPrefix = "staff.session.v1."
        const val Transformation = "AES/GCM/NoPadding"
        const val IvBytes = 12
        const val TagBits = 128
        const val KeyBits = 256
        // AtomicFile requires caller-side exclusion, including across Activity recreation.
        val recordLock = Any()
    }

    private fun alias(origin: String): String? {
        if (!origin.startsWith("https:") || !ALLOWED_ORIGIN.matches(origin)) return null
        return RecordPrefix + staffDigest(origin.encodeToByteArray())
    }

    private fun record(name: String) = AtomicFile(File(app.noBackupFilesDir, name))
    private fun keys() = KeyStore.getInstance(KeyProvider).apply { load(null) }
    private fun loadKey(name: String) = keys().getKey(name, null) as? SecretKey

    private fun createKey(name: String): SecretKey {
        val spec = KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(KeyBits)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KeyProvider)
            .apply { init(spec) }.generateKey()
    }

    override fun read(origin: String): String? = synchronized(recordLock) {
        val name = alias(origin) ?: return null
        try {
            val sealed = record(name).readFully()
            if (sealed.size <= IvBytes + TagBits / Byte.SIZE_BITS) return null
            val key = loadKey(name) ?: return null
            val cipher = Cipher.getInstance(Transformation)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TagBits, sealed, 0, IvBytes))
            cipher.updateAAD(origin.encodeToByteArray())
            cipher.doFinal(sealed, IvBytes, sealed.size - IvBytes).decodeToString()
        } catch (_: Exception) {
            // Missing, inaccessible and unauthenticated records all leave the app signed out.
            null
        }
    }

    override fun save(origin: String, value: String) = synchronized(recordLock) {
        val name = alias(origin) ?: return
        if (value.isEmpty()) return
        try {
            val cipher = Cipher.getInstance(Transformation)
            cipher.init(Cipher.ENCRYPT_MODE, loadKey(name) ?: createKey(name))
            cipher.updateAAD(origin.encodeToByteArray())
            val sealed = cipher.doFinal(value.encodeToByteArray())
            val iv = cipher.iv
            check(iv.size == IvBytes)
            val file = record(name)
            val stream = file.startWrite()
            try {
                stream.write(iv)
                stream.write(sealed)
                file.finishWrite(stream)
            } catch (error: Exception) {
                file.failWrite(stream)
                throw error
            }
        } catch (_: Exception) {
            // Never fall back to plaintext or retain an older rotated credential.
            clear(origin)
        }
    }

    override fun clear(origin: String) {
        val name = alias(origin) ?: return
        synchronized(recordLock) {
            // Attempt both removals even if one storage provider is unavailable.
            try { record(name).delete() } catch (_: Exception) {}
            try { keys().deleteEntry(name) } catch (_: Exception) {}
        }
    }
}
