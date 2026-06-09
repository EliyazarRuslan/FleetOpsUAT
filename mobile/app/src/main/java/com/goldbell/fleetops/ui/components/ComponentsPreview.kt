package com.goldbell.fleetops.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import com.goldbell.fleetops.ui.theme.PillTone

/**
 * Hilt-free Android Studio previews for the shared [ui.components] widgets.
 * Each preview wraps the real composable in [FleetOpsTheme] with literal
 * sample args + no-op callbacks so they render in the IDE without touching
 * any ViewModel / DI graph. Kept in the same package so package-private
 * helpers (e.g. the chip's tone mapping) stay reachable.
 */

@Preview(showBackground = true, name = "AppBottomBar")
@Composable
private fun AppBottomBarPreview() {
    var activeKey by remember { mutableStateOf("recovery") }
    FleetOpsTheme {
        AppBottomBar(
            activeKey = activeKey,
            onSelect = { activeKey = it },
        )
    }
}

@Preview(showBackground = true, name = "ErrorBanner")
@Composable
private fun ErrorBannerPreview() {
    FleetOpsTheme {
        ErrorBanner(
            message = "Couldn't reach the fleet service. Pull to refresh or tap Retry.",
            onRetry = {},
        )
    }
}

@Preview(showBackground = true, name = "StatCard")
@Composable
private fun StatCardPreview() {
    FleetOpsTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            Row(
                modifier = Modifier.padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                StatCard(label = "OPEN", value = "12", modifier = Modifier.weight(1f))
                StatCard(label = "URGENT", value = "3", modifier = Modifier.weight(1f))
                StatCard(label = "VALUE", value = "$8.4k", modifier = Modifier.weight(1f))
            }
        }
    }
}

@Preview(showBackground = true, name = "StatusChip")
@Composable
private fun StatusChipPreview() {
    FleetOpsTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatusChip(text = "URGENT", tone = PillTone.Red)
                    StatusChip(text = "PENDING", tone = PillTone.Gold)
                    StatusChip(text = "DISPATCHED", tone = PillTone.Blue)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatusChip(text = "RESOLVED", tone = PillTone.Green)
                    StatusChip(text = "DISPUTED", tone = PillTone.Rose)
                    StatusChip(text = "DRAFT", tone = PillTone.Slate)
                }
            }
        }
    }
}

@Preview(showBackground = true, name = "ReasonDialog")
@Composable
private fun ReasonDialogPreview() {
    FleetOpsTheme {
        ReasonDialog(
            title = "Void voucher",
            confirmLabel = "Void",
            onConfirm = {},
            onDismiss = {},
        )
    }
}
