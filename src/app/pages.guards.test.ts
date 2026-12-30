/**
 * Guardas de la publicacion en Cloudflare Pages sobre el `dist/` real (`Task/034`).
 *
 * `_redirects` enumera las rutas porque Pages solo responde 404 a lo que no conoce.
 * Si alguien anade una ruta al router y la olvida alli, el sitio publicado daria 404
 * en una pagina que existe: esta prueba lo impide. Sin `dist/` se omite, como las
 * demas guardas; el CI construye antes de probar.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cwd } from 'node:process';

import type { RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';

import { routes } from './routes';

const DIST = join(cwd(), 'dist');
const leer = (nombre: string) => readFileSync(join(DIST, nombre), 'utf8');

function direcciones(rutas: RouteObject[], base = ''): string[] {
  return rutas.flatMap((ruta) => {
    if (ruta.path === '*') return [];
    const propia = ruta.path === undefined ? base : `${base}/${ruta.path.replace(/^\//, '')}`;
    return ruta.children ? direcciones(ruta.children, propia) : [propia === '' ? '/' : propia];
  });
}

describe.skipIf(!existsSync(DIST))('publicacion en Pages', () => {
  it('_redirects cubre exactamente las rutas del router', () => {
    const publicadas = leer('_redirects')
      .split('\n')
      .filter((linea) => linea.endsWith(' / 200'))
      .map((linea) => linea.split(' ')[0]);
    const delRouter = direcciones(routes)
      // La portada es `index.html`, la pagina de desarrollo no se publica y `nuevo` lo cubre `:id`.
      .filter((r) => r !== '/' && !r.startsWith('/__') && !r.endsWith('/nuevo'));
    expect([...publicadas].sort()).toEqual([...new Set(delRouter)].sort());
  });

  it('404.html es la misma aplicacion, que muestra su pagina de error', () => {
    expect(leer('404.html')).toBe(leer('index.html'));
  });

  it('_headers lleva la politica de seguridad', () => {
    expect(leer('_headers')).toContain('Content-Security-Policy: ');
  });
});
