/**
 * Reader journeys and the Sefaria maintenance status.
 *
 * A journey is the reader's own ordered collection, so every route behind
 * `identityOf` is private. The error translation lives here because the service
 * already distinguishes "not yours", "not in the corpus" and "too many", and
 * those are genuinely different answers.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { PassageKeySchema } from './schemas';
import { ok, fail, identityOf } from './shared';
import { boundedString, safeDecodeParam } from '../lib/security';
import {
  listJourneys,
  createJourney,
  renameJourney,
  deleteJourney,
  addJourneyNode,
  addJourneyNodesBatch,
  removeJourneyNode,
  setJourneyNodeNote,
  reorderJourney,
  getJourneyGraph,
  JourneyError,
} from '../services/journey-graph';
import { repairStatus } from '../services/sefaria-repair';

export async function registerJourneyRoutes(app: FastifyInstance): Promise<void> {
/* ==========================================================================
   Journeys
   ========================================================================== */

/**
 * One error shape for the whole journey surface.
 *
 * The service already distinguishes "not yours" from "that passage is not in
 * the corpus" from "you have too many", and those are genuinely different
 * answers. What they share is a code the client can branch on, which is why
 * this exists rather than a bare catch.
 */
const journeyFail = (reply: FastifyReply, error: unknown) => {
  if (error instanceof JourneyError) {
    const code =
      error.status === 404 ? 'NOT_FOUND' : error.status === 409 ? 'CONFLICT' : 'INVALID_INPUT';
    return fail(reply, error.status, code, error.message);
  }
  // Anything else is ours, and the global handler already masks its message in
  // production — so rethrowing rather than reporting it as a bad request.
  throw error;
};

app.get('/api/journeys', async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok({ journeys: await listJourneys(userId) });
});

app.post('/api/journeys', async (request: FastifyRequest<{ Body: { name?: string; description?: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const body = request.body ?? {};
  const name = boundedString(body.name, 120);
  if (!name) {
    return fail(reply, 400, 'INVALID_INPUT', 'name is required');
  }
  try {
    return ok({ journey: await createJourney(userId, { name, description: boundedString(body.description, 2000) || undefined }) });
  } catch (error) {
    return journeyFail(reply, error);
  }
});

app.get('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  try {
    return ok({ graph: await getJourneyGraph(userId, request.params.id) });
  } catch (error) {
    return journeyFail(reply, error);
  }
});

app.patch('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string }; Body: { name?: string; description?: string | null } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  try {
    return ok({
      journey: await renameJourney(userId, request.params.id, {
        ...(request.body?.name !== undefined ? { name: boundedString(request.body.name, 120) } : {}),
        ...(request.body?.description !== undefined
          ? { description: request.body.description === null ? null : boundedString(request.body.description, 2000) }
          : {}),
      }),
    });
  } catch (error) {
    return journeyFail(reply, error);
  }
});

app.delete('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  try {
    await deleteJourney(userId, request.params.id);
    return ok({ removed: true });
  } catch (error) {
    return journeyFail(reply, error);
  }
});

app.post('/api/journeys/:id/nodes', async (request: FastifyRequest<{ Params: { id: string }; Body: { passageKey?: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const passageKey = boundedString(request.body?.passageKey, 200);
  if (!passageKey) return fail(reply, 400, 'INVALID_INPUT', 'passageKey is required');
  if (!PassageKeySchema.safeParse(passageKey).success) {
    return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage key');
  }
  try {
    return ok(await addJourneyNode(userId, request.params.id, passageKey));
  } catch (error) {
    // A key that parses but names no passage is the same client bug as the
    // library's 404: a stale link, or a fabricated key.
    if (error instanceof z.ZodError) {
      return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage reference.');
    }
    return journeyFail(reply, error);
  }
});

app.post(
  '/api/journeys/:id/nodes/batch',
  async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: { passageKeys?: unknown; notes?: Record<string, string | null> };
    }>,
    reply: FastifyReply
  ) => {
    const userId = identityOf(request, reply);
    const passageKeys = request.body?.passageKeys;
    if (!Array.isArray(passageKeys) || passageKeys.length === 0) {
      return fail(reply, 400, 'INVALID_INPUT', 'passageKeys must be a non-empty array');
    }
    const strings = passageKeys.filter((k): k is string => typeof k === 'string');
    if (strings.length > 200) {
      return fail(reply, 400, 'INVALID_INPUT', 'Add at most 200 passages in one batch');
    }
    try {
      return ok(await addJourneyNodesBatch(userId, request.params.id, strings, request.body?.notes));
    } catch (error) {
      return journeyFail(reply, error);
    }
  }
);

app.delete('/api/journeys/:id/nodes/:passageKey', async (request: FastifyRequest<{ Params: { id: string; passageKey: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  try {
    return ok(await removeJourneyNode(userId, request.params.id, boundedString(safeDecodeParam(request.params.passageKey), 200)));
  } catch (error) {
    return journeyFail(reply, error);
  }
});

app.put('/api/journeys/:id/nodes/:passageKey/note', async (request: FastifyRequest<{ Params: { id: string; passageKey: string }; Body: { note?: string | null } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  try {
    return ok(await setJourneyNodeNote(userId, request.params.id, boundedString(safeDecodeParam(request.params.passageKey), 200), boundedString(request.body?.note, 2000) || null));
  } catch (error) {
    return journeyFail(reply, error);
  }
});

/**
 * The order the reader wants, as passage keys.
 *
 * Deliberately not a list of positions. What the client has after the reader
 * dragged something is an order of rows, and translating it server-side is
 * where two nodes end up claiming one slot.
 */
app.put('/api/journeys/:id/order', async (request: FastifyRequest<{ Params: { id: string }; Body: { keys?: unknown } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const keys = request.body?.keys;
  if (!Array.isArray(keys)) {
    return fail(reply, 400, 'INVALID_INPUT', 'keys must be an array of passage keys');
  }
  if (keys.length > 500) {
    return fail(reply, 400, 'INVALID_INPUT', 'Send at most 500 keys in one reorder');
  }
  try {
    return ok(await reorderJourney(userId, request.params.id, keys.filter((k): k is string => typeof k === 'string')));
  } catch (error) {
    return journeyFail(reply, error);
  }
});

/*
 * Whether the Sefaria check is working, without a shell.
 *
 * Two failures look identical from outside and need opposite responses: a
 * deploy that never happened, where the corpus stays broken and the fix is to
 * deploy; and a deploy that ran but cannot reach Sefaria, where the corpus
 * stays broken and the fix is to stop asking Sefaria. `everRan` separates
 * them, and `lastReport` says which happened.
 *
 * Nothing secret is in here — corpus counts and timings. It is on the public
 * API, so it reports the shape of the work rather than any of it.
 */
app.get('/api/maintenance/sefaria', async () => ok(repairStatus()));
}
