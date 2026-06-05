package com.goldbell.fleetops.ui.customercharges

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeTopAppBar
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.goldbell.fleetops.ui.components.AppBottomBar
import com.goldbell.fleetops.ui.components.ErrorBanner
import com.goldbell.fleetops.ui.components.ReasonDialog
import com.goldbell.fleetops.ui.components.StatCard
import com.goldbell.fleetops.ui.customercharges.components.ChargeRow
import com.goldbell.fleetops.ui.customercharges.model.ChargeAction
import com.goldbell.fleetops.ui.customercharges.model.ChargeStatus
import com.goldbell.fleetops.ui.customercharges.model.CustomerChargeUi
import kotlinx.coroutines.launch

/**
 * Top-level Customer Charges screen.
 *
 * Action handling is owned by the screen:
 *  - SEND fires directly
 *  - MARK_PAID fires with `paidAt=null` (server defaults to "now")
 *  - WAIVE / DISPUTE open a [ReasonDialog] before calling the VM.
 */
@Composable
fun CustomerChargesScreen(
    onChargeAction: (CustomerChargeUi, ChargeAction) -> Unit = { _, _ -> },
    onTabSelect: (String) -> Unit = {},
    viewModel: CustomerChargesViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var reasonPrompt by remember { mutableStateOf<ReasonPrompt?>(null) }

    LaunchedEffect(state.error) {
        state.error?.let { snackbarHostState.showSnackbar(it) }
    }

    fun finish(ok: Boolean, err: String?, successLabel: String) {
        val msg = if (ok) successLabel else (err ?: "Action failed")
        scope.launch { snackbarHostState.showSnackbar(msg) }
    }

    CustomerChargesScreenContent(
        state = state,
        onStatusFilterChange = viewModel::onStatusFilterChange,
        onRefresh = viewModel::refresh,
        onChargeAction = { charge, action, _ ->
            onChargeAction(charge, action)
            when (action) {
                ChargeAction.SEND -> viewModel.runAction(
                    charge = charge,
                    action = ChargeAction.SEND,
                    onDone = { ok, err -> finish(ok, err, "Charge sent") },
                )
                ChargeAction.MARK_PAID -> viewModel.runAction(
                    charge = charge,
                    action = ChargeAction.MARK_PAID,
                    onDone = { ok, err -> finish(ok, err, "Marked paid") },
                )
                ChargeAction.WAIVE -> reasonPrompt =
                    ReasonPrompt(charge = charge, action = ChargeAction.WAIVE)
                ChargeAction.DISPUTE -> reasonPrompt =
                    ReasonPrompt(charge = charge, action = ChargeAction.DISPUTE)
            }
        },
        onTabSelect = onTabSelect,
        snackbarHostState = snackbarHostState,
    )

    reasonPrompt?.let { prompt ->
        val title = if (prompt.action == ChargeAction.WAIVE) {
            "Waive charge ${prompt.charge.ref}?"
        } else {
            "Dispute charge ${prompt.charge.ref}?"
        }
        val confirmLabel = if (prompt.action == ChargeAction.WAIVE) "Waive" else "Dispute"
        ReasonDialog(
            title = title,
            confirmLabel = confirmLabel,
            onConfirm = { reason ->
                viewModel.runAction(
                    charge = prompt.charge,
                    action = prompt.action,
                    reason = reason,
                    onDone = { ok, err ->
                        reasonPrompt = null
                        val label = if (prompt.action == ChargeAction.WAIVE) "Charge waived"
                        else "Charge disputed"
                        finish(ok, err, label)
                    },
                )
            },
            onDismiss = { reasonPrompt = null },
        )
    }
}

private data class ReasonPrompt(
    val charge: CustomerChargeUi,
    val action: ChargeAction,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CustomerChargesScreenContent(
    state: CustomerChargesViewModel.State,
    onStatusFilterChange: (ChargeStatus) -> Unit,
    onRefresh: () -> Unit,
    onChargeAction: (CustomerChargeUi, ChargeAction, String?) -> Unit = { _, _, _ -> },
    onTabSelect: (String) -> Unit,
    snackbarHostState: SnackbarHostState = remember { SnackbarHostState() },
) {
    Scaffold(
        topBar = {
            LargeTopAppBar(
                title = {
                    Column {
                        Text("Customer Charges")
                        Text(
                            text = "${state.sentCount} awaiting payment",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh")
                    }
                },
            )
        },
        bottomBar = { AppBottomBar(activeKey = "charges", onSelect = onTabSelect) },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        containerColor = MaterialTheme.colorScheme.background,
    ) { padding ->
        Column(modifier = Modifier.padding(padding).fillMaxSize()) {
            StatGrid(state = state)
            FilterRow(
                selected = state.statusFilter,
                onSelect = onStatusFilterChange,
                countAll = state.countAll,
                draftCount = state.draftCount,
                sentCount = state.sentCount,
                paidCount = state.paidCount,
            )
            state.error?.let { ErrorBanner(message = it, onRetry = onRefresh) }
            PullToRefreshBox(
                isRefreshing = state.isLoading,
                onRefresh = onRefresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize().fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(items = state.items, key = { it.id }) { charge ->
                        ChargeRow(
                            charge = charge,
                            onAction = { action -> onChargeAction(charge, action, null) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun StatGrid(state: CustomerChargesViewModel.State) {
    val gap = 8.dp
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(gap),
    ) {
        StatCard("Draft", state.draftCount.toString(), Modifier.weight(1f))
        StatCard("Sent", state.sentCount.toString(), Modifier.weight(1f))
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(gap),
    ) {
        StatCard("Paid", state.paidCount.toString(), Modifier.weight(1f))
        StatCard("Waived", state.waivedCount.toString(), Modifier.weight(1f))
    }
    Spacer(Modifier.height(4.dp))
}

@Composable
private fun FilterRow(
    selected: ChargeStatus,
    onSelect: (ChargeStatus) -> Unit,
    countAll: Int,
    draftCount: Int,
    sentCount: Int,
    paidCount: Int,
) {
    val entries = listOf(
        Triple(ChargeStatus.ALL, "All", countAll),
        Triple(ChargeStatus.DRAFT, "Draft", draftCount),
        Triple(ChargeStatus.SENT, "Sent", sentCount),
        Triple(ChargeStatus.PAID, "Paid", paidCount),
    )
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        entries.forEach { (value, label, count) ->
            FilterChip(
                selected = selected == value,
                onClick = { onSelect(value) },
                label = { Text("$label ($count)") },
            )
        }
    }
}

