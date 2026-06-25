export default {
  async scheduled(event, env, ctx) {
    await runOnce(env);
  },
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigins = [
      "http://localhost:3333",
      "https://admin-syriac-treasury.sanity.studio",
      "https://static-dev.syriac-treasury.work",
      "https://static.syriac-treasury.work"
    ];

    // 处理预检请求
    if (request.method === "OPTIONS") {
      const headers = {
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"
      };
      if (allowedOrigins.includes(origin)) {
        headers["Access-Control-Allow-Origin"] = origin;
      }
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const startDateStr = url.searchParams.get("startDate");
    const endDateStr = url.searchParams.get("endDate");

    if (!startDateStr || !endDateStr) {
      return new Response(JSON.stringify({ error: "Missing startDate or endDate" }), { status: 400 });
    }

    const startDate = new Date(startDateStr);
    const endDate = new Date(endDateStr);

    // 限制最大跨度 6 个月
    const monthDiff = (endDate.getFullYear() - startDate.getFullYear()) * 12 +
      (endDate.getMonth() - startDate.getMonth());
    if (monthDiff > 6) {
      return new Response(JSON.stringify({ error: "Range exceeds 6 months" }), { status: 400 });
    }

    const results = {};

    // 遍历月份前缀（而不是逐日）
    for (let y = startDate.getFullYear(), m = startDate.getMonth();
      y < endDate.getFullYear() || (y === endDate.getFullYear() && m <= endDate.getMonth());
      m++) {
      if (m > 11) { y++; m = 0; }
      const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
      let cursor;
      do {
        const list = await env.VISITOR_KV.list({ prefix, cursor });
        for (const k of list.keys) {
          const keyDate = new Date(k.name);
          if (keyDate >= startDate && keyDate <= endDate) {
            const value = await env.VISITOR_KV.get(k.name);
            try {
              results[k.name] = JSON.parse(value);
            } catch {
              results[k.name] = value;
            }
          }
        }
        cursor = list.cursor;
      } while (cursor);
    }
    const headers = { "Content-Type": "application/json" };
    if (allowedOrigins.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
    }
    return new Response(JSON.stringify(results), {
      headers
    });
  }
};

async function runOnce(env) {
  const headers = env.VISITOR_API_KEY ? { Authorization: `Bearer ${env.VISITOR_API_KEY}` } : {};
  const res = await fetch(env.VISITOR_URL, { headers });
  if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
  const data = await res.json();

  const nowUtc = new Date();
  const nowCst = new Date(nowUtc.getTime() + 8 * 3600 * 1000);
  const prev = new Date(nowCst.getTime() - 24 * 3600 * 1000);
  const key = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-${String(prev.getDate()).padStart(2, '0')}`;

  const payload = JSON.stringify({ fetchedAt: nowUtc.toISOString(), visitorCount: data?.result || [] });
  await env.VISITOR_KV.put(key, payload);

  console.log('Saved visitorCount for', key);
}