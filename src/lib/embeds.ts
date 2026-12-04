import type { ResourceType } from './types';

export interface ParsedEmbed {
  kind: 'youtube' | 'vimeo' | 'image' | 'video' | 'pdf' | 'iframe';
  embedUrl: string;
  thumbnailUrl?: string;
}

export function extractYouTubeId(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      return u.pathname.slice(1).split('/')[0] || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([^/?#]+)/);
      if (m) return m[2];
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
      const m = u.pathname.match(/^\/(\d+)/);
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
    return m ? `https://drive.google.com/file/d/${m[1]}/preview` : null;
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
  if (/\.(mp4|webm|mov|m4v)$/.test(clean)) return { type: 'video', thumbnailUrl: null };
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
    };
  }
  const vimeo = extractVimeoId(url);
  if (vimeo) {
    return { kind: 'vimeo', embedUrl: `https://player.vimeo.com/video/${vimeo}` };
  }
  const drive = googleDrivePreview(url);
  if (drive) {
    return { kind: 'iframe', embedUrl: drive };
  }
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (hint === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)$/.test(clean)) {
    return { kind: 'image', embedUrl: url, thumbnailUrl: url };
  }
  if (hint === 'video' || /\.(mp4|webm|mov|m4v)$/.test(clean)) {
    return { kind: 'video', embedUrl: url };
  }
  if (hint === 'pdf' || /\.pdf$/.test(clean)) {
    return { kind: 'pdf', embedUrl: url };
  }
  return { kind: 'iframe', embedUrl: url };
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
