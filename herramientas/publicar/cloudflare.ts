/** Las llamadas a Cloudflare que no hace Wrangler: revisar el token y crear el proyecto. */

export type Consulta = (
  metodo: 'GET' | 'POST' | 'DELETE',
  ruta: string,
  cuerpo?: unknown,
) => Promise<{ estado: number; resultado: unknown }>;

const DIAS_DEL_TOKEN = 31;

/**
 * Un token no puede leer sus propios permisos. Se comprueba lo observable: alcanza
 * Pages y recibe un rechazo en todo lo demas. El resumen que Cloudflare muestra al
 * crearlo lo confirma el usuario.
 */
const AJENAS = (cuenta: string) => [
  `/accounts/${cuenta}/workers/scripts`,
  `/accounts/${cuenta}/storage/kv/namespaces`,
  `/accounts/${cuenta}/r2/buckets`,
  `/accounts/${cuenta}/d1/database`,
  `/accounts/${cuenta}/queues`,
  `/accounts/${cuenta}/members`,
  `/accounts/${cuenta}/access/apps`,
  `/accounts/${cuenta}/rulesets`,
  `/accounts/${cuenta}/billing/profile`,
  '/user',
  '/user/tokens',
];

export function conToken(token: string): Consulta {
  return async (metodo, ruta, cuerpo) => {
    const respuesta = await fetch(`https://api.cloudflare.com/client/v4${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
      signal: AbortSignal.timeout(30_000),
    });
    const datos = (await respuesta.json().catch(() => ({}))) as { result?: unknown };
    return { estado: respuesta.status, resultado: datos.result ?? null };
  };
}

/** Lista vacia si el token sirve y no alcanza nada mas. */
export async function comprobarToken(
  consulta: Consulta,
  cuenta: string,
  ahora = new Date(),
): Promise<string[]> {
  const problemas: string[] = [];
  // Los tokens de usuario y los de cuenta se comprueban en rutas distintas.
  const deUsuario = await consulta('GET', '/user/tokens/verify');
  const { resultado } =
    deUsuario.estado === 200
      ? deUsuario
      : await consulta('GET', `/accounts/${cuenta}/tokens/verify`);
  const token = (resultado ?? {}) as { status?: string; expires_on?: string };
  if (token.status !== 'active') problemas.push('El token no esta activo');
  if (!token.expires_on) {
    problemas.push('El token no caduca');
  } else if (Date.parse(token.expires_on) - ahora.getTime() > DIAS_DEL_TOKEN * 86_400_000) {
    problemas.push('El token caduca demasiado tarde');
  }

  const pages = await consulta('GET', `/accounts/${cuenta}/pages/projects`);
  if (pages.estado !== 200) problemas.push('El token no alcanza Pages en esta cuenta');

  for (const ruta of AJENAS(cuenta)) {
    const { estado } = await consulta('GET', ruta);
    if (estado !== 401 && estado !== 403) {
      problemas.push(`Se esperaba un rechazo en ${ruta} y respondio ${String(estado)}`);
    }
  }
  // `/zones` responde 200 con una lista vacia cuando el token no tiene ninguna.
  const zonas = await consulta('GET', '/zones');
  if (zonas.estado === 200 && !(Array.isArray(zonas.resultado) && zonas.resultado.length === 0)) {
    problemas.push('El token alcanza /zones');
  }
  return problemas;
}

/**
 * Si el nombre esta ocupado, Cloudflare no falla: crea el proyecto con otra direccion.
 * En ese caso se retira el proyecto recien creado, que esta vacio.
 */
export async function crearProyecto(
  consulta: Consulta,
  cuenta: string,
  nombre: string,
): Promise<'creado' | 'ocupado'> {
  const base = `/accounts/${cuenta}/pages/projects`;
  const { estado, resultado } = await consulta('POST', base, {
    name: nombre,
    production_branch: 'main',
  });
  if (estado !== 200) throw new Error(`Cloudflare no creo el proyecto: ${String(estado)}`);
  if ((resultado as { subdomain?: string }).subdomain === `${nombre}.pages.dev`) return 'creado';
  const borrado = await consulta('DELETE', `${base}/${nombre}`);
  if (borrado.estado !== 200) throw new Error(`Hay que retirar el proyecto ${nombre} a mano`);
  return 'ocupado';
}

export interface Publicacion {
  id: string;
  created_on?: string;
  deployment_trigger?: { metadata?: { commit_hash?: string } };
}

const rutaDelProyecto = (cuenta: string, nombre: string) =>
  `/accounts/${cuenta}/pages/projects/${nombre}`;

export async function publicaciones(
  consulta: Consulta,
  cuenta: string,
  nombre: string,
): Promise<{ vigente: string; lista: Publicacion[] }> {
  const lista = await listar(consulta, cuenta, nombre);
  return { vigente: await vigente(consulta, cuenta, nombre), lista };
}

async function listar(consulta: Consulta, cuenta: string, nombre: string) {
  const ruta = `${rutaDelProyecto(cuenta, nombre)}/deployments?env=production`;
  const { estado, resultado } = await consulta('GET', ruta);
  if (estado !== 200 || !Array.isArray(resultado)) {
    throw new Error(`Cloudflare no devolvio las publicaciones: ${String(estado)}`);
  }
  return resultado as Publicacion[];
}

async function vigente(consulta: Consulta, cuenta: string, nombre: string): Promise<string> {
  const { resultado } = await consulta('GET', rutaDelProyecto(cuenta, nombre));
  return (
    (resultado as { canonical_deployment?: { id?: string } } | null)?.canonical_deployment?.id ?? ''
  );
}

/** Activa una publicacion de produccion que ya existe. No construye ni sube nada. */
export async function volverA(
  consulta: Consulta,
  cuenta: string,
  nombre: string,
  id: string,
): Promise<void> {
  const lista = await listar(consulta, cuenta, nombre);
  if (!lista.some((una) => una.id === id)) throw new Error(`No existe la publicacion ${id}`);
  const ruta = `${rutaDelProyecto(cuenta, nombre)}/deployments/${id}/rollback`;
  const { estado } = await consulta('POST', ruta);
  if (estado !== 200) throw new Error(`Cloudflare no volvio a la publicacion: ${String(estado)}`);
  if ((await vigente(consulta, cuenta, nombre)) !== id) {
    throw new Error('La publicacion vigente sigue siendo otra');
  }
}
