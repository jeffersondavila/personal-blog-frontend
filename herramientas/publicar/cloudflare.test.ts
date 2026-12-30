// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { comprobarToken, crearProyecto, type Consulta } from './cloudflare';

const AHORA = new Date('2027-01-01T00:00:00Z');
const PAGES = '/accounts/cuenta/pages/projects';

/** Cuenta simulada: responde 403 a todo lo que no se declare. */
function simular(respuestas: Record<string, unknown>) {
  const llamadas: string[] = [];
  const consulta: Consulta = (metodo, ruta) => {
    const clave = `${metodo} ${ruta}`;
    llamadas.push(clave);
    return Promise.resolve(
      clave in respuestas
        ? { estado: 200, resultado: respuestas[clave] }
        : { estado: 403, resultado: null },
    );
  };
  return { consulta, llamadas };
}

const VALIDO = {
  'GET /user/tokens/verify': { status: 'active', expires_on: '2027-01-30T00:00:00Z' },
  [`GET ${PAGES}`]: [],
};

describe('token', () => {
  it('admite uno activo, con caducidad y que solo alcanza Pages', async () => {
    await expect(comprobarToken(simular(VALIDO).consulta, 'cuenta', AHORA)).resolves.toEqual([]);
  });

  it.each([
    [{ status: 'disabled', expires_on: '2027-01-30T00:00:00Z' }, 'no esta activo'],
    [{ status: 'active' }, 'no caduca'],
    [{ status: 'active', expires_on: '2027-06-30T00:00:00Z' }, 'caduca demasiado tarde'],
  ])('rechaza %j', async (estado, esperado) => {
    const { consulta } = simular({ ...VALIDO, 'GET /user/tokens/verify': estado });
    expect((await comprobarToken(consulta, 'cuenta', AHORA)).join()).toContain(esperado);
  });

  it.each(['/accounts/cuenta/workers/scripts', '/accounts/cuenta/r2/buckets', '/user'])(
    'rechaza uno que tambien alcanza %s',
    async (ruta) => {
      const { consulta } = simular({ ...VALIDO, [`GET ${ruta}`]: [] });
      expect((await comprobarToken(consulta, 'cuenta', AHORA)).join()).toContain(ruta);
    },
  );

  it('una lista de zonas vacia no es un permiso; una zona visible, si', async () => {
    const vacia = simular({ ...VALIDO, 'GET /zones': [] });
    expect(await comprobarToken(vacia.consulta, 'cuenta', AHORA)).toEqual([]);
    const visible = simular({ ...VALIDO, 'GET /zones': [{ id: 'z' }] });
    expect((await comprobarToken(visible.consulta, 'cuenta', AHORA)).join()).toContain('/zones');
  });

  it('exige acceso a Pages', async () => {
    const { consulta } = simular({ 'GET /user/tokens/verify': VALIDO['GET /user/tokens/verify'] });
    expect((await comprobarToken(consulta, 'cuenta', AHORA)).join()).toContain('Pages');
  });
});

describe('proyecto', () => {
  const crear = `POST ${PAGES}`;

  it('acepta la direccion exacta', async () => {
    const { consulta, llamadas } = simular({ [crear]: { subdomain: 'ejemplo.pages.dev' } });
    await expect(crearProyecto(consulta, 'cuenta', 'ejemplo')).resolves.toBe('creado');
    expect(llamadas).toEqual([crear]);
  });

  it('si Cloudflare cambia la direccion, retira lo que acaba de crear', async () => {
    const { consulta, llamadas } = simular({
      [crear]: { subdomain: 'ejemplo-3xk.pages.dev' },
      [`DELETE ${PAGES}/ejemplo`]: null,
    });
    await expect(crearProyecto(consulta, 'cuenta', 'ejemplo')).resolves.toBe('ocupado');
    expect(llamadas).toEqual([crear, `DELETE ${PAGES}/ejemplo`]);
  });

  it('un fallo no se interpreta como nombre ocupado ni borra nada', async () => {
    const { consulta, llamadas } = simular({});
    await expect(crearProyecto(consulta, 'cuenta', 'ejemplo')).rejects.toThrow('403');
    expect(llamadas).toEqual([crear]);
  });
});
