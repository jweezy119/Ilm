/**
 * Admin-only maintenance: reindexing and indexing-job status.
 *
 * Every route goes through the same `requireAdmin` gate.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ok, fail, requireAdmin } from './shared';
import { prisma } from '../services/passage';
import { invalidateOramaIndex } from '../search/engine';

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
// ---------------------------------------------------------------- admin
app.post('/api/admin/reindex', {
  config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
}, async (request: FastifyRequest<{ Body?: { type?: string } }>, reply: FastifyReply) => {
  // Always the same gate as every other admin route. The old check only asked
  // whether an x-admin-token header was present, so any value at all passed.
  const denied = requireAdmin(request, reply);
  if (denied) return denied;

  const job = await prisma.indexingJob.create({
    data: { type: request.body?.type ?? 'full_reindex', status: 'running', startedAt: new Date() },
  });

  try {
    await invalidateOramaIndex();
    const { initializeOramaIndex } = await import('../search/engine');
    await initializeOramaIndex();
    await prisma.indexingJob.update({ where: { id: job.id }, data: { status: 'completed', completedAt: new Date(), progress: 100 } });
    return ok({ jobId: job.id, status: 'completed' });
  } catch (error) {
    await prisma.indexingJob.update({ where: { id: job.id }, data: { status: 'failed', error: (error as Error).message } });
    throw error;
  }
});

app.get('/api/admin/jobs/:jobId', async (request: FastifyRequest<{ Params: { jobId: string } }>, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;
  const job = await prisma.indexingJob.findUnique({ where: { id: request.params.jobId } });
  if (!job) return fail(reply, 404, 'NOT_FOUND', `No job ${request.params.jobId}`);
  return ok(job);
});
}
