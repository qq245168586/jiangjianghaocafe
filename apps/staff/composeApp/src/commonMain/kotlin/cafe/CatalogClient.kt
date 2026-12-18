package cafe

import io.ktor.http.HttpMethod
import io.ktor.http.encodeURLPathPart
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlin.time.ExperimentalTime
import kotlin.time.Instant

internal object CatalogLimits {
    const val Name = 120
    const val SpecCode = 64
    const val Grams = 1_000_000
    const val Bags = 1_000_000
    const val PriceFen = 10_000_000L
    const val Batch = 100
    const val Reason = 240
    const val Date = 10
}

private const val Cents = 100L
private const val FractionDigits = 2
private val decimalPrice = Regex("""[0-9]{1,6}(\.[0-9]{1,2})?""")
private val skuCode = Regex("""[A-Za-z0-9][A-Za-z0-9_.-]{0,63}""")
private val calendarDay = Regex("""[0-9]{4}-[0-9]{2}-[0-9]{2}""")
private const val Midnight = "T00:00:00Z"

internal fun catalogFen(value: String): Long? {
    if (!decimalPrice.matches(value)) return null
    val fen = value.substringBefore('.').toLong() * Cents +
        value.substringAfter('.', "").padEnd(FractionDigits, '0').toLong()
    return fen.takeIf { it in 1..CatalogLimits.PriceFen }
}

@OptIn(ExperimentalTime::class)
internal fun validRoastDate(value: String, today: String = ReportPeriod.endingAt().to): Boolean {
    if (value.isEmpty()) return true
    if (!calendarDay.matches(value) || value > today) return false
    return runCatching { Instant.parse(value + Midnight).toString().substringBefore('T') == value }.getOrDefault(false)
}

@Serializable internal data class CatalogSpec(
    val code: String, val weightGrams: Int, val priceFen: Long, val threshold: Int, val version: Int = 0,
)

internal data class CatalogFields(
    val code: String = "", val weight: String = "", val price: String = "", val threshold: String = "0",
) {
    fun spec(version: Int): CatalogSpec? {
        if (version < 0 || !skuCode.matches(code)) return null
        val grams = weight.toIntOrNull()?.takeIf { it in 1..CatalogLimits.Grams } ?: return null
        val alert = threshold.toIntOrNull()?.takeIf { it in 0..CatalogLimits.Bags } ?: return null
        return CatalogSpec(code, grams, catalogFen(price) ?: return null, alert, version)
    }

    fun taken(products: List<Product>, initial: Product?) = products.any {
        it.id != initial?.id && (it.id.equals(code, ignoreCase = true) || it.specCode.equals(code, ignoreCase = true))
    }

    companion object {
        fun forProduct(item: Product) = CatalogFields(
            item.specCode ?: item.id, item.weightGrams.toString(),
            money(item.priceFen).removePrefix(Copy.currency), item.threshold.toString(),
        )
    }
}

internal fun Bean.complete() = listOf(name, origin, category, roast, flavor, mainImage).all {
    it.isNotBlank() && it.length <= CatalogLimits.Name
}

internal interface CatalogApi {
    suspend fun saveBean(id: String?, bean: Bean): BeanDetail
    suspend fun saveSku(beanId: String, skuId: String, spec: CatalogSpec): Product
}

internal class CatalogClient(private val http: ManagementHttp, private val role: Role) : CatalogApi {
    private fun beanPath(id: String) = StaffPaths.Catalog + "/" + id.encodeURLPathPart()
    private fun specPath(beanId: String, skuId: String) = beanPath(beanId) + "/skus/" + skuId.encodeURLPathPart()

    override suspend fun saveBean(id: String?, bean: Bean): BeanDetail {
        if (role != Role.ADMIN) throw ApiException(Errors.Forbidden)
        if (!bean.complete() || (id == null && bean.version != 0) ||
            (id != null && (id.isBlank() || bean.version < 1))) throw ApiException(Errors.Invalid)
        val result = http.call<BeanDetail>(
            if (id == null) StaffPaths.Catalog else beanPath(id),
            if (id == null) HttpMethod.Post else HttpMethod.Put, http.codec.encodeToString(bean))
        check(result.id.isNotBlank() && (id == null || id == result.id))
        return result
    }

    override suspend fun saveSku(beanId: String, skuId: String, spec: CatalogSpec): Product {
        if (role != Role.ADMIN) throw ApiException(Errors.Forbidden)
        if (beanId.isBlank() || !skuCode.matches(skuId) || !skuCode.matches(spec.code) ||
            spec.version < 0 || spec.weightGrams !in 1..CatalogLimits.Grams ||
            spec.threshold !in 0..CatalogLimits.Bags || spec.priceFen !in 1..CatalogLimits.PriceFen)
            throw ApiException(Errors.Invalid)
        val product = http.call<Product>(specPath(beanId, skuId), HttpMethod.Put, http.codec.encodeToString(spec))
        check(product.id == skuId)
        return product
    }
}
