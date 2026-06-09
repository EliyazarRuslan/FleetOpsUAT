package com.goldbell.fleetops.ui.recoveries

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.LocalActivity
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.ui.components.AppBottomBar
import com.goldbell.fleetops.ui.components.ErrorBanner
import com.goldbell.fleetops.ui.recoveries.components.AssignmentCard
import com.goldbell.fleetops.ui.recoveries.components.CustomerCard
import com.goldbell.fleetops.ui.recoveries.components.HeaderCard
import com.goldbell.fleetops.ui.recoveries.components.IncidentCard
import com.goldbell.fleetops.ui.recoveries.components.PhotosRow
import com.goldbell.fleetops.ui.recoveries.components.TowCard
import com.goldbell.fleetops.ui.recoveries.components.VouchersBadge
import kotlinx.coroutines.launch

/**
 * Read-only detail surface for one recovery. Reached by tapping a row in
 * [RecoveriesScreen]; reads [RecoveryDetailViewModel.State] and routes
 * back/refresh through the supplied callbacks.
 *
 * Robustness notes:
 *  - 404 / network errors from the backend land in [State.error] as a
 *    plain message and are rendered as an [ErrorBanner] with Retry instead
 *    of crashing. The screen never assumes the detail payload exists.
 *  - Action buttons (Dispatch Tow / Issue Voucher) deliberately do NOT
 *    invoke the underlying repository here — the bottom-sheet flows live
 *    on [RecoveriesScreen]. Surfacing them as no-op "Coming soon" toasts
 *    keeps the API surface narrow for this PR; the follow-up plumbs the
 *    callbacks back to the list-screen sheet host.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecoveryDetailScreen(
    onBack: () -> Unit,
    onTabSelect: (String) -> Unit,
    viewModel: RecoveryDetailViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Recovery") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = "Back",
                        )
                    }
                },
                actions = {
                    IconButton(onClick = viewModel::load) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh")
                    }
                },
            )
        },
        bottomBar = { AppBottomBar(activeKey = "recovery", onSelect = onTabSelect) },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        containerColor = MaterialTheme.colorScheme.background,
    ) { padding ->
        RecoveryDetailBody(
            padding = padding,
            state = state,
            onRetry = viewModel::load,
            onCallPhone = { phone ->
                runCatching { uriHandler.openUri("tel:$phone") }
                    .onFailure {
                        scope.launch {
                            snackbarHostState.showSnackbar("Unable to start call")
                        }
                    }
            },
            onComingSoon = { label ->
                scope.launch {
                    snackbarHostState.showSnackbar("$label — coming soon")
                }
            },
            onBack = onBack,
        )
    }
}

@Composable
internal fun RecoveryDetailBody(
    padding: PaddingValues,
    state: RecoveryDetailViewModel.State,
    onRetry: () -> Unit,
    onCallPhone: (String) -> Unit,
    onComingSoon: (String) -> Unit,
    onBack: () -> Unit,
) {
    when {
        state.isLoading && state.detail == null -> LoadingBox(padding)
        state.error != null && state.detail == null -> ErrorBox(
            padding = padding,
            message = state.error,
            onRetry = onRetry,
        )
        state.detail == null -> EmptyBox(padding = padding, onBack = onBack)
        else -> DetailContent(
            padding = padding,
            detail = state.detail,
            error = state.error,
            onRetry = onRetry,
            onCallPhone = onCallPhone,
            onComingSoon = onComingSoon,
        )
    }
}

@Composable
private fun DetailContent(
    padding: PaddingValues,
    detail: RecoveryDetailDto,
    error: String?,
    onRetry: () -> Unit,
    onCallPhone: (String) -> Unit,
    onComingSoon: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .padding(padding)
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        // Inline banner when a refresh failed but we still have stale data.
        error?.let {
            ErrorBanner(message = it, onRetry = onRetry)
        }
        HeaderCard(detail = detail)
        CustomerCard(detail = detail, onCallPhone = onCallPhone)
        IncidentCard(detail = detail)
        AssignmentCard(detail = detail)
        TowCard(detail = detail)
        VouchersBadge(count = detail.vouchersIssued)
        PhotosRow(photos = detail.photos)
        ActionsRow(
            onDispatchTow = { onComingSoon("Dispatch Tow") },
            onIssueVoucher = { onComingSoon("Issue Voucher") },
        )
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun ActionsRow(
    onDispatchTow: () -> Unit,
    onIssueVoucher: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Button(
            onClick = onDispatchTow,
            modifier = Modifier.weight(1f),
        ) {
            Icon(
                imageVector = Icons.Outlined.LocalShipping,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.size(6.dp))
            Text("Dispatch Tow")
        }
        OutlinedButton(
            onClick = onIssueVoucher,
            modifier = Modifier.weight(1f),
        ) {
            Icon(
                imageVector = Icons.Outlined.LocalActivity,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.size(6.dp))
            Text("Issue Voucher")
        }
    }
}

@Composable
private fun LoadingBox(padding: PaddingValues) {
    Box(
        modifier = Modifier
            .padding(padding)
            .fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator()
    }
}

@Composable
private fun ErrorBox(padding: PaddingValues, message: String, onRetry: () -> Unit) {
    Column(
        modifier = Modifier
            .padding(padding)
            .fillMaxSize(),
    ) {
        ErrorBanner(message = message, onRetry = onRetry)
    }
}

@Composable
private fun EmptyBox(padding: PaddingValues, onBack: () -> Unit) {
    Column(
        modifier = Modifier
            .padding(padding)
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(64.dp))
        Text(
            text = "Recovery not found",
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        OutlinedButton(onClick = onBack) { Text("Back") }
    }
}
