package cafe

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal object Style {
    val success = Color(0xFF216455)
    val dusk = Color(0xFF733925)
    val pill = RoundedCornerShape(7.dp)
    val pine = Brand.espresso // Keep PairLine's existing v1 default argument.
    val canvas = Brand.milk
    val pale = Color(0xFFF6E8D4)
    val muted = Color(0xFF786456)
    val outline = Color(0xFF958170)
    val border = Color(0xFFE7DFD3)
    val panel = RoundedCornerShape(16.dp)
    val control = RoundedCornerShape(12.dp)
    val gutter = 18.dp
    val gap = 12.dp
    val palette = lightColorScheme(
        primary = Brand.espresso, onPrimary = Color.White,
        primaryContainer = pale, onPrimaryContainer = Brand.espresso,
        secondary = Brand.caramel, onSecondary = Color.White,
        secondaryContainer = pale, onSecondaryContainer = Brand.espresso,
        background = canvas, onBackground = Brand.espresso,
        surface = Color.White, onSurface = Brand.espresso,
        surfaceVariant = canvas, onSurfaceVariant = muted,
        surfaceContainer = canvas, outline = outline, outlineVariant = border
    )
}

internal fun Modifier.brandMark(color: Color) = drawWithCache {
    val mark = PathParser().parsePathString(Brand.mark).toPath().apply { fillType = PathFillType.EvenOdd }
    val factor = size.minDimension / Brand.viewport
    onDrawBehind {
        scale(factor, factor, pivot = Offset.Zero) { drawPath(mark, color) }
    }
}

@Composable internal fun Panel(onClick: (() -> Unit)? = null, body: @Composable ColumnScope.() -> Unit) {
    val clickable = if (onClick == null) Modifier else Modifier.clickable(onClick = onClick)
    Column(Modifier.fillMaxWidth().clip(Style.panel).background(Color.White).then(clickable)
        .padding(Style.gutter), verticalArrangement = Arrangement.spacedBy(8.dp), content = body)
}

@Composable internal fun PairLine(primary: String, label: String, accent: Color = Style.pine) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(primary, Modifier.weight(1f).padding(end = 8.dp), style = MaterialTheme.typography.titleMedium)
        Text(label, color = accent, fontWeight = FontWeight.Medium)
    }
}

@Composable internal fun Caption(text: String) {
    Text(text, color = Style.muted, style = MaterialTheme.typography.bodyMedium)
}

@Composable internal fun OrderCard(order: Order, open: (String) -> Unit) {
    Panel(onClick = { open(order.id) }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(order.customerName, Modifier.weight(1f).padding(end = 10.dp), fontWeight = FontWeight.SemiBold,
                maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(money(order.totalFen), fontWeight = FontWeight.Bold)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(order.id, color = Style.muted, style = MaterialTheme.typography.labelMedium)
                Text(order.salesName + Copy.gap + localTime(order.createdAt), color = Style.muted,
                    style = MaterialTheme.typography.bodySmall)
            }
            StatusLabel(order.status)
        }
    }
}

internal var artworkLoader: (String) -> androidx.compose.ui.graphics.ImageBitmap? = { null }
internal const val LandscapeKey = "ridge"
private val acceptedArt = setOf("sun", "gold", "pine", "mist")

@Composable internal fun Symbol(glyph: Glyph, tint: Color = Brand.espresso, size: Int = 21) {
    val path = androidx.compose.runtime.remember(glyph) { PathParser().parsePathString(glyph.vector).toPath() }
    androidx.compose.foundation.Canvas(Modifier.size(size.dp)) {
        scale(this.size.minDimension / 24f, pivot = Offset.Zero) {
            drawPath(path, tint, style = androidx.compose.ui.graphics.drawscope.Stroke(
                width = 1.75f, cap = androidx.compose.ui.graphics.StrokeCap.Round,
                join = androidx.compose.ui.graphics.StrokeJoin.Round))
        }
    }
}

@Composable internal fun Mountains() {
    val image = androidx.compose.runtime.remember { artworkLoader(LandscapeKey) }
    if (image != null) androidx.compose.foundation.Image(image, null, Modifier.fillMaxSize(),
        alignment = Alignment.BottomEnd, contentScale = androidx.compose.ui.layout.ContentScale.Crop)
}

@Composable internal fun Pack(key: String?) {
    val image = androidx.compose.runtime.remember(key) { key?.takeIf { it in acceptedArt }?.let(artworkLoader) }
    Box(Modifier.size(66.dp, 76.dp).clip(Style.control).background(Style.canvas), contentAlignment = Alignment.Center) {
        if (image == null) Symbol(Glyph.Bean, Brand.caramel, 30)
        else androidx.compose.foundation.Image(image, null, Modifier.fillMaxSize().padding(5.dp))
    }
}

@Composable internal fun Badge(label: String, positive: Boolean, neutral: Boolean = false) {
    val ink = when { neutral -> Style.muted; positive -> Style.success; else -> Brand.caramel }
    Text(label, Modifier.background(ink.copy(alpha = .09f), Style.pill).padding(horizontal = 9.dp, vertical = 4.dp),
        color = ink, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium)
}

@Composable internal fun StatusLabel(status: OrderStatus) {
    Badge(Copy.status(status), status == OrderStatus.COMPLETED || status == OrderStatus.SHIPPED,
        status == OrderStatus.CLOSED)
}
