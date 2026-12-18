/**
 * The reader's library: saved passages and collections.
 *
 * Every route resolves the anonymous cookie identity through `identityOf`,
 * which also marks the response private so a shared connection never caches
 * one reader's library for the next.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { PassageKeySchema } from './schemas';
import { ok, fail, identityOf } from './shared';
import { boundedString, safeDecodeParam } from '../lib/security';
import {
  getLibrary,
  getSavedKeys,
  savePassage,
  removePassage,
  listCollections,
  createCollection,
  deleteCollection,
} from '../services/library';

export async function registerLibraryRoutes(app: FastifyInstance): Promise<void> {
/*
 * The reader's library.
 *
 * Every route below resolves an anonymous id from a cookie, minting one if it is
 * absent and setting it on the reply. There is no account and no signup: a tool
 * people open to check a reference cannot put an email wall in front of "save
 * this verse". The cost is that clearing cookies loses the library, which is
 * why a saved passage is treated as a staging area for a citation rather than
 * as the artefact.
 */
app.get('/api/library', async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok({ entries: await getLibrary(userId) });
});

/** Just the keys, for the save buttons. Cheaper than the hydrated list. */
app.get('/api/library/keys', async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok({ keys: await getSavedKeys(userId) });
});

app.post('/api/library', async (request: FastifyRequest<{ Body: { passageKey?: string; collectionId?: string | null } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const passageKey = boundedString(request.body?.passageKey, 200);
  if (!passageKey) return fail(reply, 400, 'INVALID_INPUT', 'passageKey is required');
  if (!PassageKeySchema.safeParse(passageKey).success) {
    return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage key');
  }

  try {
    return ok(await savePassage(userId, passageKey, request.body?.collectionId));
  } catch (error) {
    // A key that parses but is not in the corpus, or a collection id that does
    // not belong to this reader, is a client bug. Do not distinguish "collection
    // exists but is not yours" from "does not exist"; both are 404.
    const message = error instanceof Error && error.message === 'Collection not found'
      ? 'Collection not found'
      : 'Passage not found';
    return fail(reply, 404, 'NOT_FOUND', message);
  }
});

app.delete('/api/library/:passageKey', async (request: FastifyRequest<{ Params: { passageKey: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const removed = await removePassage(userId, boundedString(safeDecodeParam(request.params.passageKey), 200));
  // Deleting something that is not there is the state the caller wanted, so
  // this is a success rather than a 404.
  return ok({ removed });
});

app.get('/api/library/collections', async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok({ collections: await listCollections(userId) });
});

app.post('/api/library/collections', async (request: FastifyRequest<{ Body: { name?: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const name = (request.body?.name ?? '').trim();
  if (!name) return fail(reply, 400, 'INVALID_INPUT', 'Collection name is required');
  try {
    return ok({ collection: await createCollection(userId, name) });
  } catch (error) {
    return fail(reply, 400, 'INVALID_INPUT', error instanceof Error ? error.message : 'Could not create collection');
  }
});

app.delete('/api/library/collections/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const removed = await deleteCollection(userId, request.params.id);
  return ok({ removed });
});
}
