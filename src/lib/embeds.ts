import type { ResourceType } from './types';

export const NATIVE_EMBED_ORIGIN = 'https://com.visualingo.app';
export const NATIVE_EMBED_BASE_URL = 'https://com.visualingo.app/';

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,100}$/;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|m3u8|ogv)$/;

export interface ParsedEmbed {
  kind: 'youtube' | 'vimeo' | 'image' | 'video' | 'pdf' | 'iframe';
  embedUrl: string;
  thumbnailUrl?: string;
  videoId?: string;
}

export function extractYouTubeId(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    let candidate: string | null = null;
    if (host === 'youtu.be') {
      candidate = u.pathname.slice(1).split('/')[0] || null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname === '/watch' || u.pathname === '/watch/') {
        candidate = u.searchParams.get('v');
      } else {
        const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
        if (m) candidate = m[2];
      }
    }
    if (candidate && YOUTUBE_ID_RE.test(candidate)) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractVimeoId(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'vimeo.com') {
      const m = u.pathname.match(/^\/(?:channels\/[^/]+\/)?(\d+)/);
      return m ? m[1] : null;
    }
    if (host === 'player.vimeo.com') {
      const m = u.pathname.match(/^\/video\/(\d+)/);
      return m ? m[1] : null;
    }
  } catch {
    return null;
  }
  return null;
}

function googleDrivePreview(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname !== 'drive.google.com') return null;
    const m = u.pathname.match(/^\/file\/d\/([^/]+)/);
    const id =
      m?.[1] ||
      (u.pathname === '/open' || u.pathname === '/open/' || u.pathname === '/uc' || u.pathname === '/uc/'
        ? u.searchParams.get('id')
        : null);
    return id && DRIVE_ID_RE.test(id) ? `https://drive.google.com/file/d/${id}/preview` : null;
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectResourceType(url: string): { type: ResourceType; thumbnailUrl: string | null } {
  const yt = extractYouTubeId(url);
  if (yt) return { type: 'youtube', thumbnailUrl: `https://img.youtube.com/vi/${yt}/hqdefault.jpg` };
  if (extractVimeoId(url)) return { type: 'video', thumbnailUrl: null };
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (/\.(png|jpe?g|gif|webp|avif|svg)$/.test(clean)) return { type: 'image', thumbnailUrl: url };
  if (VIDEO_EXT_RE.test(clean)) return { type: 'video', thumbnailUrl: null };
  if (/\.pdf$/.test(clean)) return { type: 'pdf', thumbnailUrl: null };
  return { type: 'article', thumbnailUrl: null };
}

export function resolveEmbed(url: string, hint?: ResourceType): ParsedEmbed {
  const yt = extractYouTubeId(url);
  if (yt) {
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1`,
      thumbnailUrl: `https://img.youtube.com/vi/${yt}/hqdefault.jpg`,
      videoId: yt,
    };
  }
  const vimeo = extractVimeoId(url);
  if (vimeo) {
    return {
      kind: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${vimeo}`,
      videoId: vimeo,
    };
  }
  const drive = googleDrivePreview(url);
  if (drive) {
    return { kind: 'iframe', embedUrl: drive };
  }
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (hint === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)$/.test(clean)) {
    return { kind: 'image', embedUrl: url, thumbnailUrl: url };
  }
  if (hint === 'video' || VIDEO_EXT_RE.test(clean)) {
    return { kind: 'video', embedUrl: url };
  }
  if (hint === 'pdf' || /\.pdf$/.test(clean)) {
    return { kind: 'pdf', embedUrl: url };
  }
  return { kind: 'iframe', embedUrl: url };
}

export function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildNativeYouTubeEmbedUrl(
  videoId: string,
  opts?: { standardDomain?: boolean },
): string {
  const host = opts?.standardDomain ? 'www.youtube.com' : 'www.youtube-nocookie.com';
  const origin = encodeURIComponent(NATIVE_EMBED_ORIGIN);
  return `https://${host}/embed/${videoId}?rel=0&playsinline=1&modestbranding=1&enablejsapi=1&origin=${origin}&widget_referrer=${origin}`;
}

export function buildNativeVimeoEmbedUrl(videoId: string): string {
  return `https://player.vimeo.com/video/${videoId}?playsinline=1&dnt=1`;
}

export function buildNativeEmbedDocument(
  parsed: ParsedEmbed,
  opts?: { title?: string; standardYouTubeDomain?: boolean },
): { html: string; baseUrl: string } | null {
  const safeTitle = escapeHtmlAttr(opts?.title || 'Embedded video');

  if (parsed.kind === 'youtube') {
    const videoId = parsed.videoId ?? extractYouTubeId(parsed.embedUrl);
    if (!videoId) return null;
    const embedSrc = escapeHtmlAttr(
      buildNativeYouTubeEmbedUrl(videoId, { standardDomain: opts?.standardYouTubeDomain }),
    );
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0;display:block;background:#000}</style>
</head>
<body>
<iframe id="yt" src="${embedSrc}" title="${safeTitle}" frameborder="0" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen></iframe>
<script>
(function(){
  try {
    var f = document.getElementById('yt');
    var sendListening = function(){
      try {
        if (f && f.contentWindow) {
          f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'yt' }), '*');
        }
      } catch (e) {}
    };
    if (f) f.addEventListener('load', sendListening);
    window.addEventListener('message', function(ev){
      try {
        if (ev.origin !== 'https://www.youtube-nocookie.com' && ev.origin !== 'https://www.youtube.com') return;
        var data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (data && data.event === 'onError' && window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'youtube-error', code: Number(data.info) }));
        }
      } catch (e) {}
    });
  } catch (e) {}
})();
</script>
</body>
</html>`;
    return { html, baseUrl: NATIVE_EMBED_BASE_URL };
  }

  if (parsed.kind === 'vimeo') {
    const videoId = parsed.videoId ?? extractVimeoId(parsed.embedUrl);
    if (!videoId) return null;
    const embedSrc = escapeHtmlAttr(buildNativeVimeoEmbedUrl(videoId));
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0;display:block;background:#000}</style>
</head>
<body>
<iframe src="${embedSrc}" title="${safeTitle}" frameborder="0" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
</body>
</html>`;
    return { html, baseUrl: NATIVE_EMBED_BASE_URL };
  }

  if (parsed.kind === 'video') {
    const videoSrc = escapeHtmlAttr(parsed.embedUrl);
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;display:flex;align-items:center;justify-content:center}video{width:100%;height:100%;object-fit:contain;background:#000;display:block}</style>
</head>
<body>
<video id="v" src="${videoSrc}" controls loop playsinline webkit-playsinline preload="metadata" style="width:100%;height:100%;object-fit:contain;background:#000;display:block"></video>
<script>
(function(){
  try {
    var v = document.getElementById('v');
    if (v) {
      v.addEventListener('error', function(){
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'video-error' }));
          }
        } catch (e) {}
      });
    }
  } catch (e) {}
})();
</script>
</body>
</html>`;
    return { html, baseUrl: NATIVE_EMBED_BASE_URL };
  }

  return null;
}

export function shouldAllowInEmbedWebView(
  embedKind: ParsedEmbed['kind'],
  targetUrl: string,
): boolean {
  if (!targetUrl || targetUrl === 'about:blank') return true;
  if (targetUrl.startsWith(NATIVE_EMBED_ORIGIN)) return true;

  try {
    const u = new URL(targetUrl);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();

    if (embedKind === 'youtube') {
      if (host === 'youtu.be') return false;
      if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
        if (u.pathname === '/' || u.pathname === '') return false;
        if (/^\/(watch|shorts|channel|@|user|results|feed|c)(\/|$)/.test(u.pathname)) {
          return false;
        }
      }
      return true;
    }

    if (embedKind === 'vimeo') {
      if (host === 'vimeo.com') return false;
      return true;
    }

    return true;
  } catch {
    return true;
  }
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
