package com.goldbell.fleetops.ui.form.components

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import java.io.File

/**
 * Camera + gallery + thumbnail strip for the breakdown form.
 *
 * - Gallery: [ActivityResultContracts.PickMultipleVisualMedia] — adds to the
 *   existing list.
 * - Camera: [ActivityResultContracts.TakePicture] writing to a cache-path
 *   [FileProvider] URI. The URI is pre-allocated before the intent so we
 *   know where to read on success.
 * - Thumbnails: [LazyRow] of Coil [AsyncImage]s. Tapping a thumbnail removes
 *   that photo from the list.
 */
@Composable
fun PhotosSection(
    photos: List<Uri>,
    onAddPhotos: (List<Uri>) -> Unit,
    onRemovePhoto: (Uri) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var pendingCameraUri by remember { mutableStateOf<Uri?>(null) }

    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(MAX_GALLERY_PICK),
    ) { uris: List<Uri> ->
        if (uris.isNotEmpty()) onAddPhotos(uris)
    }

    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture(),
    ) { saved: Boolean ->
        val uri = pendingCameraUri
        pendingCameraUri = null
        if (saved && uri != null) onAddPhotos(listOf(uri))
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = "Photos",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedButton(
                onClick = {
                    galleryLauncher.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                    )
                },
                modifier = Modifier.weight(1f),
            ) { Text("Gallery") }

            OutlinedButton(
                onClick = {
                    val uri = createCameraOutputUri(context)
                    pendingCameraUri = uri
                    cameraLauncher.launch(uri)
                },
                modifier = Modifier.weight(1f),
            ) { Text("Camera") }
        }

        if (photos.isEmpty()) {
            Text(
                text = "No photos added yet.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(96.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(items = photos, key = { it.toString() }) { uri ->
                    PhotoThumbnail(
                        uri = uri,
                        onRemove = { onRemovePhoto(uri) },
                    )
                }
            }
        }
    }
}

@Composable
private fun PhotoThumbnail(
    uri: Uri,
    onRemove: () -> Unit,
) {
    Box(
        modifier = Modifier
            .size(96.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable { onRemove() },
        contentAlignment = Alignment.TopEnd,
    ) {
        AsyncImage(
            model = uri,
            contentDescription = "Attached photo",
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(96.dp),
        )
        Box(
            modifier = Modifier
                .padding(4.dp)
                .size(20.dp)
                .clip(CircleShape)
                .background(Color.Black.copy(alpha = 0.55f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Filled.Close,
                contentDescription = "Remove photo",
                tint = Color.White,
                modifier = Modifier.size(14.dp),
            )
        }
    }
}

private const val MAX_GALLERY_PICK: Int = 10

/**
 * Build a `content://` URI for a fresh jpg file inside the app's cache
 * directory. The file is created eagerly so the camera intent has somewhere
 * to write. Cleanup of unused files is intentionally left to the existing
 * cache eviction policy.
 */
private fun createCameraOutputUri(context: Context): Uri {
    val photosDir = File(context.cacheDir, "photos").apply { mkdirs() }
    val destination = File(photosDir, "camera_${System.currentTimeMillis()}.jpg")
    if (!destination.exists()) destination.createNewFile()
    val authority = "${context.packageName}.fileprovider"
    return FileProvider.getUriForFile(context, authority, destination)
}
