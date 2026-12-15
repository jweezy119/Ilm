/**
 * Model Context Protocol (MCP) service barrel.
 * Keeps all existing imports (`../services/mcp`) 100% backward-compatible.
 */

export {
  MCP_PROTOCOL_VERSION,
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  MCP_SERVER_VERSION,
  MCP_SERVER_INSTRUCTIONS,
  handleMcpRequest,
  handleMcpPayload,
  buildMcpServerCard,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from './mcp/protocol';
export { MCP_TOOLS, executeTool, passageWebUrl, type McpToolDefinition, type McpToolAnnotations } from './mcp/tools';
export {
  MCP_RESOURCES,
  MCP_RESOURCE_TEMPLATES,
  readResource,
  type McpResourceDefinition,
  type McpResourceTemplateDefinition,
} from './mcp/resources';
export {
  MCP_PROMPTS,
  renderPrompt,
  type McpPromptDefinition,
  type McpPromptArgument,
} from './mcp/prompts';
export {
  verifyCitation,
  compareClaimedQuote,
  normalizeQuoteText,
  type CitationVerificationResult,
  type CitationVerificationVerdict,
} from './mcp/verify-citation';
