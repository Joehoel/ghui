## Description

When `CLAUDE_CODE_SIMPLE=1` is set and requests are proxied through OpenCode's `/v1/chat/completions` endpoint, Claude Code sends tool definitions with empty `function` objects (`{"type": "function", "function": {}}`). OpenCode forwards these to upstream providers unchanged. Providers with strict validation (DeepSeek, Nvidia) reject the request with:

```
tools[0].function: missing field `name`
```

Other providers (e.g. Minimax) accept the empty object silently.

## Reproduction

1. Set environment:
   ```
   export ANTHROPIC_BASE_URL="https://opencode.ai/zen"
   export ANTHROPIC_AUTH_TOKEN="<opencode-key>"
   export CLAUDE_CODE_SIMPLE=1
   export ANTHROPIC_MODEL="deepseek-v4-flash-free"
   ```

2. Run Claude Code and send any query that triggers a tool call (e.g. "what can you do?")

3. Observe 400 error from OpenCode with empty `function.name` validation failure.

   Same test with `minimax-m2.5-free` succeeds without error.

## Expected behavior

OpenCode should either:
- Strip or normalize invalid tool definitions before forwarding to providers
- Gracefully degrade tool support for models/providers that cannot handle them
- At minimum, return a clearer error message identifying the root cause

## Environment

- Proxy URL: `https://opencode.ai/zen/v1/chat/completions`
- Affected models: any model routed through DeepSeek or Nvidia providers
- Working model example: `minimax-m2.5-free`
- Header used: `Authorization: Bearer <token>` via `CLAUDE_CODE_SIMPLE=1`

## Possible duplicate

May be related to #14609 (empty function objects in tool serialization for OpenAI-compatible providers).