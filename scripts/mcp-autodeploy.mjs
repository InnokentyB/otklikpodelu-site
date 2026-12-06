import { pathToFileURL } from 'node:url';

export const DEFAULT_MCP_ENDPOINT = 'https://mcp.xn--80acbgye4ag1ak4a.xn--p1ai/mcp';
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const COMMIT_PATTERN = /^[a-f0-9]{40}$/;
const IMAGE_REPO_PATTERN = /^[a-z0-9.-]+(?:\/[a-z0-9._-]+)+$/;

function redactToken(text, token) {
  if (!token) {
    return String(text);
  }
  return String(text).split(token).join('[REDACTED]');
}

export function parseMcpHttpBody(rawText, contentType = '') {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  if (contentType.includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    const dataPayloads = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        const value = line.slice(5).trim();
        if (value && value !== '[DONE]') {
          dataPayloads.push(value);
        }
      }
    }
    for (let i = dataPayloads.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(dataPayloads[i]);
      } catch {
        // Keep checking earlier SSE data frames.
      }
    }
    throw new Error('MCP SSE response did not contain a valid JSON-RPC payload.');
  }

  return JSON.parse(trimmed);
}

export function extractToolPayload(rpcResponse, toolName, token = '') {
  if (!rpcResponse || typeof rpcResponse !== 'object') {
    throw new Error(`MCP ${toolName} returned an empty response.`);
  }
  if (rpcResponse.error) {
    const msg = rpcResponse.error.message || JSON.stringify(rpcResponse.error);
    throw new Error(`MCP ${toolName} JSON-RPC error: ${redactToken(msg, token)}`);
  }

  const result = rpcResponse.result;
  if (!result || typeof result !== 'object') {
    throw new Error(`MCP ${toolName} did not return a result object.`);
  }

  const textPart = Array.isArray(result.content)
    ? result.content.find((item) => item && item.type === 'text' && typeof item.text === 'string')?.text
    : undefined;

  if (result.isError) {
    throw new Error(`MCP ${toolName} failed: ${redactToken(textPart || 'unknown tool error', token)}`);
  }

  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent;
  }

  if (textPart) {
    try {
      return JSON.parse(textPart);
    } catch {
      return { rawText: textPart };
    }
  }

  throw new Error(`MCP ${toolName} returned neither structuredContent nor text content.`);
}

export function validateConfig(env) {
  const token = (env.VIBEHOSTING_MCP_TOKEN || '').trim();
  if (!token) {
    throw new Error('VIBEHOSTING_MCP_TOKEN is required.');
  }

  const endpoint = (env.VIBEHOSTING_MCP_ENDPOINT || '').trim() || DEFAULT_MCP_ENDPOINT;
  if (!endpoint.startsWith('https://')) {
    throw new Error('VIBEHOSTING_MCP_ENDPOINT must use https://.');
  }

  const imageRepo = (env.IMAGE_REPO || '').trim();
  if (!IMAGE_REPO_PATTERN.test(imageRepo)) {
    throw new Error(`Invalid IMAGE_REPO: ${imageRepo || '(empty)'}`);
  }

  const imageDigest = (env.IMAGE_DIGEST || '').trim();
  if (!DIGEST_PATTERN.test(imageDigest)) {
    throw new Error(`Invalid IMAGE_DIGEST: expected sha256:<64 hex chars>.`);
  }

  const sourceCommit = (env.SOURCE_COMMIT || '').trim();
  if (!COMMIT_PATTERN.test(sourceCommit)) {
    throw new Error('Invalid SOURCE_COMMIT: expected 40-char hex git SHA.');
  }

  const repositoryUrl = (env.GITHUB_REPOSITORY_URL || '').trim();
  if (!repositoryUrl.startsWith('https://github.com/')) {
    throw new Error('Invalid GITHUB_REPOSITORY_URL: expected https://github.com/<owner>/<repo>.');
  }

  const gitRef = (env.GIT_REF || 'main').trim() || 'main';
  const idempotencyKey = (env.IDEMPOTENCY_KEY || `gha-${sourceCommit.slice(0, 12)}`).trim();

  return {
    token,
    endpoint,
    imageRepo,
    imageDigest,
    image: `${imageRepo}@${imageDigest}`,
    sourceCommit,
    repositoryUrl,
    gitRef,
    idempotencyKey,
  };
}

export async function runAutoDeploy(env, { fetchImpl = globalThis.fetch, logger = console } = {}) {
  const config = validateConfig(env);
  let sessionId = null;

  async function rpcCall(payload, { timeoutMs = 30_000, expectBody = true } = {}) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${config.token}`,
    };
    if (sessionId) {
      headers['mcp-session-id'] = sessionId;
    }

    const response = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const returnedSessionId = response.headers?.get?.('mcp-session-id');
    if (returnedSessionId) {
      sessionId = returnedSessionId;
    }

    const rawBody = await response.text();
    if (!response.ok) {
      const detail = redactToken(rawBody.slice(0, 400), config.token);
      throw new Error(`MCP HTTP ${response.status}: ${detail}`);
    }

    if (!expectBody && !rawBody.trim()) {
      return null;
    }

    const contentType = response.headers?.get?.('content-type') || '';
    return parseMcpHttpBody(rawBody, contentType);
  }

  const initResp = await rpcCall({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: {
        name: 'vibehosting-gha-autodeploy',
        version: '1.0.0',
      },
    },
  });

  if (initResp?.error) {
    throw new Error(`MCP initialize failed: ${redactToken(initResp.error.message || 'unknown error', config.token)}`);
  }

  await rpcCall(
    {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
      params: {},
    },
    { timeoutMs: 15_000, expectBody: false },
  );

  const planRpc = await rpcCall(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'plan_deployment',
        arguments: {
          repository: config.repositoryUrl,
          ref: config.gitRef,
          image: config.image,
          sourceCommit: config.sourceCommit,
        },
      },
    },
    { timeoutMs: 30_000 },
  );

  const plan = extractToolPayload(planRpc, 'plan_deployment', config.token);
  const planId = plan.id || plan.planId;
  const confirmation = plan.confirmation;
  if (!planId || !confirmation) {
    throw new Error('plan_deployment response did not include plan id and confirmation.');
  }

  const deployRpc = await rpcCall(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'deploy_project',
        arguments: {
          planId,
          confirmation,
          idempotencyKey: config.idempotencyKey,
        },
      },
    },
    { timeoutMs: 180_000 },
  );

  const deployment = extractToolPayload(deployRpc, 'deploy_project', config.token);
  const status = deployment.status;
  const publicHealth = deployment.evidence?.publicHealth;

  if (status !== 'ready_for_owner_review' && status !== 'uat_accepted') {
    throw new Error(`Unexpected deployment status: ${status || 'unknown'}`);
  }
  if (publicHealth && publicHealth !== 'healthy') {
    throw new Error(`Deployment publicHealth check failed: ${publicHealth}`);
  }

  const summary = {
    operationId: deployment.operationId || deployment.id || null,
    releaseId: deployment.releaseId || null,
    status,
    publicHealth: publicHealth || 'healthy',
    image: config.image,
    sourceCommit: config.sourceCommit,
  };

  logger.log(
    `VibeHosting auto-deploy succeeded: operationId=${summary.operationId} releaseId=${summary.releaseId} status=${summary.status} publicHealth=${summary.publicHealth}`,
  );
  return summary;
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  runAutoDeploy(process.env).catch((error) => {
    const token = process.env.VIBEHOSTING_MCP_TOKEN || '';
    console.error(redactToken(error?.message || String(error), token));
    process.exitCode = 1;
  });
}
