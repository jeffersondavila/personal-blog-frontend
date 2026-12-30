/**
 * Configuracion de Vite para `personal-blog-frontend`.
 *
 * El build es estatico y estandar: no depende del sistema de archivos de la
 * maquina que lo genera ni de ningun proveedor de hosting concreto. Esa
 * independencia es el requisito T-05 de
 * `personal-blog-infra/docs/architecture/non-functional-requirements.md`, y es
 * lo que permite servir el mismo `dist/` detras del reverse proxy local
 * (`Task/007`) y publicarlo mas adelante en Cloudflare Pages (`Task/034`).
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vitest/config';

import { construirHeaders, construirRedirects } from './pages.config.ts';
import { construirRobotsTxt } from './robots.config.ts';
import { cabecerasDelSitio } from './security.config.ts';

/** Configuracion de Nginx separada de dist/: no se sirve al navegador. */
function seguridadHttp(): Plugin {
  let destino = '';
  let contenido = '';
  return {
    name: 'personal-blog:seguridad-http',
    apply: 'build',
    configResolved(config) {
      contenido = cabecerasDelSitio(config.env as Record<string, string>);
      destino = resolve(config.root, 'node_modules/.tmp');
    },
    writeBundle() {
      mkdirSync(destino, { recursive: true });
      writeFileSync(resolve(destino, 'security-headers.nginx.conf'), contenido);
    },
  };
}

/**
 * Emite `robots.txt` en el build (`Task/016`, requisito E-06).
 *
 * No puede vivir en `public/`: la linea `Sitemap:` necesita una URL absoluta, y
 * el origen es configuracion —local hoy, y lo que fijen `Task/034` y `Task/035`
 * cuando **D-07** se resuelva—. `public/` se copia tal cual y no admite valores
 * dependientes del entorno.
 *
 * Tambien se sirve en `npm run dev`, para que el desarrollo y el artefacto no
 * difieran: sin esto, `/robots.txt` en desarrollo caeria en el *fallback* de la
 * SPA y devolveria HTML, que es justo el defecto que esta tarea corrige.
 *
 * El contenido lo decide `construirRobotsTxt`, que esta probada aparte. Aqui
 * solo se conecta al ciclo de vida de Vite.
 */
function robotsTxt(): Plugin {
  const NOMBRE = 'robots.txt';
  const contenidoDe = (env: Record<string, string>) =>
    construirRobotsTxt({ apiBaseUrl: env['VITE_API_BASE_URL'] });

  let contenido = '';

  return {
    name: 'personal-blog:robots-txt',
    configResolved(config) {
      contenido = contenidoDe(config.env as Record<string, string>);
    },
    configureServer(servidor) {
      servidor.middlewares.use((peticion, respuesta, siguiente) => {
        if (peticion.url !== `/${NOMBRE}`) {
          siguiente();
          return;
        }
        respuesta.setHeader('Content-Type', 'text/plain; charset=utf-8');
        respuesta.end(contenido);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: NOMBRE, source: contenido });
    },
  };
}

/**
 * Archivos que lee Cloudflare Pages (`Task/034`). Pages no los sirve al visitante;
 * la imagen local los retira, porque nginx tiene su propia configuracion.
 *
 * `404.html` es una copia de `index.html`: Pages la entrega con codigo 404 y el
 * router muestra la pagina de error.
 */
function cloudflarePages(): Plugin {
  let destino = '';
  let cabeceras = '';
  return {
    name: 'personal-blog:cloudflare-pages',
    apply: 'build',
    configResolved(config) {
      cabeceras = construirHeaders(config.env as Record<string, string>);
      destino = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      writeFileSync(resolve(destino, '_headers'), cabeceras);
      writeFileSync(resolve(destino, '_redirects'), construirRedirects());
      copyFileSync(resolve(destino, 'index.html'), resolve(destino, '404.html'));
    },
  };
}

export default defineConfig({
  plugins: [react(), robotsTxt(), seguridadHttp(), cloudflarePages()],
  build: {
    // Rutas relativas al directorio del proyecto: `dist/` no debe contener
    // ninguna ruta absoluta de la maquina que construyo el artefacto.
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Aislamiento: ningun test hereda estado de otro (mocks, temporizadores,
    // modulos). Ver `CONTRIBUTING.md`, seccion 5.
    clearMocks: true,
    mockReset: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // Punto de entrada: solo compone y monta. Su comportamiento se cubre
        // a traves de `App`, del router y de la configuracion.
        'src/main.tsx',
        // Declaraciones de tipos: no generan codigo ejecutable.
        'src/**/*.d.ts',
        'src/test/**',
      ],
    },
  },
});
