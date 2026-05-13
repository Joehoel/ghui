### What does this PR do?

Enables TCP keepalive (`SO_KEEPALIVE` + `TCP_KEEPIDLE=60s`) on `fetch()` client sockets.

Without this, when a connection becomes half-open — the peer is gone but the FIN/RST never reached us (NAT timeout, wifi/cellular handoff, middlebox state eviction, VPN disconnect) — the kernel never discovers it. A streaming `reader.read()` on such a socket blocks forever (or until an application-level timeout).

Node's fetch (undici) sets `SO_KEEPALIVE` with `TCP_KEEPIDLE=60s`, so a half-open connection is detected at ~70s (60s idle + 10 probes × 1s). This makes Bun match that behavior via the existing `socket.setKeepAlive()` → `bsd_socket_keepalive()` path, which already hardcodes `TCP_KEEPINTVL=1` and `TCP_KEEPCNT=10`.

The call is placed in `onOpen()` next to `client.setTimeout(socket)` (#30376) — socket-level, fires once per connection, inherited by keep-alive-reused requests.

### How did you verify your code works?

Added `test/js/web/fetch/fetch-tcp-keepalive.test.ts` (Linux-only) that:
- starts a streaming server, opens a `fetch()` to it
- reads `/proc/self/net/tcp` and finds the client socket (ESTABLISHED, remote port = server port)
- asserts the timer field is not `00:00000000` — i.e. the kernel's `sk_timer` (keepalive) is armed (`timer_active=02`)

Without this patch the timer field is `00`; with it, `02:<jiffies>`.
