package com.goldbell.fleetops.ui.assignments

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.assignments.model.AssignmentUi
import java.time.Duration
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

/**
 * Row item for [AssignmentsScreen]. Surfaces the vehicle identifier, severity
 * pill, summary and a relative "reported at" timestamp.
 */
@Composable
fun AssignmentCard(
    assignment: AssignmentUi,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(
        modifier = modifier
            .fillMaxWidth(),
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text(
                        text = assignment.vehicleNumber,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Spacer(Modifier.width(8.dp))
                    TypeBadge(type = assignment.type)
                }
                if (assignment.type == AssignmentUi.Type.BREAKDOWN) {
                    SeverityBadge(severity = assignment.severity)
                }
            }

            Text(
                text = assignment.summary,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 2,
            )

            val meta = buildString {
                if (assignment.location.isNotBlank()) {
                    append(assignment.location)
                }
                val relative = formatRelative(assignment.reportedAt)
                if (relative != null) {
                    if (isNotEmpty()) append(" • ")
                    append(relative)
                }
            }
            if (meta.isNotEmpty()) {
                Text(
                    text = meta,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun TypeBadge(type: AssignmentUi.Type) {
    val (label, color) = when (type) {
        AssignmentUi.Type.BREAKDOWN -> "Breakdown" to MaterialTheme.colorScheme.error
        AssignmentUi.Type.DETAILING -> "Detailing" to MaterialTheme.colorScheme.primary
    }
    Surface(
        color = color.copy(alpha = 0.15f),
        contentColor = color,
        shape = RoundedCornerShape(6.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
        )
    }
}

@Composable
private fun SeverityBadge(severity: AssignmentUi.Severity) {
    val (label, color) = when (severity) {
        AssignmentUi.Severity.HIGH -> "High" to MaterialTheme.colorScheme.error
        AssignmentUi.Severity.MEDIUM -> "Medium" to MaterialTheme.colorScheme.tertiary
        AssignmentUi.Severity.LOW -> "Low" to MaterialTheme.colorScheme.primary
        AssignmentUi.Severity.UNKNOWN -> "—" to MaterialTheme.colorScheme.surfaceVariant
    }
    Surface(
        color = color.copy(alpha = 0.15f),
        contentColor = if (color == Color.Unspecified) MaterialTheme.colorScheme.onSurface else color,
        shape = RoundedCornerShape(100.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
    Spacer(Modifier.height(0.dp))
}

/**
 * Minimal ISO-8601 relative formatter. Avoids pulling in a third-party lib
 * for what is essentially cosmetic display text.
 */
private fun formatRelative(isoTimestamp: String?): String? {
    if (isoTimestamp.isNullOrBlank()) return null
    val instant = runCatching { OffsetDateTime.parse(isoTimestamp) }
        .recoverCatching { OffsetDateTime.parse(isoTimestamp.replace(" ", "T") + "Z") }
        .getOrNull() ?: return null
    val now = OffsetDateTime.now()
    val duration = try {
        Duration.between(instant, now)
    } catch (_: DateTimeParseException) {
        return null
    }
    val minutes = duration.toMinutes()
    return when {
        minutes < 1 -> "just now"
        minutes < 60 -> "${minutes}m ago"
        minutes < 60 * 24 -> "${minutes / 60}h ago"
        else -> "${minutes / (60 * 24)}d ago"
    }
}
