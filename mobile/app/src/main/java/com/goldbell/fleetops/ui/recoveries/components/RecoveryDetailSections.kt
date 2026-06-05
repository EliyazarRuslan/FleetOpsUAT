package com.goldbell.fleetops.ui.recoveries.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.goldbell.fleetops.data.network.ActiveTowDispatchDto
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.data.network.RecoveryPhotoDto
import com.goldbell.fleetops.ui.components.StatusChip
import com.goldbell.fleetops.ui.theme.PillTone

/**
 * Family of card-shaped sections used by `RecoveryDetailScreen`. Each one
 * stays single-purpose: header / customer / incident / assignment / tow /
 * vouchers / photos. Hosting them in their own file keeps the screen file
 * under ~300 lines.
 *
 * All sections quietly handle missing data — the backend nullable contract
 * means many of these fields can be absent on a freshly-created recovery.
 */

@Composable
fun DetailSectionCard(content: @Composable () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(modifier = Modifier.padding(16.dp)) { content() }
    }
}

@Composable
fun SectionLabel(text: String) {
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelSmall.copy(
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 1.sp,
        ),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(6.dp))
}

@Composable
fun LabelValueRow(label: String, value: String?) {
    if (value.isNullOrBlank()) return
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.width(12.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f, fill = false),
        )
    }
}

@Composable
fun HeaderCard(detail: RecoveryDetailDto) {
    DetailSectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = detail.vehiclePlate ?: detail.vehicleNumber,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = detail.vehicleModel,
                    fontSize = 14.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                detail.vehicleClass?.let {
                    Text(
                        text = it,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            StatusChip(text = detail.status, tone = statusTone(detail.status))
        }
        if (detail.urgency.equals("URGENT", ignoreCase = true)) {
            Spacer(Modifier.height(8.dp))
            StatusChip(text = "URGENT", tone = PillTone.Red)
        }
    }
}

@Composable
fun CustomerCard(
    detail: RecoveryDetailDto,
    onCallPhone: (String) -> Unit,
) {
    if (detail.customerName == null && detail.customerPhone == null) return
    DetailSectionCard {
        SectionLabel("Customer")
        detail.customerName?.let {
            Text(
                text = it,
                style = MaterialTheme.typography.titleSmall.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
        detail.customerPhone?.let { phone ->
            Spacer(Modifier.height(4.dp))
            // Single tappable target so the whole "phone + call hint" block
            // dials when pressed. Mono font keeps the digits aligned and
            // legible on small screens.
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onCallPhone(phone) }
                    .padding(vertical = 4.dp),
            ) {
                Text(
                    text = phone,
                    style = MaterialTheme.typography.bodyMedium.copy(
                        fontFamily = FontFamily.Monospace,
                    ),
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = "Tap to call",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

@Composable
fun IncidentCard(detail: RecoveryDetailDto) {
    DetailSectionCard {
        SectionLabel("Incident")
        Text(
            text = detail.summary,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        detail.location?.let {
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Outlined.Place,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(14.dp),
                )
                Spacer(Modifier.width(4.dp))
                Text(
                    text = it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.height(8.dp))
        detail.incidentType?.let { tag ->
            categoryTone(tag)?.let { tone ->
                StatusChip(text = tag.uppercase(), tone = tone)
                Spacer(Modifier.height(8.dp))
            }
        }
        LabelValueRow(label = "Reported", value = detail.reportedAt)
        LabelValueRow(label = "Appointment", value = detail.appointmentAt)
        LabelValueRow(label = "Resolved", value = detail.resolvedAt)
        LabelValueRow(label = "Severity", value = detail.severity)
    }
}

@Composable
fun AssignmentCard(detail: RecoveryDetailDto) {
    val hasAny = listOf(
        detail.reportedByName, detail.assignedToName, detail.assignedCce,
        detail.recoveryTeam, detail.recoveryStatus, detail.claimType,
    ).any { !it.isNullOrBlank() }
    if (!hasAny) return
    DetailSectionCard {
        SectionLabel("Assignment")
        LabelValueRow(label = "Reported by", value = detail.reportedByName)
        LabelValueRow(label = "Assigned to", value = detail.assignedToName)
        LabelValueRow(label = "Assigned CCE", value = detail.assignedCce)
        LabelValueRow(label = "Recovery team", value = detail.recoveryTeam)
        LabelValueRow(label = "Recovery status", value = detail.recoveryStatus)
        LabelValueRow(label = "Claim type", value = detail.claimType)
    }
}

@Composable
fun TowCard(detail: RecoveryDetailDto) {
    val dispatch = detail.activeTowDispatch
    if (dispatch == null && !detail.towRequired) return
    DetailSectionCard {
        SectionLabel("Tow")
        if (dispatch != null) {
            ActiveTowBody(dispatch)
        } else {
            Text(
                text = "Tow required — none dispatched",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
        detail.towVendor?.let { LabelValueRow(label = "Preferred vendor", value = it) }
        detail.onsiteVendor?.let { LabelValueRow(label = "On-site vendor", value = it) }
    }
}

@Composable
private fun ActiveTowBody(dispatch: ActiveTowDispatchDto) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            imageVector = Icons.Outlined.LocalShipping,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(18.dp),
        )
        Spacer(Modifier.width(8.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = dispatch.vendorName,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = "Requested ${dispatch.requestedAt}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        StatusChip(text = dispatch.status, tone = dispatchTone(dispatch.status))
    }
    dispatch.arrivedAt?.let {
        Spacer(Modifier.height(6.dp))
        LabelValueRow(label = "Arrived", value = it)
    }
}

@Composable
fun VouchersBadge(count: Int) {
    if (count <= 0) return
    DetailSectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StatusChip(text = "$count VOUCHERS", tone = PillTone.Blue)
            Spacer(Modifier.width(8.dp))
            Text(
                text = "issued for this recovery",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
fun PhotosRow(photos: List<RecoveryPhotoDto>) {
    if (photos.isEmpty()) return
    DetailSectionCard {
        SectionLabel("Photos (${photos.size})")
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(items = photos, key = { it.id }) { photo ->
                PhotoThumbnail(photo)
            }
        }
    }
}

@Composable
private fun PhotoThumbnail(photo: RecoveryPhotoDto) {
    // Avoid bringing Coil into this module — placeholder tile shows a
    // monospace excerpt of the URL filename so QA can spot a missing image
    // without an extra dependency. Real thumbnails land when we wire Coil.
    val filename = photo.url.substringAfterLast('/').take(8)
    Box(
        modifier = Modifier
            .size(72.dp)
            .background(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(8.dp),
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = filename,
            style = MaterialTheme.typography.labelSmall.copy(
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
            ),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

// --- helpers ----------------------------------------------------------------

private fun statusTone(status: String): PillTone = when (status.trim().uppercase()) {
    "OPEN" -> PillTone.Gold
    "IN_PROGRESS", "IN-PROGRESS", "INPROGRESS" -> PillTone.Blue
    "RESOLVED", "CLOSED" -> PillTone.Green
    "URGENT" -> PillTone.Red
    else -> PillTone.Slate
}

private fun dispatchTone(status: String): PillTone = when (status.trim().uppercase()) {
    "REQUESTED", "PENDING" -> PillTone.Gold
    "DISPATCHED", "EN_ROUTE", "ENROUTE" -> PillTone.Blue
    "ARRIVED", "COMPLETED" -> PillTone.Green
    "CANCELLED", "CANCELED", "FAILED" -> PillTone.Red
    else -> PillTone.Slate
}

private fun categoryTone(tag: String): PillTone? = when (tag.trim().uppercase()) {
    "ACCIDENT" -> PillTone.Red
    "BREAKDOWN" -> PillTone.Gold
    else -> null
}
