package com.goldbell.fleetops.ui.recoveries.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.data.network.TowVendorDto
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi

/**
 * Modal bottom sheet for the "Dispatch Tow" flow.
 *
 * Selecting a vendor highlights a row in a vertical list of selectable
 * [Card]s — easier to tap on a phone than a dropdown for the small
 * vendor count we have today. The Dispatch button is disabled until a
 * vendor is chosen and remains disabled while [inFlight] is true.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DispatchTowSheet(
    recovery: RecoveryUi,
    vendors: List<TowVendorDto>,
    inFlight: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (vendorId: String, destination: String?, notes: String?) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedVendorId by remember { mutableStateOf<String?>(null) }
    var destination by remember { mutableStateOf("") }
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
                text = "Dispatch Tow",
                style = MaterialTheme.typography.titleLarge.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
            )
            Text(
                text = "${recovery.plate} · ${recovery.customer}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            VendorPicker(
                vendors = vendors,
                selectedId = selectedVendorId,
                onSelect = { selectedVendorId = it },
            )
            OutlinedTextField(
                value = destination,
                onValueChange = { destination = it },
                label = { Text("Destination (optional)") },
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
                    selectedVendorId?.let { vid ->
                        onSubmit(
                            vid,
                            destination.takeIf { it.isNotBlank() },
                            notes.takeIf { it.isNotBlank() },
                        )
                    }
                },
                enabled = !inFlight && selectedVendorId != null,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp),
            ) {
                Text(if (inFlight) "Dispatching…" else "Dispatch")
            }
        }
    }
}

@Composable
private fun VendorPicker(
    vendors: List<TowVendorDto>,
    selectedId: String?,
    onSelect: (String) -> Unit,
) {
    if (vendors.isEmpty()) {
        Text(
            text = "No tow vendors available.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = "Tow vendor",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        vendors.forEach { vendor ->
            val selected = vendor.id == selectedId
            Card(
                modifier = Modifier
                    .fillMaxWidth(),
                onClick = { onSelect(vendor.id) },
                colors = CardDefaults.cardColors(
                    containerColor = if (selected) {
                        MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)
                    } else {
                        MaterialTheme.colorScheme.surfaceVariant
                    },
                ),
                shape = RoundedCornerShape(10.dp),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column {
                        Text(
                            text = vendor.name,
                            style = MaterialTheme.typography.bodyMedium.copy(
                                fontWeight = FontWeight.SemiBold,
                            ),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        vendor.coverageArea?.let {
                            Text(
                                text = it,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    vendor.phone?.let {
                        Text(
                            text = it,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}
