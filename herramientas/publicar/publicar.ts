/**
 * Publica el sitio en Cloudflare Pages (`Task/034`).
 *
 *   node herramientas/publicar/publicar.ts <orden> --proyecto <nombre> --api <origen> --carpeta <ruta>
 *
 *   preparar   Exige commit publicado, limpio y con CI en verde, y `npm audit` en 0. Construye desde
 *              un clon limpio y revisa el resultado. No contacta con Cloudflare.
 *   token      Comprueba el token.
 *   crear      Comprueba el token y crea el proyecto.
 *   subir      Publica exactamente lo que dejo `preparar`.
 *   verificar  Comprueba desde fuera el sitio publicado.
 *   listar     Muestra las publicaciones y cual esta vigente.
 *   volver     Activa una publicacion anterior: --publicacion <id>.
 *
 * El token y la cuenta llegan por `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`; no se escriben
 * ni se muestran. Uso completo: `personal-blog-infra/docs/runbooks/task034-cloudflare-pages.md`.
 */
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { esNombreDeProyecto, huellas, problemasDelArtefacto } from './artefacto.ts';
import { comprobarToken, conToken, crearProyecto, publicaciones, volverA } from './cloudflare.ts';
import { verificar } from './verificar.ts';

const AQUI = import.meta.dirname;
const REPO = resolve(AQUI, '../..');

function ejecutar(programa: string, argumentos: string[], opciones: SpawnSyncOptions = {}): string {
  const r = spawnSync(programa, argumentos, {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 1e8,
    ...opciones,
  });
  if (r.status !== 0) {
    throw new Error(
      `Fallo ${programa} ${argumentos[0] ?? ''}\n${String(r.stderr)}${String(r.stdout)}`,
    );
  }
  return String(r.stdout).trim();
}
const git = (...argumentos: string[]) => ejecutar('git', argumentos);
/** `npm` es un script por lotes en Windows y necesita consola. Solo recibe ordenes fijas. */
const npm = (orden: string, opciones: SpawnSyncOptions = {}) =>
  ejecutar(`npm ${orden}`, [], { shell: true, ...opciones });

function exigir(problemas: string[]) {
  if (problemas.length > 0) throw new Error(`No se continua:\n- ${problemas.join('\n- ')}`);
}

async function commitPublicado(): Promise<string> {
  const commit = git('rev-parse', 'HEAD');
  if (git('status', '--porcelain') !== '')
    throw new Error('El repositorio tiene cambios sin commit');
  git('fetch', '--quiet', 'origin');
  if (git('rev-parse', '@{upstream}') !== commit) throw new Error('El commit no es el publicado');

  const repositorio = /github\.com[/:](.+?)(\.git)?$/.exec(git('remote', 'get-url', 'origin'))?.[1];
  const respuesta = await fetch(
    `https://api.github.com/repos/${repositorio ?? ''}/commits/${commit}/check-runs`,
  );
  const { check_runs: pasos = [] } = (await respuesta.json()) as {
    check_runs?: { status: string; conclusion: string | null }[];
  };
  if (
    pasos.length === 0 ||
    pasos.some((p) => p.status !== 'completed' || p.conclusion !== 'success')
  ) {
    throw new Error('El CI de este commit no esta en verde');
  }
  return commit;
}

async function principal() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      proyecto: { type: 'string', default: '' },
      api: { type: 'string', default: '' },
      carpeta: { type: 'string', default: '' },
      /** Solo para `verificar`: comprobar otra direccion, como la del emulador. */
      direccion: { type: 'string' },
      publicacion: { type: 'string', default: '' },
    },
  });
  const { proyecto, api } = values;
  if (!esNombreDeProyecto(proyecto)) throw new Error('--proyecto no es un nombre valido');
  if (values.carpeta === '') throw new Error('Falta --carpeta');
  const carpeta = resolve(values.carpeta);
  const sitio = `https://${proyecto}.pages.dev`;
  const dist = join(carpeta, 'dist');
  const registro = join(carpeta, 'publicacion.json');
  const entorno = { VITE_API_BASE_URL: api, VITE_SITE_BASE_URL: sitio };

  const cuenta = process.env['CLOUDFLARE_ACCOUNT_ID'] ?? '';
  const token = process.env['CLOUDFLARE_API_TOKEN'] ?? '';
  const revisarToken = async () => {
    if (!/^[0-9a-f]{32}$/.test(cuenta) || token === '')
      throw new Error('Faltan la cuenta o el token');
    const consulta = conToken(token);
    exigir(await comprobarToken(consulta, cuenta));
    console.log('Token: activo, con caducidad y sin acceso a nada mas que Pages.');
    return consulta;
  };

  switch (positionals[0]) {
    case 'preparar': {
      if (existsSync(carpeta)) throw new Error('--carpeta ya existe; usa una nueva');
      const commit = await commitPublicado();
      npm('audit');
      npm('audit', { cwd: AQUI });
      mkdirSync(carpeta, { recursive: true });
      const clon = join(carpeta, 'clon');
      git('clone', '--quiet', '--no-hardlinks', REPO, clon);
      ejecutar('git', ['checkout', '--quiet', '--detach', commit], { cwd: clon });
      npm('ci', { cwd: clon });
      npm('run build', { cwd: clon, env: { ...process.env, ...entorno } });
      cpSync(join(clon, 'dist'), dist, { recursive: true });
      exigir(problemasDelArtefacto(dist, { api, sitio }));
      const archivos = huellas(dist);
      writeFileSync(registro, JSON.stringify({ commit, sitio, api, archivos }, null, 2));
      console.log(`Listo: ${String(Object.keys(archivos).length)} archivos del commit ${commit}.`);
      break;
    }
    case 'token':
      await revisarToken();
      break;
    case 'crear': {
      const consulta = await revisarToken();
      const resultado = await crearProyecto(consulta, cuenta, proyecto);
      if (resultado === 'ocupado') throw new Error(`OCUPADO: ${proyecto}`);
      console.log(`Proyecto creado: ${sitio}`);
      break;
    }
    case 'subir': {
      const previo = JSON.parse(readFileSync(registro, 'utf8')) as Record<string, unknown>;
      const commit = await commitPublicado();
      if (previo['commit'] !== commit || previo['sitio'] !== sitio || previo['api'] !== api) {
        throw new Error('Lo preparado es de otro commit o de otras direcciones');
      }
      if (JSON.stringify(previo['archivos']) !== JSON.stringify(huellas(dist))) {
        throw new Error('Los archivos cambiaron despues de prepararlos');
      }
      exigir(problemasDelArtefacto(dist, { api, sitio }));
      await revisarToken();
      const salida = ejecutar(
        process.execPath,
        [
          join(AQUI, 'node_modules/wrangler/bin/wrangler.js'),
          ...['pages', 'deploy', dist, '--project-name', proyecto, '--branch', 'main'],
          ...['--commit-hash', commit, '--commit-message', git('log', '-1', '--format=%s')],
        ],
        {
          cwd: carpeta,
          env: { ...process.env, CI: '1', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false' },
        },
      );
      console.log(salida);
      break;
    }
    case 'verificar': {
      const { comprobaciones, problemas } = await verificar(
        values.direccion ?? sitio,
        dist,
        entorno,
      );
      exigir(problemas);
      console.log(`${String(comprobaciones)} comprobaciones correctas.`);
      break;
    }
    case 'listar': {
      const { vigente, lista } = await publicaciones(await revisarToken(), cuenta, proyecto);
      for (const una of lista) {
        const commit = una.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) ?? '';
        console.log(
          `${una.id}  ${una.created_on ?? ''}  ${commit}${una.id === vigente ? '  VIGENTE' : ''}`,
        );
      }
      break;
    }
    case 'volver':
      await volverA(await revisarToken(), cuenta, proyecto, values.publicacion);
      console.log(`Vigente: ${values.publicacion}`);
      break;
    default:
      throw new Error(
        'Orden desconocida: preparar, token, crear, subir, verificar, listar o volver',
      );
  }
}

principal().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Error desconocido');
  process.exitCode = 1;
});
