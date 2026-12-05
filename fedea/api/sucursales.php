<?php
// ============================================================
//  Infinosky Super — Varias sucursales
//  · Con una sola sucursal todo funciona como siempre (nada cambia).
//  · Con dos o más: cada venta, movimiento de caja, cierre y movimiento de stock queda marcado
//    con su sucursal; cada empleado trabaja en la suya; el dueño ve una o todas juntas.
//  · El stock se lleva por sucursal (stock_suc) y "cantidad" sigue siendo el total.
//  Lo que había antes de crear la segunda sucursal queda en la principal (la primera).
// ============================================================
require_once __DIR__ . '/ia.php'; // ajuste_leer / ajuste_guardar
const SUC_ENT = ['Movimiento', 'SalidaRepuesto', 'MovimientoStock', 'CierreCaja', 'Autocobro'];

function suc_lista(): array {
    $l = json_decode((string)ajuste_leer('sucursales'), true);
    return is_array($l) ? array_values(array_filter($l, fn($s) => is_array($s) && !empty($s['id']))) : [];
}
function suc_activo(): bool { return count(suc_lista()) >= 2; }
function suc_principal(): string { return (string)(suc_lista()[0]['id'] ?? ''); }
function suc_asignaciones(): array { $a = json_decode((string)ajuste_leer('suc_usuarios'), true); return is_array($a) ? $a : []; }
function suc_existe(string $id): bool { foreach (suc_lista() as $s) if ($s['id'] === $id) return true; return false; }

// Qué sucursal se ve y en cuál se registra lo nuevo, para este pedido
function suc_contexto(): array {
    if (isset($GLOBALS['__suc_ctx'])) return $GLOBALS['__suc_ctx'];
    $ctx = ['activo' => false, 'ver' => 'todas', 'crear' => ''];
    if (suc_activo()) {
        $u = usuario_actual();
        $asig = $u ? (string)(suc_asignaciones()[$u['id']] ?? '') : '';
        if ($asig !== '' && !suc_existe($asig)) $asig = '';
        $pedida = preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($_SERVER['HTTP_X_NF_SUCURSAL'] ?? ''));
        if (!empty($GLOBALS['__suc_todas'])) { $ver = 'todas'; }
        elseif ($u && !es_admin($u) && $asig !== '') { $ver = $asig; }                 // el empleado, siempre en la suya
        elseif ($pedida !== '' && ($pedida === 'todas' || suc_existe($pedida))) { $ver = $pedida; }
        else { $ver = ($u && es_admin($u)) ? 'todas' : ($asig ?: suc_principal()); }
        $crear = $ver !== 'todas' ? $ver : ($asig ?: suc_principal());
        $ctx = ['activo' => true, 'ver' => $ver, 'crear' => $crear];
    }
    return $GLOBALS['__suc_ctx'] = $ctx;
}
function suc_de(array $d): string { return (string)($d['sucursal_id'] ?? '') ?: suc_principal(); }
function suc_coincide(array $d): bool { $c = suc_contexto(); return !$c['activo'] || $c['ver'] === 'todas' || suc_de($d) === $c['ver']; }

// Stock por sucursal de un producto (si nunca se separó, todo está en la principal)
function suc_stock(array $d): array {
    $s = is_array($d['stock_suc'] ?? null) ? $d['stock_suc'] : null;
    if ($s === null) return [suc_principal() => (float)($d['cantidad'] ?? 0)];
    return array_map('floatval', $s);
}

function funcion_sucursales(string $nombre, array $p, array $u): void {
    if ($nombre === 'sucLista') {
        $c = suc_contexto();
        $r = ['sucursales' => suc_lista(), 'activo' => $c['activo'], 'ver' => $c['ver'], 'mia' => (string)(suc_asignaciones()[$u['id']] ?? '')];
        if (es_admin($u)) {
            $r['asignaciones'] = suc_asignaciones();
            $r['usuarios'] = array_map(fn($x) => ['id' => $x['id'], 'nombre' => trim((string)$x['full_name']) ?: $x['email'], 'email' => $x['email'], 'rol' => $x['role']],
                db()->query('SELECT id, email, full_name, role FROM nf_usuarios ORDER BY full_name')->fetchAll());
        }
        responder($r);
    }
    if (!es_admin($u)) error_api('Solo el dueño puede manejar las sucursales', 403);

    if ($nombre === 'sucGuardar') {
        $actual = []; foreach (suc_lista() as $s) $actual[$s['id']] = $s;
        $nueva = [];
        foreach (array_slice((array)($p['sucursales'] ?? []), 0, 30) as $s) {
            $nom = trim(mb_substr((string)($s['nombre'] ?? ''), 0, 60));
            if ($nom === '') continue;
            $id = (string)($s['id'] ?? '');
            if ($id === '' || !isset($actual[$id])) $id = 'S' . strtoupper(bin2hex(random_bytes(4)));
            $nueva[] = ['id' => $id, 'nombre' => $nom, 'direccion' => trim(mb_substr((string)($s['direccion'] ?? ''), 0, 120)), 'pv_arca' => max(0, min(99998, (int)($s['pv_arca'] ?? 0)))];
        }
        // no se puede sacar una sucursal que ya tiene movimientos ni cambiar cuál es la principal
        $ids = array_column($nueva, 'id');
        foreach ($actual as $id => $s) {
            if (in_array($id, $ids, true)) continue;
            if ($id === suc_principal()) error_api('La sucursal principal (' . $s['nombre'] . ') no se puede borrar');
            $st = db()->prepare("SELECT COUNT(*) FROM nf_registros WHERE datos LIKE ?"); $st->execute(['%"sucursal_id":"' . $id . '"%']);
            if ((int)$st->fetchColumn() > 0) error_api('La sucursal ' . $s['nombre'] . ' ya tiene ventas o movimientos: no se puede borrar');
        }
        if ($actual && $nueva && $nueva[0]['id'] !== suc_principal()) error_api('La primera de la lista tiene que seguir siendo la principal');
        ajuste_guardar('sucursales', json_encode($nueva, JSON_UNESCAPED_UNICODE));
        unset($GLOBALS['__suc_ctx']);
        responder(['ok' => true, 'sucursales' => $nueva]);
    }

    if ($nombre === 'sucAsignar') {
        $uid = (string)($p['usuario_id'] ?? ''); $sid = (string)($p['sucursal_id'] ?? '');
        if ($sid !== '' && !suc_existe($sid)) error_api('Esa sucursal no existe');
        $a = suc_asignaciones();
        if ($sid === '') unset($a[$uid]); else $a[$uid] = $sid;
        ajuste_guardar('suc_usuarios', json_encode($a));
        responder(['ok' => true]);
    }

    // Pasar mercadería de una sucursal a otra
    if ($nombre === 'sucTraspaso') {
        $id = (string)($p['repuesto_id'] ?? ''); $de = (string)($p['desde'] ?? ''); $a = (string)($p['hacia'] ?? '');
        $cant = (float)str_replace(',', '.', (string)($p['cantidad'] ?? 0));
        if (!suc_existe($de) || !suc_existe($a) || $de === $a) error_api('Elegí la sucursal de origen y la de destino');
        if ($cant <= 0) error_api('Poné la cantidad');
        $f = obtener_fila('Repuesto', $id); if (!$f) error_api('No se encontró el producto');
        $d = json_decode($f['datos'], true) ?: [];
        $s = suc_stock($d);
        if (($s[$de] ?? 0) < $cant) error_api('En esa sucursal hay ' . ($s[$de] ?? 0) . ': no alcanza');
        $s[$de] = ($s[$de] ?? 0) - $cant; $s[$a] = ($s[$a] ?? 0) + $cant;
        $d['stock_suc'] = $s;
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        $nom = []; foreach (suc_lista() as $x) $nom[$x['id']] = $x['nombre'];
        foreach ([[$de, -$cant], [$a, $cant]] as [$sid, $q]) {
            crear('MovimientoStock', ['repuesto_id' => $id, 'repuesto_nombre' => (string)($d['nombre'] ?? ''), 'tipo' => 'traspaso', 'cantidad' => $q,
                'stock_anterior' => ($s[$sid] ?? 0) - $q, 'stock_nuevo' => $s[$sid] ?? 0, 'sucursal_id' => $sid,
                'detalle' => 'Traspaso ' . ($nom[$de] ?? '') . ' → ' . ($nom[$a] ?? ''), 'fecha' => date('Y-m-d')], $u);
        }
        responder(['ok' => true, 'stock_suc' => $s]);
    }
    error_api('Función de sucursales desconocida', 404);
}
