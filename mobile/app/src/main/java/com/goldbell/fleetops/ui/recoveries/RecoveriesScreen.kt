package com.goldbell.fleetops.ui.recoveries

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.rememberCoroutineScope
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.goldbell.fleetops.ui.components.AppBottomBar
import com.goldbell.fleetops.ui.components.ErrorBanner
import kotlinx.coroutines.launch
import com.goldbell.fleetops.ui.recoveries.components.DispatchTowSheet
import com.goldbell.fleetops.ui.recoveries.components.IssueRecoveryVoucherSheet
import com.goldbell.fleetops.ui.recoveries.components.RecoveryRow
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUrgency

/**
 * Hilt-bound entry point for the Recoveries screen. Owns the bottom-sheet
 * mode so the host nav graph doesn't have to thread `onDispatchTow` /
 * `onIssueVoucher` into a new destination.
 */
@Composable
fun RecoveriesScreen(
    onOpenRecovery: (RecoveryUi) -> Unit = {},
    onDispatchTow: (RecoveryUi) -> Unit = {},
    onIssueVoucher: (RecoveryUi) -> Unit = {},
    onTabSelect: (String) -> Unit = {},
    viewModel: RecoveriesViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var sheetMode by remember { mutableStateOf<RecoverySheetMode?>(null) }

    // Surface load errors via snackbar (auto-clears on successful refresh).
    LaunchedEffect(state.error) {
        state.error?.let { snackbarHostState.showSnackbar(it) }
    }

    RecoveriesScreenContent(
        state = state,
        onFilterChange = viewModel::onFilterChange,
        onRefresh = viewModel::refresh,
        onOpenRecovery = onOpenRecovery,
        onDispatchTow = { recovery ->
            sheetMode = RecoverySheetMode.DispatchTow(recovery)
            onDispatchTow(recovery)
        },
        onIssueVoucher = { recovery ->
            sheetMode = RecoverySheetMode.IssueVoucher(recovery)
            onIssueVoucher(recovery)
        },
        onTabSelect = onTabSelect,
        snackbarHostState = snackbarHostState,
    )

    when (val mode = sheetMode) {
        is RecoverySheetMode.DispatchTow -> DispatchTowSheet(
            recovery = mode.recovery,
            vendors = state.towVendors,
            inFlight = state.isActionInFlight,
            onDismiss = { sheetMode = null },
            onSubmit = { vendorId, destination, notes ->
                viewModel.dispatchTow(
                    recoveryId = mode.recovery.id,
                    vendorId = vendorId,
                    destination = destination,
                    notes = notes,
                    onDone = { ok, err ->
                        sheetMode = null
                        val msg = if (ok) "Tow dispatched" else (err ?: "Dispatch failed")
                        scope.launch { snackbarHostState.showSnackbar(msg) }
                    },
                )
            },
        )
        is RecoverySheetMode.IssueVoucher -> IssueRecoveryVoucherSheet(
            recovery = mode.recovery,
            inFlight = state.isActionInFlight,
            onDismiss = { sheetMode = null },
            onSubmit = { amount, validUntil, notes ->
                viewModel.issueRecoveryVoucher(
                    recoveryId = mode.recovery.id,
                    amount = amount,
                    validUntil = validUntil,
                    notes = notes,
                    onDone = { ok, err ->
                        sheetMode = null
                        val msg = if (ok) "Voucher issued" else (err ?: "Issue failed")
                        scope.launch { snackbarHostState.showSnackbar(msg) }
                    },
                )
            },
        )
        null -> Unit
    }
}

/**
 * Discriminated bottom-sheet state for the Recoveries screen — either the
 * Dispatch Tow flow or the Issue Voucher flow, scoped to a single row.
 */
private sealed interface RecoverySheetMode {
    val recovery: RecoveryUi

    data class DispatchTow(override val recovery: RecoveryUi) : RecoverySheetMode
    data class IssueVoucher(override val recovery: RecoveryUi) : RecoverySheetMode
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RecoveriesScreenContent(
    state: RecoveriesViewModel.State,
    onFilterChange: (RecoveryUrgency) -> Unit,
    onRefresh: () -> Unit,
    onOpenRecovery: (RecoveryUi) -> Unit,
    onDispatchTow: (RecoveryUi) -> Unit = {},
    onIssueVoucher: (RecoveryUi) -> Unit = {},
    onTabSelect: (String) -> Unit,
    snackbarHostState: SnackbarHostState = remember { SnackbarHostState() },
) {
    val displayed = state.items.filter { it.urgency == state.filter }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Recoveries") },
                actions = {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh")
                    }
                },
            )
        },
        bottomBar = { AppBottomBar(activeKey = "recovery", onSelect = onTabSelect) },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        containerColor = MaterialTheme.colorScheme.background,
    ) { padding ->
        Column(modifier = Modifier.padding(padding).fillMaxSize()) {
            FilterRow(
                filter = state.filter,
                counts = state.counts,
                onSelect = onFilterChange,
            )
            state.error?.let { ErrorBanner(message = it, onRetry = onRefresh) }
            PullToRefreshBox(
                isRefreshing = state.isLoading,
                onRefresh = onRefresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize().fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (displayed.isEmpty()) {
                        item {
                            Box(
                                modifier = Modifier.fillParentMaxSize(),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = "No Recoveries Yet",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        items(items = displayed, key = { it.id }) { recovery ->
                            RecoveryRow(
                                item = recovery,
                                onClick = { onOpenRecovery(recovery) },
                                onDispatchTow = { onDispatchTow(recovery) },
                                onIssueVoucher = { onIssueVoucher(recovery) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FilterRow(
    filter: RecoveryUrgency,
    counts: Map<RecoveryUrgency, Int>,
    onSelect: (RecoveryUrgency) -> Unit,
) {
    val entries = listOf(
        RecoveryUrgency.URGENT to "Urgent",
        RecoveryUrgency.OPEN to "Open",
        RecoveryUrgency.RESOLVED to "Resolved",
    )
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        entries.forEach { (value, label) ->
            val count = counts[value] ?: 0
            FilterChip(
                selected = filter == value,
                onClick = { onSelect(value) },
                label = { Text("$label ($count)") },
            )
        }
    }
}

