package cafe

import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.UUID
import kotlin.test.*

class AndroidSessionVaultTest {
    private val app = InstrumentationRegistry.getInstrumentation().targetContext
    private val first = "https://${UUID.randomUUID()}.example.test"
    private val second = "$first:8443"
    private val vault = AndroidSessionVault(app)
    private fun record(origin: String) = File(app.noBackupFilesDir, "staff.session.v1." + staffDigest(origin.encodeToByteArray()))

    @AfterTest fun cleanup() {
        vault.clear(first)
        vault.clear(second)
    }

    @Test fun rotationAndClearingAreScopedAcrossReopens() {
        val token = UUID.randomUUID().toString()
        val rotated = UUID.randomUUID().toString()
        assertNull(vault.read(first))
        vault.save(first, token)
        assertTrue(record(first).isFile)
        assertFalse(record(first).readText().contains(token))
        assertEquals(token, AndroidSessionVault(app).read(first))
        assertNull(vault.read(second))
        vault.save(second, token)
        vault.save(first, rotated)
        assertEquals(rotated, AndroidSessionVault(app).read(first))
        vault.clear(first)
        assertFalse(record(first).exists())
        assertNull(AndroidSessionVault(app).read(first))
        assertEquals(token, vault.read(second))
    }

    @Test fun aDamagedOrMisplacedRecordCannotRestoreAnAccount() {
        vault.save(first, UUID.randomUUID().toString())
        vault.save(second, UUID.randomUUID().toString())
        record(first).copyTo(record(second), overwrite = true)
        assertNull(vault.read(second))
        record(first).writeBytes(byteArrayOf(1, 2))
        assertNull(vault.read(first))
        val fresh = UUID.randomUUID().toString()
        vault.save(first, fresh)
        assertEquals(fresh, vault.read(first))
    }

    @Test fun rejectsPlaintextOriginsAndPaths() {
        for (origin in listOf("http://localhost:8080", "$first/path", "$first?debug")) {
            vault.save(origin, UUID.randomUUID().toString())
            assertNull(vault.read(origin))
            assertFalse(record(origin).exists())
        }
    }
}
