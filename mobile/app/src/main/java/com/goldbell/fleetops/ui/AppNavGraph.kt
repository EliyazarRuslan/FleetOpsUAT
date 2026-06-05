package com.goldbell.fleetops.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.goldbell.fleetops.data.auth.AuthRepository
import com.goldbell.fleetops.data.auth.UserSession
import com.goldbell.fleetops.ui.assignments.AssignmentsScreen
import com.goldbell.fleetops.ui.assignments.model.AssignmentUi
import com.goldbell.fleetops.ui.auth.LoginScreen
import com.goldbell.fleetops.ui.customercharges.CustomerChargesScreen
import com.goldbell.fleetops.ui.detailing.DetailingFormScreen
import com.goldbell.fleetops.ui.form.BreakdownFormScreen
import com.goldbell.fleetops.ui.nav.Route
import com.goldbell.fleetops.ui.recoveries.RecoveriesScreen
import com.goldbell.fleetops.ui.recoveries.RecoveryDetailScreen
import com.goldbell.fleetops.ui.vouchers.VouchersScreen
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Session-aware root composable.
 *
 * Observes [AuthRepository.session] and drives the graph:
 *  - `null`  → login flow (single destination for now).
 *  - present → authenticated graph: assignments list → breakdown form.
 *
 * Feature agents (push, outbox, ...) should add their destinations inside
 * [AuthenticatedGraph] and keep all shared routes in
 * [com.goldbell.fleetops.ui.nav.Route].
 */
@Composable
fun AppNavGraph(
    navController: NavHostController = rememberNavController(),
    sessionViewModel: AppSessionViewModel = hiltViewModel(),
) {
    val sessionState by sessionViewModel.sessionState.collectAsState()

    when (val state = sessionState) {
        AppSessionViewModel.SessionState.Loading -> SessionSplash()

        AppSessionViewModel.SessionState.LoggedOut -> UnauthenticatedGraph(
            navController = navController,
        )

        is AppSessionViewModel.SessionState.LoggedIn -> AuthenticatedGraph(
            navController = navController,
            session = state.session,
            onLogout = sessionViewModel::logout,
        )
    }
}

@Composable
private fun UnauthenticatedGraph(
    navController: NavHostController,
) {
    NavHost(
        navController = navController,
        startDestination = ROUTE_LOGIN,
    ) {
        composable(ROUTE_LOGIN) {
            LoginScreen(
                onLoginSuccess = {
                    // No-op: the session flow flips to LoggedIn and the
                    // outer graph re-drives itself to the authenticated tree.
                },
            )
        }
    }
}

@Composable
private fun AuthenticatedGraph(
    navController: NavHostController,
    session: UserSession,
    onLogout: () -> Unit,
) {
    // `session` and `onLogout` are kept in the signature so push / outbox
    // agents can plumb them into nested destinations without another refactor.
    @Suppress("UNUSED_EXPRESSION") session
    @Suppress("UNUSED_EXPRESSION") onLogout

    NavHost(
        navController = navController,
        // Temporary: land on Recoveries to preview Variant C glass redesign.
        // Revert to Route.Assignments once preview QA is done.
        startDestination = Route.Recoveries,
    ) {
        composable(Route.Assignments) {
            AssignmentsScreen(
                onOpenAssignment = { assignment ->
                    val target = when (assignment.type) {
                        AssignmentUi.Type.DETAILING -> Route.detailing(assignment.id)
                        AssignmentUi.Type.BREAKDOWN -> Route.form(assignment.id)
                    }
                    navController.navigate(target)
                },
                onTabSelect = { key -> navController.handleTabSelect(key) },
            )
        }
        composable(
            route = Route.FormPattern,
            arguments = listOf(
                navArgument(Route.FormArgAssignmentId) { type = NavType.StringType },
            ),
        ) { backStackEntry ->
            val assignmentId = backStackEntry.arguments
                ?.getString(Route.FormArgAssignmentId)
            BreakdownFormScreen(
                assignmentId = assignmentId,
                onBack = { navController.popBackStack() },
                onSuccess = { navController.popBackStack() },
            )
        }
        composable(
            route = Route.DetailingPattern,
            arguments = listOf(
                navArgument(Route.DetailingArgAssignmentId) { type = NavType.StringType },
            ),
        ) { backStackEntry ->
            val assignmentId = backStackEntry.arguments
                ?.getString(Route.DetailingArgAssignmentId)
            DetailingFormScreen(
                assignmentId = assignmentId,
                onBack = { navController.popBackStack() },
                onSuccess = { navController.popBackStack() },
            )
        }
        composable(Route.Recoveries) {
            RecoveriesScreen(
                onOpenRecovery = { recovery ->
                    navController.navigate(Route.recoveryDetail(recovery.id))
                },
                onTabSelect = { key -> navController.handleTabSelect(key) },
            )
        }
        composable(
            route = Route.RecoveryDetailPattern,
            arguments = listOf(
                navArgument(Route.RecoveryArgId) { type = NavType.StringType },
            ),
        ) {
            RecoveryDetailScreen(
                onBack = { navController.popBackStack() },
                onTabSelect = { key -> navController.handleTabSelect(key) },
            )
        }
        composable(Route.Vouchers) {
            VouchersScreen(
                onTabSelect = { key -> navController.handleTabSelect(key) },
            )
        }
        composable(Route.CustomerCharges) {
            CustomerChargesScreen(
                onTabSelect = { key -> navController.handleTabSelect(key) },
            )
        }
    }
}

private fun NavHostController.handleTabSelect(key: String) {
    val target = when (key) {
        "home" -> Route.Assignments
        "recovery" -> Route.Recoveries
        "vouchers" -> Route.Vouchers
        "charges" -> Route.CustomerCharges
        else -> return
    }
    if (currentDestination?.route != target) {
        navigate(target) { launchSingleTop = true }
    }
}

/** Route name for the login screen — kept private since it's not shared. */
private const val ROUTE_LOGIN = "login"

@Composable
private fun SessionSplash() {
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator()
    }
}

/**
 * Bridges [AuthRepository.session] into a [StateFlow] that carries an
 * explicit `Loading` bucket. Without this the UI would flash Login for
 * one frame while DataStore is still reading from disk.
 */
@HiltViewModel
class AppSessionViewModel @Inject constructor(
    authRepository: AuthRepository,
) : ViewModel() {

    sealed interface SessionState {
        data object Loading : SessionState
        data object LoggedOut : SessionState
        data class LoggedIn(val session: UserSession) : SessionState
    }

    private val repository: AuthRepository = authRepository

    val sessionState: StateFlow<SessionState> = authRepository.session
        .toSessionStateFlow()
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = SessionState.Loading,
        )

    fun logout() {
        viewModelScope.launch { repository.logout() }
    }

    private fun Flow<UserSession?>.toSessionStateFlow(): Flow<SessionState> = flow {
        emit(SessionState.Loading)
        collect { session ->
            emit(
                if (session == null) SessionState.LoggedOut
                else SessionState.LoggedIn(session),
            )
        }
    }
}
