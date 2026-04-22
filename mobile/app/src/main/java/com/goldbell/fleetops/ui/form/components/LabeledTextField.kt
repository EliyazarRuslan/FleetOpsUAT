package com.goldbell.fleetops.ui.form.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * Shared label + [OutlinedTextField] pair used throughout the breakdown form.
 *
 * Keeping this a thin wrapper (no trailing icons, no masking) lets the form
 * stay consistent without dragging in styling decisions every field.
 */
@Composable
fun LabeledTextField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    errorMessage: String? = null,
    supportingText: String? = null,
    enabled: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    placeholder: String? = null,
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            text = if (required) "$label *" else label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Medium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = singleLine,
            minLines = minLines,
            maxLines = maxLines,
            isError = errorMessage != null,
            enabled = enabled,
            keyboardOptions = keyboardOptions,
            placeholder = placeholder?.let { p -> { Text(p) } },
            supportingText = resolveSupportingText(errorMessage, supportingText),
        )
    }
}

private fun resolveSupportingText(
    errorMessage: String?,
    supportingText: String?,
): (@Composable () -> Unit)? {
    val message = errorMessage ?: supportingText
    return message?.let { msg -> { Text(msg) } }
}
