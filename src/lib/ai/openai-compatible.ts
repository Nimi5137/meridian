import 'server-only';

/**
 * Canonicalise the base URL for an OpenAI-compatible inference server.
 * Works with OpenAI, vLLM, SGLang and managed inference gateways.
 *
 * The endpoint is configuration, never model output or user input. HTTP is
 * accepted in production only for loopback/private service DNS names.
 */
export function resolveOpenAiCompatibleBaseUrl(
 raw: string | undefined,
 options: { allowDefault?: boolean } = {},
): string {
 const value=(raw?.trim() || (options.allowDefault ? 'https://api.openai.com/v1' : '')).trim();
 if(!value) throw new Error('An explicit OpenAI-compatible inference base URL is required.');
 let parsed:URL;
 try { parsed=new URL(value); } catch { throw new Error('Inference base URL must be an absolute URL.'); }
 if(parsed.protocol!=='https:' && parsed.protocol!=='http:') {
  throw new Error('Inference base URL must use HTTP or HTTPS.');
 }
 if(parsed.username || parsed.password || parsed.search || parsed.hash) {
  throw new Error('Inference base URL cannot contain credentials, query parameters, or fragments.');
 }
 const host=parsed.hostname.toLowerCase();
 const isPrivateHost=
  host==='localhost' || host==='127.0.0.1' || host==='[::1]' ||
  host.endsWith('.localhost') || host.endsWith('.internal');
 if(process.env.NODE_ENV==='production' && parsed.protocol==='http:' && !isPrivateHost) {
  throw new Error('Production inference endpoints must use HTTPS or private internal service DNS.');
 }
 let path=parsed.pathname;
 while(path.endsWith('/')) path=path.slice(0,-1);
 const hasVersionPrefix=path.toLowerCase().endsWith('/v1') || /^\/v[0-9]+(?:\/|$)/i.test(path);
 const versionedPath=!path ? '/v1' : hasVersionPrefix ? path : `${path}/v1`;
 return `${parsed.origin}${versionedPath}`;
}
