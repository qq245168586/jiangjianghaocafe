package cafe

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.ExperimentalTime
import kotlin.time.Instant

internal enum class ExportKind { SALES, ORDERS, INVOICES }
internal fun Role.exports() = when (this) {
    Role.ADMIN -> ExportKind.entries.toList()
    Role.SALES -> listOf(ExportKind.SALES, ExportKind.ORDERS)
    Role.ORDER_MANAGER -> emptyList()
}
internal fun Role.canInvite(target: Role) = this == Role.ADMIN && target != Role.ADMIN

@OptIn(ExperimentalTime::class)
internal fun ReportPeriod.isValid() = runCatching {
    val start = Instant.parse(from + Midnight)
    val end = Instant.parse(to + Midnight)
    from.length == DateLength && to.length == DateLength && end >= start
}.getOrDefault(false)

private const val Midnight = "T00:00:00Z"
private const val DateLength = 10
private const val TransportHeader = "X-Push-Transport"
private const val Apns = "apns"
private const val ProductPath = "/media/products/"
private const val Uploaded = "upload-"
private const val Png = "image/png"
private const val Jpeg = "image/jpeg"
internal const val MaxImageBytes = 2 * 1024 * 1024

@Serializable private data class StaffInvite(val name: String, val phone: String, val role: Role) {
    override fun toString() = Copy.masked
}
@Serializable private data class BuyerInvite(val mobile: String, val version: Int) {
    override fun toString() = Copy.masked
}
@Serializable internal data class AccessLink(val url: String, val expiresAt: String, val inviteId: String? = null) {
    override fun toString() = Copy.masked
}
@Serializable private data class ExportRequest(val kind: ExportKind, val from: String, val to: String)
@Serializable private data class DeviceRequest(val platform: String, val token: String) {
    override fun toString() = Copy.masked
}
@Serializable private data class Upload(val kind: ImagePurpose, val contentType: String, val bytes: Int, val sha256: String)
@Serializable private data class UploadTicket(val ref: String, val uploadUrl: String) {
    override fun toString() = Copy.masked
}
@Serializable internal data class LicenseInfo(val creditCode: String? = null, val name: String? = null, val operatorName: String? = null) {
    override fun toString() = Copy.masked
}
internal enum class FileScope(val path: String) { Storage("/mock-storage/"), Export("/mock-exports/") }
private enum class ImagePurpose { LICENSE, PRODUCT }
private val PathToken = Regex("""[a-zA-Z0-9_-][a-zA-Z0-9_.-]*""")
internal fun signedURL(origin: String, url: String, scope: FileScope): Boolean {
    val prefix = origin + scope.path
    return origin.isNotEmpty() && url.startsWith(prefix) && PathToken.matches(url.removePrefix(prefix))
}

internal class ManagementHttp(
    val origin: String, private val http: HttpClient, val codec: Json,
    private val current: () -> Boolean,
    private val perform: suspend (String,HttpMethod,String?) -> HttpResponse,
) {
    private fun checkSession() { if (!current()) throw ApiException(Errors.Auth) }
    suspend fun exchange(path: String, verb: HttpMethod, payload: String?): HttpResponse {
        checkSession()
        return perform(path, verb, payload).also { checkSession() }
    }
    suspend inline fun <reified T> call(
        path: String, verb: HttpMethod = HttpMethod.Get, payload: String? = null,
    ): T = codec.decodeFromString(exchange(path, verb, payload).bodyAsText())

    // File tickets are capabilities. Never attach the session token to a ticket or a public product image.
    suspend fun file(url: String, scope: FileScope, bytes: ByteArray? = null, mime: String? = null): ByteArray {
        if (!signedURL(origin, url, scope)) throw ApiException(Errors.Forbidden)
        checkSession()
        val response = if (bytes == null) http.get(url) else http.put(url) {
            writeOrigin(origin)
            contentType(ContentType.parse(checkNotNull(mime)))
            setBody(bytes)
        }
        checkSession()
        if (!response.status.isSuccess()) throw ApiException(Errors.Invalid)
        return response.body()
    }
    suspend fun product(artwork: String): ByteArray {
        if (!PathToken.matches(artwork)) throw ApiException(Errors.Invalid)
        checkSession()
        val response = http.get(origin + ProductPath + artwork + ".png")
        checkSession()
        if (!response.status.isSuccess()) throw ApiException(Errors.Missing)
        return response.body()
    }
}

internal interface ManagementApi : CatalogApi {
    suspend fun employees(): List<User>
    suspend fun inviteEmployee(name: String, phone: String, target: Role): Receipt
    suspend fun inviteBuyer(customer: Customer, mobile: String): AccessLink
    suspend fun report(period: ReportPeriod): List<SalesReport>
    suspend fun export(period: ReportPeriod, kind: ExportKind): ByteArray
    suspend fun uploadProduct(bytes: ByteArray): String
    suspend fun productImage(ref: String): ByteArray
    suspend fun uploadLicense(bytes: ByteArray): String
    suspend fun recognize(ref: String): LicenseInfo
    suspend fun bind(device: PushDevice): Boolean
    suspend fun unbind(id: String)
}

internal class ManagementClient(private val http: ManagementHttp, private val role: Role) :
    ManagementApi, CatalogApi by CatalogClient(http, role) {
    private fun requireAccess(allowed: Boolean) { if (!allowed) throw ApiException(Errors.Forbidden) }
    override suspend fun employees(): List<User> {
        requireAccess(role == Role.ADMIN)
        return http.call(StaffPaths.Employees)
    }
    override suspend fun inviteEmployee(name: String, phone: String, target: Role): Receipt {
        requireAccess(role.canInvite(target))
        return http.call(StaffPaths.Employees, HttpMethod.Post, http.codec.encodeToString(StaffInvite(name.trim(),phone.trim(),target)))
    }
    override suspend fun inviteBuyer(customer: Customer, mobile: String): AccessLink =
        http.call(StaffPaths.invitations(customer.id), HttpMethod.Post, http.codec.encodeToString(BuyerInvite(mobile.trim(), customer.version)))
    override suspend fun report(period: ReportPeriod): List<SalesReport> {
        if (!period.isValid()) throw ApiException(Errors.Invalid)
        return http.call(StaffPaths.reports(period))
    }
    override suspend fun export(period: ReportPeriod, kind: ExportKind): ByteArray {
        requireAccess(kind in role.exports())
        if (!period.isValid()) throw ApiException(Errors.Invalid)
        val request = ExportRequest(kind, period.from, period.to)
        val ack = http.call<Receipt>(StaffPaths.Exports,HttpMethod.Post,http.codec.encodeToString(request))
        val link = http.call<AccessLink>(StaffPaths.Exports + "/" + ack.id.encodeURLPathPart())
        return http.file(link.url,FileScope.Export)
    }
    private suspend fun upload(bytes: ByteArray, kind: ImagePurpose): String {
        if (bytes.size !in 8..MaxImageBytes) throw ApiException(Errors.Invalid)
        val content = when {
            bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() -> Png
            bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() -> Jpeg
            else -> throw ApiException(Errors.Invalid)
        }
        val input = Upload(kind, content, bytes.size, staffDigest(bytes))
        val ticket = http.call<UploadTicket>(StaffPaths.Files,HttpMethod.Post,http.codec.encodeToString(input))
        http.file(ticket.uploadUrl,FileScope.Storage,bytes,content)
        return ticket.ref
    }
    override suspend fun uploadProduct(bytes: ByteArray): String {
        requireAccess(role == Role.ADMIN)
        return upload(bytes, ImagePurpose.PRODUCT)
    }
    override suspend fun productImage(ref: String): ByteArray {
        if (!ref.startsWith(Uploaded)) return http.product(ref)
        val link = http.call<AccessLink>(StaffPaths.file(ref) + "/link")
        return http.file(link.url,FileScope.Storage)
    }
    override suspend fun uploadLicense(bytes: ByteArray) = upload(bytes, ImagePurpose.LICENSE)
    override suspend fun recognize(ref: String): LicenseInfo = http.call(StaffPaths.file(ref) + "/ocr",HttpMethod.Post)
    override suspend fun bind(device: PushDevice): Boolean {
        val request = DeviceRequest(device.platform,device.token)
        val response = http.exchange(StaffPaths.device(device.id),HttpMethod.Put,http.codec.encodeToString(request))
        val ack = http.codec.decodeFromString<Receipt>(response.bodyAsText())
        check(ack.id == device.id)
        return response.headers[TransportHeader] == Apns
    }
    override suspend fun unbind(id: String) {
        http.call<Receipt>(StaffPaths.device(id),HttpMethod.Delete)
    }
}
