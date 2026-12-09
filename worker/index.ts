export default {
  async fetch(request) {
    const url = new URL(request.url)

    if (url.pathname === '/api/hello') {
      return Response.json({
        message: 'Привет от Cloudflare Worker!',
        time: new Date().toISOString(),
        colo: (request as Request & { cf?: { colo?: string } }).cf?.colo ?? 'local',
      })
    }

    return new Response(null, { status: 404 })
  },
} satisfies ExportedHandler
