// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { esNombreDeProyecto, huellas, problemasDelArtefacto } from './artefacto';

const API = 'https://api.example.test';
const SITIO = 'https://ejemplo.pages.dev';
let carpeta = '';

function escribir(nombre: string, contenido: string) {
  const ruta = join(carpeta, nombre);
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido);
}

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'artefacto-'));
  escribir('index.html', `<meta property="og:image" content="${SITIO}/og-imagen.png">`);
  escribir('404.html', `<meta property="og:image" content="${SITIO}/og-imagen.png">`);
  escribir('_headers', `/*\n  Content-Security-Policy: connect-src 'self' ${API}\n`);
  escribir('_redirects', '/articulos / 200\n');
  escribir('robots.txt', `Sitemap: ${API}/sitemap.xml\n`);
  escribir('assets/app-1.js', `const api = "${API}"; const sitio = "${SITIO}";`);
});
afterEach(() => {
  rmSync(carpeta, { recursive: true });
});

const revisar = () => problemasDelArtefacto(carpeta, { api: API, sitio: SITIO });

describe('revision de lo construido', () => {
  it('admite un sitio completo', () => {
    expect(revisar()).toEqual([]);
  });

  it.each([
    [
      'falta un archivo',
      () => {
        rmSync(join(carpeta, '404.html'));
      },
      'Falta 404.html',
    ],
    [
      'mapa de fuentes',
      () => {
        escribir('assets/app-1.js.map', '{}');
      },
      'Archivo no previsto',
    ],
    [
      'archivo de entorno',
      () => {
        escribir('.env', 'A=1');
      },
      'Archivo no previsto',
    ],
    [
      'clave de AWS',
      () => {
        escribir('assets/b.js', `"AKIA${'A'.repeat(16)}"`);
      },
      'Posible secreto',
    ],
    [
      'clave privada',
      () => {
        escribir('assets/b.js', `-----BEGIN PRIVATE KEY-----`);
      },
      'Posible secreto',
    ],
    [
      'cadena de conexion',
      () => {
        escribir('assets/b.js', `postgresql://u:p@h/b`);
      },
      'Posible secreto',
    ],
    [
      'direccion local',
      () => {
        escribir('assets/b.js', 'http://localhost:8081');
      },
      'Direccion local',
    ],
    [
      'otra API',
      () => {
        escribir('assets/app-1.js', `"${SITIO}"`);
      },
      'no contiene la API',
    ],
    [
      'otro sitio',
      () => {
        escribir('index.html', '<p>');
      },
      'no contiene la direccion del sitio',
    ],
  ])('rechaza: %s', (_caso, preparar, esperado) => {
    preparar();
    expect(revisar().join('\n')).toContain(esperado);
  });

  it('admite la direccion local solo como ejemplo de un mensaje de configuracion', () => {
    escribir('assets/b.js', '{queEs:`x`,ejemplo:`http://localhost:8000`}');
    expect(revisar()).toEqual([]);
    escribir('assets/b.js', '{ejemplo:`http://localhost:8000`,api:`http://localhost:8000`}');
    expect(revisar()).toEqual(['Direccion local en assets/b.js']);
  });

  it('no repite el secreto en el mensaje', () => {
    escribir('assets/b.js', `"AKIA${'A'.repeat(16)}"`);
    expect(revisar().join('\n')).not.toContain('AKIA');
  });

  it('las huellas cambian con el contenido', () => {
    const antes = huellas(carpeta);
    expect(Object.keys(antes)).toContain('assets/app-1.js');
    escribir('assets/app-1.js', 'otro');
    expect(huellas(carpeta)['assets/app-1.js']).not.toBe(antes['assets/app-1.js']);
  });
});

describe('nombre del proyecto', () => {
  it.each(['ejemplo', 'mi-blog-2'])('admite %s', (nombre) => {
    expect(esNombreDeProyecto(nombre)).toBe(true);
  });
  it.each(['', 'Mayusculas', '-guion', 'guion-', 'con espacio', 'a.b', 'a'.repeat(59), 'a;rm'])(
    'rechaza %j',
    (nombre) => {
      expect(esNombreDeProyecto(nombre)).toBe(false);
    },
  );
});
