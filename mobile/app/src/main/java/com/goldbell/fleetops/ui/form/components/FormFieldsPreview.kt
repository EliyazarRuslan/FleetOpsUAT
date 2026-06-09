package com.goldbell.fleetops.ui.form.components

import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import java.time.LocalDate
import java.time.LocalTime

/**
 * Hilt-free previews for the reusable breakdown-form field components in this
 * package. Each preview renders a single component inside [FleetOpsTheme] with
 * realistic sample values. Components that expose a value + onValueChange pair
 * are driven by a local [remember] { mutableStateOf } so the preview is
 * interactive in Android Studio's interactive-preview mode.
 *
 * Mirrors the same-package, private-sample-data style of
 * `ui/recoveries/RecoveriesScreenPreview.kt`.
 */

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun LabeledTextFieldPreview() {
    var value by remember { mutableStateOf("SNU8247B") }
    FleetOpsTheme {
        LabeledTextField(
            label = "Vehicle plate",
            value = value,
            onValueChange = { value = it },
            modifier = Modifier.padding(16.dp),
            required = true,
            placeholder = "e.g. SNU8247B",
            supportingText = "Enter the registration plate.",
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "LabeledTextField — error + multiline")
@Composable
private fun LabeledTextFieldErrorPreview() {
    var value by remember { mutableStateOf("Engine overheating near Tampines Loop.") }
    FleetOpsTheme {
        LabeledTextField(
            label = "Incident description",
            value = value,
            onValueChange = { value = it },
            modifier = Modifier.padding(16.dp),
            required = true,
            singleLine = false,
            minLines = 3,
            errorMessage = "Description must be at least 20 characters.",
        )
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun DropdownFieldPreview() {
    val options = listOf(
        "BREAKDOWN" to "Breakdown",
        "ACCIDENT" to "Accident",
        "TYRE" to "Tyre / Puncture",
        "BATTERY" to "Battery",
    )
    var value by remember { mutableStateOf("BREAKDOWN") }
    FleetOpsTheme {
        DropdownField(
            label = "Job type",
            value = value,
            options = options,
            onOptionSelected = { value = it },
            modifier = Modifier.padding(16.dp),
            required = true,
        )
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun CheckboxRowPreview() {
    var checked by remember { mutableStateOf(true) }
    FleetOpsTheme {
        CheckboxRow(
            label = "Towing required",
            checked = checked,
            onCheckedChange = { checked = it },
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun YesNoRadioRowPreview() {
    var value by remember { mutableStateOf<Boolean?>(true) }
    FleetOpsTheme {
        YesNoRadioRow(
            label = "Replacement vehicle needed?",
            value = value,
            onValueChange = { value = it },
            modifier = Modifier.padding(16.dp),
            required = true,
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "YesNoRadioRow — unanswered + error")
@Composable
private fun YesNoRadioRowErrorPreview() {
    var value by remember { mutableStateOf<Boolean?>(null) }
    FleetOpsTheme {
        YesNoRadioRow(
            label = "Driver injured?",
            value = value,
            onValueChange = { value = it },
            modifier = Modifier.padding(16.dp),
            required = true,
            errorMessage = "Please answer this question.",
        )
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun DateFieldButtonPreview() {
    var date by remember { mutableStateOf<LocalDate?>(LocalDate.of(2026, 6, 8)) }
    FleetOpsTheme {
        DateFieldButton(
            label = "Activation date",
            value = date,
            onDateSelected = { date = it },
            modifier = Modifier.padding(16.dp),
            required = true,
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "DateFieldButton — empty")
@Composable
private fun DateFieldButtonEmptyPreview() {
    var date by remember { mutableStateOf<LocalDate?>(null) }
    FleetOpsTheme {
        DateFieldButton(
            label = "Registration date",
            value = date,
            onDateSelected = { date = it },
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun TimeFieldButtonPreview() {
    var time by remember { mutableStateOf<LocalTime?>(LocalTime.of(8, 42)) }
    FleetOpsTheme {
        TimeFieldButton(
            label = "Incident time",
            value = time,
            onTimeSelected = { time = it },
            modifier = Modifier.padding(16.dp),
            required = true,
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "TimeFieldButton — empty")
@Composable
private fun TimeFieldButtonEmptyPreview() {
    var time by remember { mutableStateOf<LocalTime?>(null) }
    FleetOpsTheme {
        TimeFieldButton(
            label = "Pickup time",
            value = time,
            onTimeSelected = { time = it },
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "PhotosSection — empty")
@Composable
private fun PhotosSectionEmptyPreview() {
    FleetOpsTheme {
        PhotosSection(
            photos = emptyList(),
            onAddPhotos = {},
            onRemovePhoto = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

/**
 * Best-effort "with photos" variant. PhotosSection renders thumbnails via Coil
 * [coil.compose.AsyncImage], which does not load real bitmaps in the static
 * preview renderer (the Uris are not resolvable at design time), so the
 * thumbnail tiles show as empty placeholders. The thumbnail strip layout,
 * count, and remove-affordance chrome still render, which is what this preview
 * is for. Interactive image loading must be verified on-device.
 */
@Preview(showBackground = true, widthDp = 390, name = "PhotosSection — with photos")
@Composable
private fun PhotosSectionWithPhotosPreview() {
    val photos = remember {
        listOf(
            Uri.parse("content://preview/photo_1.jpg"),
            Uri.parse("content://preview/photo_2.jpg"),
            Uri.parse("content://preview/photo_3.jpg"),
        )
    }
    FleetOpsTheme {
        Column {
            PhotosSection(
                photos = photos,
                onAddPhotos = {},
                onRemovePhoto = {},
                modifier = Modifier.padding(16.dp),
            )
        }
    }
}
