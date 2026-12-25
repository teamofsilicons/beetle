package com.teamofsilicons.beetle.phone

import android.app.Application
import android.content.pm.PackageManager
import android.health.connect.AggregateRecordsGroupedByPeriodResponse
import android.health.connect.AggregateRecordsRequest
import android.health.connect.HealthConnectException
import android.health.connect.HealthConnectManager
import android.health.connect.LocalTimeRangeFilter
import android.health.connect.ReadRecordsRequestUsingFilters
import android.health.connect.ReadRecordsResponse
import android.health.connect.TimeInstantRangeFilter
import android.health.connect.datatypes.ExerciseSessionRecord
import android.health.connect.datatypes.ExerciseSessionType
import android.health.connect.datatypes.HeartRateRecord
import android.health.connect.datatypes.Record
import android.health.connect.datatypes.SleepSessionRecord
import android.health.connect.datatypes.StepsRecord
import android.os.Build
import android.os.OutcomeReceiver
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.data.json
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.util.concurrent.Executor
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Steps, sleep, workouts and heart rate, read from Health Connect, where Android keeps what the
 * carbon's watch and apps tell of them. It is part of Android itself from 14 on; on an older phone
 * this part is not there. Read only.
 */
class Health(private val app: Application) {
    private val manager: HealthConnectManager? get() = if (Build.VERSION.SDK_INT >= 34) app.getSystemService(HealthConnectManager::class.java) else null
    val here: Boolean get() = Build.VERSION.SDK_INT >= 34 && manager != null

    private fun has(p: String) = ContextCompat.checkSelfPermission(app, p) == PackageManager.PERMISSION_GRANTED

    /** The carbon chose at least one of them in Android's own question. */
    fun allowed(): Boolean = WHAT.values.any(::has)

    suspend fun read(action: String, a: Args, open: Boolean): JsonObject {
        val what = if (action in setOf("read", "get", "list")) a.words("what") ?: "steps" else action
        val need = WHAT[NAMES[what] ?: what] ?: throw PartProblem("An Android phone has no “$what” for health. It does: ${WHAT.keys.joinToString(", ")}.", "refused")
        if (!has(need)) throw PartProblem("They did not allow ${what.replace('_', ' ')} in Android’s Health Connect.", "refused")
        if (Build.VERSION.SDK_INT < 34) throw PartProblem("This phone has no health.", "refused")
        val zone = ZoneId.systemDefault()
        val to = Args.date(a.s("to")) ?: Instant.now()
        val from = Args.date(a.s("from")) ?: to.atZone(zone).toLocalDate().minusDays((a.d("days") ?: 7.0).coerceIn(1.0, 90.0).toLong() - 1).atStartOfDay(zone).toInstant()
        if (to <= from) throw PartProblem("Give a `to` after `from`.")
        return try {
            when (NAMES[what] ?: what) {
                "steps" -> steps(from.atZone(zone).toLocalDate(), to.atZone(zone).toLocalDateTime())
                "heart_rate" -> heart(from, to)
                "sleep" -> sleep(from, to, zone)
                else -> workouts(from, to)
            }
        } catch (e: HealthConnectException) {
            // With Beetle closed Android lets it read only if they allowed that too: else it waits until Beetle is open.
            if (e.errorCode == HealthConnectException.ERROR_SECURITY && !open) throw PartWaits(Need.Open)
            throw PartProblem("Health Connect did not answer: ${e.message ?: "error ${e.errorCode}"}.")
        }
    }

    @RequiresApi(34)
    private suspend fun steps(from: LocalDate, to: LocalDateTime): JsonObject {
        val range = LocalTimeRangeFilter.Builder().setStartTime(from.atStartOfDay()).setEndTime(to).build()
        val ask = AggregateRecordsRequest.Builder<Long>(range).addAggregationType(StepsRecord.STEPS_COUNT_TOTAL).build()
        val got: List<AggregateRecordsGroupedByPeriodResponse<Long>> = answer { manager!!.aggregateGroupByPeriod(ask, Period.ofDays(1), DIRECT, it) }
        val days = got.mapNotNull { d -> d.get(StepsRecord.STEPS_COUNT_TOTAL)?.let { json("day" to d.startTime.toLocalDate().toString(), "steps" to it) } }
        return none(days, json("days" to JsonArray(days)))
    }

    @RequiresApi(34)
    private suspend fun heart(from: Instant, to: Instant): JsonObject {
        val all = records(HeartRateRecord::class.java, from, to, 1000).flatMap { it.samples }.filter { it.time >= from && it.time <= to }.sortedByDescending { it.time }
        val first = all.firstOrNull() ?: return none(emptyList<Any>(), json())
        val v = all.map { it.beatsPerMinute }
        return json(
            "latest" to json("bpm" to first.beatsPerMinute, "at" to first.time.toString()), "average" to Math.round(v.average()), "lowest" to v.min(), "highest" to v.max(), "readings" to v.size,
        )
    }

    @RequiresApi(34)
    private suspend fun sleep(from: Instant, to: Instant, zone: ZoneId): JsonObject {
        val awake = setOf(SleepSessionRecord.StageType.STAGE_TYPE_AWAKE, SleepSessionRecord.StageType.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.StageType.STAGE_TYPE_AWAKE_OUT_OF_BED)
        val asleep = records(SleepSessionRecord::class.java, from, to, 400).flatMap { s ->
            // Told stage by stage, only the sleeping counts; told as one stretch, all of it.
            if (s.stages.isEmpty()) listOf(s.startTime to s.endTime) else s.stages.filter { it.type !in awake }.map { it.startTime to it.endTime }
        }
        val nights = nights(asleep, zone).map { (day, n) -> json("day" to day.toString(), "hours" to n.hours, "from" to n.from.toString(), "to" to n.to.toString()) }
        return none(nights, json("nights" to JsonArray(nights)))
    }

    @RequiresApi(34)
    private suspend fun workouts(from: Instant, to: Instant): JsonObject {
        val all = records(ExerciseSessionRecord::class.java, from, to, 100).sortedByDescending { it.startTime }.map { w ->
            json("kind" to kind(w.exerciseType), "title" to w.title?.toString()?.ifBlank { null }, "at" to w.startTime.toString(), "minutes" to Math.round(Duration.between(w.startTime, w.endTime).seconds / 60.0))
        }
        return none(all, json("workouts" to JsonArray(all)))
    }

    @RequiresApi(34)
    private suspend fun <T : Record> records(type: Class<T>, from: Instant, to: Instant, most: Int): List<T> {
        val range = TimeInstantRangeFilter.Builder().setStartTime(from).setEndTime(to).build()
        val ask = ReadRecordsRequestUsingFilters.Builder(type).setTimeRangeFilter(range).setAscending(false).setPageSize(most).build()
        val got: ReadRecordsResponse<T> = answer { manager!!.readRecords(ask, DIRECT, it) }
        return got.records
    }

    @RequiresApi(34)
    private suspend fun <R> answer(ask: (OutcomeReceiver<R, HealthConnectException>) -> Unit): R = suspendCancellableCoroutine { c ->
        ask(object : OutcomeReceiver<R, HealthConnectException> {
            override fun onResult(result: R) { if (c.isActive) c.resume(result) }
            override fun onError(error: HealthConnectException) { if (c.isActive) c.resumeWithException(error) }
        })
    }

    private fun none(list: List<Any>, out: JsonObject): JsonObject =
        if (list.isEmpty()) json("empty" to true, "note" to "Health Connect has nothing for those days: no watch or app of theirs told it any.") else out

    @RequiresApi(34)
    private fun kind(type: Int): String = when (type) {
        ExerciseSessionType.EXERCISE_SESSION_TYPE_WALKING -> "walking"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING, ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING_TREADMILL -> "running"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING, ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING_STATIONARY -> "cycling"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_OPEN_WATER, ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_POOL -> "swimming"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_HIKING -> "hiking"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_YOGA -> "yoga"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_STRENGTH_TRAINING, ExerciseSessionType.EXERCISE_SESSION_TYPE_WEIGHTLIFTING -> "strength"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "intervals"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_ROWING, ExerciseSessionType.EXERCISE_SESSION_TYPE_ROWING_MACHINE -> "rowing"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_PILATES -> "pilates"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_ELLIPTICAL -> "elliptical"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_TENNIS -> "tennis"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_SOCCER -> "football"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_BASKETBALL -> "basketball"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_CRICKET -> "cricket"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_DANCING -> "dance"
        else -> "workout"
    }

    class Night(val hours: Double, val from: Instant, val to: Instant)

    companion object {
        /** Asked for by these names, the iPhone's. The words are Android's own permissions (HealthPermissions), so an older phone can read this class. */
        val WHAT = mapOf(
            "steps" to "android.permission.health.READ_STEPS", "sleep" to "android.permission.health.READ_SLEEP",
            "workouts" to "android.permission.health.READ_EXERCISE", "heart_rate" to "android.permission.health.READ_HEART_RATE",
        )
        const val CLOSED = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
        private val NAMES = mapOf("heart" to "heart_rate", "workout" to "workouts")
        private val DIRECT = Executor { it.run() }

        /** The nights in some stretches of sleep, each by the day it ended. A watch and a phone may both tell of one: time told twice counts once. */
        fun nights(asleep: List<Pair<Instant, Instant>>, zone: ZoneId): Map<LocalDate, Night> =
            asleep.filter { it.second > it.first }.groupBy { it.second.plus(Duration.ofHours(6)).atZone(zone).toLocalDate() }.toSortedMap().mapValues { (_, list) ->
                val once = mutableListOf<Pair<Instant, Instant>>()
                list.sortedBy { it.first }.forEach { s ->
                    val last = once.lastOrNull()
                    if (last != null && s.first <= last.second) once[once.size - 1] = last.first to maxOf(last.second, s.second) else once += s
                }
                Night(Math.round(once.sumOf { Duration.between(it.first, it.second).seconds } / 360.0) / 10.0, once.first().first, once.last().second)
            }
    }
}
