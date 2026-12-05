<?php
// ============================================================
//  Infinosky Super — Autocobro con QR de Mercado Pago (API de Orders, modo dinámico)
//  El Access Token se guarda en el servidor (nf_ajustes) y nunca se manda al navegador.
//  Los precios SIEMPRE salen de la base de datos: el navegador solo manda productos y cantidades.
// ============================================================

require_once __DIR__ . '/ia.php';     // ajuste_leer / ajuste_guardar
require_once __DIR__ . '/stock.php';  // stock_salida_ejecutar

// Para pruebas se puede apuntar a un servidor simulado con 'mp_url' en config.local.php
function mp_api(): string { return rtrim((string)($GLOBALS['CFG']['mp_url'] ?? 'https://api.mercadopago.com'), '/'); }

// $tolerar = true: si Mercado Pago responde con error, devuelve ['__error' => mensaje, '__codigo' => n] en vez de cortar
function mp_pedido(string $metodo, string $ruta, ?array $cuerpo = null, ?string $token = null, bool $tolerar = false, array $extraCab = []): array {
    $token = $token ?? (string)ajuste_leer('mp_token');
    if ($token === '') error_api('Falta configurar Mercado Pago', 400);
    $cab = ['Authorization: Bearer ' . $token, 'Content-Type: application/json'];
    if ($metodo === 'POST' || $metodo === 'PATCH') $cab[] = 'X-Idempotency-Key: ' . bin2hex(random_bytes(16));
    foreach ($extraCab as $c) $cab[] = $c;
    $ch = curl_init(mp_api() . $ruta);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $metodo, CURLOPT_HTTPHEADER => $cab,
        CURLOPT_TIMEOUT => 25, CURLOPT_CONNECTTIMEOUT => 10]);
    if ($cuerpo !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($cuerpo, JSON_UNESCAPED_UNICODE));
    $res = curl_exec($ch);
    $codigo = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($res === false) error_api('No se pudo conectar con Mercado Pago: ' . $err, 502);
    $j = json_decode((string)$res, true) ?: [];
    if ($codigo >= 400) {
        $msg = $j['message'] ?? ($j['errors'][0]['message'] ?? ($j['error'] ?? 'error ' . $codigo));
        if ($tolerar) return ['__error' => (string)$msg, '__codigo' => $codigo];
        error_api('Mercado Pago: ' . $msg, $codigo === 401 ? 400 : 502);
    }
    return $j;
}

function mp_dinero(float $n): string { return number_format(round($n, 2), 2, '.', ''); }

function funcion_mp(string $nombre, array $p, array $u): void {
    // ---- Estado de la configuración (sin datos sensibles)
    if ($nombre === 'mpEstado') {
        responder(['configurado' => ajuste_leer('mp_caja') !== null && ajuste_leer('mp_token') !== null,
                   'caja' => ajuste_leer('mp_caja'), 'sucursal' => ajuste_leer('mp_sucursal_nombre'), 'cara' => ajuste_leer('autocobro_cara') === '1',
                   'point' => (string)ajuste_leer('mp_point_terminal') !== '',
                   'seg' => ['foto' => ajuste_leer('seg_foto') === '1', 'ia' => ajuste_leer('seg_ia') === '1', 'aviso' => ajuste_leer('seg_aviso') === '1']]);
    }

    // ---- Configuración inicial (solo el dueño): valida el token, crea sucursal y caja
    if ($nombre === 'mpConfigurar') {
        if (!es_admin($u)) error_api('Solo el dueño puede configurar Mercado Pago', 403);
        $token = trim((string)($p['token'] ?? ''));
        if (!preg_match('/^(APP_USR|TEST)-[A-Za-z0-9\-_]{20,}$/', $token)) error_api('Ese no parece un Access Token de Mercado Pago (empieza con APP_USR-)');
        $s = (array)($p['sucursal'] ?? []);
        foreach (['nombre' => 'el nombre', 'calle' => 'la calle', 'numero' => 'el número', 'ciudad' => 'la ciudad', 'provincia' => 'la provincia'] as $k => $t)
            if (trim((string)($s[$k] ?? '')) === '') error_api("Falta $t de la sucursal");
        $yo = mp_pedido('GET', '/users/me', null, $token);
        $userId = (string)($yo['id'] ?? '');
        if ($userId === '') error_api('Mercado Pago no devolvió la cuenta');
        $sufijo = strtoupper(substr(hash('sha256', $userId . ($_SERVER['HTTP_HOST'] ?? '')), 0, 8));
        $extSuc = 'INFSUC' . $sufijo; $extCaja = 'INFCAJA' . $sufijo;
        // Sucursal: si ya existe (configuración repetida), se reutiliza
        $busq = mp_pedido('GET', "/users/$userId/stores/search?external_id=$extSuc", null, $token, true);
        $storeId = (string)($busq['results'][0]['id'] ?? '');
        if ($storeId === '') {
            $suc = mp_pedido('POST', "/users/$userId/stores", [
                'name' => mb_substr(trim((string)$s['nombre']), 0, 60), 'external_id' => $extSuc,
                'location' => ['street_number' => (string)$s['numero'], 'street_name' => (string)$s['calle'], 'city_name' => (string)$s['ciudad'],
                    'state_name' => (string)$s['provincia'], 'latitude' => (float)($s['lat'] ?? 0), 'longitude' => (float)($s['lng'] ?? 0),
                    'reference' => (string)($s['referencia'] ?? '')],
            ], $token, true);
            if (isset($suc['__error'])) error_api('Mercado Pago no aceptó la sucursal: ' . $suc['__error'] . '. Revisá la dirección (calle, número, ciudad y provincia tal como figuran en el mapa).');
            $storeId = (string)($suc['id'] ?? '');
        }
        // Caja: si ya existe con ese código, se usa la misma
        $caja = mp_pedido('POST', '/v2/pos', ['name' => 'Autocobro', 'store_id' => $storeId, 'external_id' => $extCaja,
            'config' => ['qr' => ['operating_mode' => 'pdv']]], $token, true);
        if (isset($caja['__error']) && !preg_match('/exist|duplic|already/i', $caja['__error'])) error_api('Mercado Pago no aceptó la caja: ' . $caja['__error']);
        ajuste_guardar('mp_token', $token);
        ajuste_guardar('mp_user', $userId);
        ajuste_guardar('mp_caja', $extCaja);
        ajuste_guardar('mp_sucursal_nombre', trim((string)$s['nombre']));
        responder(['ok' => true, 'caja' => $extCaja]);
    }

    // ---- Posnet Point de Mercado Pago para cobrar con tarjeta en el autocobro
    if ($nombre === 'mpPointTerminales') {
        if (!es_admin($u)) error_api('Solo el dueño puede configurar el posnet', 403);
        $r = mp_pedido('GET', '/terminals/v1/list?limit=50', null, null, true);
        if (isset($r['__error'])) error_api('Mercado Pago no devolvió los posnet: ' . $r['__error'] . '. Revisá que la aplicación de Mercado Pago tenga el producto Point.');
        $l = array_map(fn($t) => ['id' => (string)($t['id'] ?? ''), 'modo' => (string)($t['operating_mode'] ?? ''), 'caja' => (string)($t['external_pos_id'] ?? '')], (array)($r['data']['terminals'] ?? []));
        responder(['terminales' => $l, 'elegida' => (string)ajuste_leer('mp_point_terminal')]);
    }
    if ($nombre === 'mpPointElegir') {
        if (!es_admin($u)) error_api('Solo el dueño puede configurar el posnet', 403);
        $id = preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['terminal_id'] ?? ''));
        if ($id === '') { ajuste_guardar('mp_point_terminal', null); responder(['ok' => true, 'quitado' => true]); }
        // El posnet tiene que estar "integrado" (modo PDV) para recibir los cobros del sistema
        $r = mp_pedido('PATCH', '/terminals/v1/setup', ['terminals' => [['id' => $id, 'operating_mode' => 'PDV']]], null, true);
        if (isset($r['__error'])) error_api('Mercado Pago no pudo pasar el posnet a modo integrado: ' . $r['__error']);
        ajuste_guardar('mp_point_terminal', $id);
        responder(['ok' => true, 'aviso' => 'Reiniciá el posnet (apagar y prender) para que tome el modo integrado.']);
    }

    if ($nombre === 'mpQuitar') {
        if (!es_admin($u)) error_api('Solo el dueño puede hacer esto', 403);
        foreach (['mp_token', 'mp_user', 'mp_caja', 'mp_sucursal_nombre', 'mp_point_terminal'] as $k) ajuste_guardar($k, null);
        responder(['ok' => true]);
    }

    // ---- Crear el cobro: arma la orden con los precios del sistema y devuelve el QR
    if ($nombre === 'mpCrearOrden') {
        $caja = (string)ajuste_leer('mp_caja');
        if ($caja === '') error_api('Falta configurar Mercado Pago', 400);
        // Si el autocobro pide la cara, solo un cliente habilitado (con pase vigente) puede generar el cobro
        $cliente = null;
        if (ajuste_leer('autocobro_cara') === '1') {
            require_once __DIR__ . '/caras.php';
            $cliente = cara_pase_valido((string)($p['pase'] ?? ''));
            if (!$cliente) error_api('Tenés que identificarte con la cámara antes de pagar.', 403);
        }
        $items = []; $lineas = []; $total = 0.0;
        foreach (array_slice((array)($p['items'] ?? []), 0, 200) as $it) {
            $id = (string)($it['repuesto_id'] ?? '');
            $cant = (float)($it['cantidad'] ?? 0);
            $f = obtener_fila('Repuesto', $id);
            if (!$f || $cant <= 0) error_api('Hay un producto que no se encontró');
            $d = json_decode($f['datos'], true) ?: [];
            $pu = (float)($d['precio_venta'] ?? 0);
            // Etiqueta de balanza con importe: el importe viene de la etiqueta y se respeta si está dentro de un 2 % del precio por kg
            if (isset($it['importe']) && $pu > 0) {
                $imp = (float)$it['importe'];
                if (abs($imp - $pu * $cant) > max(1, $pu * $cant * 0.02)) error_api('La etiqueta de balanza no coincide con el precio');
                $pu = $imp / $cant;
            }
            if ($pu <= 0) error_api('"' . ($d['nombre'] ?? '') . '" no tiene precio. Llamá al cajero.');
            $sub = round($pu * $cant, 2);
            $total += $sub;
            $lineas[] = ['repuesto_id' => $id, 'cantidad' => $cant, 'precio_unitario' => $pu, 'nombre' => mb_substr((string)($d['nombre'] ?? ''), 0, 120)];
            $pesable = floor($cant) != $cant;
            $items[] = ['title' => mb_substr((string)($d['nombre'] ?? 'Producto'), 0, 120),
                        'unit_price' => mp_dinero($pesable ? $sub : $pu), 'quantity' => $pesable ? 1 : (int)$cant,
                        'unit_measure' => 'unit', 'external_code' => mb_substr((string)($d['codigo_barras'] ?: $id), 0, 40)];
        }
        if (!$items) error_api('El carrito está vacío');
        // Promociones del día (2x1, 2da unidad, combos): se fijan al crear el cobro
        require_once __DIR__ . '/promos.php';
        $promo = promo_aplicar($lineas);
        $total = round($total - $promo['descuento'], 2);
        if ($promo['descuento'] > 0) $items = [['title' => 'Compra (' . count($lineas) . ' productos, con promociones)', 'unit_price' => mp_dinero($total), 'quantity' => 1, 'unit_measure' => 'unit', 'external_code' => 'PROMO']];
        $ref = 'AC' . date('ymdHis') . strtoupper(bin2hex(random_bytes(3)));
        $conTarjeta = ($p['medio'] ?? '') === 'tarjeta';
        if ($conTarjeta) {
            // Cobro con tarjeta: la orden va al posnet Point de la cabina; el cliente paga ahí (chip, contactless o banda)
            $term = (string)ajuste_leer('mp_point_terminal');
            if ($term === '') error_api('El cobro con tarjeta no está configurado. Llamá al personal.');
            $orden = mp_pedido('POST', '/v1/orders', [
                'type' => 'point', 'external_reference' => $ref, 'expiration_time' => 'PT3M',
                'description' => 'Compra en ' . (ajuste_leer('mp_sucursal_nombre') ?: 'el comercio'),
                'transactions' => ['payments' => [['amount' => mp_dinero($total)]]],
                'config' => ['point' => ['terminal_id' => $term, 'print_on_terminal' => 'no_ticket']],
            ]);
            if (empty($orden['id'])) error_api('Mercado Pago no mandó el cobro al posnet');
            crear('Autocobro', ['order_id' => $orden['id'], 'referencia' => $ref, 'estado' => 'pendiente', 'total' => $total, 'lineas' => $lineas, 'promo' => $promo, 'medio' => 'tarjeta',
                'cliente_id' => $cliente['id'] ?? null, 'cliente_nombre' => $cliente['nombre'] ?? null, 'cliente_dni' => $cliente['dni'] ?? null], $u);
            responder(['order_id' => $orden['id'], 'tipo' => 'point', 'total' => $total, 'promos' => $promo['detalle'], 'descuento_promos' => $promo['descuento']]);
        }
        $orden = mp_pedido('POST', '/v1/orders', [
            'type' => 'qr', 'total_amount' => mp_dinero($total), 'external_reference' => $ref, 'expiration_time' => 'PT10M',
            'description' => 'Compra en ' . (ajuste_leer('mp_sucursal_nombre') ?: 'el comercio'),
            'config' => ['qr' => ['external_pos_id' => $caja, 'mode' => 'dynamic']],
            'transactions' => ['payments' => [['amount' => mp_dinero($total)]]],
            'items' => $items,
        ]);
        $qr = (string)($orden['type_response']['qr_data'] ?? ($orden['qr_data'] ?? ''));
        if ($qr === '' || empty($orden['id'])) error_api('Mercado Pago no devolvió el QR');
        crear('Autocobro', ['order_id' => $orden['id'], 'referencia' => $ref, 'estado' => 'pendiente', 'total' => $total, 'lineas' => $lineas, 'promo' => $promo,
            'cliente_id' => $cliente['id'] ?? null, 'cliente_nombre' => $cliente['nombre'] ?? null, 'cliente_dni' => $cliente['dni'] ?? null], $u);
        responder(['order_id' => $orden['id'], 'qr_data' => $qr, 'total' => $total, 'promos' => $promo['detalle'], 'descuento_promos' => $promo['descuento']]);
    }

    // ---- Consultar el cobro. Si está pagado, registra la venta (una sola vez)
    if ($nombre === 'mpEstadoOrden') {
        $oid = preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['order_id'] ?? ''));
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Autocobro'");
        $st->execute();
        $reg = null;
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['order_id'] ?? '') === $oid) { $reg = ['id' => $f['id'], 'd' => $d]; break; } }
        if (!$reg) error_api('Cobro no encontrado', 404);
        if ($reg['d']['estado'] === 'pagado') responder(['estado' => 'pagado', 'total' => $reg['d']['total'], 'puntos' => $reg['d']['puntos'] ?? null, 'medio' => $reg['d']['medio_caja'] ?? null, 'venta_id' => $reg['d']['venta_id'] ?? '']);
        $o = mp_pedido('GET', '/v1/orders/' . $oid);
        // Un solo registro por cobro aunque dos pantallas pregunten a la vez
        $lock = fopen(sys_get_temp_dir() . '/infinosky-mp-' . $oid . '.lock', 'c');
        if ($lock) flock($lock, LOCK_EX);
        $f2 = obtener_fila('Autocobro', $reg['id']);
        $d2 = json_decode($f2['datos'] ?? '{}', true) ?: [];
        if (($d2['estado'] ?? '') === 'pagado') responder(['estado' => 'pagado', 'total' => $reg['d']['total'], 'puntos' => $d2['puntos'] ?? null, 'medio' => $d2['medio_caja'] ?? null, 'venta_id' => $d2['venta_id'] ?? '']);
        $estado = (string)($o['status'] ?? '');
        if ($estado === 'processed') {
            // Tarjeta: débito o crédito según lo que informa Mercado Pago
            $tarj = ($reg['d']['medio'] ?? '') === 'tarjeta';
            $tipoPago = (string)($o['transactions']['payments'][0]['payment_method']['type'] ?? '');
            $medioCaja = !$tarj ? 'mercadopago' : ($tipoPago === 'debit_card' || $tipoPago === 'prepaid_card' ? 'debito' : ($tipoPago === 'credit_card' ? 'credito' : 'tarjeta'));
            $GLOBALS['__promo_fija'] = (array)($reg['d']['promo'] ?? ['descuento' => 0, 'detalle' => [], 'por_linea' => []]);
            $rv = stock_salida_ejecutar(['items' => $reg['d']['lineas'], 'tipo' => 'venta_mostrador', 'fecha' => date('Y-m-d'), 'caja' => true,
                'cliente_nombre' => !empty($reg['d']['cliente_nombre']) ? 'Autocobro — ' . $reg['d']['cliente_nombre'] : 'Autocobro', 'cliente_dni' => (string)($reg['d']['cliente_dni'] ?? ''),
                'cuenta_nombre' => (string)($reg['d']['cliente_nombre'] ?? ''),
                'medio_pago' => $medioCaja, 'concepto_prefijo' => $tarj ? 'Autocobro tarjeta: ' : 'Autocobro QR: ',
                'pagos' => [['medio' => $medioCaja, 'monto' => $reg['d']['total']]]], $u);
            unset($GLOBALS['__promo_fija']);
            $pts = !empty($rv['puntos']['ganados']) ? ['ganados' => $rv['puntos']['ganados'], 'total' => $rv['puntos']['total']] : null;
            actualizar('Autocobro', $reg['id'], ['estado' => 'pagado', 'pagado_en' => date('c'), 'puntos' => $pts, 'medio_caja' => $medioCaja, 'venta_id' => (string)($rv['salidas'][0]['venta_id'] ?? '')], $u);
            responder(['estado' => 'pagado', 'total' => $reg['d']['total'], 'puntos' => $pts, 'medio' => $medioCaja, 'venta_id' => (string)($rv['salidas'][0]['venta_id'] ?? '')]);
        }
        if (in_array($estado, ['canceled', 'expired', 'refunded', 'failed'], true)) {
            actualizar('Autocobro', $reg['id'], ['estado' => $estado], $u);
            responder(['estado' => $estado]);
        }
        responder(['estado' => 'esperando', 'en_posnet' => $estado === 'at_terminal']);
    }

    if ($nombre === 'mpCancelarOrden') {
        $oid = preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['order_id'] ?? ''));
        // si ya venció o se pagó, no pasa nada; si está en el posnet, se pide la cancelación igual
        mp_pedido('POST', '/v1/orders/' . $oid . '/cancel', [], null, true, ['x-allow-cancelable-status: at_terminal']);
        responder(['ok' => true]);
    }

    // ---- Salir del kiosco: pide el PIN del dueño (el de la papelera), así un cliente no puede entrar al sistema
    if ($nombre === 'mpSalirKiosco') {
        // se lee directo de la base: el PIN nunca viaja hacia la pantalla
        $fila = db()->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetchColumn();
        $pin = (string)((json_decode((string)$fila, true) ?: [])['pin_eliminados'] ?? '');
        if ($pin === '') responder(['ok' => true, 'sin_pin' => true]);
        ip_frenar('pin', 5, 600); // 5 intentos equivocados → 10 minutos sin poder probar
        if (!hash_equals($pin, preg_replace('/\D/', '', (string)($p['pin'] ?? '')))) { ip_falla('pin', 600); sleep(2); error_api('PIN incorrecto'); }
        ip_limpiar('pin');
        responder(['ok' => true]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
