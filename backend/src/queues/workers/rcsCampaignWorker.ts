import { Worker } from 'bullmq'
import { redis } from '../../redis/client.js'
import { logger } from '../../config/logger.js'
import { rcsService } from '../../rcs/runtime.js'
import type { RcsCampaignJob } from '../jobTypes.js'

/** Sends one RCS campaign per job. Concurrency stays low on purpose: Google limits what one agent may send per second, and the service paces itself. */
export function startRcsCampaignWorker(): Worker<RcsCampaignJob> {
  const worker = new Worker<RcsCampaignJob>('rcs-campaign', async (job) => { await rcsService.runCampaign(job.data.workspace, job.data.campaignId) }, { connection: redis, concurrency: 2 })
  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'rcs-campaign job failed'))
  return worker
}
