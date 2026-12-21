package com.toonamora.reader

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequest
import androidx.work.WorkManager
import java.util.Calendar
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * Switches the concrete launcher activity to the artwork for today's
 * celebration. The calendar comes from src/shared/celebration-schedule.json,
 * the same file the web UI imports, and the next transition is queued as
 * one-time work.
 */
object CelebrationIcons {
  private const val TAG = "ToonAmoraCelebration"
  private const val ASSET_NAME = "celebration-schedule.json"
  private const val UNIQUE_WORK = "toonamora-celebration-icon-next"
  private const val MAX_SCAN_DAYS = 800

  private val THEME_COMPONENTS = linkedMapOf(
    "default" to "MainActivityDefault",
    "natal" to "MainActivityNatal",
    "tahun_baru" to "MainActivityTahunBaru",
    "valentine" to "MainActivityValentine",
    "imlek" to "MainActivityImlek",
    "ramadan" to "MainActivityRamadan",
    "idul_fitri" to "MainActivityIdulFitri",
    "hut_ri" to "MainActivityHutRi",
    "halloween" to "MainActivityHalloween",
  )

  private val DEFAULT_MANIFEST_ENABLED = setOf("default")

  private data class AnnualWindow(
    val theme: String,
    val startMonth: Int,
    val startDay: Int,
    val endMonth: Int,
    val endDay: Int,
    val priority: Int,
  ) {
    val wraps: Boolean =
      startMonth * 100 + startDay > endMonth * 100 + endDay
  }

  private data class DatedWindow(
    val theme: String,
    val start: Long,
    val end: Long,
    val priority: Int,
  )

  private data class Schedule(
    val defaultTheme: String,
    val annual: List<AnnualWindow>,
    val dated: List<DatedWindow>,
  )

  @Synchronized
  fun sync(context: Context): String {
    val app = context.applicationContext
    val schedule = try {
      loadSchedule(app)
    } catch (error: Throwable) {
      Log.w(TAG, "Jadwal ikon perayaan tidak dapat dibaca", error)
      null
    }
    val now = System.currentTimeMillis()
    val calendar = Calendar.getInstance().apply { timeInMillis = now }
    val theme = schedule?.let {
      resolveThemeDay(
        it,
        calendar.get(Calendar.YEAR),
        calendar.get(Calendar.MONTH) + 1,
        calendar.get(Calendar.DAY_OF_MONTH),
      )
    } ?: "default"

    try {
      applyTheme(app, theme)
    } catch (error: Throwable) {
      Log.w(TAG, "Gagal mengganti activity ikon launcher", error)
    }
    if (schedule != null) {
      try {
        val next = nextTransitionMillis(schedule, now)
        if (next != null) scheduleNext(app, next, now)
      } catch (error: Throwable) {
        Log.w(TAG, "Gagal menjadwalkan pergantian ikon berikutnya", error)
      }
    }
    return theme
  }

  private fun loadSchedule(context: Context): Schedule {
    val raw = context.assets.open(ASSET_NAME).bufferedReader(Charsets.UTF_8).use {
      it.readText()
    }
    val root = JSONObject(raw)
    val priorities = mutableMapOf<String, Int>()
    val themes = root.optJSONArray("themes") ?: JSONArray()
    for (index in 0 until themes.length()) {
      val item = themes.optJSONObject(index) ?: continue
      val id = item.optString("id").trim()
      if (id in THEME_COMPONENTS) priorities[id] = item.optInt("priority", 0)
    }
    val requestedDefault = root.optString("defaultTheme", "default").trim()
    val defaultTheme = if (requestedDefault in THEME_COMPONENTS) requestedDefault else "default"
    if (defaultTheme !in priorities) priorities[defaultTheme] = 0

    val dated = mutableListOf<DatedWindow>()
    val datedArray = root.optJSONArray("dated") ?: JSONArray()
    for (index in 0 until datedArray.length()) {
      val item = datedArray.optJSONObject(index) ?: continue
      val theme = item.optString("theme").trim()
      if (theme !in THEME_COMPONENTS) continue
      val start = parseIsoDay(item.optString("start")) ?: continue
      val end = parseIsoDay(item.optString("end")) ?: continue
      if (end < start) continue
      dated.add(DatedWindow(theme, start, end, priorities[theme] ?: 0))
    }

    val annual = mutableListOf<AnnualWindow>()
    val annualArray = root.optJSONArray("annual") ?: JSONArray()
    for (index in 0 until annualArray.length()) {
      val item = annualArray.optJSONObject(index) ?: continue
      val theme = item.optString("theme").trim()
      if (theme !in THEME_COMPONENTS) continue
      val start = parseMonthDay(item.optString("start")) ?: continue
      val end = parseMonthDay(item.optString("end")) ?: continue
      annual.add(
        AnnualWindow(
          theme = theme,
          startMonth = start.first,
          startDay = start.second,
          endMonth = end.first,
          endDay = end.second,
          priority = priorities[theme] ?: 0,
        ),
      )
    }
    return Schedule(defaultTheme, annual, dated)
  }

  private fun parseMonthDay(raw: String): Pair<Int, Int>? {
    val parts = raw.trim().split("-")
    if (parts.size != 2) return null
    val month = parts[0].toIntOrNull() ?: return null
    val day = parts[1].toIntOrNull() ?: return null
    if (month !in 1..12 || day !in 1..31) return null
    return month to day
  }

  private fun parseIsoDay(raw: String): Long? {
    val parts = raw.trim().split("-")
    if (parts.size != 3 || parts[0].length != 4) return null
    val year = parts[0].toIntOrNull() ?: return null
    val month = parts[1].toIntOrNull() ?: return null
    val day = parts[2].toIntOrNull() ?: return null
    if (month !in 1..12 || day !in 1..31) return null
    return daysFromCivil(year, month, day)
  }

  private fun daysFromCivil(year: Int, month: Int, day: Int): Long {
    val y = if (month <= 2) year - 1 else year
    val era = Math.floorDiv(y.toLong(), 400L)
    val yoe = (y - (era * 400).toInt()).toLong()
    val doy = ((153 * (month + (if (month > 2) -3 else 9)) + 2) / 5 + day - 1).toLong()
    val doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
    return era * 146097L + doe - 719468L
  }

  private fun resolveThemeDay(
    schedule: Schedule,
    year: Int,
    month: Int,
    day: Int,
  ): String {
    val target = daysFromCivil(year, month, day)
    var bestTheme = schedule.defaultTheme
    var bestPriority = -1
    var bestStart = Long.MIN_VALUE

    fun consider(theme: String, priority: Int, start: Long, end: Long) {
      if (target < start || target > end) return
      if (priority > bestPriority || (priority == bestPriority && start > bestStart)) {
        bestTheme = theme
        bestPriority = priority
        bestStart = start
      }
    }

    for (window in schedule.dated) {
      consider(window.theme, window.priority, window.start, window.end)
    }
    for (window in schedule.annual) {
      val priority = window.priority
      if (!window.wraps) {
        consider(
          window.theme,
          priority,
          daysFromCivil(year, window.startMonth, window.startDay),
          daysFromCivil(year, window.endMonth, window.endDay),
        )
      } else {
        consider(
          window.theme,
          priority,
          daysFromCivil(year - 1, window.startMonth, window.startDay),
          daysFromCivil(year, window.endMonth, window.endDay),
        )
        consider(
          window.theme,
          priority,
          daysFromCivil(year, window.startMonth, window.startDay),
          daysFromCivil(year + 1, window.endMonth, window.endDay),
        )
      }
    }
    return bestTheme
  }

  private fun nextTransitionMillis(schedule: Schedule, nowMillis: Long): Long? {
    val base = Calendar.getInstance().apply { timeInMillis = nowMillis }
    val current = resolveThemeDay(
      schedule,
      base.get(Calendar.YEAR),
      base.get(Calendar.MONTH) + 1,
      base.get(Calendar.DAY_OF_MONTH),
    )
    for (offset in 1..MAX_SCAN_DAYS) {
      val probe = (base.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, offset) }
      val theme = resolveThemeDay(
        schedule,
        probe.get(Calendar.YEAR),
        probe.get(Calendar.MONTH) + 1,
        probe.get(Calendar.DAY_OF_MONTH),
      )
      if (theme != current) {
        probe.set(Calendar.HOUR_OF_DAY, 0)
        probe.set(Calendar.MINUTE, 0)
        probe.set(Calendar.SECOND, 0)
        probe.set(Calendar.MILLISECOND, 0)
        return probe.timeInMillis
      }
    }
    return null
  }

  /**
   * Activity component that can be started by notifications and other
   * in-app intents. MainActivity itself is not declared in the manifest, so
   * an explicit Intent must name whichever concrete theme entry is enabled.
   */
  fun activeComponent(context: Context): ComponentName {
    val app = context.applicationContext
    val manager = app.packageManager
    for ((id, activity) in THEME_COMPONENTS) {
      val component = componentFor(app, activity)
      if (isEnabled(manager, component, id in DEFAULT_MANIFEST_ENABLED)) {
        return component
      }
    }
    val fallback = componentFor(app, THEME_COMPONENTS.getValue("default"))
    runCatching { applyTheme(app, "default") }
    return fallback
  }

  private fun applyTheme(context: Context, theme: String) {
    val wanted = if (theme in THEME_COMPONENTS) theme else "default"
    val manager = context.packageManager
    val desired = componentFor(context, THEME_COMPONENTS.getValue(wanted))
    if (!isEnabled(manager, desired, wanted in DEFAULT_MANIFEST_ENABLED)) {
      manager.setComponentEnabledSetting(
        desired,
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
        PackageManager.DONT_KILL_APP,
      )
    }
    for ((id, activity) in THEME_COMPONENTS) {
      if (id == wanted) continue
      val component = componentFor(context, activity)
      if (isEnabled(manager, component, id in DEFAULT_MANIFEST_ENABLED)) {
        manager.setComponentEnabledSetting(
          component,
          PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
          PackageManager.DONT_KILL_APP,
        )
      }
    }
  }

  private fun isEnabled(
    manager: PackageManager,
    component: ComponentName,
    manifestDefault: Boolean,
  ): Boolean {
    return when (manager.getComponentEnabledSetting(component)) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> manifestDefault
      else -> false
    }
  }

  private fun componentFor(context: Context, activity: String): ComponentName {
    return ComponentName(context.packageName, "${context.packageName}.$activity")
  }

  private fun scheduleNext(context: Context, nextMillis: Long, nowMillis: Long) {
    val delay = (nextMillis - nowMillis).coerceAtLeast(0L)
    val request = OneTimeWorkRequest.Builder(CelebrationIconWorker::class.java)
      .setInitialDelay(delay, TimeUnit.MILLISECONDS)
      .addTag(TAG)
      .build()
    WorkManager.getInstance(context).enqueueUniqueWork(
      UNIQUE_WORK,
      ExistingWorkPolicy.REPLACE,
      request,
    )
  }
}
