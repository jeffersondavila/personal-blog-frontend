/** Revision de lo construido antes de publicarlo. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const OBLIGATORIOS = ['index.html', '404.html', '_headers', '_redirects', 'robots.txt'];
const EXTENSIONES = /^(_headers|_redirects|.+\.(html|js|css|svg|png|txt|woff2))$/;
const SECRETOS = [
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bpostgres(ql)?:\/\/[^\s"']+:[^\s"']+@/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
  /\bBLOG_[A-Z_]*(PASSWORD|SECRET|KEY|DATABASE_URL)\b/,
];
const LOCAL = /\b(localhost|127\.0\.0\.1):\d+/;
/** Los ejemplos de los mensajes de `src/lib/config/env.ts`: se muestran, no se usan. */
const EJEMPLO = /\bejemplo:(["'`])http:\/\/localhost:\d+\1/g;

/** Minusculas, numeros y guiones, sin guion en los extremos y con 58 caracteres como maximo. */
export function esNombreDeProyecto(nombre: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/.test(nombre);
}

function archivos(carpeta: string): string[] {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) =>
      relative(carpeta, join(entrada.parentPath, entrada.name)).replaceAll('\\', '/'),
    )
    .sort();
}

/** SHA-256 de cada archivo. */
export function huellas(carpeta: string): Record<string, string> {
  return Object.fromEntries(
    archivos(carpeta).map((nombre) => [
      nombre,
      createHash('sha256')
        .update(readFileSync(join(carpeta, nombre)))
        .digest('hex'),
    ]),
  );
}

/** Lista vacia si se puede publicar. Nunca repite el contenido sospechoso. */
export function problemasDelArtefacto(
  carpeta: string,
  { api, sitio }: { api: string; sitio: string },
): string[] {
  const nombres = archivos(carpeta);
  const problemas = OBLIGATORIOS.filter((n) => !nombres.includes(n)).map((n) => `Falta ${n}`);
  let codigo = '';
  for (const nombre of nombres) {
    if (!EXTENSIONES.test(nombre.split('/').at(-1) ?? '')) {
      problemas.push(`Archivo no previsto: ${nombre}`);
      continue;
    }
    const texto = readFileSync(join(carpeta, nombre), 'latin1');
    if (SECRETOS.some((patron) => patron.test(texto))) {
      problemas.push(`Posible secreto en ${nombre}`);
    }
    if (LOCAL.test(texto.replace(EJEMPLO, ''))) {
      problemas.push(`Direccion local en ${nombre}`);
    }
    if (nombre.endsWith('.js')) codigo += texto;
    if (nombre.endsWith('.html') && !texto.includes(`${sitio}/`)) {
      problemas.push(`${nombre} no contiene la direccion del sitio`);
    }
  }
  if (!codigo.includes(api)) problemas.push('El codigo no contiene la API indicada');
  if (!codigo.includes(sitio)) problemas.push('El codigo no contiene el sitio indicado');
  return problemas;
}
