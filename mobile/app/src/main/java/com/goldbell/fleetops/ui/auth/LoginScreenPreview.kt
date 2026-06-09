package com.goldbell.fleetops.ui.auth

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free previews for [LoginScreen]. Drives the stateless
 * [LoginCardContent] with hand-built [LoginUiState] values instead of the
 * runtime ViewModel, so the card renders in the IDE without a device. The
 * editable email/password fields are backed by local [remember] state so the
 * preview's text fields behave like the live screen.
 */
@Composable
private fun LoginPreviewCard(
    state: LoginUiState,
    initialPasswordVisible: Boolean = false,
) {
    var email by remember { mutableStateOf(state.email) }
    var password by remember { mutableStateOf(state.password) }
    var passwordVisible by remember { mutableStateOf(initialPasswordVisible) }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp),
            shape = RoundedCornerShape(20.dp),
            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surface,
            ),
        ) {
            LoginCardContent(
                contentPadding = PaddingValues(horizontal = 24.dp, vertical = 28.dp),
                state = state.copy(email = email, password = password),
                passwordVisible = passwordVisible,
                onTogglePasswordVisibility = { passwordVisible = !passwordVisible },
                onEmailChange = { email = it },
                onPasswordChange = { password = it },
                onSubmit = {},
                onSsoSubmit = {},
            )
        }
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun LoginScreenPreview() {
    FleetOpsTheme {
        LoginPreviewCard(
            state = LoginUiState(
                email = "ops.lead@goldbellcorp.com",
                password = "fleet-ops-demo",
                ssoAvailable = true,
            ),
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Error state",
)
@Composable
private fun LoginScreenErrorPreview() {
    FleetOpsTheme {
        LoginPreviewCard(
            state = LoginUiState(
                email = "ops.lead@goldbellcorp.com",
                password = "wrong-password",
                ssoAvailable = true,
                error = "Invalid email or password. Please try again.",
            ),
        )
    }
}
