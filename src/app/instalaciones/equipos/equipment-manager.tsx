'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';

type Equipment = {
  id: number;
  codigo: string;
  cliente: string;
  alias: string;
  marca: string;
  modelo: string;
  numero_serie: string;
  capacidad_btu: number | null;
  ubicacion: string;
  fecha_instalacion: string | null;
  activo: boolean;
};

const currentDateInput = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
};
const emptyForm = () => ({ cliente: '', alias: '', marca: '', modelo: '', numero_serie: '', capacidad_btu: '', ubicacion: '', fecha_instalacion: currentDateInput() });
const equipmentColumns = 'id,codigo,cliente,alias,marca,modelo,numero_serie,capacidad_btu,ubicacion,fecha_instalacion,activo';

export default function EquipmentManager({ initialEquipment }: { initialEquipment: Equipment[] }) {
  const supabase = useMemo(() => createClient(), []);
  const [equipment, setEquipment] = useState(initialEquipment);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'activos' | 'inactivos' | 'todos'>('activos');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleEquipment = equipment.filter((item) => {
    const query = search.trim().toLocaleLowerCase('es-GT');
    const matchesSearch = !query || `${item.codigo} ${item.cliente} ${item.alias} ${item.marca} ${item.modelo} ${item.numero_serie}`.toLocaleLowerCase('es-GT').includes(query);
    const matchesStatus = status === 'todos' || (status === 'activos' ? item.activo : !item.activo);
    return matchesSearch && matchesStatus;
  });

  function resetForm() {
    setEditing(null);
    setForm(emptyForm());
    setError('');
  }

  function openEdit(item: Equipment) {
    setEditing(item);
    setForm({ cliente: item.cliente, alias: item.alias, marca: item.marca, modelo: item.modelo, numero_serie: item.numero_serie, capacidad_btu: item.capacidad_btu ? String(item.capacidad_btu) : '', ubicacion: item.ubicacion, fecha_instalacion: item.fecha_instalacion ?? '' });
    setError('');
    setNotice('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const payload = {
      cliente: form.cliente.trim(),
      alias: form.alias.trim(),
      marca: form.marca.trim(),
      modelo: form.modelo.trim(),
      numero_serie: form.numero_serie.trim(),
      capacidad_btu: form.capacidad_btu ? Number(form.capacidad_btu) : null,
      ubicacion: form.ubicacion.trim(),
      fecha_instalacion: editing ? form.fecha_instalacion || null : form.fecha_instalacion || currentDateInput(),
    };
    const query = editing
      ? supabase.from('instalaciones_equipos').update(payload).eq('id', editing.id)
      : supabase.from('instalaciones_equipos').insert(payload);
    const { data, error: saveError } = await query.select(equipmentColumns).single();
    if (saveError || !data) {
      setError(saveError?.code === '23505' ? 'No se pudo guardar porque el código ya existe.' : 'No se pudo guardar el equipo. Revisa los datos e intenta de nuevo.');
      setBusy(false);
      return;
    }
    setEquipment((current) => editing
      ? current.map((item) => item.id === editing.id ? data as Equipment : item)
      : [...current, data as Equipment].sort((a, b) => a.codigo.localeCompare(b.codigo)));
    setNotice(editing ? `Equipo ${data.codigo} actualizado. Su historial de órdenes se conserva.` : `Equipo ${data.codigo} registrado.`);
    resetForm();
    setBusy(false);
  }

  async function toggleActive(item: Equipment) {
    setError('');
    setNotice('');
    const { error: updateError } = await supabase.from('instalaciones_equipos').update({ activo: !item.activo }).eq('id', item.id);
    if (updateError) {
      setError('No se pudo cambiar el estado del equipo.');
      return;
    }
    setEquipment((current) => current.map((row) => row.id === item.id ? { ...row, activo: !item.activo } : row));
    setNotice(item.activo ? `${item.codigo} quedó inactivo; sus órdenes e historial se conservan.` : `${item.codigo} volvió a estar activo.`);
  }

  return <>
    <section className="outing-panel equipment-form-panel">
      <div className="outing-panel-heading">
        <div><span className="installation-eyebrow">FICHA DE EQUIPO</span><h2>{editing ? `Editar ${editing.codigo}` : 'Registrar equipo'}</h2><p>El código único se genera automáticamente.</p></div>
        {editing && <button type="button" className="outing-cancel-button" onClick={resetForm}>Cancelar edición</button>}
      </div>
      <form className="equipment-form" onSubmit={(event) => void save(event)}>
        <label>Cliente<input maxLength={180} value={form.cliente} onChange={(event) => setForm({ ...form, cliente: event.target.value })} /></label>
        <label>Alias<input maxLength={120} value={form.alias} onChange={(event) => setForm({ ...form, alias: event.target.value })} /></label>
        <label>Marca<input maxLength={100} value={form.marca} onChange={(event) => setForm({ ...form, marca: event.target.value })} /></label>
        <label>Modelo<input maxLength={100} value={form.modelo} onChange={(event) => setForm({ ...form, modelo: event.target.value })} /></label>
        <label>Número de serie<input maxLength={120} value={form.numero_serie} onChange={(event) => setForm({ ...form, numero_serie: event.target.value })} /></label>
        <label>Capacidad (BTU)<input type="number" min={1} step={1} value={form.capacidad_btu} onChange={(event) => setForm({ ...form, capacidad_btu: event.target.value })} /></label>
        <label>Ubicación en el inmueble<input maxLength={180} value={form.ubicacion} onChange={(event) => setForm({ ...form, ubicacion: event.target.value })} /></label>
        <label>Fecha de instalación<input type="date" value={form.fecha_instalacion} onChange={(event) => setForm({ ...form, fecha_instalacion: event.target.value })} /></label>
        {error && <div className="equipment-wide outing-form-message outing-form-error" role="alert">{error}</div>}
        <div className="equipment-wide equipment-actions"><button type="submit" className="installation-primary-link" disabled={busy}>{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar equipo'}</button></div>
      </form>
    </section>
    {notice && <div className="outing-form-message outing-form-success" role="status">{notice}</div>}

    <section className="outing-panel equipment-filters">
      <label>Buscar por código, cliente, alias, marca, modelo o serie<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="AC-0001 o número de serie" /></label>
      <label>Estado<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Todos</option></select></label>
    </section>

    <section className="outing-history">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">INVENTARIO</span><h2>Equipos registrados</h2></div><span>{visibleEquipment.length} registros</span></div>
      {!visibleEquipment.length ? <div className="price-empty"><b>No hay equipos que coincidan</b><span>Registra un equipo o cambia la búsqueda.</span></div> : <div className="equipment-grid">
        {visibleEquipment.map((item) => <article className="outing-card equipment-card" key={item.id}>
          <div className="equipment-card-heading"><div><span className="installation-eyebrow">{item.codigo}</span><h3>{item.alias || `${item.marca} ${item.modelo}` || 'Equipo'}</h3><small>{item.cliente}</small></div><span className={`equipment-state ${item.activo ? '' : 'equipment-inactive'}`}>{item.activo ? 'Activo' : 'Inactivo'}</span></div>
          <dl><div><dt>Marca y modelo</dt><dd>{[item.marca, item.modelo].filter(Boolean).join(' ') || '—'}</dd></div><div><dt>Número de serie</dt><dd>{item.numero_serie || '—'}</dd></div><div><dt>Capacidad</dt><dd>{item.capacidad_btu ? `${item.capacidad_btu.toLocaleString()} BTU` : '—'}</dd></div><div><dt>Ubicación</dt><dd>{item.ubicacion || '—'}</dd></div><div><dt>Instalación</dt><dd>{item.fecha_instalacion || '—'}</dd></div></dl>
          <div className="equipment-card-actions"><button type="button" onClick={() => openEdit(item)}>Editar</button><button type="button" onClick={() => void toggleActive(item)}>{item.activo ? 'Dar de baja' : 'Reactivar'}</button></div>
        </article>)}
      </div>}
    </section>
  </>;
}
