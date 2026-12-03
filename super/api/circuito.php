<?php
// ============================================================
//  Circuito del mostrador:
//  Presupuesto aceptado → Encargue → Concretado → Venta
//  (descuenta stock si lo hay, registra el cobro o lo pasa a cuenta corriente,
//   y queda en el historial del cliente y en los reportes)
// ============================================================

require_once __DIR__ . '/pagos.php';

function circ_datos(string $entidad, string $id): array {
    $f = obtener_fila($entidad, $id);
    if (!$f) error_api('No se encontró el registro', 404);
    $d = json_decode($f['datos'], true) ?: []; $d['id'] = $id; $d['created_date'] = $f['created_date'];
    return $d;
}

function funcion_circuito(string $nombre, array $p, array $u): void {
    // El cliente aceptó el presupuesto: queda como encargue (con todos sus artículos)
    if ($nombre === 'stockPresupuestoAceptar') {
        $pr = circ_datos('Presupuesto', (string)($p['id'] ?? ''));
        if (!empty($pr['encargue_id']) && obtener_fila('Encargue', (string)$pr['encargue_id'])) {
            actualizar('Presupuesto', $pr['id'], ['estado' => 'aceptado'], $u);
            responder(['ok' => true, 'encargue_id' => $pr['encargue_id'], 'ya_estaba' => true]);
        }
        $items = array_values(array_filter((array)($pr['items'] ?? []), 'is_array'));
        // ¿hay stock de cada artículo? (para saber qué hay que pedir)
        foreach ($items as &$it) {
            $it['en_stock'] = false;
            if (!empty($it['repuesto_id']) && ($rf = obtener_fila('Repuesto', (string)$it['repuesto_id']))) {
                $rd = json_decode($rf['datos'], true) ?: [];
                $it['en_stock'] = (float)($rd['cantidad'] ?? 0) >= (float)($it['cantidad'] ?? 1);
            }
        }
        unset($it);
        $faltan = count(array_filter($items, fn($i) => !$i['en_stock']));
        $nro = str_pad((string)(int)($pr['numero'] ?? 0), 6, '0', STR_PAD_LEFT);
        $texto = 'Presupuesto N° ' . $nro . ': ' . implode(', ', array_map(fn($i) => ((float)($i['cantidad'] ?? 1) != 1 ? (float)$i['cantidad'] . ' × ' : '') . ($i['descripcion'] ?? ''), $items));
        $enc = crear('Encargue', [
            'texto' => mb_substr($texto, 0, 600), 'items' => $items, 'total' => (float)($pr['total'] ?? 0), 'descuento' => (float)($pr['descuento'] ?? 0),
            'cliente' => $pr['cliente'] ?? '', 'telefono' => $pr['telefono'] ?? '', 'vehiculo' => $pr['vehiculo'] ?? '',
            'cliente_id' => $pr['cliente_id'] ?? '', 'vehiculo_cliente_id' => $pr['vehiculo_cliente_id'] ?? '', 'patente' => $pr['patente'] ?? '', 'chasis' => $pr['chasis'] ?? '',
            'presupuesto_id' => $pr['id'], 'presupuesto_numero' => (int)($pr['numero'] ?? 0), 'cantidad' => 1, 'sena' => 0,
            'nota' => $faltan ? "Hay que pedir $faltan " . ($faltan === 1 ? 'artículo' : 'artículos') : 'Todo en stock: listo para entregar',
            'estado' => 'pendiente', 'pedido_proveedor' => false, 'anotado_por' => ($u['full_name'] ?: $u['email']) . ' (presupuesto aceptado)',
        ], $u);
        actualizar('Presupuesto', $pr['id'], ['estado' => 'aceptado', 'encargue_id' => $enc['id'], 'aceptado_fecha' => ahora()], $u);
        responder(['ok' => true, 'encargue_id' => $enc['id'], 'faltan' => $faltan]);
    }

    // Seña que deja el cliente: entra a la caja ese día
    if ($nombre === 'stockEncargueSena') {
        $e = circ_datos('Encargue', (string)($p['id'] ?? ''));
        $monto = (float)($p['monto'] ?? 0);
        if ($monto <= 0) error_api('Poné el monto de la seña');
        $medio = in_array($p['medio_pago'] ?? '', ['efectivo', 'transferencia', 'tarjeta', 'cheque'], true) ? $p['medio_pago'] : 'efectivo';
        crear('Movimiento', ['tipo' => 'ingreso', 'concepto' => 'Seña encargue' . (!empty($e['cliente']) ? ' — ' . $e['cliente'] : '') . ': ' . mb_substr((string)($e['texto'] ?? ''), 0, 80),
            'monto' => $monto, 'fecha' => date('Y-m-d'), 'categoria' => 'sena', 'medio_pago' => $medio, 'negocio' => 'repuestos', 'encargue_id' => $e['id']], $u);
        responder(['ok' => true, 'encargue' => actualizar('Encargue', $e['id'], ['sena' => (float)($e['sena'] ?? 0) + $monto, 'sena_registrada' => (float)($e['sena_registrada'] ?? 0) + $monto], $u)]);
    }

    // Se concretó: se registra la venta
    if ($nombre === 'stockConcretarEncargue') {
        $e = circ_datos('Encargue', (string)($p['id'] ?? ''));
        if (!empty($e['concretado'])) error_api('Este encargue ya se registró como venta');
        $fecha = date('Y-m-d');
        $items = array_values(array_filter((array)($e['items'] ?? []), 'is_array'));
        // encargue escrito a mano (sin artículos del presupuesto): un solo renglón con el monto que se cobra
        if (!$items) {
            $m = (float)($p['monto'] ?? 0);
            if ($m <= 0) error_api('Poné cuánto se cobró');
            $items = [['repuesto_id' => (string)($p['repuesto_id'] ?? ''), 'descripcion' => (string)($e['texto'] ?? 'Encargue'), 'cantidad' => (float)($e['cantidad'] ?? 1) ?: 1, 'precio_unitario' => $m / ((float)($e['cantidad'] ?? 1) ?: 1)]];
        }
        $cliente = (string)($e['cliente'] ?? '');
        // total y forma de pago (uno solo o mixto), antes de tocar nada
        $tot0 = 0; foreach ($items as $it) $tot0 += ((float)($it['precio_unitario'] ?? 0)) * ((float)($it['cantidad'] ?? 1) ?: 1);
        $total = $tot0 * (1 - (float)($e['descuento'] ?? 0) / 100);
        $sena = (float)($e['sena_registrada'] ?? 0); // la seña que ya entró a la caja
        $resto = max(0, $total - $sena);
        $pagos = pagos_leer($p, $resto);
        $medio = pagos_medio_texto($pagos ?: [['medio' => 'efectivo', 'monto' => 0]]);
        $pdo = db(); $pdo->beginTransaction();
        $sinStock = 0;
        foreach ($items as $it) {
            $cant = (float)($it['cantidad'] ?? 1) ?: 1;
            $pu = (float)($it['precio_unitario'] ?? 0);
            $rid = (string)($it['repuesto_id'] ?? '');
            $rd = [];
            if ($rid !== '' && ($rf = obtener_fila('Repuesto', $rid))) {
                $rd = json_decode($rf['datos'], true) ?: [];
                // si está en stock se descuenta; si vino directo del proveedor (sin ingresarlo), se vende igual
                if ((float)($rd['cantidad'] ?? 0) >= $cant) mover_stock($rid, -$cant, $u, 'venta', 'Venta encargue' . ($cliente !== '' ? ' — ' . $cliente : ''));
                else $sinStock++;
            }
            crear('SalidaRepuesto', [
                'repuesto_id' => $rid, 'repuesto_nombre' => trim((!empty($it['codigo']) ? $it['codigo'] . ' - ' : '') . ($it['descripcion'] ?? '')), 'cantidad' => $cant, 'tipo' => 'venta_mostrador',
                'precio_unitario' => $pu, 'monto_total' => $pu * $cant, 'fecha' => $fecha, 'costo_unitario' => (float)($rd['precio_costo'] ?? 0),
                'cliente_nombre' => $cliente, 'telefono' => $e['telefono'] ?? '', 'cliente_id' => $e['cliente_id'] ?? '', 'vehiculo_cliente_id' => $e['vehiculo_cliente_id'] ?? '',
                'medio_pago' => $medio, 'encargue_id' => $e['id'], 'presupuesto_id' => $e['presupuesto_id'] ?? '', 'venta_id' => $e['id'], 'pagos' => $pagos, 'venta_total' => $total, 'vehiculo' => $e['vehiculo'] ?? '',
            ], $u);
        }
        $desc = mb_substr((string)($e['texto'] ?? ''), 0, 90) . ($cliente !== '' ? ' — ' . $cliente : '');
        $reg = pagos_registrar($pagos, ['concepto' => 'Venta repuesto (encargue): ' . $desc . ($sena > 0 ? ' (descontada la seña)' : ''), 'fecha' => $fecha,
            'categoria' => 'venta_repuesto', 'negocio' => 'repuestos', 'encargue_id' => $e['id']], $cliente, (string)($e['telefono'] ?? ''), $u);
        actualizar('Encargue', $e['id'], ['estado' => 'resuelto', 'concretado' => true, 'venta_total' => $total, 'venta_medio' => $medio, 'venta_pagos' => $pagos, 'venta_fecha' => $fecha,
            'resuelto_por' => $u['full_name'] ?: $u['email'], 'fecha_resuelto' => ahora()], $u);
        if (!empty($e['presupuesto_id']) && obtener_fila('Presupuesto', (string)$e['presupuesto_id'])) actualizar('Presupuesto', (string)$e['presupuesto_id'], ['estado' => 'aceptado', 'concretado' => true, 'venta_fecha' => $fecha], $u);
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'total' => $total, 'cobrado_ahora' => $reg['a_caja'], 'a_cuenta' => $reg['a_cuenta'], 'sena' => $sena, 'sin_stock' => $sinStock, 'detalle' => pagos_detalle($pagos)]);
    }

    // Venta directa desde la ficha del cliente: varios artículos (del stock o del catálogo) y la forma de pago
    if ($nombre === 'stockVentaCliente') {
        $cliente = trim((string)($p['cliente'] ?? '')) ?: 'Consumidor final';
        $items = [];
        foreach ((array)($p['items'] ?? []) as $it) {
            if (!is_array($it)) continue;
            $cant = (float)($it['cantidad'] ?? 1); $pu = (float)($it['precio_unitario'] ?? 0);
            $desc = trim((string)($it['descripcion'] ?? ''));
            if ($cant <= 0 || ($desc === '' && empty($it['repuesto_id']))) continue;
            $items[] = ['repuesto_id' => (string)($it['repuesto_id'] ?? ''), 'codigo' => trim((string)($it['codigo'] ?? '')), 'descripcion' => $desc, 'cantidad' => $cant, 'precio_unitario' => $pu];
        }
        if (!$items) error_api('Agregá al menos un artículo');
        $sub = 0; foreach ($items as $it) $sub += $it['precio_unitario'] * $it['cantidad'];
        $desc = max(0, min(100, (float)($p['descuento'] ?? 0)));
        $total = round($sub * (1 - $desc / 100), 2);
        if ($total <= 0) error_api('El total de la venta es $ 0: revisá los precios');
        $pagos = pagos_leer($p, $total);
        $medio = pagos_medio_texto($pagos);
        $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d');
        $tel = (string)($p['telefono'] ?? '');
        $vinc = ['cliente' => $cliente, 'telefono' => $tel, 'cliente_dni' => (string)($p['cliente_dni'] ?? ''), 'cliente_id' => (string)($p['cliente_id'] ?? ''), 'vehiculo' => (string)($p['vehiculo'] ?? ''),
                 'vehiculo_cliente_id' => (string)($p['vehiculo_cliente_id'] ?? ''), 'patente' => (string)($p['patente'] ?? ''), 'chasis' => (string)($p['chasis'] ?? ''), 'motor' => (string)($p['motor'] ?? ''),
                 'auto_marca' => (string)($p['auto_marca'] ?? ''), 'auto_modelo' => (string)($p['auto_modelo'] ?? ''), 'auto_anio' => (string)($p['auto_anio'] ?? '')];
        require_once __DIR__ . '/clientes.php';
        $vinc = cli_vincular('SalidaRepuesto', $vinc, $u);
        $pdo = db(); $pdo->beginTransaction();
        $sinStock = 0; $factor = $sub > 0 ? $total / $sub : 1; $lineas = []; $ventaId = nuevo_id();
        foreach ($items as $it) {
            $rd = [];
            if ($it['repuesto_id'] !== '' && ($rf = obtener_fila('Repuesto', $it['repuesto_id']))) {
                $rd = json_decode($rf['datos'], true) ?: [];
                if ((float)($rd['cantidad'] ?? 0) >= $it['cantidad']) mover_stock($it['repuesto_id'], -$it['cantidad'], $u, 'venta', 'Venta — ' . $cliente);
                else $sinStock++;
                if ($it['codigo'] === '') $it['codigo'] = (string)($rd['codigo'] ?? '');
                if ($it['descripcion'] === '') $it['descripcion'] = (string)($rd['nombre'] ?? '');
            }
            $pu = round($it['precio_unitario'] * $factor, 2);
            $nom = trim(($it['codigo'] !== '' ? $it['codigo'] . ' - ' : '') . $it['descripcion']);
            crear('SalidaRepuesto', [
                'repuesto_id' => $it['repuesto_id'], 'repuesto_nombre' => $nom, 'cantidad' => $it['cantidad'], 'tipo' => 'venta_mostrador',
                'precio_unitario' => $pu, 'monto_total' => round($pu * $it['cantidad'], 2), 'fecha' => $fecha, 'costo_unitario' => (float)($rd['precio_costo'] ?? 0),
                'cliente_nombre' => $cliente, 'cliente_dni' => (string)($p['cliente_dni'] ?? ''), 'telefono' => $tel, 'cliente_id' => $vinc['cliente_id'] ?? '', 'vehiculo_cliente_id' => $vinc['vehiculo_cliente_id'] ?? '', 'vehiculo' => $vinc['vehiculo'] ?? '',
                'medio_pago' => $medio, 'venta_id' => $ventaId, 'pagos' => $pagos, 'venta_total' => $total,
            ], $u);
            $lineas[] = ((float)$it['cantidad'] != 1 ? (float)$it['cantidad'] . ' × ' : '') . $nom;
        }
        $reg = pagos_registrar($pagos, ['concepto' => 'Venta repuestos — ' . $cliente . ': ' . mb_substr(implode(', ', $lineas), 0, 120), 'fecha' => $fecha,
            'categoria' => 'venta_repuesto', 'negocio' => 'repuestos'], $cliente, $tel, $u);
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'total' => $total, 'cobrado_ahora' => $reg['a_caja'], 'a_cuenta' => $reg['a_cuenta'], 'sin_stock' => $sinStock, 'detalle' => pagos_detalle($pagos), 'lineas' => $lineas, 'id' => $ventaId, 'cliente_id' => $vinc['cliente_id'] ?? '']);
    }

    // Listado de ventas del mostrador: a quién se le vendió, qué, cuánto, cómo pagó y quién la hizo
    if ($nombre === 'stockVentasLista') {
        require_once __DIR__ . '/sucursales.php';
        $desde = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['desde'] ?? '')) ? $p['desde'] : date('Y-m-d', strtotime('-30 days'));
        $hasta = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['hasta'] ?? '')) ? $p['hasta'] : date('Y-m-d');
        $q = function_exists('rep_txt') ? rep_txt((string)($p['q'] ?? '')) : mb_strtolower(trim((string)($p['q'] ?? '')));
        $verCosto = ve_ganancias($u);
        $nombres = [];
        foreach (db()->query('SELECT id, email, full_name FROM nf_usuarios') as $x) $nombres[$x['id']] = trim((string)$x['full_name']) ?: $x['email'];
        $st = db()->prepare("SELECT id, datos, created_date, created_by_id, created_by FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND created_date >= ? ORDER BY created_date DESC");
        $st->execute([date('Y-m-d', strtotime($desde . ' -60 days'))]);
        $grupos = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            if (!in_array($d['tipo'] ?? '', ['venta_mostrador', 'venta_anulada'], true)) continue;
            if (!suc_coincide($d)) continue; // varias sucursales: la que se está viendo
            $fe = (string)($d['fecha'] ?? substr($f['created_date'], 0, 10));
            if ($fe < $desde || $fe > $hasta) continue;
            $cli = trim((string)($d['cliente_nombre'] ?? '')) ?: 'Consumidor final';
            $k = (string)($d['venta_id'] ?? '') ?: ((string)($d['encargue_id'] ?? '') ?: $cli . '|' . $fe . '|' . substr((string)$f['created_date'], 0, 16) . '|' . ($d['medio_pago'] ?? ''));
            if (!isset($grupos[$k])) $grupos[$k] = ['id' => $k, 'fecha' => $fe, 'hora' => substr((string)$f['created_date'], 11, 5), 'cliente' => $cli, 'cliente_id' => (string)($d['cliente_id'] ?? ''),
                'telefono' => (string)($d['telefono'] ?? ''), 'dni' => (string)($d['cliente_dni'] ?? ''), 'vehiculo' => (string)($d['vehiculo'] ?? ''), 'medio_pago' => (string)($d['medio_pago'] ?? ''),
                'pagos' => is_array($d['pagos'] ?? null) ? $d['pagos'] : [], 'vendedor' => $nombres[$f['created_by_id']] ?? (string)$f['created_by'], 'items' => [], 'total' => 0, 'costo' => 0, 'gan' => 0, 'sin_costo' => 0, 'encargue' => !empty($d['encargue_id']),
                'venta_id' => (string)($d['venta_id'] ?? ''), 'anulada' => ($d['tipo'] ?? '') === 'venta_anulada', 'anulada_motivo' => (string)($d['anulada_motivo'] ?? '')];
            $g = &$grupos[$k];
            $g['items'][] = ['nombre' => (string)($d['repuesto_nombre'] ?? ''), 'cantidad' => (float)($d['cantidad'] ?? 1), 'precio_unitario' => (float)($d['precio_unitario'] ?? 0), 'monto' => (float)($d['monto_total'] ?? 0)];
            $g['total'] += (float)($d['monto_total'] ?? 0);
            $cu = (float)($d['costo_unitario'] ?? 0) * (float)($d['cantidad'] ?? 1);
            $g['costo'] += $cu;
            // la ganancia solo se cuenta en los artículos que tienen costo (lo escrito a mano no lo tiene)
            if ($cu > 0) $g['gan'] += (float)($d['monto_total'] ?? 0) - $cu; else $g['sin_costo']++;
            if ($g['hora'] > substr((string)$f['created_date'], 11, 5)) $g['hora'] = substr((string)$f['created_date'], 11, 5);
            unset($g);
        }
        $out = []; $tot = 0; $gan = 0; $porMedio = [];
        foreach ($grupos as $g) {
            $g['total'] = round($g['total'], 2);
            if ($q !== '') {
                $txt = ' ' . (function_exists('rep_txt') ? rep_txt($g['cliente'] . ' ' . $g['telefono'] . ' ' . $g['dni'] . ' ' . $g['vehiculo'] . ' ' . $g['vendedor'] . ' ' . implode(' ', array_column($g['items'], 'nombre'))) : '');
                $ok = true; foreach (explode(' ', $q) as $w) if ($w !== '' && !str_contains($txt, ' ' . $w) && !str_contains($txt, $w)) { $ok = false; break; }
                if (!$ok) continue;
            }
            if ($g['anulada']) { unset($g['gan'], $g['costo'], $g['sin_costo']); $out[] = $g; continue; }
            $tot += $g['total'];
            $pg = $g['pagos'] ?: [['medio' => $g['medio_pago'] ?: 'efectivo', 'monto' => $g['total']]];
            foreach ($pg as $x) $porMedio[$x['medio']] = ($porMedio[$x['medio']] ?? 0) + (float)$x['monto'];
            $g['pagos'] = $pg;
            if ($verCosto) { $g['ganancia'] = $g['costo'] > 0 ? round($g['gan'], 2) : null; $gan += $g['ganancia'] ?? 0; } else unset($g['costo'], $g['sin_costo']);
            unset($g['gan']);
            $out[] = $g;
        }
        usort($out, fn($a, $b) => strcmp($b['fecha'] . $b['hora'], $a['fecha'] . $a['hora']));
        $validas = count(array_filter($out, fn($g) => empty($g['anulada'])));
        responder(['ventas' => array_slice($out, 0, 500), 'cantidad' => $validas, 'total' => round($tot, 2), 'por_medio' => $porMedio, 'ganancia' => $verCosto ? round($gan, 2) : null, 'desde' => $desde, 'hasta' => $hasta]);
    }

    // Cuenta corriente (fiados): cobrar (entra a la caja con su medio), fiar (suma) o corregir el saldo. Todo queda en su historial.
    if ($nombre === 'ccMovimiento') {
        $f = obtener_fila('CuentaCorriente', (string)($p['id'] ?? ''));
        if (!$f) error_api('No se encontró la cuenta corriente');
        $cc = json_decode($f['datos'], true) ?: []; $cc['id'] = $f['id'];
        $tipo = (string)($p['tipo'] ?? '');
        $saldo = round((float)($cc['saldo'] ?? 0), 2);
        $cliente = trim((string)($cc['cliente_nombre'] ?? ''));
        $negocio = in_array($cc['negocio'] ?? '', ['agencia', 'repuestos'], true) ? $cc['negocio'] : 'repuestos';
        $detalle = trim((string)($p['detalle'] ?? ''));
        $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d');
        $pdo = db(); $pdo->beginTransaction();
        if ($tipo === 'cobro') {
            $monto = round((float)($p['monto'] ?? 0), 2);
            if ($monto <= 0) error_api('Poné cuánto paga');
            if ($monto > $saldo + 0.5) error_api('Debe ' . '$ ' . number_format($saldo, 0, ',', '.') . ': no se le puede cobrar más que eso');
            $pagos = pagos_leer($p, $monto, false);
            pagos_registrar($pagos, ['concepto' => 'Cobro cuenta corriente — ' . $cliente . ($detalle !== '' ? ': ' . $detalle : ''), 'fecha' => $fecha,
                'categoria' => 'cobro_cuenta_corriente', 'negocio' => $negocio, 'cuenta_corriente_id' => $cc['id']], $cliente, (string)($cc['telefono'] ?? ''), $u);
            $nuevo = round($saldo - $monto, 2);
            actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => cc_historial($cc, 'cobro', $monto, $nuevo, $detalle ?: 'Pago', pagos_detalle($pagos), $u)], $u);
            // Lo fiado suma puntos recién cuando se paga
            require_once __DIR__ . '/cuentacliente.php';
            $pc = pts_conf();
            if ($pc['activo'] && ($g = (int)floor($monto / $pc['cada'])) > 0 && ($c2 = cta_fila($cc['id']))) { pts_mover($c2, $g, 'suma', 'Pago de fiado de $ ' . number_format($monto, 0, ',', '.'), $u); cta_guardar($c2); }
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $nuevo, 'cobrado' => $monto, 'detalle' => pagos_detalle($pagos)]);
        }
        if ($tipo === 'fiado') {
            $monto = round((float)($p['monto'] ?? 0), 2);
            if ($monto <= 0) error_api('Poné cuánto se fía');
            if ($detalle === '') error_api('Escribí qué se llevó (ej: 2 filtros de aceite)');
            $nuevo = round($saldo + $monto, 2);
            actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => cc_historial($cc, 'fiado', $monto, $nuevo, $detalle, '', $u, (string)($p['rubro'] ?? ''))], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $nuevo]);
        }
        // Modificar un renglón de lo que se fió (código mal puesto, otro repuesto, otro monto). Queda anotado qué decía antes y quién lo cambió.
        if ($tipo === 'modificar') {
            $h = is_array($cc['movimientos'] ?? null) ? $cc['movimientos'] : [];
            $i = (int)($p['indice'] ?? -1);
            if (!isset($h[$i])) error_api('No encontré ese renglón. Actualizá la pantalla.');
            $m = $h[$i]; $t = (string)($m['tipo'] ?? '');
            if (!in_array($t, ['fiado', 'detalle', 'inicial'], true)) error_api('Ese renglón no se puede modificar acá (los pagos se corrigen desde la caja)');
            $txt = trim((string)($p['detalle'] ?? ''));
            if ($txt === '') error_api('Escribí qué se llevó');
            $viejo = round((float)($m['monto'] ?? 0), 2);
            $nuevoMonto = array_key_exists('monto', $p) && $p['monto'] !== '' && $p['monto'] !== null ? round((float)$p['monto'], 2) : $viejo;
            $dev = round((float)($m['devuelto'] ?? 0), 2);
            if ($nuevoMonto <= 0) error_api('El monto tiene que ser mayor a cero. Si lo devolvió, usá "Lo devolvió".');
            if ($nuevoMonto < $dev - 0.5) error_api('De este renglón ya se devolvió $ ' . number_format($dev, 0, ',', '.') . ': el monto no puede ser menor');
            $dif = round($nuevoMonto - $viejo, 2);
            if (abs($dif) >= 0.01 && !es_admin($u)) error_api('Solo el dueño puede cambiar el monto. Vos podés corregir el detalle.', 403);
            $r = (string)($p['rubro'] ?? ($m['rubro'] ?? ''));
            $antes = ['detalle' => (string)($m['detalle'] ?? ''), 'monto' => $viejo, 'rubro' => (string)($m['rubro'] ?? '')];
            $m['detalle'] = mb_substr($txt, 0, 160);
            if (isset(CC_RUBROS[$r])) $m['rubro'] = $r; elseif ($r === '') unset($m['rubro']);
            $m['monto'] = $nuevoMonto;
            $m['modificado'] = ['fecha' => date('Y-m-d'), 'hora' => date('H:i'), 'por' => trim((string)($u['full_name'] ?? '')) ?: (string)($u['email'] ?? ''), 'antes' => $antes];
            $h[$i] = $m;
            $nuevo = $saldo;
            if (abs($dif) >= 0.01 && $t !== 'detalle') {
                $nuevo = round($saldo + $dif, 2);
                if ($nuevo < -0.5) error_api('Con ese monto le quedaría saldo a favor: ya pagó más de lo que debería. Si hay que devolverle plata, hacelo desde la caja.');
                for ($j = $i; $j < count($h); $j++) if (isset($h[$j]['saldo'])) $h[$j]['saldo'] = round((float)$h[$j]['saldo'] + $dif, 2);
            }
            $cc2 = $cc; $cc2['movimientos'] = $h; $cc2['saldo'] = $nuevo;
            if ($t === 'detalle' && $dif > 0.5 && cc_sin_detallar($cc) < $dif - 0.5) error_api('Los detalles sumarían más de lo que debe. Revisá el monto.');
            actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => $h], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $nuevo, 'sin_detallar' => cc_sin_detallar($cc2)]);
        }
        // Lo devolvió (no le anduvo, no era): sale de lo que debe. El renglón queda marcado y se anota la devolución.
        if ($tipo === 'devolucion') {
            $h = is_array($cc['movimientos'] ?? null) ? $cc['movimientos'] : [];
            $i = (int)($p['indice'] ?? -1);
            if (!isset($h[$i])) error_api('No encontré ese renglón. Actualizá la pantalla.');
            $m = $h[$i];
            if (!in_array((string)($m['tipo'] ?? ''), ['fiado', 'detalle', 'inicial'], true)) error_api('Solo se puede devolver algo que se fió');
            $resta = round((float)($m['monto'] ?? 0) - (float)($m['devuelto'] ?? 0), 2);
            if ($resta <= 0.009) error_api('Ese renglón ya está devuelto entero');
            $monto = array_key_exists('monto', $p) && $p['monto'] !== '' && $p['monto'] !== null ? round((float)$p['monto'], 2) : $resta;
            if ($monto <= 0) error_api('Poné cuánto se descuenta');
            if ($monto > $resta + 0.5) error_api('De ese renglón quedan $ ' . number_format($resta, 0, ',', '.') . ' para devolver');
            $monto = min($monto, $resta);
            if ($monto > $saldo + 0.5) error_api('Debe $ ' . number_format($saldo, 0, ',', '.') . ': ese repuesto ya lo había pagado. Si hay que devolverle la plata, cargalo como egreso en la caja.');
            $monto = min($monto, $saldo);
            $h[$i]['devuelto'] = round((float)($m['devuelto'] ?? 0) + $monto, 2);
            $nuevo = round($saldo - $monto, 2);
            $cc['movimientos'] = $h;
            $motivo = trim((string)($p['motivo'] ?? ''));
            $h = cc_historial($cc, 'devolucion', $monto, $nuevo, 'Devolvió: ' . (string)($m['detalle'] ?? '') . ($motivo !== '' ? ' (' . $motivo . ')' : ''), '', $u, (string)($m['rubro'] ?? ''), $fecha);
            actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => $h], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $nuevo, 'devuelto' => $monto]);
        }
        // Corregir el detalle o el rubro de un renglón del historial (no cambia montos)
        if ($tipo === 'editar_detalle') {
            if (!es_admin($u)) error_api('Solo el dueño puede corregir el historial', 403);
            $i = (int)($p['indice'] ?? -1);
            $h = is_array($cc['movimientos'] ?? null) ? $cc['movimientos'] : [];
            if (!isset($h[$i])) error_api('No encontré ese renglón. Actualizá la pantalla.');
            $txt = trim((string)($p['detalle'] ?? ''));
            if ($txt === '') error_api('El detalle no puede quedar vacío');
            $h[$i]['detalle'] = mb_substr($txt, 0, 160);
            $r = (string)($p['rubro'] ?? '');
            if (isset(CC_RUBROS[$r])) $h[$i]['rubro'] = $r; elseif ($r === '') unset($h[$i]['rubro']);
            actualizar('CuentaCorriente', $cc['id'], ['movimientos' => $h], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true]);
        }
        // Detallar lo que ya debía (cuentas cargadas a mano con el total): no cambia el saldo, solo dice de qué es
        if ($tipo === 'detallar') {
            $rs = array_values(array_filter((array)($p['renglones'] ?? []), 'is_array'));
            if (!$rs) error_api('Agregá al menos un renglón');
            $tot = 0;
            foreach ($rs as $r) {
                if (trim((string)($r['detalle'] ?? '')) === '') error_api('Escribí el detalle de cada renglón (ej: bomba de agua)');
                if ((float)($r['monto'] ?? 0) <= 0) error_api('Hay un renglón sin monto');
                $tot += round((float)$r['monto'], 2);
            }
            $falta = cc_sin_detallar($cc);
            if ($tot > $falta + 0.5) error_api('Los renglones suman $ ' . number_format($tot, 0, ',', '.') . ' y lo que falta detallar es $ ' . number_format($falta, 0, ',', '.') . '. Revisá los montos.');
            foreach ($rs as $r) $cc['movimientos'] = cc_historial($cc, 'detalle', (float)$r['monto'], $saldo, trim((string)$r['detalle']), '', $u, (string)($r['rubro'] ?? ''), (string)($p['fecha'] ?? ''));
            actualizar('CuentaCorriente', $cc['id'], ['movimientos' => $cc['movimientos']], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $saldo, 'sin_detallar' => round($falta - $tot, 2)]);
        }
        if ($tipo === 'ajuste') {
            if (!es_admin($u)) error_api('Solo el dueño puede corregir un saldo a mano', 403);
            $nuevo = round(max(0, (float)($p['saldo'] ?? 0)), 2);
            if (abs($nuevo - $saldo) < 0.01) { if ($pdo->inTransaction()) $pdo->commit(); responder(['ok' => true, 'saldo' => $saldo]); }
            actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => cc_historial($cc, 'ajuste', $nuevo - $saldo, $nuevo, $detalle ?: 'Saldo corregido a mano', '', $u)], $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'saldo' => $nuevo]);
        }
        error_api('Movimiento no válido');
    }

    // Cobro de una cuota de un auto: todo junto (la cuota queda pagada, se suma a lo pagado de la venta y entra a la caja)
    if ($nombre === 'cuotaCobrar') {
        $f = obtener_fila('Cuota', (string)($p['id'] ?? ''));
        if (!$f) error_api('No se encontró la cuota');
        $c = json_decode($f['datos'], true) ?: [];
        if (($c['estado'] ?? '') === 'pagada') error_api('Esa cuota ya figura como pagada. Actualizá la pantalla.');
        $monto = round((float)($c['monto'] ?? 0), 2);
        if ($monto <= 0) error_api('La cuota no tiene monto');
        $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha_pago'] ?? '')) ? $p['fecha_pago'] : date('Y-m-d');
        $pagos = pagos_leer($p, $monto, false);
        $vf = !empty($c['venta_id']) ? obtener_fila('Venta', (string)$c['venta_id']) : null;
        $v = $vf ? (json_decode($vf['datos'], true) ?: []) : [];
        $pdo = db(); $pdo->beginTransaction();
        actualizar('Cuota', $f['id'], ['estado' => 'pagada', 'fecha_pago' => $fecha, 'medio_pago' => pagos_medio_texto($pagos), 'pagos' => $pagos], $u);
        if ($vf) {
            $vd = json_decode($vf['datos'], true) ?: [];
            db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode(array_merge($vd, ['monto_pagado' => round((float)($vd['monto_pagado'] ?? 0) + $monto, 2)]), JSON_UNESCAPED_UNICODE), ahora(), $vf['id']]);
        }
        $desc = 'Cobro cuota #' . ($c['numero'] ?? '') . ' — ' . ($v['cliente_nombre'] ?? '') . ' (' . ($v['vehiculo_descripcion'] ?? '') . ')';
        pagos_registrar($pagos, ['concepto' => $desc, 'fecha' => $fecha, 'categoria' => 'cobro_cuotas', 'negocio' => 'agencia', 'cuota_id' => $f['id']], (string)($v['cliente_nombre'] ?? ''), '', $u);
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'detalle' => pagos_detalle($pagos), 'medio' => pagos_medio_texto($pagos)]);
    }
    // Anular el cobro de una cuota (se cargó por error): vuelve a pendiente y su ingreso sale de la caja (queda en la papelera)
    if ($nombre === 'cuotaAnularCobro') {
        if (!es_admin($u)) error_api('Solo el dueño puede anular un cobro', 403);
        $f = obtener_fila('Cuota', (string)($p['id'] ?? ''));
        if (!$f) error_api('No se encontró la cuota');
        $c = json_decode($f['datos'], true) ?: [];
        if (($c['estado'] ?? '') !== 'pagada') error_api('Esa cuota no está pagada');
        $pdo = db(); $pdo->beginTransaction();
        $quitados = 0;
        foreach (db()->query("SELECT * FROM nf_registros WHERE entidad = 'Movimiento'")->fetchAll(PDO::FETCH_ASSOC) as $m) {
            $md = json_decode($m['datos'], true) ?: [];
            if ((string)($md['cuota_id'] ?? '') !== $f['id']) continue;
            crear('Eliminado', ['tipo' => 'movimiento', 'entidad_id' => $m['id'], 'fecha_eliminacion' => ahora(), 'eliminado_por_nombre' => ($u['full_name'] ?: $u['email']) . ' (cobro de cuota anulado)', 'eliminado_por_id' => $u['id'], 'datos' => $md, 'datos_relacionados' => null], $u);
            db()->prepare('DELETE FROM nf_registros WHERE id = ?')->execute([$m['id']]);
            $quitados++;
        }
        $c2 = $c; $c2['estado'] = 'pendiente'; unset($c2['fecha_pago'], $c2['medio_pago'], $c2['pagos']);
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($c2, JSON_UNESCAPED_UNICODE), ahora(), $f['id']]);
        if (!empty($c['venta_id']) && ($vf = obtener_fila('Venta', (string)$c['venta_id']))) {
            $vd = json_decode($vf['datos'], true) ?: [];
            $vd['monto_pagado'] = max(0, round((float)($vd['monto_pagado'] ?? 0) - (float)($c['monto'] ?? 0), 2));
            db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($vd, JSON_UNESCAPED_UNICODE), ahora(), $vf['id']]);
        }
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'movimientos_quitados' => $quitados]);
    }
}
