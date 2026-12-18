'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createClient } from '@/lib/supabase/client';

type Equipment = { id: number; codigo: string; cliente: string; alias: string; marca: string; modelo: string; numero_serie: string; capacidad_btu: number | null; ubicacion: string; fecha_instalacion: string | null; activo: boolean; periodo_mantenimiento_meses: number; ultimo_mantenimiento: string | null; proximo_mantenimiento: string | null; notas: string };
type Service = { id: number; equipo_id: number; tipo_servicio: string; estado: string | null; motivo_omision: string; observaciones: string; repuestos: string; tecnico: string; orden_id: number; instalaciones_salidas?: { numero: string; fecha_inicio: string; estado: string } | null };

const emptyForm = { cliente: '', alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: '', periodo_mantenimiento_meses: '6', ultimo_mantenimiento: '', proximo_mantenimiento: '', notas: '' };
const maintenanceState = (item: Equipment, months: number) => {
  if (item.proximo_mantenimiento) {
    const due = new Date(`${item.proximo_mantenimiento}T12:00:00`);
    const days = Math.ceil((due.getTime() - Date.now()) / 86400000);
    return days < 0 ? 'Vencido' : days <= 30 ? 'Próximo a vencer' : 'Al día';
  }
  if (!item.ultimo_mantenimiento) return 'Sin historial';
  const due = new Date(`${item.ultimo_mantenimiento}T12:00:00`);
  due.setMonth(due.getMonth() + months);
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const days = Math.ceil((due.getTime() - now.getTime()) / 86400000);
  return days < 0 ? 'Vencido' : days <= 30 ? 'Próximo a vencer' : 'Al día';
};

export default function EquipmentManager({ initialEquipment }: { initialEquipment: Equipment[] }) {
  const supabase = useMemo(() => createClient(), []);
  const [equipment, setEquipment] = useState(initialEquipment);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState(new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('buscar') ?? '');
  const [client, setClient] = useState('');
  const [active, setActive] = useState('activos');
  const [maintenance, setMaintenance] = useState('');
  const [maintenanceFrom, setMaintenanceFrom] = useState('');
  const [maintenanceTo, setMaintenanceTo] = useState('');
  const [months, setMonths] = useState(6);
  const [services, setServices] = useState<Service[]>([]);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const clients = [...new Set(equipment.map((item) => item.cliente))].sort((a, b) => a.localeCompare(b, 'es-GT'));
  const filtered = equipment.filter((item) => {
    const query = search.trim().toLocaleLowerCase('es-GT');
    return (!query || `${item.codigo} ${item.alias} ${item.numero_serie} ${item.cliente} ${item.marca} ${item.modelo}`.toLocaleLowerCase('es-GT').includes(query))
      && (!client || item.cliente === client)
      && (active === 'todos' || (active === 'activos' ? item.activo : !item.activo))
      && (!maintenance || maintenanceState(item, months) === maintenance)
      && (!maintenanceFrom || (item.proximo_mantenimiento || '') >= maintenanceFrom)
      && (!maintenanceTo || (item.proximo_mantenimiento || '') <= maintenanceTo);
  });

  function openNew() { setEditing(null); setForm(emptyForm); setError(''); }
  function openEdit(item: Equipment) {
    setEditing(item);
    setForm({ cliente: item.cliente, alias: item.alias, marca: item.marca, modelo: item.modelo, numero_serie: item.numero_serie, capacidad_btu: item.capacidad_btu ? String(item.capacidad_btu) : '', ubicacion: item.ubicacion, fecha_instalacion: item.fecha_instalacion ?? '', periodo_mantenimiento_meses: String(item.periodo_mantenimiento_meses || 6), ultimo_mantenimiento: item.ultimo_mantenimiento ?? '', proximo_mantenimiento: item.proximo_mantenimiento ?? '', notas: item.notas });
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const payload = { ...form, cliente: form.cliente.trim(), capacidad_btu: form.capacidad_btu ? Number(form.capacidad_btu) : null, periodo_mantenimiento_meses: Number(form.periodo_mantenimiento_meses), fecha_instalacion: form.fecha_instalacion || null, ultimo_mantenimiento: form.ultimo_mantenimiento || null, proximo_mantenimiento: form.proximo_mantenimiento || null };
    const query = editing ? supabase.from('instalaciones_equipos').update(payload).eq('id', editing.id) : supabase.from('instalaciones_equipos').insert(payload);
    const { data, error: saveError } = await query.select('id,codigo,cliente,alias,marca,modelo,numero_serie,capacidad_btu,ubicacion,fecha_instalacion,activo,periodo_mantenimiento_meses,ultimo_mantenimiento,proximo_mantenimiento,notas').single();
    if (saveError) { setError(saveError.message.includes('duplicate') ? 'Ya existe un equipo con ese número de serie.' : 'No se pudo guardar el equipo. Revisa los datos e intenta de nuevo.'); setBusy(false); return; }
    setEquipment((current) => editing ? current.map((item) => item.id === editing.id ? data as Equipment : item) : [...current, data as Equipment].sort((a, b) => a.codigo.localeCompare(b.codigo)));
    setNotice(editing ? 'Equipo actualizado; su historial de servicios se conserva.' : `Equipo ${data.codigo} registrado.`); setEditing(null); setForm(emptyForm); setBusy(false);
  }

  async function toggleActive(item: Equipment) {
    const { error: updateError } = await supabase.from('instalaciones_equipos').update({ activo: !item.activo }).eq('id', item.id);
    if (updateError) { setError('No se pudo actualizar el estado del equipo.'); return; }
    setEquipment((current) => current.map((row) => row.id === item.id ? { ...row, activo: !row.activo } : row));
    setNotice(item.activo ? `${item.codigo} quedó inactivo.` : `${item.codigo} volvió a estar activo.`);
  }

  async function showHistory(item: Equipment) {
    setHistoryId(item.id); setServices([]); setError('');
    const { data, error: queryError } = await supabase.from('instalaciones_orden_equipos')
      .select('id,equipo_id,tipo_servicio,estado,motivo_omision,observaciones,repuestos,tecnico,orden_id,instalaciones_salidas(numero,fecha_inicio,estado)')
      .eq('equipo_id', item.id).order('creado_en', { ascending: false });
    if (queryError) { setError('No se pudo cargar el historial de servicios.'); return; }
    setServices((data ?? []) as unknown as Service[]);
  }

  function downloadHistory(item: Equipment) {
    const pdf = new jsPDF({ format: 'letter', unit: 'mm' });
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.text(`Historial de ${item.codigo}`, 14, 18);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(`${item.alias || item.marca || 'Equipo'} · ${item.cliente}`, 14, 25);
    autoTable(pdf, { startY: 32, head: [['Fecha', 'Orden', 'Tipo', 'Técnico', 'Estado', 'Observaciones', 'Repuestos']], body: services.filter((row) => row.equipo_id === item.id).map((row) => [row.instalaciones_salidas?.fecha_inicio?.slice(0,10) || '', row.instalaciones_salidas?.numero || `#${row.orden_id}`, row.tipo_servicio, row.tecnico || '—', row.estado === 'omitido' ? `Omitido: ${row.motivo_omision}` : row.estado || 'Pendiente', row.observaciones || '', row.repuestos || '']), styles: { fontSize: 7 }, headStyles: { fillColor: [35, 44, 69] } });
    pdf.save(`${item.codigo}-historial.pdf`);
  }

  function printLabel(item: Equipment) {
    const url = `${window.location.origin}/instalaciones/equipos?buscar=${encodeURIComponent(item.codigo)}`;
    const popup = window.open('', '_blank', 'width=480,height=360');
    if (!popup) { setError('Permite las ventanas emergentes para imprimir la etiqueta.'); return; }
    const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
    popup.document.write(`<html lang="es"><meta charset="utf-8"><title>${escape(item.codigo)}</title><style>body{font:16px Arial;padding:32px}h1{font-size:28px;margin:0 0 8px}p{margin:7px 0}a{word-break:break-all}</style><h1>${escape(item.codigo)}</h1><p>${escape(item.alias || item.marca || 'Equipo')}</p><p>Cliente: ${escape(item.cliente)}</p><p>Serie: ${escape(item.numero_serie || 'Sin número de serie')}</p><p>Ficha e historial:</p><a href="${escape(url)}">${escape(url)}</a><script>window.print()</script></html>`);
    popup.document.close();
  }

  return <>
    <section className="outing-summary equipment-summary"><article><span>Equipos activos</span><b>{equipment.filter((item) => item.activo).length}</b></article><article><span>Sin mantenimiento reciente</span><b>{equipment.filter((item) => item.activo && ['Vencido','Sin historial'].includes(maintenanceState(item, months))).length}</b></article><article><span>Clientes</span><b>{clients.length}</b></article></section>
    <section className="outing-panel"><div className="outing-panel-heading"><div><span className="installation-eyebrow">FICHA DE EQUIPO</span><h2>{editing ? `Editar ${editing.codigo}` : 'Registrar equipo'}</h2><p>El código único se asigna al guardar.</p></div>{editing && <button type="button" className="outing-cancel-button" onClick={openNew}>Cancelar edición</button>}</div>
      <form className="equipment-form" onSubmit={(event) => void save(event)}>
        <label>Cliente<input required maxLength={180} value={form.cliente} onChange={(event) => setForm({ ...form, cliente: event.target.value })} /></label><label>Alias<input maxLength={120} value={form.alias} onChange={(event) => setForm({ ...form, alias: event.target.value })} placeholder="Aire sala principal" /></label><label>Marca<input maxLength={100} value={form.marca} onChange={(event) => setForm({ ...form, marca: event.target.value })} /></label><label>Modelo<input maxLength={100} value={form.modelo} onChange={(event) => setForm({ ...form, modelo: event.target.value })} /></label><label>Número de serie<input maxLength={120} value={form.numero_serie} onChange={(event) => setForm({ ...form, numero_serie: event.target.value })} /></label><label>Capacidad (BTU)<input type="number" min={1} step={1} value={form.capacidad_btu} onChange={(event) => setForm({ ...form, capacidad_btu: event.target.value })} /></label><label>Ubicación<input maxLength={180} value={form.ubicacion} onChange={(event) => setForm({ ...form, ubicacion: event.target.value })} /></label><label>Fecha de instalación<input type="date" value={form.fecha_instalacion} onChange={(event) => setForm({ ...form, fecha_instalacion: event.target.value })} /></label><label>Periodo recomendado (meses)<input type="number" min={1} max={36} step={1} value={form.periodo_mantenimiento_meses} onChange={(event) => setForm({ ...form, periodo_mantenimiento_meses: event.target.value })} /></label><label>Último mantenimiento<input type="date" value={form.ultimo_mantenimiento} onChange={(event) => setForm({ ...form, ultimo_mantenimiento: event.target.value })} /></label><label>Próximo recomendado<input type="date" value={form.proximo_mantenimiento} onChange={(event) => setForm({ ...form, proximo_mantenimiento: event.target.value })} /></label><label className="equipment-wide">Notas<textarea rows={2} maxLength={2000} value={form.notas} onChange={(event) => setForm({ ...form, notas: event.target.value })} /></label>
        {error && <div className="outing-form-message outing-form-error" role="alert">{error}</div>}<div className="equipment-wide equipment-actions"><button type="submit" className="installation-primary-link" disabled={busy}>{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar equipo'}</button></div>
      </form>
    </section>
    {notice && <div className="outing-form-message outing-form-success" role="status">{notice}</div>}
    <section className="outing-panel equipment-filters"><label>Buscar código, alias, serie o marca<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="AC-0001, serial…" /></label><label>Cliente<select value={client} onChange={(event) => setClient(event.target.value)}><option value="">Todos los clientes</option>{clients.map((name) => <option key={name}>{name}</option>)}</select></label><label>Estado<select value={active} onChange={(event) => setActive(event.target.value)}><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Todos</option></select></label><label>Mantenimiento<select value={maintenance} onChange={(event) => setMaintenance(event.target.value)}><option value="">Todos</option><option>Al día</option><option>Próximo a vencer</option><option>Vencido</option><option>Sin historial</option></select></label><label>Próximo mantenimiento desde<input type="date" value={maintenanceFrom} onChange={(event) => setMaintenanceFrom(event.target.value)} /></label><label>Hasta<input type="date" value={maintenanceTo} onChange={(event) => setMaintenanceTo(event.target.value)} /></label><label>Periodo de referencia (meses)<input type="number" min={1} max={36} value={months} onChange={(event) => setMonths(Math.max(1, Number(event.target.value) || 1))} /></label></section>
    <section className="outing-history"><div className="outing-history-heading"><div><span className="installation-eyebrow">INVENTARIO</span><h2>Equipos</h2></div><span>{filtered.length} registros</span></div>{!filtered.length ? <div className="price-empty"><b>No hay equipos que coincidan</b><span>Ajusta los filtros o registra un equipo.</span></div> : <div className="equipment-grid">{filtered.map((item) => <article className="outing-card equipment-card" key={item.id}><div className="equipment-card-heading"><div><span className="installation-eyebrow">{item.codigo}</span><h3>{item.alias || `${item.marca} ${item.modelo}` || 'Equipo sin alias'}</h3><small>{item.cliente} · {item.ubicacion || 'Ubicación no indicada'}</small></div><span className={`equipment-state ${item.activo ? '' : 'equipment-inactive'}`}>{item.activo ? 'Activo' : 'Inactivo'}</span></div><dl><div><dt>Marca y modelo</dt><dd>{[item.marca,item.modelo].filter(Boolean).join(' ') || '—'}</dd></div><div><dt>Serie</dt><dd>{item.numero_serie || '—'}</dd></div><div><dt>Capacidad</dt><dd>{item.capacidad_btu ? `${item.capacidad_btu.toLocaleString()} BTU` : '—'}</dd></div><div><dt>Mantenimiento</dt><dd>{maintenanceState(item, months)}</dd></div><div><dt>Último</dt><dd>{item.ultimo_mantenimiento || 'Sin registro'}</dd></div><div><dt>Próximo</dt><dd>{item.proximo_mantenimiento || 'Sin fecha'}</dd></div></dl><div className="equipment-card-actions"><button type="button" onClick={() => void showHistory(item)}>Historial</button><button type="button" onClick={() => openEdit(item)}>Editar</button><button type="button" onClick={() => printLabel(item)}>Imprimir etiqueta</button><button type="button" onClick={() => void toggleActive(item)}>{item.activo ? 'Dar de baja' : 'Reactivar'}</button></div>{historyId === item.id && <div className="equipment-history"><div className="equipment-card-heading"><b>Historial de {item.codigo}</b><div><button type="button" onClick={() => downloadHistory(item)}>Descargar PDF</button><button type="button" onClick={() => setHistoryId(null)}>Cerrar</button></div></div>{!services.length ? <small>Sin servicios registrados en órdenes.</small> : services.map((service) => <article key={service.id}><b>{service.instalaciones_salidas?.numero || `Orden #${service.orden_id}`} · {service.tipo_servicio}</b><small>{service.instalaciones_salidas?.fecha_inicio || ''} · {service.estado || 'Sin estado'} · {service.tecnico || 'Sin técnico'}</small><p>{service.observaciones || service.motivo_omision}</p>{service.repuestos && <small>Repuestos: {service.repuestos}</small>}</article>)}</div>}</article>)}</div>}</section>
  </>;
}
