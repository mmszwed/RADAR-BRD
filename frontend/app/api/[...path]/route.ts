import { NextRequest } from "next/server";
import { handleLocalMock } from "../../../lib/localMock";

export const dynamic = "force-dynamic";

async function forward(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const { path } = await ctx.params;
  if (path[0] !== "v1" || path.some((s) => !/^[\w-]+(\.(pdf|docx))?$/.test(s)))
    return new Response(null, { status: 404 });

  if (process.env.RADAR_LOCAL_MOCK === "1") {
    return handleLocalMock(req, path);
  }

  const base = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";
  const headers = new Headers();
  for (const key of ["authorization", "content-type", "idempotency-key"]) {
    const value = req.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (Number(req.headers.get("content-length")) > 6_000_000)
    return new Response(null, { status: 413 });
  const response = await fetch(
    base + "/api/" + path.join("/") + req.nextUrl.search,
    {
      method: req.method,
      headers,
      body: req.method === "GET" ? undefined : req.body,
      duplex: "half",
      cache: "no-store",
    } as RequestInit,
  );
  const out = new Headers({ "Cache-Control": "no-store" });
  for (const key of ["content-type", "content-disposition", "x-request-id"]) {
    const value = response.headers.get(key);
    if (value) out.set(key, value);
  }
  return new Response(response.body, { status: response.status, headers: out });
}
export { forward as GET, forward as POST, forward as PATCH, forward as PUT };
