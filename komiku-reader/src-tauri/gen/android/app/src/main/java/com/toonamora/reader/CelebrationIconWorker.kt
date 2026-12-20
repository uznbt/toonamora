package com.toonamora.reader

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

/** Runs at the next local midnight where the celebration icon changes. */
class CelebrationIconWorker(
  context: Context,
  params: WorkerParameters,
) : Worker(context, params) {
  override fun doWork(): Result {
    CelebrationIcons.sync(applicationContext)
    return Result.success()
  }
}
