/** Comprueba desde fuera un sitio publicado, o el emulador local, frente a lo construido. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { RUTAS_DE_LA_APLICACION } from '../../pages.config.ts';
import { valoresDeCabeceras } from '../../security.config.ts';
import { huellas } from './artefacto.ts';

const INEXISTENTES = [
  '/no-existe',
  '/articulos/uno/otro',
  '/videos/uno',
  '/admin/no-existe',
  '/Admin/acceso',
  '/assets/no-existe.js',
  '/_headers',
  '/_redirects',
];

export async function verificar(
  base: string,
  carpeta: string,
  entorno: Record<string, string>,
): Promise<{ comprobaciones: number; problemas: string[] }> {
  const problemas: string[] = [];
  let comprobaciones = 0;
  const provisional = new URL(base).hostname.endsWith('.pages.dev');
  const sha = (datos: Uint8Array | string) => createHash('sha256').update(datos).digest('hex');
  const portada = sha(readFileSync(join(carpeta, 'index.html')));

  const exigir = (condicion: boolean, mensaje: string) => {
    comprobaciones += 1;
    if (!condicion) problemas.push(mensaje);
  };
  const pedir = async (ruta: string) => {
    const respuesta = await fetch(base + ruta, {
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    return { respuesta, huella: sha(new Uint8Array(await respuesta.arrayBuffer())) };
  };
  const politica = (ruta: string, cabeceras: Headers) => {
    for (const [nombre, valor] of valoresDeCabeceras(entorno)) {
      exigir(cabeceras.get(nombre) === valor, `${ruta}: ${nombre} distinta`);
    }
    exigir(!cabeceras.has('Access-Control-Allow-Origin'), `${ruta}: abierta a cualquier origen`);
    const robots = cabeceras.get('X-Robots-Tag') ?? '';
    if (provisional) exigir(robots.includes('noindex'), `${ruta}: sin noindex`);
  };

  for (const patron of ['/', ...RUTAS_DE_LA_APLICACION]) {
    const ruta = patron.replace(/:\w+/, 'ejemplo');
    const { respuesta, huella } = await pedir(ruta);
    exigir(respuesta.status === 200, `${ruta}: ${String(respuesta.status)} en lugar de 200`);
    exigir(huella === portada, `${ruta}: no entrega la aplicacion`);
    politica(ruta, respuesta.headers);
    const cache = respuesta.headers.get('Cache-Control');
    if (ruta.startsWith('/admin')) {
      const robots = respuesta.headers.get('X-Robots-Tag') ?? '';
      exigir(cache === 'no-store', `${ruta}: cache ${String(cache)}`);
      exigir(robots.includes('noindex, nofollow'), `${ruta}: indexable`);
    } else {
      exigir(cache === 'no-cache, must-revalidate', `${ruta}: cache ${String(cache)}`);
    }
    if (ruta !== '/') {
      const barra = (await pedir(`${ruta}/`)).respuesta;
      const destino = new URL(barra.headers.get('Location') ?? '/', base).pathname;
      exigir(barra.status === 301 && destino === ruta, `${ruta}/: no redirige a ${ruta}`);
    }
  }

  for (const ruta of INEXISTENTES) {
    const { respuesta, huella } = await pedir(ruta);
    exigir(respuesta.status === 404, `${ruta}: ${String(respuesta.status)} en lugar de 404`);
    exigir(huella === portada, `${ruta}: no muestra la pagina de error`);
    const cache = respuesta.headers.get('Cache-Control') ?? '';
    exigir(!cache.includes('immutable'), `${ruta}: 404 guardado un año`);
    politica(ruta, respuesta.headers);
  }

  for (const [nombre, esperada] of Object.entries(huellas(carpeta))) {
    if (nombre.startsWith('_') || nombre.endsWith('.html')) continue;
    const { respuesta, huella } = await pedir(`/${nombre}`);
    exigir(respuesta.status === 200 && huella === esperada, `/${nombre}: contenido distinto`);
    if (nombre.startsWith('assets/')) {
      const cache = respuesta.headers.get('Cache-Control');
      exigir(cache === 'public, max-age=31536000, immutable', `/${nombre}: cache ${String(cache)}`);
    }
  }
  return { comprobaciones, problemas };
}
