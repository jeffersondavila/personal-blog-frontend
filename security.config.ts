/**
 * Politica HTTP del sitio (S-05), unica fuente de nginx en local y de Cloudflare
 * Pages en produccion. No cambia el pipeline Markdown.
 */
export function valoresDeCabeceras(env: Record<string, string>): [string, string][] {
  function origen(nombre: string): URL {
    try {
      const valor = env[nombre] ?? '';
      const url = new URL(valor);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/' ||
        !/^[a-z\d.:[\]-]+$/i.test(url.hostname) ||
        valor.trim().replace(/\/$/, '') !== url.origin
      )
        throw new Error();
      return url;
    } catch {
      throw new Error(`${nombre} debe ser un origen HTTP(S) canonico sin credenciales.`);
    }
  }
  const api = origen('VITE_API_BASE_URL');
  const sitio = origen('VITE_SITE_BASE_URL');
  if (sitio.protocol === 'https:' && api.protocol !== 'https:') {
    throw new Error('Un sitio HTTPS requiere un API HTTPS.');
  }
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `connect-src 'self' ${api.origin}`,
    "img-src 'self' http: https:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
    ...(sitio.protocol === 'https:' ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return [
    ['Content-Security-Policy', csp],
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'no-referrer'],
    [
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com"), autoplay=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com"), picture-in-picture=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com")',
    ],
  ];
}

/** La misma politica en el formato del servidor local. */
export function cabecerasDelSitio(env: Record<string, string>): string {
  return [
    ...valoresDeCabeceras(env).map(([nombre, valor]) => {
      const comilla = valor.includes('"') ? "'" : '"';
      return `add_header ${nombre} ${comilla}${valor}${comilla} always;`;
    }),
    'add_header X-Robots-Tag $security_robots always;',
    'add_header Cache-Control $security_cache always;',
    '',
  ].join('\n');
}
