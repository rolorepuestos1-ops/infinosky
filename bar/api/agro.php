<?php
// ============================================================
//  Agroquímicos (depósito de fitosanitarios)
//  Stock por lote y vencimiento, ingresos de proveedor, remitos
//  de salida con receta agronómica y datos del transporte,
//  control de envases vacíos (Ley 27.279) y trazabilidad por lote.
//  Las entidades Agro* solo se tocan desde acá.
// ============================================================

require_once __DIR__ . '/ia.php';

const AGRO_TIPOS = ['herbicida', 'insecticida', 'fungicida', 'curasemilla', 'coadyuvante', 'fertilizante', 'acaricida', 'otro'];
const AGRO_CLASES = ['Ia', 'Ib', 'II', 'III', 'IV'];

function agro_conf(): array {
    $c = json_decode((string)ajuste_leer('agro_conf'), true) ?: [];
    return $c + ['depositos' => ['Depósito central'], 'pv' => 1, 'proximo' => 1, 'dias_vto' => 90,
        'empresa' => ['razon_social' => '', 'cuit' => '', 'domicilio' => '', 'localidad' => '', 'responsable' => '', 'matricula' => '', 'registro' => '']];
}
function agro_guardar_conf(array $c): void { ajuste_guardar('agro_conf', json_encode($c, JSON_UNESCAPED_UNICODE)); }
function agro_lock() { $f = fopen(tarea_dir() . '/agro.lock', 'c'); if ($f) flock($f, LOCK_EX); return $f; }
function agro_todos(string $ent): array {
    $st = db()->prepare('SELECT id, datos, created_date FROM nf_registros WHERE entidad = ?');
    $st->execute([$ent]);
    $o = [];
    foreach ($st as $f) $o[] = ['id' => $f['id'], 'creado' => $f['created_date']] + (json_decode($f['datos'], true) ?: []);
    return $o;
}
function agro_uno(string $ent, string $id): array {
    $f = obtener_fila($ent, $id);
    if (!$f) error_api('No se encontró el registro', 404);
    return ['id' => $f['id']] + (json_decode($f['datos'], true) ?: []);
}
function agro_set(string $ent, array $r): void {
    $id = $r['id']; unset($r['id'], $r['creado']);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ? AND entidad = ?')->execute([json_encode($r, JSON_UNESCAPED_UNICODE), ahora(), $id, $ent]);
}
function agro_num(float $n): float { return round($n, 3); }
function agro_txt($v, int $max = 120): string { return trim(mb_substr((string)$v, 0, $max)); }
function agro_fecha($v): string { $v = (string)$v; return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : ''; }
function agro_mov(string $tipo, array $lote, float $cant, array $u, array $extra = []): void {
    crear('AgroMov', ['tipo' => $tipo, 'fecha' => date('c'), 'producto_id' => $lote['producto_id'], 'producto' => $lote['producto'] ?? '', 'lote_id' => $lote['id'], 'lote' => $lote['lote'],
        'deposito' => $lote['deposito'], 'cantidad' => agro_num($cant), 'saldo' => agro_num((float)$lote['cantidad']), 'por' => $u['full_name'] ?: $u['email']] + $extra, $u);
}
// Envases que representa una cantidad (litros o kilos) según el contenido del envase
function agro_envases(array $p, float $cant): int { $c = (float)($p['contenido'] ?? 0); return $c > 0 ? (int)ceil($cant / $c - 1e-9) : 0; }

function agro_resumen(array $prods, array $lotes, array $clientes, array $conf): array {
    $hoy = date('Y-m-d'); $lim = date('Y-m-d', strtotime('+' . (int)$conf['dias_vto'] . ' days'));
    $stock = []; $vencidos = []; $porVencer = [];
    foreach ($lotes as $l) {
        if ((float)$l['cantidad'] <= 0) continue;
        $stock[$l['producto_id']] = ($stock[$l['producto_id']] ?? 0) + (float)$l['cantidad'];
        if (!empty($l['vencimiento']) && $l['vencimiento'] < $hoy) $vencidos[] = $l;
        elseif (!empty($l['vencimiento']) && $l['vencimiento'] <= $lim) $porVencer[] = $l;
    }
    $bajo = [];
    foreach ($prods as $p) if (empty($p['inactivo']) && (float)($p['stock_minimo'] ?? 0) > 0 && ($stock[$p['id']] ?? 0) < (float)$p['stock_minimo']) $bajo[] = ['id' => $p['id'], 'nombre' => $p['nombre'], 'stock' => agro_num($stock[$p['id']] ?? 0), 'minimo' => (float)$p['stock_minimo'], 'unidad' => $p['unidad']];
    $envPend = 0; foreach ($clientes as $c) $envPend += max(0, (int)($c['envases_entregados'] ?? 0) - (int)($c['envases_devueltos'] ?? 0));
    usort($porVencer, fn($a, $b) => strcmp($a['vencimiento'], $b['vencimiento']));
    return ['stock' => array_map('agro_num', $stock), 'vencidos' => $vencidos, 'por_vencer' => $porVencer, 'stock_bajo' => $bajo, 'envases_pendientes' => $envPend];
}

function funcion_agro(string $nombre, array $p, array $u): void {
    $admin = es_admin($u);
    $conf = agro_conf();

    if ($nombre === 'agroDatos') {
        $prods = agro_todos('AgroProducto'); $lotes = agro_todos('AgroLote'); $cli = agro_todos('AgroCliente');
        usort($prods, fn($a, $b) => strcasecmp($a['nombre'], $b['nombre']));
        usort($cli, fn($a, $b) => strcasecmp($a['razon_social'], $b['razon_social']));
        $mes = date('Y-m');
        $remMes = 0; $litMes = 0;
        foreach (agro_todos('AgroRemito') as $r) if (str_starts_with((string)$r['fecha'], $mes) && $r['estado'] === 'emitido') { $remMes++; $litMes += array_sum(array_column($r['items'], 'cantidad')); }
        $trans = []; foreach (agro_todos('AgroRemito') as $r) if (!empty($r['transporte']['patente'])) $trans[mb_strtoupper($r['transporte']['patente'])] = $r['transporte'];
        responder(['conf' => $conf, 'productos' => $prods, 'lotes' => array_values(array_filter($lotes, fn($l) => (float)$l['cantidad'] > 0)), 'clientes' => $cli,
            'transportes' => array_values($trans), 'resumen' => agro_resumen($prods, $lotes, $cli, $conf) + ['remitos_mes' => $remMes, 'cantidad_mes' => agro_num($litMes)], 'admin' => $admin]);
    }

    if ($nombre === 'agroConfig') {
        if (!$admin) error_api('Solo el dueño cambia la configuración', 403);
        if (isset($p['depositos'])) { $d = array_values(array_unique(array_filter(array_map(fn($x) => agro_txt($x, 40), (array)$p['depositos'])))); if (!$d) error_api('Tiene que haber al menos un depósito'); $conf['depositos'] = $d; }
        if (isset($p['pv'])) $conf['pv'] = max(1, min(99999, (int)$p['pv']));
        if (isset($p['proximo'])) $conf['proximo'] = max(1, (int)$p['proximo']);
        if (isset($p['dias_vto'])) $conf['dias_vto'] = max(7, min(365, (int)$p['dias_vto']));
        if (isset($p['empresa'])) foreach (array_keys($conf['empresa']) as $k) if (isset($p['empresa'][$k])) $conf['empresa'][$k] = agro_txt($p['empresa'][$k], 120);
        agro_guardar_conf($conf);
        responder($conf);
    }

    if ($nombre === 'agroProductoGuardar') {
        if (!$admin) error_api('Solo el dueño o encargado carga productos', 403);
        $d = ['nombre' => agro_txt($p['nombre'] ?? '', 80), 'principio_activo' => agro_txt($p['principio_activo'] ?? '', 120), 'concentracion' => agro_txt($p['concentracion'] ?? '', 40),
            'formulacion' => agro_txt($p['formulacion'] ?? '', 10), 'tipo' => in_array($p['tipo'] ?? '', AGRO_TIPOS, true) ? $p['tipo'] : 'otro',
            'clase_tox' => in_array($p['clase_tox'] ?? '', AGRO_CLASES, true) ? $p['clase_tox'] : '', 'registro_senasa' => agro_txt($p['registro_senasa'] ?? '', 30),
            'marca' => agro_txt($p['marca'] ?? '', 60), 'unidad' => ($p['unidad'] ?? 'L') === 'kg' ? 'kg' : 'L', 'contenido' => max(0, agro_num((float)($p['contenido'] ?? 0))),
            'envase' => agro_txt($p['envase'] ?? 'Bidón', 30), 'stock_minimo' => max(0, agro_num((float)($p['stock_minimo'] ?? 0))), 'codigo_barras' => preg_replace('/\D/', '', (string)($p['codigo_barras'] ?? '')),
            'requiere_receta' => !empty($p['requiere_receta']), 'inactivo' => !empty($p['inactivo'])];
        if (mb_strlen($d['nombre']) < 2) error_api('Poné el nombre comercial');
        if ($d['contenido'] <= 0) error_api('Poné cuánto trae cada envase (ej: 20 litros)');
        foreach (agro_todos('AgroProducto') as $x) if (($x['id'] !== ($p['id'] ?? '')) && mb_strtolower($x['nombre']) === mb_strtolower($d['nombre'])) error_api('Ya hay un producto con ese nombre');
        if (!empty($p['id'])) { $x = agro_uno('AgroProducto', (string)$p['id']); agro_set('AgroProducto', array_merge($x, $d)); responder(agro_uno('AgroProducto', $x['id'])); }
        $r = crear('AgroProducto', $d, $u); responder(agro_uno('AgroProducto', $r['id']));
    }

    if ($nombre === 'agroRemitos') {
        $rs = agro_todos('AgroRemito');
        $q = mb_strtolower(agro_txt($p['q'] ?? '', 60));
        if ($q !== '') $rs = array_values(array_filter($rs, fn($r) => str_contains(mb_strtolower($r['numero'] . ' ' . $r['cliente']['razon_social'] . ' ' . ($r['cliente']['cuit'] ?? '') . ' ' . ($r['establecimiento'] ?? '') . ' ' . implode(' ', array_column($r['items'], 'lote')) . ' ' . implode(' ', array_column($r['items'], 'producto'))), $q)));
        usort($rs, fn($a, $b) => strcmp($b['numero'], $a['numero']));
        responder(['remitos' => array_slice($rs, 0, 300)]);
    }
    if ($nombre === 'agroRemitoVer') responder(agro_uno('AgroRemito', (string)($p['id'] ?? '')) + ['empresa' => $conf['empresa']]);

    if ($nombre === 'agroMovimientos') {
        $ms = agro_todos('AgroMov');
        if (!empty($p['producto_id'])) $ms = array_values(array_filter($ms, fn($m) => $m['producto_id'] === $p['producto_id']));
        usort($ms, fn($a, $b) => strcmp($b['fecha'], $a['fecha']));
        responder(['movimientos' => array_slice($ms, 0, 300)]);
    }

    if ($nombre === 'agroTraza') {
        $q = mb_strtolower(agro_txt($p['lote'] ?? '', 40));
        if (mb_strlen($q) < 2) error_api('Escribí el número de lote');
        $lotes = array_values(array_filter(agro_todos('AgroLote'), fn($l) => str_contains(mb_strtolower($l['lote']), $q)));
        $ids = array_column($lotes, 'id');
        $ingresos = []; foreach (agro_todos('AgroIngreso') as $i) foreach ($i['items'] as $it) if (in_array($it['lote_id'] ?? '', $ids, true)) { $ingresos[] = ['id' => $i['id'], 'fecha' => $i['fecha'], 'proveedor' => $i['proveedor'], 'comprobante' => $i['comprobante'], 'producto' => $it['producto'], 'lote' => $it['lote'], 'cantidad' => $it['cantidad']]; }
        $salidas = []; foreach (agro_todos('AgroRemito') as $r) foreach ($r['items'] as $it) if (in_array($it['lote_id'] ?? '', $ids, true)) { $salidas[] = ['id' => $r['id'], 'numero' => $r['numero'], 'fecha' => $r['fecha'], 'estado' => $r['estado'], 'cliente' => $r['cliente']['razon_social'], 'cuit' => $r['cliente']['cuit'] ?? '', 'establecimiento' => $r['establecimiento'] ?? '', 'localidad' => $r['localidad'] ?? '', 'producto' => $it['producto'], 'lote' => $it['lote'], 'cantidad' => $it['cantidad']]; }
        responder(['lotes' => $lotes, 'ingresos' => $ingresos, 'salidas' => $salidas]);
    }

    if ($nombre === 'agroEnvasesLista') {
        $dev = agro_todos('AgroEnvase'); usort($dev, fn($a, $b) => strcmp($b['fecha'], $a['fecha']));
        responder(['devoluciones' => array_slice($dev, 0, 200)]);
    }

    // ---------- Lo que cambia stock: de a uno ----------
    $lk = agro_lock();

    if ($nombre === 'agroIngreso') {
        $dep = agro_txt($p['deposito'] ?? '', 40); if (!in_array($dep, $conf['depositos'], true)) error_api('Elegí el depósito');
        $prov = agro_txt($p['proveedor'] ?? '', 80); if (mb_strlen($prov) < 2) error_api('Poné el proveedor');
        $items = []; $lotes = agro_todos('AgroLote');
        foreach (array_slice((array)($p['items'] ?? []), 0, 50) as $it) {
            $pr = agro_uno('AgroProducto', (string)($it['producto_id'] ?? ''));
            $lote = mb_strtoupper(agro_txt($it['lote'] ?? '', 30)); $vto = agro_fecha($it['vencimiento'] ?? ''); $cant = agro_num((float)($it['cantidad'] ?? 0));
            if ($lote === '') error_api('Falta el número de lote de ' . $pr['nombre']);
            if ($vto === '') error_api('Falta el vencimiento de ' . $pr['nombre'] . ' (lote ' . $lote . ')');
            if ($cant <= 0) error_api('Falta la cantidad de ' . $pr['nombre']);
            $items[] = compact('pr', 'lote', 'vto', 'cant');
        }
        if (!$items) error_api('El ingreso no tiene productos');
        $guardados = [];
        foreach ($items as $it) {
            $l = null; foreach ($lotes as $x) if ($x['producto_id'] === $it['pr']['id'] && $x['lote'] === $it['lote'] && $x['deposito'] === $dep) $l = $x;
            if ($l) {
                if (($l['vencimiento'] ?? '') !== $it['vto']) error_api('El lote ' . $it['lote'] . ' de ' . $it['pr']['nombre'] . ' ya está cargado con vencimiento ' . $l['vencimiento'] . '. Revisá el dato.');
                $l['cantidad'] = agro_num((float)$l['cantidad'] + $it['cant']); agro_set('AgroLote', $l);
            } else {
                $r = crear('AgroLote', ['producto_id' => $it['pr']['id'], 'producto' => $it['pr']['nombre'], 'lote' => $it['lote'], 'vencimiento' => $it['vto'], 'deposito' => $dep, 'cantidad' => $it['cant'], 'ingreso' => date('Y-m-d'), 'proveedor' => $prov], $u);
                $l = agro_uno('AgroLote', $r['id']); $lotes[] = $l;
            }
            $guardados[] = ['producto_id' => $it['pr']['id'], 'producto' => $it['pr']['nombre'], 'lote_id' => $l['id'], 'lote' => $it['lote'], 'vencimiento' => $it['vto'], 'cantidad' => $it['cant'], 'unidad' => $it['pr']['unidad']];
            agro_mov('ingreso', $l, $it['cant'], $u, ['detalle' => 'Ingreso de ' . $prov . (agro_txt($p['comprobante'] ?? '') ? ' · ' . agro_txt($p['comprobante']) : '')]);
        }
        $r = crear('AgroIngreso', ['fecha' => agro_fecha($p['fecha'] ?? '') ?: date('Y-m-d'), 'proveedor' => $prov, 'comprobante' => agro_txt($p['comprobante'] ?? '', 40), 'deposito' => $dep, 'items' => $guardados, 'por' => $u['full_name'] ?: $u['email']], $u);
        responder(['ok' => true, 'id' => $r['id'], 'items' => $guardados]);
    }

    if ($nombre === 'agroRemito') {
        $dep = agro_txt($p['deposito'] ?? '', 40); if (!in_array($dep, $conf['depositos'], true)) error_api('Elegí el depósito de salida');
        $c = (array)($p['cliente'] ?? []);
        $cli = ['razon_social' => agro_txt($c['razon_social'] ?? '', 80), 'cuit' => preg_replace('/\D/', '', (string)($c['cuit'] ?? '')), 'domicilio' => agro_txt($c['domicilio'] ?? '', 100), 'localidad' => agro_txt($c['localidad'] ?? '', 60)];
        if (mb_strlen($cli['razon_social']) < 2) error_api('Poné el cliente (productor)');
        if ($cli['cuit'] !== '' && strlen($cli['cuit']) !== 11) error_api('El CUIT tiene que tener 11 números');
        $t = (array)($p['transporte'] ?? []);
        $trans = ['transportista' => agro_txt($t['transportista'] ?? '', 80), 'cuit' => preg_replace('/\D/', '', (string)($t['cuit'] ?? '')), 'chofer' => agro_txt($t['chofer'] ?? '', 60), 'dni' => preg_replace('/\D/', '', (string)($t['dni'] ?? '')),
            'patente' => mb_strtoupper(preg_replace('/\s+/', '', agro_txt($t['patente'] ?? '', 10))), 'acoplado' => mb_strtoupper(preg_replace('/\s+/', '', agro_txt($t['acoplado'] ?? '', 10))), 'retira_cliente' => !empty($t['retira_cliente'])];
        if (!$trans['retira_cliente'] && ($trans['chofer'] === '' || $trans['patente'] === '')) error_api('Poné el chofer y la patente (o marcá que retira el cliente)');
        $rc = (array)($p['receta'] ?? []);
        $receta = ['numero' => agro_txt($rc['numero'] ?? '', 30), 'profesional' => agro_txt($rc['profesional'] ?? '', 80), 'matricula' => agro_txt($rc['matricula'] ?? '', 30)];
        $lotes = []; foreach (agro_todos('AgroLote') as $l) $lotes[$l['id']] = $l;
        $hoy = date('Y-m-d');
        $salen = []; $pideReceta = false; $envases = 0;
        foreach (array_slice((array)($p['items'] ?? []), 0, 40) as $it) {
            $pr = agro_uno('AgroProducto', (string)($it['producto_id'] ?? ''));
            $cant = agro_num((float)($it['cantidad'] ?? 0)); if ($cant <= 0) error_api('Falta la cantidad de ' . $pr['nombre']);
            if (!empty($pr['requiere_receta'])) $pideReceta = true;
            // de qué lotes sale: el elegido, o los que vencen primero (los vencidos no salen)
            $cand = array_filter($lotes, fn($l) => $l['producto_id'] === $pr['id'] && $l['deposito'] === $dep && (float)$l['cantidad'] > 0);
            if (!empty($it['lote_id'])) {
                $l = $lotes[$it['lote_id']] ?? null;
                if (!$l || $l['producto_id'] !== $pr['id'] || $l['deposito'] !== $dep) error_api('El lote elegido de ' . $pr['nombre'] . ' no está en ' . $dep);
                $cand = [$l['id'] => $l];
            }
            uasort($cand, fn($a, $b) => strcmp($a['vencimiento'] ?: '9999', $b['vencimiento'] ?: '9999'));
            $falta = $cant;
            foreach ($cand as $l) {
                if ($falta <= 0) break;
                if (!empty($l['vencimiento']) && $l['vencimiento'] < $hoy) { if (!empty($it['lote_id'])) error_api('El lote ' . $l['lote'] . ' de ' . $pr['nombre'] . ' está vencido: no puede salir'); continue; }
                $toma = min($falta, (float)$lotes[$l['id']]['cantidad']); if ($toma <= 0) continue;
                $lotes[$l['id']]['cantidad'] = agro_num((float)$lotes[$l['id']]['cantidad'] - $toma); $falta = agro_num($falta - $toma);
                $salen[] = ['producto_id' => $pr['id'], 'producto' => $pr['nombre'], 'principio_activo' => $pr['principio_activo'] ?? '', 'clase_tox' => $pr['clase_tox'] ?? '', 'registro_senasa' => $pr['registro_senasa'] ?? '',
                    'lote_id' => $l['id'], 'lote' => $l['lote'], 'vencimiento' => $l['vencimiento'], 'cantidad' => agro_num($toma), 'unidad' => $pr['unidad'], 'envases' => agro_envases($pr, $toma), 'envase' => $pr['envase'] ?? '', 'contenido' => $pr['contenido']];
            }
            if ($falta > 0) {
                $disp = agro_num($cant - $falta);
                error_api('No alcanza el stock de ' . $pr['nombre'] . ' en ' . $dep . ': hay ' . $disp . ' ' . $pr['unidad'] . ' sin vencer' . (!empty($it['lote_id']) ? ' en ese lote' : '') . ' y pediste ' . $cant);
            }
        }
        if (!$salen) error_api('El remito no tiene productos');
        if ($pideReceta && ($receta['numero'] === '' || $receta['profesional'] === '')) error_api('Hay productos que se entregan con receta agronómica: poné el número de receta y el ingeniero agrónomo');
        foreach ($salen as $s) $envases += (int)$s['envases'];
        $numero = sprintf('%05d-%08d', (int)$conf['pv'], (int)$conf['proximo']);
        foreach (agro_todos('AgroRemito') as $r) if ($r['numero'] === $numero) error_api('Ya existe el remito ' . $numero . '. Revisá la numeración en Configuración.');
        $conf['proximo'] = (int)$conf['proximo'] + 1; agro_guardar_conf($conf);
        // cliente: se guarda o se actualiza, y suma los envases que se lleva (Ley 27.279)
        $clienteId = '';
        foreach (agro_todos('AgroCliente') as $x) if (($cli['cuit'] !== '' && ($x['cuit'] ?? '') === $cli['cuit']) || mb_strtolower($x['razon_social']) === mb_strtolower($cli['razon_social'])) { $clienteId = $x['id']; $x = array_merge($x, array_filter($cli)); $x['envases_entregados'] = (int)($x['envases_entregados'] ?? 0) + $envases; agro_set('AgroCliente', $x); break; }
        if ($clienteId === '') { $r = crear('AgroCliente', $cli + ['envases_entregados' => $envases, 'envases_devueltos' => 0, 'establecimientos' => []], $u); $clienteId = $r['id']; }
        $cx = agro_uno('AgroCliente', $clienteId); $est = agro_txt($p['establecimiento'] ?? '', 80);
        if ($est !== '' && !in_array($est, $cx['establecimientos'] ?? [], true)) { $cx['establecimientos'][] = $est; agro_set('AgroCliente', $cx); }
        $rem = crear('AgroRemito', ['numero' => $numero, 'fecha' => date('Y-m-d'), 'hora' => date('H:i'), 'estado' => 'emitido', 'deposito' => $dep, 'cliente_id' => $clienteId, 'cliente' => $cli,
            'establecimiento' => $est, 'localidad' => agro_txt($p['localidad'] ?? '', 60), 'receta' => $receta, 'transporte' => $trans, 'cot' => agro_txt($p['cot'] ?? '', 30),
            'items' => $salen, 'envases' => $envases, 'observaciones' => agro_txt($p['observaciones'] ?? '', 300), 'por' => $u['full_name'] ?: $u['email']], $u);
        foreach ($salen as $s) { $l = $lotes[$s['lote_id']]; agro_set('AgroLote', $l); agro_mov('salida', $l, -$s['cantidad'], $u, ['detalle' => 'Remito ' . $numero . ' · ' . $cli['razon_social'], 'remito_id' => $rem['id']]); }
        responder(agro_uno('AgroRemito', $rem['id']) + ['empresa' => $conf['empresa']]);
    }

    if ($nombre === 'agroRemitoAnular') {
        if (!$admin) error_api('Solo el dueño o encargado anula remitos', 403);
        $r = agro_uno('AgroRemito', (string)($p['id'] ?? ''));
        if ($r['estado'] !== 'emitido') error_api('Ese remito ya está anulado');
        $motivo = agro_txt($p['motivo'] ?? '', 120); if (mb_strlen($motivo) < 3) error_api('Poné el motivo');
        foreach ($r['items'] as $s) {
            $l = agro_uno('AgroLote', $s['lote_id']); $l['cantidad'] = agro_num((float)$l['cantidad'] + (float)$s['cantidad']); agro_set('AgroLote', $l);
            agro_mov('anulacion', $l, (float)$s['cantidad'], $u, ['detalle' => 'Anulación remito ' . $r['numero'] . ': ' . $motivo, 'remito_id' => $r['id']]);
        }
        if (!empty($r['cliente_id'])) { try { $c = agro_uno('AgroCliente', $r['cliente_id']); $c['envases_entregados'] = max(0, (int)$c['envases_entregados'] - (int)$r['envases']); agro_set('AgroCliente', $c); } catch (Throwable $e) { /* cliente borrado */ } }
        $r['estado'] = 'anulado'; $r['anulado'] = ['por' => $u['full_name'] ?: $u['email'], 'fecha' => date('c'), 'motivo' => $motivo];
        agro_set('AgroRemito', $r);
        responder($r);
    }

    if ($nombre === 'agroAjuste') {
        if (!$admin) error_api('Solo el dueño o encargado ajusta stock', 403);
        $l = agro_uno('AgroLote', (string)($p['lote_id'] ?? ''));
        $cant = agro_num((float)($p['cantidad'] ?? 0)); if ($cant == 0) error_api('Poné cuánto se ajusta (negativo si falta)');
        $motivo = agro_txt($p['motivo'] ?? '', 120); if (mb_strlen($motivo) < 3) error_api('Poné el motivo (rotura, derrame, recuento…)');
        if ((float)$l['cantidad'] + $cant < 0) error_api('El lote quedaría en negativo');
        $l['cantidad'] = agro_num((float)$l['cantidad'] + $cant); agro_set('AgroLote', $l);
        agro_mov('ajuste', $l, $cant, $u, ['detalle' => $motivo]);
        responder($l);
    }

    if ($nombre === 'agroEnvaseDevolucion') {
        $c = agro_uno('AgroCliente', (string)($p['cliente_id'] ?? ''));
        $n = (int)($p['cantidad'] ?? 0); if ($n <= 0) error_api('Poné cuántos envases devuelve');
        $r = crear('AgroEnvase', ['fecha' => date('c'), 'cliente_id' => $c['id'], 'cliente' => $c['razon_social'], 'cantidad' => $n, 'triple_lavado' => !empty($p['triple_lavado']),
            'cat' => agro_txt($p['cat'] ?? '', 80), 'certificado' => agro_txt($p['certificado'] ?? '', 40), 'por' => $u['full_name'] ?: $u['email']], $u);
        $c['envases_devueltos'] = (int)($c['envases_devueltos'] ?? 0) + $n; agro_set('AgroCliente', $c);
        responder(['ok' => true, 'id' => $r['id'], 'cliente' => $c]);
    }

    if ($nombre === 'agroDemo') {
        if (!$admin) error_api('Solo el dueño', 403);
        if (($p['accion'] ?? '') === 'borrar') {
            db()->exec("DELETE FROM nf_registros WHERE entidad IN ('AgroProducto','AgroLote','AgroMov','AgroRemito','AgroIngreso','AgroCliente','AgroEnvase')");
            $conf['proximo'] = 1; agro_guardar_conf($conf);
            responder(['ok' => true]);
        }
        if (agro_todos('AgroProducto')) error_api('Ya hay productos cargados. Para cargar el ejemplo, primero borrá todo.');
        if ($lk) flock($lk, LOCK_UN);
        agro_cargar_demo($u);
        responder(['ok' => true]);
    }
    error_api('Función desconocida', 404);
}

// Datos de ejemplo para mostrar el sistema (productos genéricos por principio activo; registros SENASA ficticios)
function agro_cargar_demo(array $u): void {
    $conf = agro_conf();
    $conf['depositos'] = ['Depósito central', 'Depósito ruta 5'];
    if (!$conf['empresa']['razon_social']) $conf['empresa'] = ['razon_social' => 'Empresa de ejemplo S.A.', 'cuit' => '30-00000000-0', 'domicilio' => 'Ruta 5 km 000', 'localidad' => 'Buenos Aires', 'responsable' => 'Ing. Agr. (responsable técnico)', 'matricula' => '0000', 'registro' => 'Expendedor N.º 0000'];
    agro_guardar_conf($conf);
    $P = [
        ['Glifosato 66,2% SL', 'Glifosato (sal potásica)', '66,2%', 'SL', 'herbicida', 'IV', 20, 'L', 'Bidón', 400],
        ['Atrazina 90% WG', 'Atrazina', '90%', 'WG', 'herbicida', 'IV', 10, 'kg', 'Bolsa', 100],
        ['2,4-D Sal Amina 60%', '2,4-D (sal dimetilamina)', '60%', 'SL', 'herbicida', 'II', 20, 'L', 'Bidón', 200],
        ['Cletodim 24% EC', 'Cletodim', '24%', 'EC', 'herbicida', 'III', 5, 'L', 'Bidón', 40],
        ['S-Metolacloro 96% EC', 'S-Metolacloro', '96%', 'EC', 'herbicida', 'III', 20, 'L', 'Bidón', 100],
        ['Lambdacialotrina 5% EC', 'Lambdacialotrina', '5%', 'EC', 'insecticida', 'II', 5, 'L', 'Bidón', 20],
        ['Azoxistrobina + Ciproconazol', 'Azoxistrobina 20% + Ciproconazol 8%', '28%', 'SC', 'fungicida', 'III', 5, 'L', 'Bidón', 30],
        ['Aceite metilado de soja', 'Ésteres metílicos de aceite de soja', '85%', 'EC', 'coadyuvante', 'IV', 20, 'L', 'Bidón', 100],
    ];
    $ids = [];
    foreach ($P as $i => $x) {
        $r = crear('AgroProducto', ['nombre' => $x[0], 'principio_activo' => $x[1], 'concentracion' => $x[2], 'formulacion' => $x[3], 'tipo' => $x[4], 'clase_tox' => $x[5], 'contenido' => $x[6], 'unidad' => $x[7],
            'envase' => $x[8], 'stock_minimo' => $x[9], 'registro_senasa' => 'DEMO-' . str_pad((string)(30000 + $i * 137), 5, '0', STR_PAD_LEFT), 'marca' => 'Ejemplo', 'codigo_barras' => '', 'requiere_receta' => $x[4] !== 'coadyuvante', 'inactivo' => false], $u);
        $ids[] = $r['id'];
    }
    $ing = function ($prov, $comp, $dep, $items) use ($u) {
        funcion_agro_interna('agroIngreso', ['proveedor' => $prov, 'comprobante' => $comp, 'deposito' => $dep, 'items' => $items], $u);
    };
    $v = fn($m) => date('Y-m-d', strtotime($m));
    $ing('Distribuidora Agro Norte', 'Remito 0003-00012458', 'Depósito central', [
        ['producto_id' => $ids[0], 'lote' => 'GL2611A', 'vencimiento' => $v('+20 months'), 'cantidad' => 1200],
        ['producto_id' => $ids[0], 'lote' => 'GL2605C', 'vencimiento' => $v('+50 days'), 'cantidad' => 200],
        ['producto_id' => $ids[1], 'lote' => 'AT2609', 'vencimiento' => $v('+24 months'), 'cantidad' => 300],
        ['producto_id' => $ids[2], 'lote' => 'DA2610B', 'vencimiento' => $v('+18 months'), 'cantidad' => 400],
        ['producto_id' => $ids[3], 'lote' => 'CL2512', 'vencimiento' => $v('-10 days'), 'cantidad' => 15],
        ['producto_id' => $ids[3], 'lote' => 'CL2608', 'vencimiento' => $v('+14 months'), 'cantidad' => 60],
    ]);
    $ing('Agroinsumos del Sur', 'Factura A 0005-00004411', 'Depósito central', [
        ['producto_id' => $ids[4], 'lote' => 'SM2607', 'vencimiento' => $v('+22 months'), 'cantidad' => 240],
        ['producto_id' => $ids[5], 'lote' => 'LC2604', 'vencimiento' => $v('+75 days'), 'cantidad' => 30],
        ['producto_id' => $ids[6], 'lote' => 'AC2609', 'vencimiento' => $v('+26 months'), 'cantidad' => 45],
        ['producto_id' => $ids[7], 'lote' => 'AM2610', 'vencimiento' => $v('+30 months'), 'cantidad' => 300],
    ]);
    $ing('Distribuidora Agro Norte', 'Remito 0003-00012502', 'Depósito ruta 5', [
        ['producto_id' => $ids[0], 'lote' => 'GL2611A', 'vencimiento' => $v('+20 months'), 'cantidad' => 600],
        ['producto_id' => $ids[2], 'lote' => 'DA2610B', 'vencimiento' => $v('+18 months'), 'cantidad' => 100],
    ]);
    $tr = ['transportista' => 'Transporte Los Álamos', 'chofer' => 'Juan Pérez', 'dni' => '28111222', 'patente' => 'AB123CD', 'acoplado' => ''];
    $rec = ['numero' => 'RAO-000123', 'profesional' => 'Ing. Agr. María López', 'matricula' => '12345'];
    funcion_agro_interna('agroRemito', ['deposito' => 'Depósito central', 'cliente' => ['razon_social' => 'Estancia La Esperanza S.A.', 'cuit' => '30711111119', 'localidad' => 'Pellegrini'],
        'establecimiento' => 'Campo La Esperanza', 'localidad' => 'Pellegrini', 'receta' => $rec, 'transporte' => $tr,
        'items' => [['producto_id' => $ids[0], 'cantidad' => 300], ['producto_id' => $ids[2], 'cantidad' => 60], ['producto_id' => $ids[7], 'cantidad' => 40]]], $u);
    funcion_agro_interna('agroRemito', ['deposito' => 'Depósito central', 'cliente' => ['razon_social' => 'Martínez Hnos. S.H.', 'cuit' => '30722222228', 'localidad' => 'Salliqueló'],
        'establecimiento' => 'La Martita', 'localidad' => 'Salliqueló', 'receta' => ['numero' => 'RAO-000131', 'profesional' => 'Ing. Agr. Pablo Díaz', 'matricula' => '23456'],
        'transporte' => ['retira_cliente' => true], 'items' => [['producto_id' => $ids[3], 'cantidad' => 20], ['producto_id' => $ids[4], 'cantidad' => 80]]], $u);
    $cl = agro_todos('AgroCliente');
    foreach ($cl as $c) if ($c['razon_social'] === 'Estancia La Esperanza S.A.') funcion_agro_interna('agroEnvaseDevolucion', ['cliente_id' => $c['id'], 'cantidad' => 10, 'triple_lavado' => true, 'cat' => 'CAT de ejemplo', 'certificado' => 'C-00087'], $u);
}
// Llama a una función de agro sin cortar con la respuesta (para armar el ejemplo)
function funcion_agro_interna(string $nombre, array $p, array $u): void {
    $GLOBALS['__agro_interno'] = true;
    try { funcion_agro($nombre, $p, $u); } catch (AgroRespuesta $r) { /* siguió */ }
    finally { unset($GLOBALS['__agro_interno']); }
}
class AgroRespuesta extends Exception {}
