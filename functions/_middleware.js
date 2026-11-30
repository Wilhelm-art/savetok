export async function onRequest(context) {
  const url = new URL(context.request.url);
  const host = url.hostname.toLowerCase();
  if (host === "savetok-7m9.pages.dev" || host.endsWith(".savetok-7m9.pages.dev")) {
    return Response.redirect(
      `https://savetok.web.id${url.pathname}${url.search}`,
      308
    );
  }
  return context.next();
}
