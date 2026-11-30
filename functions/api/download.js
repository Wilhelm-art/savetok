const downloadIpRateMap = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_DOWNLOAD_REQUESTS_PER_MIN = 60;

function checkDownloadRateLimit(ip) {
  const now = Date.now();
  if (downloadIpRateMap.size > 5000) {
    for (const [k, v] of downloadIpRateMap.entries()) {
      if (now > v.resetAt) downloadIpRateMap.delete(k);
    }
  }

  const record = downloadIpRateMap.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW };
  if (now > record.resetAt) {
    record.count = 1;
    record.resetAt = now + RATE_LIMIT_WINDOW;
    downloadIpRateMap.set(ip, record);
    return true;
  }
  if (record.count >= MAX_DOWNLOAD_REQUESTS_PER_MIN) {
    return false;
  }
  record.count++;
  downloadIpRateMap.set(ip, record);
  return true;
}

export async function onRequestGet(context) {
  const { request } = context;
  const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';

  if (!checkDownloadRateLimit(clientIp)) {
    return Response.json(
      { error: 'Terlalu banyak permintaan unduhan. Silakan tunggu 1 menit.' },
      { status: 429 }
    );
  }

  const reqUrl = new URL(request.url);
  const rawUrl = reqUrl.searchParams.get('url');
  const requestedType = reqUrl.searchParams.get('type'); // 'video' | 'photo' | 'audio'
  const customId = reqUrl.searchParams.get('id');

  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return Response.json({ error: 'URL parameter is required and must be under 2048 chars.' }, { status: 400 });
  }

  try {
    const parsedUrl = new URL(rawUrl);

    // Only allow HTTPS protocol
    if (parsedUrl.protocol !== 'https:') {
      return Response.json({ error: 'Only HTTPS protocol is supported.' }, { status: 403 });
    }

    // Whitelist legitimate TikTok media CDN hostnames (SSRF prevention)
    const allowedCdnRegex = /(^|\.)(tiktokcdn\.com|tiktokv\.com|musical\.ly|tiktokcdn-us\.com|byteoversea\.com|ibytedtos\.com|tikwm\.com)$/i;
    if (!allowedCdnRegex.test(parsedUrl.hostname)) {
      return Response.json({ error: 'Media source domain is not authorized.' }, { status: 403 });
    }

    // Determine safe file type & extension
    let extension = 'mp4';
    let contentType = 'video/mp4';
    let prefix = 'video';

    if (requestedType === 'audio' || rawUrl.includes('music') || rawUrl.includes('audio') || rawUrl.endsWith('.mp3')) {
      extension = 'mp3';
      contentType = 'audio/mpeg';
      prefix = 'audio';
    } else if (requestedType === 'photo' || rawUrl.includes('image') || rawUrl.includes('photo') || /\.(jpe?g|png|webp)/i.test(rawUrl)) {
      extension = 'jpg';
      contentType = 'image/jpeg';
      prefix = 'photo';
    }

    // Fetch the raw media from TikTok's CDN with manual redirect validation & 15s timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const fetchOpts = {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://www.tiktok.com/'
      }
    };

    let response = await fetch(rawUrl, fetchOpts);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const loc = response.headers.get('location');
      if (!loc) {
        clearTimeout(timeout);
        return Response.json({ error: 'Invalid redirect from media source.' }, { status: 502 });
      }
      const redirectUrl = new URL(loc, parsedUrl.origin);
      if (redirectUrl.protocol !== 'https:' || !allowedCdnRegex.test(redirectUrl.hostname)) {
        clearTimeout(timeout);
        return Response.json({ error: 'Redirect to unauthorized domain denied.' }, { status: 403 });
      }
      response = await fetch(redirectUrl.toString(), fetchOpts);
    }

    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Failed to fetch media from CDN: ${response.statusText}`);
    }

    const sanitizedId = String(customId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');

    // Return direct streaming response to client through Cloudflare Edge (zero memory buffering)
    return new Response(response.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="SaveTok_${prefix}_${sanitizedId}.${extension}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=86400'
      }
    });

  } catch (error) {
    console.error('API Download Error:', error.message || error);
    return Response.json({ error: 'Failed to download the media' }, { status: 500 });
  }
}
