/**
 * HTTP routes.
 *
 * Registration lives here; the handlers are grouped by domain in the modules
 * alongside this file. Handlers stay thin: validate, call a service, wrap the
 * result. Every response uses the same { success, data } / { success, error }
 * envelope.
 */

import { FastifyInstance } from 'fastify';
import { registerSystemRoutes } from './system';
import { registerSearchRoutes } from './search';
import { registerPassageRoutes } from './passages';
import { registerLibraryRoutes } from './library';
import { registerLicenseRoutes } from './licenses';
import { registerAgentRoutes } from './agents';
import { registerJourneyRoutes } from './journeys';
import { registerAdminRoutes } from './admin';
import { registerOpsRoutes } from './ops';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await registerSystemRoutes(app);
  await registerSearchRoutes(app);
  await registerPassageRoutes(app);
  await registerLibraryRoutes(app);
  await registerLicenseRoutes(app);
  await registerAgentRoutes(app);
  await registerJourneyRoutes(app);
  await registerAdminRoutes(app);
  await registerOpsRoutes(app);
}
