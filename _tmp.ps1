$path = 'src\app\instalaciones\salidas\salidas-manager.tsx'
$s = [System.IO.File]::ReadAllText((Resolve-Path $path))

$old = @"
  async function finishOuting(event: FormEvent<HTMLFormElement>, outing: InstallationOuting) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const hasInvoice = form.get('factura') === 'on';
    const payload = {
      estado: form.get('estado_trabajo') === 'pendiente_cobro' ? 'pendiente_cobro' as const : 'finalizada' as const,
      fecha_fin: new Date().toISOString(),
      trabajo_realizado: String(form.get('trabajo_realizado') || '').trim(),
      cobrado: Number(form.get('cobrado') || 0),
      invertido: Number(form.get('invertido')),
      factura: hasInvoice,
    };
    setBusy(outing.id); setError(''); setNotice('');
    const { data, error: finishError } = await createClient().from('instalaciones_salidas').update(payload)
      .eq('id', outing.id).eq('estado', 'activa').select(outingColumns).single();
    if (finishError) { setError('No se pudo finalizar esta instalaci" + [char]0xFFFD + [char]0xFFFD + @"n. Verifica tu acceso e intenta de nuevo.'); setBusy(false); return; }
    setOutings(current => current.map(item => item.id === outing.id ? data as InstallationOuting : item));
    setFinishingId(null); setNotice(`Instalaci" + [char]0xFFFD + [char]0xFFFD + @"n de ${outing.lugar} finalizada.`); setBusy(false);
  }
"@
