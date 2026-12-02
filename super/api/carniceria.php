<?php
// ============================================================
//  Infinosky Super — Carnicería
//  Media res → despostada (kilos por corte, hueso y grasa) → stock por corte en kilos
//  → venta con la etiqueta de la balanza → conteo de cámara → informe de faltantes.
//  Los cortes son productos de la categoría "carniceria" (el código = PLU de la balanza).
//  Medias reses y conteos se guardan como registros internos (la API general no los toca).
// ============================================================

require_once __DIR__ . '/stock.php';

const CORTES_TIPICOS = ['Asado', 'Vacío', 'Matambre', 'Costeleta', 'Bife ancho', 'Bife angosto', 'Lomo', 'Cuadril', 'Colita de cuadril',
    'Nalga', 'Bola de lomo', 'Cuadrada', 'Peceto', 'Tapa de nalga', 'Paleta', 'Roast beef', 'Tapa de asado', 'Falda', 'Osobuco',
    'Entraña', 'Marucha', 'Garrón', 'Carne picada común', 'Carne picada especial'];

function carne_cortes(): array {
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"categoria\":\"carniceria\"%'");
    $st->execute();
    $o = [];
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['categoria'] ?? '') === 'carniceria') $o[] = ['id' => $f['id']] + $d; }
    usort($o, fn($a, $b) => strcmp((string)($a['nombre'] ?? ''), (string)($b['nombre'] ?? '')));
    return $o;
}

function carne_registros(string $entidad, int $max = 300): array {
    $st = db()->prepare('SELECT id, datos, created_date FROM nf_registros WHERE entidad = ? ORDER BY created_date DESC LIMIT ' . $max);
    $st->execute([$entidad]);
    $o = [];
    foreach ($st as $f) $o[] = ['id' => $f['id'], 'creado' => $f['created_date']] + (json_decode($f['datos'], true) ?: []);
    return $o;
}

function carne_guardar(string $id, array $d): void {
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
}

function carne_num($v): float { return is_numeric(str_replace(',', '.', (string)$v)) ? (float)str_replace(',', '.', (string)$v) : 0.0; }

function funcion_carniceria(string $nombre, array $p, array $u): void {
    $verPlata = ve_ganancias($u);

    // ---- Cortes (productos de la carnicería)
    if ($nombre === 'carneCortes') {
        $o = array_map(fn($r) => ['id' => $r['id'], 'nombre' => $r['nombre'] ?? '', 'codigo' => $r['codigo'] ?? '', 'kilos' => round((float)($r['cantidad'] ?? 0), 3),
            'precio_kg' => (float)($r['precio_venta'] ?? 0), 'costo_kg' => $verPlata ? (float)($r['precio_costo'] ?? 0) : null], carne_cortes());
        responder(['cortes' => $o]);
    }

    if ($nombre === 'carneCortesTipicos') {
        if (!es_admin($u)) error_api('Solo el dueño puede crear los cortes', 403);
        $ya = array_map(fn($r) => mb_strtolower(trim((string)$r['nombre'])), carne_cortes());
        $n = 0;
        foreach (CORTES_TIPICOS as $c) {
            if (in_array(mb_strtolower($c), $ya, true)) continue;
            crear('Repuesto', ['nombre' => $c, 'categoria' => 'carniceria', 'codigo' => '', 'cantidad' => 0, 'stock_minimo' => 1, 'precio_venta' => 0, 'precio_costo' => 0, 'unidad' => 'kg', 'iva' => 10.5], $u);
            $n++;
        }
        responder(['ok' => true, 'creados' => $n]);
    }

    if ($nombre === 'carneCorteGuardar') {
        if (!es_admin($u)) error_api('Solo el dueño puede cambiar los cortes', 403);
        $nom = trim(mb_substr((string)($p['nombre'] ?? ''), 0, 80));
        $cod = preg_replace('/\D/', '', (string)($p['codigo'] ?? ''));
        if ($nom === '') error_api('Falta el nombre del corte');
        if ($cod !== '') foreach (carne_cortes() as $r) {
            if ($r['id'] !== ($p['id'] ?? '') && ltrim((string)$r['codigo'], '0') === ltrim($cod, '0')) error_api('El código ' . $cod . ' ya lo usa "' . $r['nombre'] . '"');
        }
        $datos = ['nombre' => $nom, 'codigo' => $cod, 'precio_venta' => max(0, carne_num($p['precio_kg'] ?? 0)), 'categoria' => 'carniceria', 'unidad' => 'kg'];
        if (!empty($p['id'])) { if (!obtener_fila('Repuesto', (string)$p['id'])) error_api('Corte no encontrado', 404); $r = actualizar('Repuesto', (string)$p['id'], $datos, $u); }
        else $r = crear('Repuesto', $datos + ['cantidad' => 0, 'stock_minimo' => 1, 'precio_costo' => 0, 'iva' => 10.5], $u);
        responder(['ok' => true, 'id' => $r['id']]);
    }

    // ---- Media res que entra
    if ($nombre === 'carneMediaResAlta') {
        $kg = carne_num($p['kilos'] ?? 0);
        if ($kg <= 0 || $kg > 1000) error_api('Kilos inválidos');
        $pkg = carne_num($p['precio_kg'] ?? 0);
        $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d');
        if (!es_admin($u)) $fecha = date('Y-m-d');
        $r = crear('MediaRes', ['fecha' => $fecha, 'frigorifico' => trim(mb_substr((string)($p['frigorifico'] ?? ''), 0, 80)), 'tropa' => trim(mb_substr((string)($p['tropa'] ?? ''), 0, 40)),
            'kilos' => round($kg, 3), 'precio_kg' => $pkg, 'costo_total' => round($kg * $pkg, 2), 'estado' => 'sin_despostar', 'cargo' => (string)($u['full_name'] ?? '')], $u);
        responder(['ok' => true, 'id' => $r['id']]);
    }

    if ($nombre === 'carneMediasReses') {
        $o = array_map(function ($m) use ($verPlata) {
            if (!$verPlata) unset($m['precio_kg'], $m['costo_total'], $m['costos_corte']);
            return $m;
        }, carne_registros('MediaRes', 200));
        responder(['medias' => $o]);
    }

    // ---- Despostada: kilos de cada corte + hueso + grasa
    if ($nombre === 'carneDespostar') {
        $f = obtener_fila('MediaRes', (string)($p['id'] ?? ''));
        if (!$f) error_api('Media res no encontrada', 404);
        $m = json_decode($f['datos'], true) ?: [];
        if (($m['estado'] ?? '') === 'despostada') error_api('Esa media res ya está despostada');
        $cortesOk = array_column(carne_cortes(), null, 'id');
        $lineas = []; $suma = 0.0; $valor = 0.0;
        foreach ((array)($p['cortes'] ?? []) as $c) {
            $kg = round(carne_num($c['kilos'] ?? 0), 3);
            if ($kg <= 0) continue;
            $rc = $cortesOk[(string)($c['repuesto_id'] ?? '')] ?? null;
            if (!$rc) error_api('Hay un corte que no es de la carnicería');
            $lineas[] = ['repuesto_id' => $rc['id'], 'nombre' => $rc['nombre'], 'kilos' => $kg, 'precio_kg' => (float)($rc['precio_venta'] ?? 0)];
            $suma += $kg; $valor += $kg * max(1, (float)($rc['precio_venta'] ?? 0));
        }
        if (!$lineas) error_api('Cargá los kilos de al menos un corte');
        $hueso = round(carne_num($p['hueso'] ?? 0), 3); $grasa = round(carne_num($p['grasa'] ?? 0), 3);
        $kilos = (float)$m['kilos'];
        if ($suma + $hueso + $grasa > $kilos * 1.02) error_api('Los kilos cargados (' . round($suma + $hueso + $grasa, 1) . ') superan los de la media res (' . $kilos . '). Revisá.');
        // Costo de cada corte: el total de la media res se reparte según lo que vale cada corte (costeo por valor de venta)
        $costoTotal = (float)($m['costo_total'] ?? 0);
        $factor = $valor > 0 ? $costoTotal / $valor : 0;
        $pdo = db(); $pdo->beginTransaction();
        foreach ($lineas as &$l) {
            $ckg = round(max(1, $l['precio_kg']) * $factor, 2);
            $l['costo_kg'] = $ckg;
            $rd = json_decode(obtener_fila('Repuesto', $l['repuesto_id'])['datos'], true) ?: [];
            $antes = max(0, (float)($rd['cantidad'] ?? 0)); $cAntes = (float)($rd['precio_costo'] ?? 0);
            $nuevoCosto = $costoTotal > 0 ? round(($antes * $cAntes + $l['kilos'] * $ckg) / ($antes + $l['kilos']), 2) : $cAntes;
            mover_stock($l['repuesto_id'], $l['kilos'], $u, 'entrada', 'Despostada de media res' . (!empty($m['tropa']) ? ' (tropa ' . $m['tropa'] . ')' : ''), ['precio_costo' => $nuevoCosto]);
        }
        unset($l);
        $perdida = round(max(0, $kilos - $suma - $hueso - $grasa), 3);
        $m = array_merge($m, ['estado' => 'despostada', 'despostada_en' => date('c'), 'desposto' => (string)($u['full_name'] ?? ''),
            'cortes' => $lineas, 'kilos_cortes' => round($suma, 3), 'hueso' => $hueso, 'grasa' => $grasa, 'perdida' => $perdida,
            'rendimiento' => $kilos > 0 ? round($suma / $kilos * 100, 1) : 0]);
        carne_guardar($f['id'], $m);
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'rendimiento' => $m['rendimiento'], 'kilos_cortes' => $m['kilos_cortes'], 'perdida' => $perdida]);
    }

    // ---- Conteo de cámara: kilos reales de cada corte. La diferencia queda registrada (faltante o sobrante)
    if ($nombre === 'carneConteo') {
        $cortes = array_column(carne_cortes(), null, 'id');
        $difs = []; $pdo = db(); $pdo->beginTransaction();
        foreach ((array)($p['conteos'] ?? []) as $c) {
            $id = (string)($c['repuesto_id'] ?? '');
            if (!isset($cortes[$id]) || !isset($c['kilos']) || $c['kilos'] === '') continue;
            $real = round(carne_num($c['kilos']), 3);
            if ($real < 0) continue;
            $sis = round((float)($cortes[$id]['cantidad'] ?? 0), 3);
            $dif = round($real - $sis, 3);
            if (abs($dif) < 0.001) continue;
            mover_stock($id, $dif, $u, 'ajuste', 'Conteo de cámara de carnicería');
            $difs[] = ['repuesto_id' => $id, 'nombre' => $cortes[$id]['nombre'], 'sistema' => $sis, 'real' => $real, 'diferencia' => $dif,
                       'precio_kg' => (float)($cortes[$id]['precio_venta'] ?? 0), 'valor' => round($dif * (float)($cortes[$id]['precio_venta'] ?? 0), 2)];
        }
        $faltan = array_sum(array_map(fn($d) => min(0, $d['diferencia']), $difs));
        crear('ConteoCarne', ['fecha' => date('Y-m-d'), 'conto' => (string)($u['full_name'] ?? ''), 'diferencias' => $difs,
            'kilos_faltantes' => round(-$faltan, 3), 'valor_faltante' => round(-array_sum(array_map(fn($d) => min(0, $d['valor']), $difs)), 2)], $u);
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'diferencias' => $difs]);
    }

    // ---- Informe del período
    if ($nombre === 'carneInforme') {
        $desde = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['desde'] ?? '')) ? $p['desde'] : date('Y-m-d', strtotime('-6 days'));
        $hasta = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['hasta'] ?? '')) ? $p['hasta'] : date('Y-m-d');
        $en = fn($fe) => $fe >= $desde && $fe <= $hasta;
        $cortes = carne_cortes(); $ids = array_column($cortes, 'id');
        $porCorte = [];
        foreach ($cortes as $c) $porCorte[$c['id']] = ['nombre' => $c['nombre'], 'codigo' => $c['codigo'] ?? '', 'entro' => 0.0, 'vendido' => 0.0, 'venta' => 0.0, 'costo' => 0.0, 'bajas' => 0.0, 'conteo' => 0.0, 'stock' => round((float)($c['cantidad'] ?? 0), 3), 'precio_kg' => (float)($c['precio_venta'] ?? 0)];
        $R = ['medias' => 0, 'kilos_comprados' => 0.0, 'costo_compras' => 0.0, 'kilos_cortes' => 0.0, 'hueso' => 0.0, 'grasa' => 0.0, 'perdida_desposte' => 0.0,
              'kilos_vendidos' => 0.0, 'venta' => 0.0, 'costo_vendido' => 0.0, 'kilos_bajas' => 0.0, 'kilos_faltantes' => 0.0, 'valor_faltante' => 0.0, 'kilos_sobrantes' => 0.0, 'frigorificos' => []];
        foreach (carne_registros('MediaRes', 2000) as $m) {
            if (!$en((string)($m['fecha'] ?? ''))) continue;
            $R['medias']++; $R['kilos_comprados'] += (float)$m['kilos']; $R['costo_compras'] += (float)($m['costo_total'] ?? 0);
            if (($m['estado'] ?? '') === 'despostada') {
                $R['kilos_cortes'] += (float)$m['kilos_cortes']; $R['hueso'] += (float)$m['hueso']; $R['grasa'] += (float)$m['grasa']; $R['perdida_desposte'] += (float)$m['perdida'];
                foreach ($m['cortes'] ?? [] as $l) if (isset($porCorte[$l['repuesto_id']])) $porCorte[$l['repuesto_id']]['entro'] += (float)$l['kilos'];
                $fr = $m['frigorifico'] ?: 'Sin nombre';
                $R['frigorificos'][$fr] = $R['frigorificos'][$fr] ?? ['medias' => 0, 'kilos' => 0.0, 'cortes' => 0.0];
                $R['frigorificos'][$fr]['medias']++; $R['frigorificos'][$fr]['kilos'] += (float)$m['kilos']; $R['frigorificos'][$fr]['cortes'] += (float)$m['kilos_cortes'];
            }
        }
        if ($ids) {
            $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND created_date >= ?");
            $st->execute([$desde]);
            foreach ($st as $f) {
                $d = json_decode($f['datos'], true) ?: [];
                $rid = (string)($d['repuesto_id'] ?? '');
                if (!isset($porCorte[$rid]) || !$en((string)($d['fecha'] ?? ''))) continue;
                $kg = (float)($d['cantidad'] ?? 0);
                if (($d['tipo'] ?? '') === 'venta_mostrador') {
                    $porCorte[$rid]['vendido'] += $kg; $porCorte[$rid]['venta'] += (float)($d['monto_total'] ?? 0); $porCorte[$rid]['costo'] += $kg * (float)($d['costo_unitario'] ?? 0);
                } elseif (($d['tipo'] ?? '') === 'merma') $porCorte[$rid]['bajas'] += $kg;
            }
        }
        foreach (carne_registros('ConteoCarne', 2000) as $c) {
            if (!$en((string)($c['fecha'] ?? ''))) continue;
            foreach ($c['diferencias'] ?? [] as $d) {
                if (isset($porCorte[$d['repuesto_id']])) $porCorte[$d['repuesto_id']]['conteo'] += (float)$d['diferencia'];
                if ($d['diferencia'] < 0) { $R['kilos_faltantes'] += -$d['diferencia']; $R['valor_faltante'] += -$d['valor']; }
                else $R['kilos_sobrantes'] += $d['diferencia'];
            }
        }
        foreach ($porCorte as $pc) { $R['kilos_vendidos'] += $pc['vendido']; $R['venta'] += $pc['venta']; $R['costo_vendido'] += $pc['costo']; $R['kilos_bajas'] += $pc['bajas']; }
        $kgDesp = array_sum(array_map(fn($f) => $f['kilos'], $R['frigorificos']));
        $R['rendimiento'] = $kgDesp > 0 ? round($R['kilos_cortes'] / $kgDesp * 100, 1) : null;
        foreach ($R['frigorificos'] as $k => $f) $R['frigorificos'][$k]['rendimiento'] = $f['kilos'] > 0 ? round($f['cortes'] / $f['kilos'] * 100, 1) : null;
        $R['ganancia'] = round($R['venta'] - $R['costo_vendido'], 2);
        foreach ($R as $k => $v) if (is_float($v)) $R[$k] = round($v, 2);
        $lista = array_values(array_filter($porCorte, fn($c) => $c['entro'] || $c['vendido'] || $c['stock'] || $c['conteo'] || $c['bajas']));
        foreach ($lista as &$c) { foreach (['entro', 'vendido', 'venta', 'costo', 'bajas', 'conteo'] as $k) $c[$k] = round($c[$k], 3); if (!$verPlata) unset($c['costo']); }
        unset($c);
        usort($lista, fn($a, $b) => [$b['vendido'], $b['venta']] <=> [$a['vendido'], $a['venta']]); // lo más vendido arriba
        if (!$verPlata) unset($R['costo_compras'], $R['costo_vendido'], $R['ganancia']);
        responder(['desde' => $desde, 'hasta' => $hasta, 'resumen' => $R, 'cortes' => $lista]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
