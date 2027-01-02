package com.teamofsilicons.beetle.accounts

import android.app.Application
import android.os.Looper
import androidx.compose.ui.platform.AndroidUiDispatcher
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.random.Random

/**
 * Whose work runs is known by the thread it runs on. It is never left behind there: a page drawn next would show one account's
 * chats under another one's face. With what drives the pages on a phone, begun from each other and ending in any order.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [35])
class WhoseWorkTest {
    @Test fun `nothing of an account stays on the thread that draws`() {
        val all = Fresh.start()
        val own = all.add(Fresh.signIn("c:dev")); all.use(own)
        val work = all.add(Fresh.signIn("c:dev.acme"))
        val page = CoroutineScope(AndroidUiDispatcher.Main + SupervisorJob())
        val chance = Random(7)
        val jobs = ArrayList<Job>()
        fun one(deep: Int) {
            val s = if (chance.nextBoolean()) own else work
            val on = when (chance.nextInt(3)) { 0 -> page; 1 -> Beetle.always; else -> (if (chance.nextBoolean()) own else work).scope }
            jobs += on.launch {
                val mine = Seat.running
                repeat(4) {
                    s.within {
                        assertEquals(s, Beetle.seat)
                        when (chance.nextInt(4)) {
                            0 -> yield()
                            1 -> delay(chance.nextLong(5))
                            2 -> withContext(Dispatchers.IO) { assertEquals(s, Beetle.seat) }
                            // A page begun by what an account does, as when its answer is drawn.
                            else -> if (deep > 0) one(deep - 1)
                        }
                        assertEquals(s, Beetle.seat)
                    }
                    assertEquals("back in what it was", mine, Seat.running)
                }
            }
        }
        repeat(200) { one(3); shadowOf(Looper.getMainLooper()).idle(); assertNull(Seat.running) }
        val end = System.currentTimeMillis() + 20_000
        while (jobs.any { it.isActive }) { assertTrue(System.currentTimeMillis() < end); shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(5)); assertNull("left behind", Seat.running); Thread.sleep(1) }
        assertTrue("${jobs.size}", jobs.none { it.isCancelled })
    }
}
