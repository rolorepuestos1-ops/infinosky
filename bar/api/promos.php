<?php
// ============================================================
//  Infinosky Super — Promociones
//  · Lleva N y paga M (2x1, 3x2, 4x3…), mezclando productos del mismo grupo
//  · 2da unidad al X % de descuento
//  · Combo a precio fijo (ej. fernet + coca a $ 12.000)
//  Se pueden limitar por fecha y por días de la semana (ej. "martes 2x1").
//  El cálculo es el mismo que el del navegador (src/lib/promos.js): el servidor es el que manda.
// ============================================================
const PROMO_ENT = 'Promocion';

function promo_todas(): array {
    $o = [];
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ?');
    $st->execute([PROMO_ENT]);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $o[] = $d; }
    usort($o, fn($a, $b) => strcmp((string)$a['id'], (string)$b['id']));
    return $o;
}

// Activas hoy (fecha y día de la semana)
function promo_vigentes(?string $fecha = null): array {
    $fecha = $fecha ?: date('Y-m-d');
    $dia = (int)date('w', strtotime($fecha));
    return array_values(array_filter(promo_todas(), function ($p) use ($fecha, $dia) {
        if (empty($p['activa'])) return false;
        if (!empty($p['desde']) && $fecha < $p['desde']) return false;
        if (!empty($p['hasta']) && $fecha > $p['hasta']) return false;
        $dias = array_map('intval', (array)($p['dias'] ?? []));
        if ($dias && !in_array($dia, $dias, true)) return false;
        return true;
    }));
}

// Lo mínimo que necesita la caja / el autocobro para calcular
function promo_publica(array $p): array {
    return ['id' => $p['id'], 'nombre' => (string)($p['nombre'] ?? ''), 'tipo' => (string)($p['tipo'] ?? ''),
            'n' => (int)($p['n'] ?? 0), 'm' => (int)($p['m'] ?? 0), 'pct' => (float)($p['pct'] ?? 0), 'precio' => (float)($p['precio'] ?? 0),
            'productos' => array_values(array_map('strval', (array)($p['productos'] ?? []))),
            'componentes' => array_values(array_map(fn($c) => ['repuesto_id' => (string)$c['repuesto_id'], 'cantidad' => max(1, (int)$c['cantidad'])], (array)($p['componentes'] ?? [])))];
}

// lineas: [['repuesto_id', 'cantidad', 'precio_unitario'], …]  (los pesables no entran)
// → ['descuento' => total, 'detalle' => [['promo_id','nombre','monto','veces']], 'por_linea' => [indice => monto]]
function promo_aplicar(array $lineas, ?array $promos = null): array {
    $promos = $promos ?? array_map('promo_publica', promo_vigentes());
    // combos primero, después el resto, siempre en el mismo orden
    usort($promos, fn($a, $b) => (($a['tipo'] === 'combo') ? 0 : 1) <=> (($b['tipo'] === 'combo') ? 0 : 1) ?: strcmp((string)$a['id'], (string)$b['id']));
    $unidades = [];
    foreach (array_values($lineas) as $i => $l) {
        $c = (float)($l['cantidad'] ?? 0); $pr = round((float)($l['precio_unitario'] ?? 0), 2);
        if ($c < 1 || abs($c - round($c)) > 1e-6 || $pr <= 0) continue;
        for ($k = 0; $k < min((int)round($c), 500); $k++) $unidades[] = ['i' => $i, 'id' => (string)($l['repuesto_id'] ?? ''), 'p' => $pr, 'usada' => false, 'd' => 0.0];
    }
    $detalle = [];
    $ordenar = function (array &$idx) use (&$unidades) { usort($idx, fn($a, $b) => ($unidades[$b]['p'] <=> $unidades[$a]['p']) ?: ($unidades[$a]['i'] <=> $unidades[$b]['i']) ?: ($a <=> $b)); };
    foreach ($promos as $pm) {
        $monto = 0.0; $veces = 0;
        if ($pm['tipo'] === 'combo') {
            $comp = $pm['componentes'];
            if (!$comp || $pm['precio'] <= 0) continue;
            $libres = [];
            foreach ($comp as $c) { $libres[$c['repuesto_id']] = []; }
            foreach ($unidades as $k => $un) if (!$un['usada'] && isset($libres[$un['id']])) $libres[$un['id']][] = $k;
            foreach ($libres as &$lst) $ordenar($lst); unset($lst);
            $max = PHP_INT_MAX;
            foreach ($comp as $c) $max = min($max, intdiv(count($libres[$c['repuesto_id']]), $c['cantidad']));
            for ($v = 0; $v < $max; $v++) {
                $tomadas = [];
                foreach ($comp as $c) for ($q = 0; $q < $c['cantidad']; $q++) $tomadas[] = array_shift($libres[$c['repuesto_id']]);
                $suma = 0.0; foreach ($tomadas as $k) $suma += $unidades[$k]['p'];
                $desc = round($suma - $pm['precio'], 2);
                if ($desc <= 0) break;
                foreach ($tomadas as $k) { $unidades[$k]['usada'] = true; $unidades[$k]['d'] += $desc * $unidades[$k]['p'] / $suma; }
                $monto += $desc; $veces++;
            }
        } else {
            $n = $pm['tipo'] === 'segunda' ? 2 : (int)$pm['n'];
            if ($n < 2) continue;
            $prods = array_flip($pm['productos']);
            $eleg = [];
            foreach ($unidades as $k => $un) if (!$un['usada'] && isset($prods[$un['id']])) $eleg[] = $k;
            $ordenar($eleg);
            $grupos = intdiv(count($eleg), $n);
            for ($g = 0; $g < $grupos; $g++) {
                $grupo = array_slice($eleg, $g * $n, $n);
                foreach ($grupo as $k) $unidades[$k]['usada'] = true;
                if ($pm['tipo'] === 'segunda') {
                    $k = end($grupo); $d = round($unidades[$k]['p'] * min(100, max(0, $pm['pct'])) / 100, 2);
                    $unidades[$k]['d'] += $d; $monto += $d;
                } else {
                    $gratis = max(0, min($n - 1, $n - (int)$pm['m']));
                    foreach (array_slice($grupo, $n - $gratis) as $k) { $unidades[$k]['d'] += $unidades[$k]['p']; $monto += $unidades[$k]['p']; }
                }
                $veces++;
            }
        }
        if ($veces > 0 && $monto > 0) $detalle[] = ['promo_id' => $pm['id'], 'nombre' => $pm['nombre'], 'monto' => round($monto, 2), 'veces' => $veces];
    }
    $porLinea = [];
    foreach ($unidades as $un) if ($un['d'] > 0) $porLinea[$un['i']] = ($porLinea[$un['i']] ?? 0) + $un['d'];
    foreach ($porLinea as $i => $v) $porLinea[$i] = round($v, 2);
    return ['descuento' => round(array_sum($porLinea), 2), 'detalle' => $detalle, 'por_linea' => $porLinea];
}

// Nombre automático si el dueño no pone uno
function promo_nombre_auto(array $p, array $nombres): string {
    $prod = count($nombres) === 1 ? $nombres[0] : (count($nombres) . ' productos');
    if ($p['tipo'] === 'nxm') return $p['n'] . 'x' . $p['m'] . ' en ' . $prod;
    if ($p['tipo'] === 'segunda') return '2da unidad al ' . rtrim(rtrim(number_format($p['pct'], 1, ',', ''), '0'), ',') . ' % en ' . $prod;
    return 'Combo ' . implode(' + ', $nombres);
}

function funcion_promos(string $nombre, array $p, array $u): void {
    // La caja y el autocobro piden las promos de hoy para mostrarlas mientras se escanea
    if ($nombre === 'promoVigentes') {
        responder(['promos' => array_map('promo_publica', promo_vigentes())]);
    }
    if ($nombre === 'promoCalcular') {
        responder(promo_aplicar((array)($p['lineas'] ?? [])));
    }
    if (!es_admin($u)) error_api('Solo el dueño puede manejar las promociones', 403);

    if ($nombre === 'promoLista') {
        $todas = promo_todas();
        $ids = [];
        foreach ($todas as $x) { foreach ((array)($x['productos'] ?? []) as $i) $ids[] = (string)$i; foreach ((array)($x['componentes'] ?? []) as $c) $ids[] = (string)$c['repuesto_id']; }
        $reps = []; foreach (rep_cargar(array_values(array_unique($ids))) as $r) $reps[$r['id']] = ['id' => $r['id'], 'nombre' => (string)($r['nombre'] ?? ''), 'precio_venta' => (float)($r['precio_venta'] ?? 0)];
        // cuántas veces se usó cada una en los últimos 30 días y cuánto se descontó
        $uso = [];
        $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND datos LIKE '%promos%' AND created_date >= ?");
        $st->execute([date('Y-m-d', strtotime('-30 days'))]);
        $vistas = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            foreach ((array)($d['promos'] ?? []) as $pr) {
                $clave = ($d['venta_id'] ?? '') . '|' . ($pr['promo_id'] ?? '');
                if (isset($vistas[$clave])) continue; $vistas[$clave] = 1;
                $id = (string)($pr['promo_id'] ?? '');
                $uso[$id]['ventas'] = ($uso[$id]['ventas'] ?? 0) + 1;
                $uso[$id]['descuento'] = ($uso[$id]['descuento'] ?? 0) + (float)($pr['monto'] ?? 0);
            }
        }
        $vig = array_column(promo_vigentes(), 'id');
        responder(['promos' => array_map(fn($x) => $x + ['hoy' => in_array($x['id'], $vig, true), 'uso' => $uso[$x['id']] ?? ['ventas' => 0, 'descuento' => 0]], $todas), 'productos' => $reps]);
    }

    if ($nombre === 'promoGuardar') {
        $tipo = in_array($p['tipo'] ?? '', ['nxm', 'segunda', 'combo'], true) ? $p['tipo'] : error_api('Elegí el tipo de promoción');
        $d = ['tipo' => $tipo, 'activa' => !isset($p['activa']) || !empty($p['activa']),
              'desde' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['desde'] ?? '')) ? $p['desde'] : '',
              'hasta' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['hasta'] ?? '')) ? $p['hasta'] : '',
              'dias' => array_values(array_unique(array_filter(array_map('intval', (array)($p['dias'] ?? [])), fn($x) => $x >= 0 && $x <= 6))),
              'n' => 0, 'm' => 0, 'pct' => 0, 'precio' => 0, 'productos' => [], 'componentes' => []];
        if ($d['desde'] && $d['hasta'] && $d['hasta'] < $d['desde']) error_api('La fecha "hasta" es anterior a "desde"');
        if (count($d['dias']) === 7) $d['dias'] = [];
        $nombres = [];
        if ($tipo === 'combo') {
            $comp = [];
            foreach ((array)($p['componentes'] ?? []) as $c) {
                $id = (string)($c['repuesto_id'] ?? ''); $q = max(1, min(50, (int)($c['cantidad'] ?? 1)));
                if ($id === '' || !obtener_fila('Repuesto', $id)) continue;
                $comp[$id] = ['repuesto_id' => $id, 'cantidad' => ($comp[$id]['cantidad'] ?? 0) + $q];
            }
            $comp = array_values($comp);
            if (!$comp || (count($comp) === 1 && $comp[0]['cantidad'] < 2)) error_api('Un combo lleva al menos 2 productos');
            $precio = round((float)($p['precio'] ?? 0), 2);
            $suma = 0;
            foreach ($comp as $c) { $r = rep_cargar([$c['repuesto_id']])[0] ?? []; $suma += (float)($r['precio_venta'] ?? 0) * $c['cantidad']; $nombres[] = ($c['cantidad'] > 1 ? $c['cantidad'] . ' ' : '') . ($r['nombre'] ?? ''); }
            if ($precio <= 0) error_api('Poné el precio del combo');
            if ($precio >= $suma) error_api('El precio del combo tiene que ser menor que comprar todo suelto (' . number_format($suma, 0, ',', '.') . ')');
            $d['componentes'] = $comp; $d['precio'] = $precio;
        } else {
            $ids = array_values(array_unique(array_filter(array_map('strval', (array)($p['productos'] ?? [])))));
            $ids = array_values(array_filter($ids, fn($id) => (bool)obtener_fila('Repuesto', $id)));
            if (!$ids) error_api('Elegí al menos un producto');
            foreach (rep_cargar($ids) as $r) $nombres[] = (string)($r['nombre'] ?? '');
            $d['productos'] = $ids;
            if ($tipo === 'nxm') {
                $d['n'] = (int)($p['n'] ?? 0); $d['m'] = (int)($p['m'] ?? 0);
                if ($d['n'] < 2 || $d['n'] > 12 || $d['m'] < 1 || $d['m'] >= $d['n']) error_api('Revisá la promo: lleva N y paga M (M menor que N, por ejemplo 2x1 o 3x2)');
            } else {
                $d['pct'] = round((float)($p['pct'] ?? 0), 1);
                if ($d['pct'] <= 0 || $d['pct'] > 100) error_api('El descuento de la 2da unidad va de 1 a 100 %');
            }
        }
        $d['nombre'] = trim(mb_substr((string)($p['nombre'] ?? ''), 0, 80)) ?: mb_substr(promo_nombre_auto($d, $nombres), 0, 80);
        $id = (string)($p['id'] ?? '');
        if ($id !== '' && obtener_fila(PROMO_ENT, $id)) $r = actualizar(PROMO_ENT, $id, $d, $u);
        else $r = crear(PROMO_ENT, $d, $u);
        responder(['ok' => true, 'promo' => $r]);
    }

    if ($nombre === 'promoActivar') {
        $id = (string)($p['id'] ?? '');
        if (!obtener_fila(PROMO_ENT, $id)) error_api('No se encontró la promoción');
        actualizar(PROMO_ENT, $id, ['activa' => !empty($p['activa'])], $u);
        responder(['ok' => true]);
    }

    if ($nombre === 'promoBorrar') {
        $id = (string)($p['id'] ?? '');
        db()->prepare('DELETE FROM nf_registros WHERE entidad = ? AND id = ?')->execute([PROMO_ENT, $id]);
        responder(['ok' => true]);
    }
    error_api('Función de promociones desconocida', 404);
}
