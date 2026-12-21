"use client";

import { useState } from 'react';

type Order = { id: number; numero: string; nombre_cliente: string; fecha_inicio: string; estado: string; descuento_tipo: string | null; descuento_valor: number; motivo_descuento: string; descuento_por: string | null };
type Item = { id: number; orden_id: number; descripcion: string; cantidad: number; unidad: string; costo_unitario: number; moneda: 'GTQ' | 'USD'; asumido_por: string };
type Service = { id: number; orden_id: number; equipo_id: number; tipo_servicio: string; estado: string | null; motivo_omision: string; observaciones: string; repuestos: string };
type Device = { id: number; codigo: string; cliente: string; alias: string; activo: boolean; ultimo_mantenimiento: string | null; proximo_mantenimiento: string | null };
type Profile = { id: string; nombre: string };
const money = (value: number, currency: 'GTQ' | 'USD') => new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(value);

export default function InstallationReports({ orders, items, services, devices, profiles }: { orders: Order[]; items: Item[]; services: Service[]; devices: Device[]; profiles: Profile[] }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [orderFilter, setOrderFilter] = useState('');
  const [type, setType] = useState('');
  const [discountUser, setDiscountUser] = useState('');

  const matchingOrders = orders.filter((order) => (!from || order.fecha_inicio.slice(0, 10) >= from) && (!to || order.fecha_inicio.slice(0, 10) <= to) && (!orderFilter || `${order.numero} ${order.nombre_cliente}`.toLocaleLowerCase('es-GT').includes(orderFilter.trim().toLocaleLowerCase('es-GT'))));
  const ids = new Set(matchingOrders.map((order) => order.id));
  const byOrder = new Map(orders.map((order) => [order.id, order]));
  const absorbed = items.filter((item) => item.asumido_por === 'empresa' && ids.has(item.orden_id));
  const serviceRows = services.filter((row) => ids.has(row.orden_id) && (!type || row.tipo_servicio === type));
  const omitted = serviceRows.filter((row) => row.estado === 'omitido');
  const served = serviceRows.filter((row) => row.estado === 'realizado');
  const discounts = matchingOrders.filter((order) => order.descuento_tipo && (!discountUser || order.descuento_por === discountUser));
  const absorbedTotal = (currency: 'GTQ' | 'USD') => absorbed.filter((item) => item.moneda === currency).reduce((sum, item) => sum + item.cantidad * item.costo_unitario, 0);
  const deviceById = new Map(devices.map((device) => [device.id, device]));

  function maintenanceState(device: Device) {
    if (!device.activo) return 'Inactivo';
    if (!device.proximo_mantenimiento) return 'Sin fecha';
    const days = Math.ceil((Date.parse(device.proximo_mantenimiento) - Date.now()) / 86400000);
    if (days < 0) return 'Vencido';
    if (days <= 30) return `Próximo en ${days} días`;
    return 'Al día';
  }

  return <>
    <section className="outing-panel report-filters">
      <label>Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label>Orden o cliente<input value={orderFilter} onChange={(event) => setOrderFilter(event.target.value)} placeholder="OT-0001" /></label>
      <label>Tipo de servicio<select value={type} onChange={(event) => setType(event.target.value)}><option value="">Todos</option><option value="mantenimiento">Mantenimiento</option><option value="reparacion">Reparación</option><option value="instalacion">Instalación</option><option value="diagnostico">Diagnóstico</option></select></label>
      <label>Usuario del descuento<select value={discountUser} onChange={(event) => setDiscountUser(event.target.value)}><option value="">Todos</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.nombre}</option>)}</select></label>
    </section>

    <section className="outing-summary report-summary">
      <article><span>órdenes en el periodo</span><b>{matchingOrders.length}</b></article>
      <article><span>Equipos atendidos</span><b>{served.length}</b></article>
      <article><span>Equipos omitidos</span><b>{omitted.length}</b></article>
      <article><span>Descuentos registrados</span><b>{discounts.length}</b></article>
    </section>

    <section className="outing-history report-section">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">COSTOS INTERNOS</span><h2>Costos absorbidos por la empresa</h2></div><span>{absorbed.length} artículos</span></div>
      <div className="report-totals">{(['GTQ', 'USD'] as const).map((currency) => <article key={currency}><small>Total {currency}</small><b>{money(absorbedTotal(currency), currency)}</b></article>)}</div>
      {!absorbed.length ? <div className="price-empty"><span>Sin costos absorbidos para esos filtros.</span></div> : <div className="report-table">{absorbed.map((item) => { const order = byOrder.get(item.orden_id)!; return <div key={item.id}><b>{order.numero} · {order.nombre_cliente}</b><span>{item.descripcion} · {item.cantidad} {item.unidad}</span><span>{order.fecha_inicio.slice(0, 10)}</span><strong>{money(item.cantidad * item.costo_unitario, item.moneda)}</strong></div>; })}</div>}
    </section>

    <section className="outing-history report-section">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">EQUIPOS ATENDIDOS</span><h2>Servicios completados</h2></div><span>{served.length}</span></div>
      <div className="report-table">{served.map((row) => { const order = byOrder.get(row.orden_id)!; const device = deviceById.get(row.equipo_id); return <div key={row.id}><b>{device?.codigo || 'Equipo'} · {device?.alias || device?.cliente}</b><span>{order.numero} ? {row.tipo_servicio}</span><span>{order.fecha_inicio.slice(0, 10)}</span><small>{row.observaciones}{row.repuestos ? ` ? Repuestos: ${row.repuestos}` : ''}</small></div>; })}</div>
    </section>

    <section className="outing-history report-section">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">OMISIONES</span><h2>Equipos omitidos</h2></div><span>{omitted.length}</span></div>
      <div className="report-table">{omitted.map((row) => { const order = byOrder.get(row.orden_id)!; const device = deviceById.get(row.equipo_id); return <div key={row.id}><b>{device?.codigo || 'Equipo'} · {device?.alias || device?.cliente}</b><span>{order.numero} ? {row.tipo_servicio}</span><span>{order.fecha_inicio.slice(0, 10)}</span><strong>{row.motivo_omision || 'Sin motivo'}</strong></div>; })}</div>
    </section>

    <section className="outing-history report-section">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">MANTENIMIENTO</span><h2>Estado de mantenimiento</h2></div><span>{devices.filter((device) => device.activo).length} equipos activos</span></div>
      <div className="report-table">{devices.filter((device) => device.activo).map((device) => <div key={device.id}><b>{device.codigo} · {device.alias || device.cliente}</b><span>{device.cliente}</span><span>Último: {device.ultimo_mantenimiento || 'Sin registro'} · Próximo: {device.proximo_mantenimiento || 'Sin fecha'}</span><strong>{maintenanceState(device)}</strong></div>)}</div>
    </section>

    <section className="outing-history report-section">
      <div className="outing-history-heading"><div><span className="installation-eyebrow">DESCUENTOS</span><h2>Descuentos otorgados</h2></div><span>{discounts.length}</span></div>
      <div className="report-table">{discounts.map((order) => <div key={order.id}><b>{order.numero} · {order.nombre_cliente}</b><span>{order.fecha_inicio.slice(0, 10)}</span><span>{profiles.find((profile) => profile.id === order.descuento_por)?.nombre || 'Usuario desconocido'} ? {order.descuento_tipo === 'porcentaje' ? `${order.descuento_valor}%` : money(order.descuento_valor, 'GTQ')}</span><strong>{order.motivo_descuento || 'Sin motivo'}</strong></div>)}</div>
    </section>
  </>;
}
