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

/** One receiving address on one network. */
export interface X402Accept {
  payTo: string;
  /** CAIP-2: an EVM chain (`eip155:...`) or Solana (`solana:...`). */
  network: string;
}

export interface X402Config {
  /** Every rail offered to a payer, in configuration order. */
  accepts: X402Accept[];
  facilitatorUrl: string;
  price: string;
}

/** Only the chain families this server registers a scheme for. */
function isPriceableNetwork(network: string): boolean {
  return network.startsWith('eip155:') || network.startsWith('solana:');
}

/**
 * Extra rails as a JSON array: `[{ "payTo": "…", "network": "solana:…" }]`.
 *
 * Malformed JSON yields no extras rather than a guess: an address that cannot
 * be read must not be paid.
 */
function extraAccepts(raw: string | undefined): unknown[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * The configured payment rails.
 *
 * `X402_PAY_TO` + `X402_NETWORK` are the original single rail and keep working
 * unchanged. `X402_ACCEPTS` adds more, e.g. a Solana address beside the EVM one,
 * so one deployment can be paid on several chains. Disabled unless at least one
 * usable rail exists.
 */
export function x402Config(): X402Config | null {
  const accepts: X402Accept[] = [];

  const add = (payTo: unknown, network: unknown) => {
    const address = typeof payTo === 'string' ? payTo.trim() : '';
    if (!address) return;
    // A rail with no network keeps the original default.
    const chain = typeof network === 'string' && network.trim() ? network.trim() : 'eip155:84532';
    if (!isPriceableNetwork(chain)) return;
    if (accepts.some((accept) => accept.network === chain && accept.payTo === address)) return;
    accepts.push({ payTo: address, network: chain });
  };

  add(process.env.X402_PAY_TO, process.env.X402_NETWORK);
  for (const entry of extraAccepts(process.env.X402_ACCEPTS)) {
    if (!entry || typeof entry !== 'object') continue;
    const { payTo, network } = entry as { payTo?: unknown; network?: unknown };
    add(payTo, network);
  }

  if (accepts.length === 0) return null;

  return {
    accepts,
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

  const cacheKey = `${toolName}|${config.price}|${config.accepts
    .map((accept) => `${accept.network}@${accept.payTo}`)
    .sort()
    .join(',')}`;
  const cached = wrappers.get(cacheKey);
  if (cached) return cached;

  const facilitator = new HTTPFacilitatorClient({ url: config.facilitatorUrl });
  const server = new x402ResourceServer(facilitator);
  // One scheme per chain family: an EVM address is 0x…, a Solana one is base58.
  // Registered once per network, since two rails may share a chain.
  for (const network of new Set(config.accepts.map((accept) => accept.network))) {
    server.register(
      network as `${string}:${string}`,
      network.startsWith('solana:') ? new ExactSvmScheme() : new ExactEvmScheme()
    );
  }
  // Fetches the facilitator's supported kinds; building requirements before
  // this throws "Facilitator does not support exact on <network>".
  await server.initialize();

  // One requirement set per rail, offered together so a payer picks the chain
  // it holds funds on.
  const accepts: PaymentRequirements[] = [];
  for (const accept of config.accepts) {
    accepts.push(
      ...(await server.buildPaymentRequirements({
        scheme: 'exact',
        network: accept.network as `${string}:${string}`,
        payTo: accept.payTo,
        price: config.price,
      }))
    );
  }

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
