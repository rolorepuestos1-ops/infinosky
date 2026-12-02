# NF Automotores — notas técnicas (para quien modifique el sistema)

Migración de la app de Base44 a hosting propio (PHP 8 + MySQL 5.7+/MariaDB 10.3+).

## Estructura
- `src/` — frontend React (Vite + Tailwind + shadcn/ui). Mismas pantallas que en Base44.
- `src/api/base44Client.js` — **cliente propio** que imita la interfaz del SDK de Base44
  (`base44.entities.X.list/filter/get/create/bulkCreate/update/delete/deleteMany`,
  `base44.auth.*`, `base44.integrations.Core.UploadFile`, `base44.functions.invoke`).
  Gracias a esto las pantallas no se tocaron.
- `servidor/api/index.php` — API única. Rutas por `?accion=` (POST JSON, header `X-NF-App: 1`).
- `servidor/api/config.php` — credenciales MySQL. `config.local.php` (opcional, no se sube) pisa a config.php;
  admite `'dsn' => 'sqlite:/ruta/test.db'` para pruebas locales.
- `servidor/uploads/` — fotos de comprobantes (sin ejecución de PHP).

## Base de datos
Se crea sola en el primer pedido (marca `api/.instalado`).
- `nf_registros(id, entidad, datos JSON, created_date, updated_date, created_by_id, created_by)` — todas las entidades.
- `nf_usuarios(id, email, clave bcrypt, full_name, role admin|user, estado pendiente|activo|rechazado, ver_ganancias, ...)`.

Filtros y orden se resuelven en PHP (volumen chico). Si algún día crece mucho, pasar a tablas por entidad.

## Permisos (copiados de las reglas RLS de Base44)
Tabla `ENTIDADES` en index.php. Todo requiere usuario `activo`.
Un usuario sin `ver_ganancias` (y no admin) **no recibe** ni puede pisar:
`Venta.costo_compra/ganancia_neta/permuta_valor`, `Vehiculo.precio_compra`, `Repuesto.precio_costo`.
Si un empleado crea una Venta, el servidor recalcula costo y ganancia con el precio de compra real.

## Usuarios
- El primer registro queda admin activo; los siguientes quedan pendientes.
- Invitación: `enviarInvitacion` devuelve un link (no se envían emails); al registrarse con el token queda activo con su rol.
- Login con bloqueo de 15 min tras 5 intentos fallidos. Sesión por cookie httponly (30 días).
- Sin recuperación por email: el admin cambia contraseñas desde Configuración.

## Inteligencia artificial (`servidor/api/ia.php`)
- Proveedor: API de Claude (Anthropic), modelo en `config.php` (`ia_modelo`, por defecto `claude-haiku-4-5`).
  La clave la carga el dueño desde Configuración y se guarda en la tabla `nf_ajustes` (nunca se envía al navegador).
- **Voz**: el audio NO se sube. `src/lib/dictado.js` usa el reconocimiento de voz del navegador
  (Web Speech API, es-AR, gratis) y manda el texto a `funcion` → `escanearVehiculoVoz`, `escanearClienteVoz`,
  `escanearCuotaVoz`, `escanearGastoVoz` (devuelven JSON para completar el formulario) y `asistenteVoz`
  (cobra la cuota: marca pagada, suma a la venta y crea el movimiento de caja).
- **Fotos**: `escanearCheque` / `escanearComprobante` leen la imagen de `/uploads`, la achican a 1600 px (GD) y la mandan a la IA.
- **Chat**: `chatSoporte`. Al dueño se le adjunta un resumen calculado del negocio (`resumen_negocio()`);
  al empleado no, y el rol sale de la sesión, no de lo que escribe.
- Para probar sin gastar: `ia_url` en `config.local.php` apuntando a un servidor simulado.

## Copias
Configuración → Copia de seguridad: descarga JSON de todo y lo restaura con `accion=importar`
(conserva ids; upsert). Sirve también para traer la exportación de Base44.

## Compilar
`npm install && npm run build` → `dist/`. Subir `dist/*` + `servidor/*` juntos a `public_html`.
`COMPILAR.bat` (Windows) / `compilar.sh` lo hacen y arman `PARA-SUBIR-AL-HOSTING.zip`.
En desarrollo: `php -S 127.0.0.1:8090` dentro de `servidor/` + `npm run dev` (proxy en vite.config.js).

## Video del vehículo (Stock → botón "Video")
- `src/components/VideoVehiculoDialog.jsx` + `src/lib/videoAuto.js`. Se filma TODO en un solo video.
- `muestrearVideo()` saca hasta 48 cuadros chicos → función `videoAutoAnalizar` (IA, en segundo plano) dice qué parte muestra cada uno
  (frente, lateral, atras, interior, tablero, baul, motor, detalle) y si sirve → `armarPartes()` arma los tramos con su cartel.
  Sin IA: `partesSinIA()` usa el video entero acelerado hasta 2,5x.
- Video rápido (/foto → "Hacer un video"): no hace falta vehículo. Los datos son opcionales (antes, después de armar
  con "Poner estos datos en el video" sin volver a usar la IA, o más adelante). Al publicar se crea el Vehiculo en Stock
  (`sin_datos: true` si no tiene marca/modelo; la página muestra "Vehículo en venta"). Si la IA lee los km, se completan.
- El video se arma **en el celular** (canvas 1080x1920 + MediaRecorder, tiempo real): presentación con logo,
  cada parte con su cartel, datos arriba, cierre con precio/WhatsApp/Instagram. Horizontales: entero con fondo desenfocado.
  Sonido solo en la parte "Motor" (si se deja activado). Partes largas se aceleran hasta x2 (máx. ~10 s cada una).
- MP4 del grabador sin duración → `arreglarDuracionMp4()` completa mvhd/tkhd/mdhd y agrega `mehd`.
- Subida en partes de 4 MB: `accion=subir_video` (idempotente con `desde`) → `/uploads/videos/<id>.mp4`; borra el anterior.
- Campos en Vehiculo: `video_url, video_portada, video_publicado, video_mostrar_precio, video_comentario, video_fecha`.
- Página pública: `servidor/autos/index.php` → `/autos/` (catálogo) y `/autos/?v=ID` (un vehículo, con vista previa para WhatsApp).
  Solo muestra datos para el cliente; los vendidos no se muestran.
- WhatsApp de la página: función `autosAjustes` (ajuste `autos_whatsapp`, lo cambia solo el dueño).
- Acceso directo: `/foto` (src/pages/Foto.jsx, menú "Videos"): lista del stock sin vendidos, primero los que no tienen video. Sin sesión, el login vuelve a la pantalla pedida (returnTo).
