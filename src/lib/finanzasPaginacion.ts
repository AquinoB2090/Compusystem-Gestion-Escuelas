export const TAMANO_PAGINA_FINANZAS = 1000;
export const MAX_FILAS_FINANZAS = 100_000;

type RespuestaPagina<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

export async function cargarPaginasFinanzas<T>(
  construir: (desde: number, hasta: number) => PromiseLike<RespuestaPagina<T>>,
  tamanoPagina = TAMANO_PAGINA_FINANZAS,
  maxFilas = MAX_FILAS_FINANZAS,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const acumulado: T[] = [];
  for (let desde = 0; desde < maxFilas; desde += tamanoPagina) {
    const respuesta = await construir(desde, desde + tamanoPagina - 1);
    if (respuesta.error) return { data: [], error: respuesta.error };
    const pagina = respuesta.data ?? [];
    acumulado.push(...pagina);
    if (pagina.length < tamanoPagina) return { data: acumulado, error: null };
  }
  return { data: [], error: { message: 'El rango contiene demasiados registros para mostrarlos completos.' } };
}
