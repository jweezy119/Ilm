/**
 * x402 payment gate for the expensive MCP tools.
 *
 * Read-only lookups stay free: the corpus is the product, and a wall in front
 * of `ilm_search_passages` would defeat the MCP server's purpose. The tools
 * that cost real money (`ilm_research` reads long context through SubQ,
 * `ilm_weigh` asks the judge dozens of questions) can be paid per call by an
 * agent that has no API key. A licensed caller is never charged twice.
 *
 * Disabled unless X402_PAY_TO is set. The default network is Base Sepolia
 * (testnet) with the free x402.org facilitator, so this can be exercised
 * without real money.
 */

import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { ExactSvmScheme } from '@x402/svm/exact/server';
import { createPaymentWrapper, isPaymentRequiredError, type PaymentRequirements } from '@x402/mcp';
import { declareDiscoveryExtension } from '@x402/extensions/bazaar';

/** Tools that may be sold per call, with the description shown to buyers. */
export const PAID_TOOLS: Record<string, string> = {
  ilm_research: 'Long-context research over the sacred-text corpus',
  ilm_weigh: 'Weigh a claim or question against chosen traditions',
};

/** Advertised to the Bazaar so an agent knows what each paid tool accepts. */
const PAID_TOOL_SCHEMAS: Record<string, Record<string, unknown>> = {
  ilm_research: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'What to investigate across the corpus' },
      texts: { type: 'array', items: { type: 'string' } },
      limit: { type: 'integer', minimum: 5, maximum: 40 },
    },
    required: ['query'],
  },
  ilm_weigh: {
    type: 'object',
    properties: {
      input: { type: 'string', description: 'A statement to check or a question to ask' },
      texts: { type: 'array', items: { type: 'string' } },
      limit: { type: 'integer', minimum: 1, maximum: 5 },
    },
    required: ['input'],
  },
};

export interface X402Config {
  payTo: string;
  /** CAIP-2: an EVM chain (`eip155:...`) or Solana (`solana:...`). */
  network: string;
  facilitatorUrl: string;
  price: string;
}

export function x402Config(): X402Config | null {
  const payTo = process.env.X402_PAY_TO?.trim();
  if (!payTo) return null;

  const rawNetwork = process.env.X402_NETWORK?.trim() || 'eip155:84532';
  // Only the families we register a scheme for; anything else cannot be priced.
  if (!rawNetwork.startsWith('eip155:') && !rawNetwork.startsWith('solana:')) return null;

  return {
    payTo,
    network: rawNetwork,
    facilitatorUrl: process.env.X402_FACILITATOR_URL?.trim() || 'https://x402.org/facilitator',
    price: process.env.X402_PRICE?.trim() || '$0.01',
  };
}

type PaidWrapper = ReturnType<typeof createPaymentWrapper>;

const wrappers = new Map<string, PaidWrapper>();

/**
 * The payment wrapper for one tool, or null when x402 is not configured.
 *
 * Cached because each wrapper owns a resource server and the requirements for
 * a given tool, network and price never change within a process.
 */
export async function getPaidToolWrapper(toolName: string, description: string): Promise<PaidWrapper | null> {
  const config = x402Config();
  if (!config) return null;

  const cacheKey = `${toolName}|${config.network}|${config.price}|${config.payTo}`;
  const cached = wrappers.get(cacheKey);
  if (cached) return cached;

  const facilitator = new HTTPFacilitatorClient({ url: config.facilitatorUrl });
  const server = new x402ResourceServer(facilitator);
  const network = config.network as `${string}:${string}`;
  // One scheme per chain family: an EVM address is 0x…, a Solana one is base58.
  server.register(
    network,
    config.network.startsWith('solana:') ? new ExactSvmScheme() : new ExactEvmScheme()
  );
  // Fetches the facilitator's supported kinds; building requirements before
  // this throws "Facilitator does not support exact on <network>".
  await server.initialize();

  const accepts: PaymentRequirements[] = await server.buildPaymentRequirements({
    scheme: 'exact',
    network,
    payTo: config.payTo,
    price: config.price,
  });

  const wrapper = createPaymentWrapper(server, {
    accepts,
    resource: { url: `mcp://tool/${toolName}`, description },
    // Discovery metadata: without it the paid tools work but no agent can
    // find them in the Bazaar.
    extensions: declareDiscoveryExtension({
      toolName,
      description,
      inputSchema: PAID_TOOL_SCHEMAS[toolName] ?? { type: 'object', properties: {} },
    }),
  });

  wrappers.set(cacheKey, wrapper);
  return wrapper;
}

export { isPaymentRequiredError };

/** Test seam: forget cached wrappers after changing the environment. */
export function resetX402Wrappers(): void {
  wrappers.clear();
}
