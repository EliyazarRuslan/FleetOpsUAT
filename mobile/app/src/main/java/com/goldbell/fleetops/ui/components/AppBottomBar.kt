package com.goldbell.fleetops.ui.components

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.LocalActivity
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * One entry on [AppBottomBar]. [key] is the discriminator passed back via
 * `onSelect`; [label] and [icon] are the visible parts of the tab.
 */
data class BottomTab(
    val key: String,
    val label: String,
    val icon: ImageVector,
)

/**
 * Default tab set for the command-centre's main surfaces. The keys are
 * deliberately stable so the host nav graph can switch on them without
 * importing anything from the bottom-bar file itself.
 */
val AppBottomTabs: List<BottomTab> = listOf(
    BottomTab("home", "Home", Icons.Outlined.Home),
    BottomTab("recovery", "Recovery", Icons.Outlined.LocalShipping),
    BottomTab("vouchers", "Vouchers", Icons.Outlined.LocalActivity),
    BottomTab("charges", "Charges", Icons.AutoMirrored.Outlined.ReceiptLong),
)

/**
 * M3 NavigationBar wired to the closed [AppBottomTabs] set. Picking a tab
 * forwards its [BottomTab.key] to [onSelect] — the nav graph owns the
 * actual routing decision.
 */
@Composable
fun AppBottomBar(
    activeKey: String,
    onSelect: (String) -> Unit,
) {
    NavigationBar(
        containerColor = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp,
    ) {
        AppBottomTabs.forEach { tab ->
            NavigationBarItem(
                selected = activeKey == tab.key,
                onClick = { onSelect(tab.key) },
                icon = { Icon(tab.icon, contentDescription = tab.label) },
                label = { Text(tab.label, fontSize = 11.sp) },
            )
        }
    }
}
