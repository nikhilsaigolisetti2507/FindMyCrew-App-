package com.findmycrew.app.location

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * WorkManager worker scheduled with NetworkType.CONNECTED constraint so offline
 * GPS fixes buffered in native SQLite automatically upload once internet returns,
 * even if the UI or app task was removed from Recent Apps.
 */
class OfflineLocationSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        if (!SyncConfigPreferences.isSharingEnabled(applicationContext)) {
            return Result.success()
        }

        val outcome = OfflineLocationSyncHelper.syncBatchSynchronously(applicationContext)
        return when {
            outcome.authRejected -> Result.success()
            outcome.retryableFailure && outcome.remainingCount > 0 -> Result.retry()
            else -> Result.success()
        }
    }

    companion object {
        private const val UNIQUE_SYNC_WORK_NAME = "findmycrew_offline_location_sync"

        @JvmStatic
        fun enqueueNetworkSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<OfflineLocationSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15L, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                UNIQUE_SYNC_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                request
            )
        }

        @JvmStatic
        fun cancelPendingSync(context: Context) {
            WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_SYNC_WORK_NAME)
        }
    }
}
