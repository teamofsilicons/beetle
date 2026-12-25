package com.teamofsilicons.beetle.conv

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.io.File

// A photo or a video made for a chat, with the phone's own camera app.
//
// An app that has the camera permission in its manifest, as Beetle does for video calls, may ask the
// camera app for a picture only once that permission is granted: Android refuses the request
// otherwise. So it is asked for at the first press. Refused, the way is a little longer and nothing
// is lost: the camera app opens by itself, and what was taken there is chosen on coming back.

enum class Shot(val ending: String, val mime: String, val capture: String, val camera: String, val pick: ActivityResultContracts.PickVisualMedia.VisualMediaType) {
    Photo("jpg", "image/jpeg", MediaStore.ACTION_IMAGE_CAPTURE, MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA, ActivityResultContracts.PickVisualMedia.ImageOnly),
    Video("mp4", "video/mp4", MediaStore.ACTION_VIDEO_CAPTURE, MediaStore.INTENT_ACTION_VIDEO_CAMERA, ActivityResultContracts.PickVisualMedia.VideoOnly),
}

fun cameraAllowed(context: Context): Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** Where the camera app puts what it makes; older ones that were never used go. */
fun shotFile(context: Context, shot: Shot): File {
    val dir = File(context.cacheDir, "photos").apply { mkdirs() }
    dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 2 * 86_400_000L }?.forEach { it.delete() }
    return File(dir, "${shot.name.lowercase()}-${System.currentTimeMillis()}.${shot.ending}")
}

/** Asks the camera app for one picture (or video), into [made]. */
fun shotIntent(context: Context, shot: Shot, made: File): Intent {
    val to = FileProvider.getUriForFile(context, "${context.packageName}.files", made)
    return Intent(shot.capture).putExtra(MediaStore.EXTRA_OUTPUT, to).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        .apply { clipData = android.content.ClipData.newRawUri(null, to) }
}

/** The camera app by itself, which asks nothing of Beetle. False when there is none. */
fun openCamera(context: Context, shot: Shot): Boolean = try {
    context.startActivity(Intent(shot.camera))
    Toast.makeText(context, if (shot == Shot.Photo) "Take the photo, then come back to choose it." else "Record it, then come back to choose it.", Toast.LENGTH_LONG).show()
    true
} catch (_: ActivityNotFoundException) {
    false
} catch (_: SecurityException) {
    false
}

/** Takes a photo or a video for the chat [key]; it waits in the composer. [chosen] gets what was picked where the camera is refused. */
@Composable
fun rememberCapture(key: String, chosen: (List<Uri>) -> Unit): (Shot) -> Unit {
    val context = LocalContext.current
    // Kept through the screen being made again: Android may do that while the camera app is in front.
    var file by rememberSaveable(key) { mutableStateOf<String?>(null) }
    var kind by rememberSaveable(key) { mutableStateOf(Shot.Photo) }
    var away by rememberSaveable(key) { mutableStateOf(false) }
    var left by remember(key) { mutableStateOf(away) }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val made = file?.let(::File)
        file = null
        // Moved into Beetle's own storage for what is on its way. The chat's share intake then puts it in the composer, to be looked at before it goes.
        if (r.resultCode == android.app.Activity.RESULT_OK && made != null && made.length() > 0L) Sharing.hold(context, made, made.name, kind.mime, key)
        else made?.delete()
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(ShareIntake.PER_MESSAGE)) { if (it.isNotEmpty()) chosen(it) }

    fun none() = Toast.makeText(context, "This phone has no camera app.", Toast.LENGTH_LONG).show()
    fun take() {
        val made = shotFile(context, kind)
        file = made.path
        try {
            camera.launch(shotIntent(context, kind, made))
        } catch (e: Exception) {
            file = null
            made.delete()
            when (e) {
                is ActivityNotFoundException -> none()
                is SecurityException, is IllegalArgumentException -> Toast.makeText(context, "The camera can’t be opened right now.", Toast.LENGTH_LONG).show()
                else -> throw e
            }
        }
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) take() else if (openCamera(context, kind)) { left = false; away = true } else none()
    }

    // Back from the camera app: what was taken there is the newest thing in the picker.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { if (away) left = true }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { if (away && left) { away = false; left = false; picker.launch(PickVisualMediaRequest(kind.pick)) } }

    return { shot -> kind = shot; if (cameraAllowed(context)) take() else ask.launch(Manifest.permission.CAMERA) }
}
