package com.goldbell.fleetops.ui.recoveries.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi

/**
 * Modal bottom sheet for the "Issue Recovery Voucher" flow.
 *
 * Three optional inputs — amount, valid-until ISO string, notes. Server
 * defaults apply when fields are blank. Amount is parsed with [String.toDoubleOrNull]
 * so non-numeric input is silently treated as "let the server decide".
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IssueRecoveryVoucherSheet(
    recovery: RecoveryUi,
    inFlight: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (amount: Double?, validUntil: String?, notes: String?) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var amount by remember { mutableStateOf("") }
    var validUntil by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = "Issue Recovery Voucher",
                style = MaterialTheme.typography.titleLarge.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
            )
            Text(
                text = "${recovery.plate} · ${recovery.customer}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = amount,
                onValueChange = { amount = it.filter { c -> c.isDigit() || c == '.' } },
                label = { Text("Amount (SGD, optional)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = validUntil,
                onValueChange = { validUntil = it },
                label = { Text("Valid until (YYYY-MM-DD, optional)") },
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it },
                label = { Text("Notes (optional)") },
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    onSubmit(
                        amount.toDoubleOrNull(),
                        validUntil.takeIf { it.isNotBlank() },
                        notes.takeIf { it.isNotBlank() },
                    )
                },
                enabled = !inFlight,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp),
            ) {
                Text(if (inFlight) "Issuing…" else "Issue")
            }
        }
    }
}
