package com.teamofsilicons.beetle.data

import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/** What was written without a connection arrives as it was written, once there is one (Outbox.run). */
class OutboxTest {
    /** All of [written] start at the same moment, each taking its time to go (null: it doesn't, and waits). What arrived, in order, and what waits. */
    private fun send(written: List<Pair<String, Long?>>, dropped: Set<String> = emptySet()): Pair<List<String>, List<String>> = runBlocking {
        val arrived = mutableListOf<String>()
        val waiting = mutableListOf<String>()
        val jobs = HashMap<String, Job>()
        for ((id, takes) in written) jobs[id] = launch {
            val before = written.map { it.first }.takeWhile { it != id } - dropped
            if (!afterThose(before, { jobs[it]?.join() }, { it in waiting })) { waiting += id; return@launch }
            delay(takes ?: 5)
            if (takes == null) waiting += id else arrived += id
        }
        jobs.filterKeys { it in dropped }.values.forEach { it.cancel() }
        jobs.values.forEach { it.join() }
        arrived to waiting
    }

    @Test fun `a photo that takes long to go up still comes before the words about it`() =
        assertEquals(listOf("photo", "what is it?", "hello?") to emptyList<String>(), send(listOf("photo" to 60L, "what is it?" to 1L, "hello?" to 10L)))

    @Test fun `with no connection after all, the rest waits behind it`() {
        assertEquals(emptyList<String>() to listOf("one", "two", "three"), send(listOf("one" to null, "two" to 1L, "three" to 1L)))
        assertEquals(listOf("one") to listOf("two", "three"), send(listOf("one" to 5L, "two" to null, "three" to 1L)))
    }

    @Test fun `one that was deleted holds nothing up`() =
        assertEquals(listOf("two", "three") to emptyList<String>(), send(listOf("one" to 60_000L, "two" to 10L, "three" to 1L), dropped = setOf("one")))
}
