import { describe, expect, it } from 'vitest';

import { construirHeaders, construirRedirects, RUTAS_DE_LA_APLICACION } from './pages.config';
import { cabecerasDelSitio, valoresDeCabeceras } from './security.config';

const entorno = {
  VITE_API_BASE_URL: 'https://api.example.test',
  VITE_SITE_BASE_URL: 'https://example.test',
};

/** Lee `_headers` como lo hace Pages: un patron por bloque y sus lineas con sangria. */
function bloques(texto: string): Map<string, string[]> {
  const resultado = new Map<string, string[]>();
  let actual: string[] = [];
  for (const linea of texto.split('\n').filter((l) => l !== '' && !l.startsWith('#'))) {
    if (linea.startsWith('  ')) {
      actual.push(linea.trim());
    } else {
      actual = [];
      resultado.set(linea, actual);
    }
  }
  return resultado;
}

describe('_headers de Pages', () => {
  const reglas = bloques(construirHeaders(entorno));

  it('publica en todo el sitio los mismos valores que nginx', () => {
    const nginx = cabecerasDelSitio(entorno);
    const valores = valoresDeCabeceras(entorno);
    expect(valores.map(([nombre]) => nombre)).toEqual([
      'Content-Security-Policy',
      'X-Content-Type-Options',
      'X-Frame-Options',
      'Referrer-Policy',
      'Permissions-Policy',
    ]);
    for (const [nombre, valor] of valores) {
      expect(reglas.get('/*')).toContain(`${nombre}: ${valor}`);
      expect(nginx).toContain(`add_header ${nombre} `);
      expect(nginx).toContain(valor);
    }
  });

  it('retira la cabecera que abre los archivos a cualquier origen', () => {
    expect(reglas.get('/*')).toContain('! Access-Control-Allow-Origin');
  });

  it.each(['/admin', '/admin/*'])('no guarda ni indexa %s', (ruta) => {
    expect(reglas.get(ruta)).toEqual([
      'X-Robots-Tag: noindex, nofollow',
      '! Cache-Control',
      'Cache-Control: no-store',
    ]);
  });

  it('solo los archivos con huella son inmutables', () => {
    expect(reglas.get('/assets/*')).toEqual([
      '! Cache-Control',
      'Cache-Control: public, max-age=31536000, immutable',
    ]);
    expect(reglas.get('/*')).toContain('Cache-Control: no-cache, must-revalidate');
  });

  it('no indexa la direccion provisional ni la de cada publicacion', () => {
    expect(reglas.get('https://:proyecto.pages.dev/*')).toEqual(['X-Robots-Tag: noindex']);
    expect(reglas.get('https://:version.:proyecto.pages.dev/*')).toEqual(['X-Robots-Tag: noindex']);
  });

  it('respeta los limites de Pages', () => {
    const texto = construirHeaders(entorno);
    expect(reglas.size).toBeLessThanOrEqual(100);
    expect(Math.max(...texto.split('\n').map((l) => l.length))).toBeLessThanOrEqual(2000);
  });

  it('rechaza las mismas direcciones que nginx', () => {
    expect(() => construirHeaders({ ...entorno, VITE_API_BASE_URL: 'http://api.test' })).toThrow(
      'Un sitio HTTPS requiere un API HTTPS.',
    );
    expect(() => construirHeaders({ ...entorno, VITE_SITE_BASE_URL: '' })).toThrow(
      'VITE_SITE_BASE_URL debe ser un origen',
    );
  });
});

describe('_redirects de Pages', () => {
  const lineas = construirRedirects()
    .split('\n')
    .filter((l) => l !== '');

  it('sirve la aplicacion en cada ruta y retira la barra final', () => {
    for (const ruta of RUTAS_DE_LA_APLICACION) {
      expect(lineas).toContain(`${ruta} / 200`);
      expect(lineas).toContain(`${ruta}/ ${ruta} 301`);
    }
    expect(lineas).toHaveLength(RUTAS_DE_LA_APLICACION.length * 2);
  });

  it('no usa comodines: una direccion desconocida debe llegar al 404', () => {
    expect(lineas.join('\n')).not.toContain('*');
  });

  it('pone las reglas fijas antes que las que llevan parametros', () => {
    const conParametro = lineas.map((l) => l.includes(':'));
    expect(conParametro).toEqual([...conParametro].sort((a, b) => Number(a) - Number(b)));
  });
});
