export async function onRequest(context) {
  const url = new URL(context.request.url);
  const host = url.hostname.toLowerCase();
  if (host === "savetok-7m9.pages.dev" || host.endsWith(".savetok-7m9.pages.dev")) {
    return Response.redirect(
      `https://savetok.web.id${url.pathname}${url.search}`,
      308
    );
  }
  const path = url.pathname.toLowerCase();
  if (path.endsWith(".cjs") || path.endsWith(".map")) {
    return new Response("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return context.next();
}
