package com.teamofsilicons.beetle.accounts

import android.app.Application
import androidx.work.Configuration
import androidx.work.WorkManager
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Accounts
import com.teamofsilicons.beetle.data.Sessions
import com.teamofsilicons.beetle.data.SignIn
import org.robolectric.RuntimeEnvironment

/** The Keystore isn't there on the JVM: sealed is as it was written. */
object Plain : Sessions.Seal {
    override fun close(text: String) = "iv" to text
    override fun open(iv: String, sealed: String) = sealed
}

/** Beetle as it is when the app has just started on this phone, with whatever is on the phone now. */
object Fresh {
    const val BASE = "https://beetle.test"

    fun start(app: Application = RuntimeEnvironment.getApplication()): Accounts {
        // One process runs many tests: what the last one started is let go of.
        Beetle::class.java.getDeclaredField("app").apply { isAccessible = true }.set(null, null)
        // What the phone would do later isn't done here.
        runCatching { WorkManager.initialize(app, Configuration.Builder().setExecutor { }.setTaskExecutor { }.build()) }
        Beetle.init(app, Sessions(app, Plain))
        return Beetle.accounts
    }

    fun signIn(id: String, sid: String = "sid-$id") = SignIn(BASE, sid, id)
}
