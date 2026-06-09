package com.goldbell.fleetops.ui.assignments

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.goldbell.fleetops.ui.components.AppBottomBar

/**
 * Top-level list screen. Shows all assignments routed to the current user.
 *
 * Pull-to-refresh lives in Material3 only in very recent Compose versions; to
 * stay compatible with the current BOM we expose a refresh IconButton in the
 * top bar and a thin [LinearProgressIndicator] while the list is reloading.
 *
 * @param onOpenAssignment callback invoked when the user taps a card. Expected
 *   to navigate to the breakdown form for that assignment id.
 * @param submittedFlash optional one-shot string shown in a snackbar when the
 *   user returns here after successfully submitting a report. Cleared by
 *   [onFlashConsumed].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AssignmentsScreen(
    onOpenAssignment: (com.goldbell.fleetops.ui.assignments.model.AssignmentUi) -> Unit,
    submittedFlash: String? = null,
    onFlashConsumed: () -> Unit = {},
    onTabSelect: (String) -> Unit = {},
    viewModel: AssignmentsViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(submittedFlash) {
        if (submittedFlash != null) {
            snackbarHostState.showSnackbar(submittedFlash)
            onFlashConsumed()
        }
    }

    LaunchedEffect(state.error) {
        state.error?.let { snackbarHostState.showSnackbar(it) }
    }

    AssignmentsScreenContent(
        state = state,
        onOpenAssignment = onOpenAssignment,
        onRefresh = viewModel::refresh,
        onTabSelect = onTabSelect,
        snackbarHostState = snackbarHostState,
    )
}

/**
 * Stateless body for [AssignmentsScreen]. Renders loading / empty / list off a
 * single [AssignmentsState] plus callbacks, so it can be previewed in the IDE
 * without Hilt or a ViewModel. Snackbar effects stay in the stateful
 * [AssignmentsScreen]; only the [snackbarHostState] is threaded in here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AssignmentsScreenContent(
    state: AssignmentsState,
    onOpenAssignment: (com.goldbell.fleetops.ui.assignments.model.AssignmentUi) -> Unit,
    onRefresh: () -> Unit,
    onTabSelect: (String) -> Unit = {},
    snackbarHostState: SnackbarHostState = remember { SnackbarHostState() },
) {
    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(text = "My Assignments") },
                actions = {
                    IconButton(onClick = onRefresh, enabled = !state.isLoading) {
                        Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = { AppBottomBar(activeKey = "home", onSelect = onTabSelect) },
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (state.isLoading) {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                when {
                    state.assignments.isEmpty() && state.isLoading -> LoadingState()
                    state.assignments.isEmpty() -> EmptyState()
                    else -> AssignmentsList(
                        padding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                        onOpenAssignment = onOpenAssignment,
                        state = state,
                    )
                }
            }
        }
    }
}

@Composable
private fun AssignmentsList(
    padding: PaddingValues,
    onOpenAssignment: (com.goldbell.fleetops.ui.assignments.model.AssignmentUi) -> Unit,
    state: AssignmentsState,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(items = state.assignments, key = { it.id }) { assignment ->
            AssignmentCard(
                assignment = assignment,
                onClick = { onOpenAssignment(assignment) },
            )
        }
    }
}

@Composable
private fun LoadingState() {
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator()
    }
}

@Composable
private fun EmptyState() {
    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = "No assignments yet",
            style = MaterialTheme.typography.titleMedium,
        )
        Text(
            text = "Tap refresh to try again.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
