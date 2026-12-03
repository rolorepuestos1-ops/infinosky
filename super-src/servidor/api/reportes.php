<?php
// ============================================================
//  Reportes para el dueño:
//  - Resumen del día (por WhatsApp y por correo automático a la noche)
//  - Rentabilidad: dónde se gana, lo más vendido y el stock parado
// ============================================================

function rpt_todos(string $entidad, string $desde = '', int $max = 50000): array {
    $sql = 'SELECT id, datos, created_date FROM nf_registros WHERE entidad = ?' . ($desde !== '' ? ' AND created_date >= ?' : '') . ' ORDER BY created_date DESC LIMIT ' . (int)$max;
    $st = db()->prepare($sql);
    $st->execute($desde !== '' ? [$entidad, $desde] : [$entidad]);
    $out = [];
    require_once __DIR__ . '/sucursales.php';
    $filtra = in_array($entidad, SUC_ENT, true);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if ($filtra && !suc_coincide($d)) continue; $d['id'] = $f['id']; $d['created_date'] = $f['created_date']; $out[] = $d; }
    return $out;
}
function rpt_dia(array $d, string $campo = 'fecha'): string { return substr((string)($d[$campo] ?? $d['created_date'] ?? ''), 0, 10); }
function rpt_pesos($n): string { return '$ ' . number_format((float)$n, 0, ',', '.'); }

// Todo lo que pasó en un día, en los dos negocios
function resumen_dia(string $fecha): array {
    $desde = date('Y-m-d', strtotime($fecha . ' -3 days'));
    $r = ['fecha' => $fecha];
    // Mostrador de repuestos
    $vend = array_filter(rpt_todos('SalidaRepuesto', $desde), fn($s) => ($s['tipo'] ?? '') === 'venta_mostrador' && rpt_dia($s) === $fecha);
    $ids = array_values(array_unique(array_map(fn($s) => (string)($s['repuesto_id'] ?? ''), $vend)));
    $reps = []; foreach (rep_cargar($ids) as $x) $reps[$x['id']] = $x;
    // La ganancia se calcula solo con lo que tiene costo cargado (si no, daría de más)
    $venta = 0; $ventaConCosto = 0; $costo = 0; $sinCosto = []; $tickets = [];
    foreach ($vend as $s) {
        $v = (float)($s['monto_total'] ?? 0); $venta += $v;
        $tickets[(string)($s['venta_id'] ?? $s['id'] ?? '')] = 1;
        $cu = (float)($s['costo_unitario'] ?? 0) ?: (float)($reps[$s['repuesto_id'] ?? '']['precio_costo'] ?? 0);
        if ($cu > 0) { $costo += $cu * (float)($s['cantidad'] ?? 0); $ventaConCosto += $v; } else $sinCosto[(string)($s['repuesto_id'] ?? '')] = 1;
    }
    $r['repuestos'] = ['ventas' => count($tickets), 'total' => $venta, 'ganancia' => round($ventaConCosto - $costo, 2), 'sin_costo' => count($sinCosto)];
    // Lo más vendido del día (agrupado por producto)
    $top = [];
    foreach ($vend as $s) {
        $k = (string)($s['repuesto_id'] ?? '');
        $top[$k] = $top[$k] ?? ['nombre' => preg_replace('/^\d{1,6} - /', '', (string)($s['repuesto_nombre'] ?? '')), 'unidades' => 0, 'venta' => 0, 'kg' => ($reps[$k]['unidad'] ?? '') === 'kg'];
        $top[$k]['unidades'] += (float)($s['cantidad'] ?? 0); $top[$k]['venta'] += (float)($s['monto_total'] ?? 0);
        if (floor((float)($s['cantidad'] ?? 0)) != (float)($s['cantidad'] ?? 0)) $top[$k]['kg'] = true;
    }
    usort($top, fn($a, $b) => $b['venta'] <=> $a['venta']);
    $r['top'] = array_slice(array_values($top), 0, 10);
    $r['productos_distintos'] = count($top);
    // Autos vendidos
    $autos = array_filter(rpt_todos('Venta', $desde), fn($v) => rpt_dia($v) === $fecha);
    $r['autos'] = ['ventas' => count($autos), 'total' => array_sum(array_map(fn($v) => (float)($v['precio_venta'] ?? 0), $autos)), 'ganancia' => array_sum(array_map(fn($v) => (float)($v['ganancia_neta'] ?? 0), $autos))];
    // Caja: ingresos, egresos y gastos por categoría
    $movs = array_filter(rpt_todos('Movimiento', $desde), fn($m) => rpt_dia($m) === $fecha);
    $r['caja'] = [];
    foreach (['repuestos', 'agencia'] as $neg) {
        $l = array_filter($movs, fn($m) => (($m['negocio'] ?? 'agencia') === $neg) || ($neg === 'agencia' && in_array($m['negocio'] ?? '', ['varios', 'taller'], true)));
        $r['caja'][$neg] = ['ingresos' => array_sum(array_map(fn($m) => ($m['tipo'] ?? '') === 'ingreso' ? (float)$m['monto'] : 0, $l)), 'egresos' => array_sum(array_map(fn($m) => ($m['tipo'] ?? '') === 'egreso' ? (float)$m['monto'] : 0, $l))];
    }
    $gastos = []; $comis = [];
    foreach ($movs as $m) {
        if (($m['tipo'] ?? '') !== 'egreso') continue;
        $c = (string)($m['categoria'] ?? 'otros'); $gastos[$c] = ($gastos[$c] ?? 0) + (float)$m['monto'];
        if ($c === 'comisionista') { $k = trim((string)($m['comisionista'] ?? '')) ?: 'Sin nombre'; $comis[$k] = ($comis[$k] ?? 0) + (float)$m['monto']; }
    }
    arsort($gastos); arsort($comis);
    $r['gastos'] = $gastos; $r['comisionistas'] = $comis;
    // Cierres de caja
    $r['cierres'] = array_values(array_map(fn($c) => ['negocio' => $c['negocio'] ?? '', 'diferencia' => (float)($c['diferencia'] ?? 0), 'cerrado_por' => $c['cerrado_por'] ?? '', 'queda' => (float)($c['queda'] ?? 0)],
        array_filter(rpt_todos('CierreCaja', $desde), fn($c) => ($c['fecha'] ?? '') === $fecha)));
    // Encargues y presupuestos
    $enc = rpt_todos('Encargue');
    $r['encargues'] = ['pendientes' => count(array_filter($enc, fn($e) => ($e['estado'] ?? '') !== 'resuelto')), 'nuevos' => count(array_filter($enc, fn($e) => rpt_dia($e, 'created_date') === $fecha)),
        'resueltos' => count(array_filter($enc, fn($e) => substr((string)($e['fecha_resuelto'] ?? ''), 0, 10) === $fecha)),
        'viejos' => count(array_filter($enc, fn($e) => ($e['estado'] ?? '') !== 'resuelto' && strtotime(substr($e['created_date'], 0, 10)) < strtotime($fecha . ' -5 days')))];
    $pre = rpt_todos('Presupuesto', date('Y-m-d', strtotime($fecha . ' -60 days')));
    $r['presupuestos'] = ['enviados' => count(array_filter($pre, fn($p) => rpt_dia($p, 'created_date') === $fecha)),
        'monto_enviado' => array_sum(array_map(fn($p) => rpt_dia($p, 'created_date') === $fecha ? (float)($p['total'] ?? 0) : 0, $pre)),
        'sin_respuesta' => count(array_filter($pre, 'presupuesto_sin_respuesta'))];
    // Stock bajo el mínimo
    $st = db()->query('SELECT id FROM nf_rep_idx WHERE en_stock = 1')->fetchAll(PDO::FETCH_COLUMN);
    $bajos = 0;
    foreach (array_chunk($st, 500) as $g) foreach (rep_cargar($g) as $x) if ((float)($x['stock_minimo'] ?? 0) > 0 && (float)($x['cantidad'] ?? 0) < (float)$x['stock_minimo']) $bajos++;
    $r['stock_bajo'] = $bajos;
    return $r;
}
// ¿Presupuesto mandado hace 2 días o más y el cliente no contestó? (y no se le volvió a escribir en 3 días)
function presupuesto_sin_respuesta(array $p): bool {
    if (($p['estado'] ?? 'enviado') !== 'enviado' || (float)($p['total'] ?? 0) <= 0) return false;
    $dias = (time() - strtotime(substr((string)$p['created_date'], 0, 19))) / 86400;
    if ($dias < 2 || $dias > 30) return false;
    $seg = (string)($p['seguimiento_fecha'] ?? '');
    return $seg === '' || (time() - strtotime($seg)) / 86400 >= 3;
}

function resumen_texto(array $r): string {
    $nom = ['pago_proveedor' => 'Pago a proveedores', 'gastos_varios' => 'Consumo del local', 'alquiler' => 'Alquiler', 'impuestos' => 'Impuestos y servicios', 'sueldos' => 'Sueldos', 'fletes' => 'Fletes', 'mantenimiento' => 'Mantenimiento', 'comisiones' => 'Comisiones', 'otros' => 'Otros', 'compra_repuesto' => 'Compra de mercadería'];
    $cfg = json_decode((string)db()->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetchColumn(), true) ?: [];
    $l = ['*' . (trim((string)($cfg['empresa_nombre'] ?? '')) ?: 'Infinosky Super') . ' — Resumen del ' . date('d/m/Y', strtotime($r['fecha'])) . '*', ''];
    $rp = $r['repuestos'];
    $l[] = '🛒 *Ventas:* ' . $rp['ventas'] . ($rp['ventas'] === 1 ? ' ticket' : ' tickets') . ' · ' . rpt_pesos($rp['total']) . ($rp['total'] > 0 ? ' · ganancia ' . rpt_pesos($rp['ganancia']) . ($rp['sin_costo'] ? ' (sin contar ' . $rp['sin_costo'] . ($rp['sin_costo'] === 1 ? ' producto' : ' productos') . ' sin costo cargado)' : '') : '');
    if (!empty($r['top'])) {
        $l[] = '*Lo más vendido' . ($r['productos_distintos'] > 10 ? ' (10 de ' . $r['productos_distintos'] . ' productos)' : '') . ':*';
        foreach ($r['top'] as $t) $l[] = '• ' . $t['nombre'] . ' — ' . ($t['kg'] ? number_format($t['unidades'], 3, ',', '.') . ' kg' : number_format($t['unidades'], 0, ',', '.') . ' u.') . ' · ' . rpt_pesos($t['venta']);
        $l[] = '';
    }
    foreach ($r['caja'] as $neg => $c) if ($c['ingresos'] || $c['egresos']) $l[] = '💵 Caja: entró ' . rpt_pesos($c['ingresos']) . ' · salió ' . rpt_pesos($c['egresos']);
    foreach ($r['cierres'] as $c) $l[] = (abs($c['diferencia']) < 1 ? '✅' : '⚠️') . ' Cierre de caja (' . $c['cerrado_por'] . '): ' . (abs($c['diferencia']) < 1 ? 'sin diferencia' : ($c['diferencia'] > 0 ? 'sobran ' : 'FALTAN ') . rpt_pesos(abs($c['diferencia'])));
    if (!$r['cierres']) $l[] = '🔓 La caja no se cerró todavía.';
    if ($r['gastos']) {
        $l[] = ''; $l[] = '*Gastos:*';
        foreach ($r['gastos'] as $k => $v) $l[] = '• ' . ($nom[$k] ?? ucfirst(str_replace('_', ' ', $k))) . ': ' . rpt_pesos($v);
    }
    if ($r['stock_bajo']) { $l[] = ''; $l[] = '📦 ' . $r['stock_bajo'] . ' productos por debajo del stock mínimo'; }
    return implode("\n", $l);
}

// Correo automático con el resumen: sale una vez por día, con la primera actividad después de las 21 (o a la mañana siguiente)
function resumen_correo_si_toca(): void {
    try {
        $hoy = date('Y-m-d');
        $obj = (int)date('H') >= 21 ? $hoy : date('Y-m-d', strtotime('-1 day'));
        $ult = (string)ajuste_leer('resumen_correo_ultimo');
        if ($ult !== '' && $ult >= $obj) return;
        ajuste_guardar('resumen_correo_ultimo', $obj); // primero se marca, así no sale dos veces
        if (ajuste_leer('resumen_correo_activo') === '0') return;
        if ($ult === '') return; // la primera vez solo se arranca la cuenta (no se manda un resumen viejo)
        // que el que está usando la app no espere: se le termina de responder y después se arma el correo
        if (function_exists('litespeed_finish_request')) @litespeed_finish_request(); elseif (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
        $r = resumen_dia($obj);
        $txt = resumen_texto($r);
        $html = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#1c2430">'
            . preg_replace('/\*(.+?)\*/', '<b>$1</b>', nl2br(htmlspecialchars($txt, ENT_QUOTES, 'UTF-8')))
            . (function () { require_once __DIR__ . '/vencimientos.php'; return venc_resumen_html(); })()
            . '<p style="color:#6b7685;font-size:12px;margin-top:18px">Resumen automático de super.infinosky.com</p></div>';
        $dest = db()->query("SELECT email FROM nf_usuarios WHERE role = 'admin' AND estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN);
        $host = preg_replace('/[^a-z0-9.\-]/i', '', $_SERVER['HTTP_HOST'] ?? 'super.infinosky.com') ?: 'super.infinosky.com';
        $cab = "MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nFrom: Infinosky Super <no-reply@" . preg_replace('/^www\./', '', $host) . ">\r\n";
        foreach ($dest as $to) @mail($to, '=?UTF-8?B?' . base64_encode('Resumen del ' . date('d/m/Y', strtotime($obj)) . ' — Infinosky Super') . '?=', $html, $cab);
    } catch (Throwable $e) { /* el resumen nunca molesta al que está usando la app */ }
}

// Rentabilidad: margen por marca y rubro, lo más vendido y el stock parado (plata inmovilizada)
// Con $dDesde/$dHasta (YYYY-MM-DD) se mira un día o un rango exacto por la fecha de la venta (ej. solo hoy)
function rentabilidad(int $dias, int $muertoDias, ?string $dDesde = null, ?string $dHasta = null): array {
    if ($dDesde) {
        $dHasta = $dHasta ?: $dDesde;
        $vend = array_values(array_filter(rpt_todos('SalidaRepuesto', date('Y-m-d', strtotime($dDesde . ' -3 days'))),
            fn($s) => ($s['tipo'] ?? '') === 'venta_mostrador' && rpt_dia($s) >= $dDesde && rpt_dia($s) <= $dHasta));
    } else {
        $desde = date('Y-m-d', time() - $dias * 86400);
        $vend = array_values(array_filter(rpt_todos('SalidaRepuesto', $desde), fn($s) => ($s['tipo'] ?? '') === 'venta_mostrador'));
    }
    $reps = []; foreach (array_chunk(array_values(array_unique(array_map(fn($s) => (string)($s['repuesto_id'] ?? ''), $vend))), 500) as $g) foreach (rep_cargar($g) as $x) $reps[$x['id']] = $x;
    $grp = ['marca' => [], 'rubro' => []]; $art = [];
    // "ventas" = tickets (una venta con varios productos cuenta una sola vez)
    $tot = ['venta' => 0, 'costo' => 0, 'venta_con_costo' => 0, 'unidades' => 0, 'ventas' => count(array_unique(array_map(fn($s) => (string)($s['venta_id'] ?? $s['id'] ?? ''), $vend)))];
    foreach ($vend as $s) {
        $r = $reps[$s['repuesto_id'] ?? ''] ?? [];
        $v = (float)($s['monto_total'] ?? 0); $q = (float)($s['cantidad'] ?? 0);
        $cu = (float)($s['costo_unitario'] ?? 0) ?: (float)($r['precio_costo'] ?? 0);
        $c = $cu * $q;
        $tot['venta'] += $v; $tot['unidades'] += $q;
        if ($cu > 0) { $tot['costo'] += $c; $tot['venta_con_costo'] += $v; }
        $claves = ['marca' => strtoupper(trim((string)($r['marca'] ?? ''))) ?: 'SIN MARCA', 'rubro' => trim((string)($r['rubro'] ?? '')) ?: (['almacen' => 'Almacén', 'bebidas' => 'Bebidas', 'lacteos' => 'Lácteos y huevos', 'fiambreria' => 'Fiambrería', 'carniceria' => 'Carnicería', 'verduleria' => 'Frutas y verduras', 'panaderia' => 'Panadería', 'congelados' => 'Congelados', 'golosinas' => 'Golosinas y snacks', 'limpieza' => 'Limpieza', 'perfumeria' => 'Perfumería', 'bebes' => 'Bebés', 'mascotas' => 'Mascotas', 'bazar' => 'Bazar'][(string)($r['categoria'] ?? '')] ?? 'Otros')];
        foreach ($claves as $tipo => $k) {
            $g = &$grp[$tipo][$k]; $g = $g ?? ['nombre' => $k, 'venta' => 0, 'costo' => 0, 'venta_con_costo' => 0, 'unidades' => 0];
            $g['venta'] += $v; $g['unidades'] += $q; if ($cu > 0) { $g['costo'] += $c; $g['venta_con_costo'] += $v; }
            unset($g);
        }
        $ka = (string)($s['repuesto_id'] ?? $s['repuesto_nombre'] ?? '');
        $a = &$art[$ka]; $a = $a ?? ['nombre' => preg_replace('/^\d{1,6} - /', '', (string)($s['repuesto_nombre'] ?? '')), 'marca' => $r['marca'] ?? '', 'venta' => 0, 'costo' => 0, 'venta_con_costo' => 0, 'unidades' => 0, 'stock' => (float)($r['cantidad'] ?? 0), 'kg' => ($r['unidad'] ?? '') === 'kg' || floor($q) != $q];
        $a['venta'] += $v; $a['unidades'] += $q; if ($cu > 0) { $a['costo'] += $c; $a['venta_con_costo'] += $v; }
        unset($a);
    }
    $fin = function (array $l) { foreach ($l as &$x) { $x['ganancia'] = $x['venta_con_costo'] - $x['costo']; $x['margen'] = $x['venta_con_costo'] > 0 ? round(100 * $x['ganancia'] / $x['venta_con_costo'], 1) : null; } unset($x); usort($l, fn($a, $b) => $b['venta'] <=> $a['venta']); return array_values($l); };
    $tot['ganancia'] = $tot['venta_con_costo'] - $tot['costo'];
    $tot['margen'] = $tot['venta_con_costo'] > 0 ? round(100 * $tot['ganancia'] / $tot['venta_con_costo'], 1) : null;

    // Stock parado: hay unidades y no tuvo ningún movimiento (venta ni entrada) en N días
    $ult = [];
    foreach (rpt_todos('MovimientoStock', '', 200000) as $m) { $id = (string)($m['repuesto_id'] ?? ''); $f = rpt_dia($m); if ($id !== '' && ($ult[$id] ?? '') < $f) $ult[$id] = $f; }
    $corte = date('Y-m-d', time() - $muertoDias * 86400);
    $muerto = []; $capital = 0; $capitalTotal = 0;
    $enStock = db()->query('SELECT id FROM nf_rep_idx WHERE en_stock = 1')->fetchAll(PDO::FETCH_COLUMN);
    foreach (array_chunk($enStock, 500) as $g) foreach (rep_cargar($g) as $x) {
        $q = (float)($x['cantidad'] ?? 0); if ($q <= 0) continue;
        $val = $q * ((float)($x['precio_costo'] ?? 0) ?: (float)($x['precio_venta'] ?? 0) * 0.7);
        $capitalTotal += $val;
        $u = $ult[$x['id']] ?? '';
        if ($u !== '' && $u >= $corte) continue;
        $capital += $val;
        $muerto[] = ['id' => $x['id'], 'codigo' => $x['codigo'] ?? '', 'marca' => $x['marca'] ?? '', 'nombre' => mb_substr((string)($x['nombre'] ?? ''), 0, 90), 'cantidad' => $q, 'valor' => $val, 'ultimo' => $u, 'precio_venta' => (float)($x['precio_venta'] ?? 0)];
    }
    usort($muerto, fn($a, $b) => $b['valor'] <=> $a['valor']);
    return ['dias' => $dias, 'desde' => $dDesde, 'hasta' => $dHasta, 'total' => $tot, 'marcas' => array_slice($fin($grp['marca']), 0, 50), 'rubros' => array_slice($fin($grp['rubro']), 0, 50),
            'articulos' => array_slice($fin($art), 0, 500), 'articulos_cantidad' => count($art), 'muerto' => array_slice($muerto, 0, 60), 'muerto_cantidad' => count($muerto), 'muerto_capital' => $capital,
            'capital_stock' => $capitalTotal, 'muerto_dias' => $muertoDias];
}

function funcion_reportes(string $nombre, array $p, array $u): void {
    if (!ve_ganancias($u)) error_api('Solo el dueño ve los reportes', 403);
    if ($nombre === 'reporteResumenDia') {
        $f = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d');
        if (array_key_exists('correo_activo', $p) && es_admin($u)) ajuste_guardar('resumen_correo_activo', !empty($p['correo_activo']) ? '1' : '0');
        $r = resumen_dia($f);
        responder(['resumen' => $r, 'texto' => resumen_texto($r), 'correo_activo' => ajuste_leer('resumen_correo_activo') !== '0']);
    }
    if ($nombre === 'reporteRentabilidad') {
        @set_time_limit(0);
        $fd = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['desde'] ?? '')) ? $p['desde'] : null;
        $fh = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['hasta'] ?? '')) ? $p['hasta'] : null;
        responder(rentabilidad(max(1, min(730, (int)($p['dias'] ?? 30))), max(30, min(730, (int)($p['muerto_dias'] ?? 90))), $fd, $fh));
    }
}
