package com.goldbell.fleetops.ui.vouchers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import com.goldbell.fleetops.ui.vouchers.components.VoucherRow
import com.goldbell.fleetops.ui.vouchers.model.VoucherAction
import com.goldbell.fleetops.ui.vouchers.model.VoucherType
import com.goldbell.fleetops.ui.vouchers.model.VoucherUi
import kotlinx.coroutines.launch

/**
 * Top-level Vouchers screen — repo-backed via [VouchersViewModel].
 *
 * Action handling is owned by the screen: SEND / REDEEM fire directly; VOID
 * prompts for a reason via [ReasonDialog] before calling the VM.
 *
 * The `onVoucherAction` callback is kept for testability — defaults to a
 * no-op because the screen self-services actions now.
 */
@Composable
fun VouchersScreen(
    onIssueVoucher: () -> Unit = {},
    onVoucherAction: (VoucherUi, VoucherAction) -> Unit = { _, _ -> },
    onTabSelect: (String) -> Unit = {},
    viewModel: VouchersViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var voidTarget by remember { mutableStateOf<VoucherUi?>(null) }

    LaunchedEffect(state.error) {
        state.error?.let { snackbarHostState.showSnackbar(it) }
    }

    fun finish(ok: Boolean, err: String?, successLabel: String) {
        val msg = if (ok) successLabel else (err ?: "Action failed")
        scope.launch { snackbarHostState.showSnackbar(msg) }
    }

    VouchersScreenContent(
        state = state,
        onTypeFilterChange = viewModel::onTypeFilterChange,
        onRefresh = viewModel::refresh,
        onIssueVoucher = onIssueVoucher,
        onVoucherAction = { voucher, action, _ ->
            onVoucherAction(voucher, action)
            when (action) {
                VoucherAction.VOID -> voidTarget = voucher
                VoucherAction.SEND -> viewModel.runAction(
                    voucher = voucher,
                    action = action,
                    onDone = { ok, err -> finish(ok, err, "Voucher sent") },
                )
                VoucherAction.REDEEM -> viewModel.runAction(
                    voucher = voucher,
                    action = action,
                    onDone = { ok, err -> finish(ok, err, "Voucher redeemed") },
                )
            }
        },
        onTabSelect = onTabSelect,
        snackbarHostState = snackbarHostState,
    )

    voidTarget?.let { target ->
        ReasonDialog(
            title = "Void voucher ${target.ref}?",
            confirmLabel = "Void",
            onConfirm = { reason ->
                viewModel.runAction(
                    voucher = target,
                    action = VoucherAction.VOID,
                    reason = reason,
                    onDone = { ok, err ->
                        voidTarget = null
                        finish(ok, err, "Voucher voided")
                    },
                )
            },
            onDismiss = { voidTarget = null },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun VouchersScreenContent(
    state: VouchersViewModel.State,
    onTypeFilterChange: (VoucherType) -> Unit,
    onRefresh: () -> Unit,
    onIssueVoucher: () -> Unit = {},
    onVoucherAction: (VoucherUi, VoucherAction, String?) -> Unit = { _, _, _ -> },
    onTabSelect: (String) -> Unit,
    snackbarHostState: SnackbarHostState = remember { SnackbarHostState() },
) {
    Scaffold(
        topBar = { TopAppBar(title = { Text("Vouchers") }) },
        bottomBar = { AppBottomBar(activeKey = "vouchers", onSelect = onTabSelect) },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                text = { Text("Issue") },
                icon = { Icon(Icons.Outlined.Add, contentDescription = null) },
                onClick = onIssueVoucher,
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { padding ->
        Column(modifier = Modifier.padding(padding).fillMaxSize()) {
            StatRow(
                issuedToday = state.issuedToday,
                redeemedToday = state.redeemedToday,
            )
            FilterRow(
                selected = state.typeFilter,
                onSelect = onTypeFilterChange,
                countAll = state.countAll,
                countRecovery = state.countRecovery,
                countExchange = state.countExchange,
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
                    items(items = state.items, key = { it.id }) { voucher ->
                        VoucherRow(
                            voucher = voucher,
                            onAction = { action -> onVoucherAction(voucher, action, null) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun StatRow(issuedToday: Int, redeemedToday: Int) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        StatCard(
            label = "Issued today",
            value = issuedToday.toString(),
            modifier = Modifier.weight(1f),
        )
        StatCard(
            label = "Redeemed today",
            value = redeemedToday.toString(),
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun FilterRow(
    selected: VoucherType,
    onSelect: (VoucherType) -> Unit,
    countAll: Int,
    countRecovery: Int,
    countExchange: Int,
) {
    val entries = listOf(
        Triple(VoucherType.ALL, "All", countAll),
        Triple(VoucherType.RECOVERY, "Recovery", countRecovery),
        Triple(VoucherType.EXCHANGE, "Exchange", countExchange),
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

