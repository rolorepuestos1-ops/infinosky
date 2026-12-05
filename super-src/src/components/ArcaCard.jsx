import { useAuth } from '@/lib/AuthContext';
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { FileCheck2, Loader2, Download, ExternalLink, CheckCircle2, AlertTriangle } from 'lucide-react';

// Factura electrónica de ARCA: datos del comercio, certificado (se genera acá, se sube en ARCA), prueba y "facturar cada venta".
const ARCA_LOGIN = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const bajar = (texto, nombre) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: 'application/pkcs10' })); a.download = nombre;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};

function Paso({ n, titulo, hecho, children }) {
  return (
    <div className="rounded-xl border border-border p-3 space-y-2">
      <p className="text-sm font-semibold flex items-center gap-2">
        {hecho ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <span className="h-5 w-5 rounded-full bg-muted text-[11px] flex items-center justify-center">{n}</span>}
        {titulo}
      </p>
      {children}
    </div>
  );
}

export default function ArcaCard() {
  const rubroCard = useAuth().user?.rubro;
  const [e, setE] = useState(null);
  const [f, setF] = useState(null);
  const [crt, setCrt] = useState('');
  const [trab, setTrab] = useState('');
  const [msg, setMsg] = useState('');
  const cargar = () => llamar('arcaEstado').then((r) => { setE(r); setF((x) => x || { ...r.conf, pv: r.conf.pv || '' }); }).catch(() => {});
  useEffect(() => { cargar(); }, []);
  const hacer = async (t, fn) => { setTrab(t); setMsg(''); try { await fn(); } catch (err) { setMsg('❌ ' + err.message); } setTrab(''); };

  const guardarDatos = () => hacer('datos', async () => { await llamar('arcaConfigurar', { ...f, pv: Number(f.pv) || 0 }); setMsg('✅ Datos guardados'); await cargar(); });
  const generar = () => hacer('csr', async () => {
    if (e.tiene_crt && !confirm('Ya hay un certificado cargado. Si generás un pedido nuevo, vas a tener que subirlo otra vez en ARCA. ¿Seguir?')) return;
    const r = await llamar('arcaGenerarCsr'); bajar(r.csr, r.archivo); setMsg(`✅ Se bajó el archivo ${r.archivo}. Subilo en ARCA con el nombre (alias) ${r.alias}.`); await cargar();
  });
  const leerArchivo = (file) => { if (!file) return; const rd = new FileReader(); rd.onload = () => setCrt(String(rd.result || '')); rd.readAsText(file); };
  const guardarCrt = () => hacer('crt', async () => { await llamar('arcaGuardarCrt', { crt }); setCrt(''); setMsg('✅ Certificado guardado'); await cargar(); });
  const probar = () => hacer('probar', async () => { const r = await llamar('arcaProbar'); setMsg(`✅ Conectado con ARCA (${r.entorno === 'prod' ? 'real' : 'prueba'}). Último número: ${Object.entries(r.ultimos).map(([l, n]) => `Factura ${l} ${n}`).join(' · ')}`); });
  const auto = (v) => hacer('auto', async () => { await llamar('arcaConfigurar', { auto: v }); await cargar(); });

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><FileCheck2 className="h-4 w-4 text-primary" /> Factura electrónica (ARCA)</h3>
      <p className="text-sm text-muted-foreground mb-3">{rubroCard === 'gastro' ? 'La caja y el cobro de las mesas piden' : 'La caja y el autocobro piden'} el CAE a ARCA y el ticket sale como factura (A, B o C) con el QR fiscal. Se configura una sola vez.</p>
      {!e || !f ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <div className="space-y-3">
          <Paso n={1} titulo="Datos del comercio" hecho={!!(e.conf.cuit && e.conf.pv)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input value={f.cuit} onChange={(x) => setF({ ...f, cuit: x.target.value.replace(/\D/g, '') })} placeholder="CUIT (11 números)" inputMode="numeric" />
              <Input value={f.razon_social} onChange={(x) => setF({ ...f, razon_social: x.target.value })} placeholder="Razón social" />
              <select value={f.condicion} onChange={(x) => setF({ ...f, condicion: x.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                <option value="RI">Responsable inscripto (Factura A y B)</option>
                <option value="MONO">Monotributo (Factura C)</option>
              </select>
              <Input value={f.pv} onChange={(x) => setF({ ...f, pv: x.target.value.replace(/\D/g, '') })} placeholder="Punto de venta (ej: 3)" inputMode="numeric" />
              <Input value={f.domicilio} onChange={(x) => setF({ ...f, domicilio: x.target.value })} placeholder="Domicilio comercial" className="sm:col-span-2" />
              <Input value={f.iibb} onChange={(x) => setF({ ...f, iibb: x.target.value })} placeholder="Ingresos Brutos (nº)" />
              <label className="text-xs text-muted-foreground">Inicio de actividades<Input type="date" value={f.inicio} onChange={(x) => setF({ ...f, inicio: x.target.value })} /></label>
              <select value={f.entorno} onChange={(x) => setF({ ...f, entorno: x.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm sm:col-span-2">
                <option value="homo">Modo prueba (homologación: no tiene validez fiscal)</option>
                <option value="prod">Modo real (facturas válidas)</option>
              </select>
            </div>
            <p className="text-xs text-muted-foreground">El punto de venta se crea en ARCA → «Administración de puntos de venta y domicilios», del tipo «RECE para aplicativo y web services» (o «Factura electrónica - Monotributo - Web Services»).</p>
            <Button onClick={guardarDatos} disabled={!!trab} className="w-full">{trab === 'datos' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar datos'}</Button>
          </Paso>

          <Paso n={2} titulo="Pedido de certificado" hecho={e.tiene_csr}>
            <p className="text-xs text-muted-foreground">Genera el archivo que se sube en ARCA. La clave privada queda guardada solo en el servidor.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={generar} disabled={!!trab || !e.conf.cuit} className="gap-2">{trab === 'csr' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Generar y bajar el pedido (.csr)</Button>
              {e.tiene_csr && <Button variant="ghost" onClick={() => hacer('bajar', async () => { const r = await llamar('arcaDescargarCsr'); bajar(r.csr, r.archivo); })}>Bajar de nuevo</Button>}
            </div>
          </Paso>

          <Paso n={3} titulo="Subirlo en ARCA y traer el certificado" hecho={e.tiene_crt}>
            <ol className="text-xs text-muted-foreground list-decimal pl-4 space-y-1">
              <li>Entrá a ARCA con tu clave fiscal: <a href={ARCA_LOGIN} target="_blank" rel="noreferrer" className="text-sky-400 underline inline-flex items-center gap-1">auth.afip.gob.ar <ExternalLink className="h-3 w-3" /></a></li>
              <li>{f.entorno === 'prod' ? 'Servicio «Administración de Certificados Digitales» → «Agregar alias»' : 'Servicio «WSASS - Autogestión Certificados Homologación» → «Nuevo certificado»'}: subí el archivo .csr y bajá el certificado (.crt).</li>
              <li>{f.entorno === 'prod' ? '«Administrador de Relaciones de Clave Fiscal» → «Nueva relación» → servicio «Facturación Electrónica» → elegí el certificado como representante.' : 'En el mismo WSASS: «Crear autorización a servicio» → servicio «wsfe».'}</li>
            </ol>
            <input type="file" accept=".crt,.pem,.cer,text/plain" onChange={(x) => leerArchivo(x.target.files?.[0])} className="text-xs w-full max-w-full" />
            <textarea value={crt} onChange={(x) => setCrt(x.target.value)} placeholder="…o pegá acá el contenido del .crt (-----BEGIN CERTIFICATE-----)" rows={3} className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono" />
            <Button onClick={guardarCrt} disabled={!!trab || !crt.trim()} className="w-full">{trab === 'crt' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar certificado'}</Button>
            {e.tiene_crt && <p className="text-xs text-muted-foreground">Certificado {e.crt_alias} · vence el {e.crt_vence ? e.crt_vence.split('-').reverse().join('/') : '?'}</p>}
          </Paso>

          <Paso n={4} titulo="Probar y activar" hecho={e.listo && e.conf.auto}>
            <Button variant="outline" onClick={probar} disabled={!!trab || !e.listo} className="w-full">{trab === 'probar' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Probar conexión con ARCA'}</Button>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Facturar cada venta automáticamente<span className="block text-xs text-muted-foreground">Si está apagado, la cajera elige en cada cobro.</span></span>
              <Switch checked={!!e.conf.auto} onCheckedChange={auto} disabled={!e.listo || !!trab} />
            </label>
            {e.conf.entorno !== 'prod' && e.listo && <p className="text-xs text-amber-400 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> Está en modo prueba: las facturas no tienen validez. Cuando todo ande, pasá a «Modo real» (y repetí los pasos 2 y 3 con el certificado real).</p>}
            {e.pendientes > 0 && <p className="text-xs text-amber-400">{e.pendientes} {e.pendientes === 1 ? 'factura pendiente' : 'facturas pendientes'} (ARCA no respondía): se hacen solas. <button className="underline" onClick={() => hacer('re', async () => { const r = await llamar('arcaReintentar'); setMsg(`Se hicieron ${r.hechas}.`); await cargar(); })}>Intentar ahora</button></p>}
          </Paso>
          {msg && <p className="text-sm break-words">{msg}</p>}
        </div>
      )}
    </div>
  );
}
