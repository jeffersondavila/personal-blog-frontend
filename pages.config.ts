/**
 * Configuracion de Cloudflare Pages (`Task/034`): `_headers` y `_redirects`.
 *
 * Diseno: `personal-blog-infra/docs/architecture/task034-cloudflare-pages-design.md`.
 */
import { valoresDeCabeceras } from './security.config.ts';

/**
 * Rutas que sirve la aplicacion, sin la portada. Pages responde 404 a cualquier otra.
 * `src/app/pages.guards.test.ts` exige que coincidan con el router.
 */
export const RUTAS_DE_LA_APLICACION: readonly string[] = [
  '/quien-soy',
  '/articulos',
  '/reviews',
  '/videos',
  '/proyectos',
  '/contacto',
  '/buscar',
  '/admin',
  '/admin/acceso',
  '/admin/articulos',
  '/admin/reviews',
  '/admin/videos',
  '/admin/proyectos',
  '/admin/etiquetas',
  '/admin/medios',
  '/admin/perfil',
  // Con parametro, al final: Pages evalua mas rapido las reglas fijas si van antes.
  '/articulos/:slug',
  '/reviews/:slug',
  '/proyectos/:slug',
  '/admin/articulos/:id',
  '/admin/reviews/:id',
  '/admin/videos/:id',
  '/admin/proyectos/:id',
];

/** Sin la redireccion, una direccion valida con barra final daria 404. */
export function construirRedirects(): string {
  const reglas = RUTAS_DE_LA_APLICACION.flatMap((ruta) => [
    `${ruta}/ ${ruta} 301`,
    `${ruta} / 200`,
  ]);
  return `${reglas.join('\n')}\n`;
}

/**
 * `! Nombre` retira lo que ya hubiera: Pages une con comas los valores repetidos, y
 * por defecto anade `Access-Control-Allow-Origin: *` a todos los archivos.
 */
export function construirHeaders(env: Record<string, string>): string {
  const cache = (valor: string) => ['! Cache-Control', `Cache-Control: ${valor}`];
  const privado = ['X-Robots-Tag: noindex, nofollow', ...cache('no-store')];
  const provisional = ['X-Robots-Tag: noindex'];

  const bloques: [string, string[]][] = [
    [
      '/*',
      [
        ...valoresDeCabeceras(env).map(([nombre, valor]) => `${nombre}: ${valor}`),
        '! Access-Control-Allow-Origin',
        ...cache('no-cache, must-revalidate'),
      ],
    ],
    ['/assets/*', cache('public, max-age=31536000, immutable')],
    ['/admin', privado],
    ['/admin/*', privado],
    // La direccion provisional y la propia de cada publicacion no se indexan. El dominio, si.
    ['https://:proyecto.pages.dev/*', provisional],
    ['https://:version.:proyecto.pages.dev/*', provisional],
  ];
  return bloques
    .map(([ruta, lineas]) => [ruta, ...lineas.map((l) => `  ${l}`), ''].join('\n'))
    .join('\n');
}
