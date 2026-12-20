package cafe

import kotlinx.serialization.Serializable
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.ExperimentalTime
import kotlin.time.Instant

@Serializable internal data class Bean(
    val name: String, val origin: String, val category: String, val roast: String,
    val flavor: String, val mainImage: String, val version: Int = 0,
    val categoryId: String? = null, val description: String = "",
    val attributes: List<CatalogAttribute> = emptyList(), val tags: List<String> = emptyList(),
    val initialSpec: CatalogSpec? = null,
)

@Serializable internal data class Product(
    val id: String, val name: String, val origin: String, val roast: String,
    val flavor: String, val weightGrams: Int, val priceFen: Long, val available: Int = 0,
    val category: String? = null, val process: String? = null,
    val artworkKey: String? = null, val featured: Boolean = false,
    val threshold: Int = 0, val specVersion: Int = 0, val specCode: String? = null,
    val categoryId: String? = null, val description: String = "",
    val attributes: List<CatalogAttribute> = emptyList(), val tags: List<String> = emptyList(),
    val specName: String? = null, val unlimited: Boolean = false,
)

@Serializable internal data class BeanDetail(
    val id: String, val bean: Bean, val visible: Boolean, val skus: List<Product>,
)

@Serializable internal data class Publish(val visible: Boolean, val version: Int)
@Serializable internal data class InventoryChange(
    val quantityDelta: Int, val reason: String, val version: Int,
    val batch: String? = null, val roastDate: String? = null,
) {
    override fun toString() = Copy.masked
}

@Serializable internal data class Movement(
    val id: String, val skuId: String, val quantityDelta: Int, val reason: String,
    val at: String, val operator: String,
) {
    override fun toString() = Copy.masked
}

internal data class StockLedger(
    val skuId: String, val version: Int, val movements: List<Movement>,
)

@Serializable internal data class SalesReport(
    val salesId: String, val salesName: String, val netFen: Long, val paidOrders: Int,
    val buyers: Int, val netGrams: Long, val placed: Int, val averageFen: Long = 0,
) {
    override fun toString() = Copy.masked
}

internal data class ReportPeriod(val from: String, val to: String) {
    @OptIn(ExperimentalTime::class)
    companion object {
        private val BeijingOffset = 8.hours
        private const val Days = 30

        // Date bounds are inclusive and independent of the operator's device time zone.
        fun endingAt(timestamp: String? = null, days: Int = Days): ReportPeriod {
            val now = timestamp?.let { Instant.parse(it) } ?: Clock.System.now()
            val end = now + BeijingOffset
            val start = end - (days - 1).days
            return ReportPeriod(start.toString().substringBefore('T'), end.toString().substringBefore('T'))
        }
    }
}

@Serializable internal data class PayState(
    val orderId: String, val status: OrderStatus, val verifying: Boolean, val paidFen: Long,
    val paidAt: String? = null,
) {
    override fun toString() = Copy.masked
}

@Serializable internal data class TrackingEvent(val at: String, val text: String) {
    override fun toString() = Copy.masked
}

@Serializable internal data class Parcel(
    val carrier: String, val trackingNo: String, val history: List<TrackingEvent>,
) {
    override fun toString() = Copy.masked
}

@Serializable internal data class Receipt(val id: String, val state: String, val version: Int)
