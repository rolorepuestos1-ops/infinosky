<?php
// ============================================================
//  Aumento (o baja) de precios de venta por marca, rubro,
//  proveedor o descripción. Con vista previa y para deshacer.
// ============================================================

function aum_dir(): string {
    $d = tarea_dir() . '/aumentos';
    if (!is_dir($d)) @mkdir($d, 0700, true);
    return $d;
}
function aum_redondear(float $v, int $r): float {
    if ($r <= 1) return round($v, 2);
    return ceil($v / $r) * $r;
}
// Ids de los repuestos que entran en el filtro (se usa el índice del catálogo para que sea rápido)
function aum_ids(array $f): array {
    rep_idx_asegurar();
    $w = []; $par = [];
    $marca = rep_txt($f['marca'] ?? '');
    if ($marca !== '') { $w[] = 'marca LIKE ?'; $par[] = $marca . '%'; }
    foreach (array_filter(explode(' ', rep_txt(($f['texto'] ?? '') . ' ' . ($f['rubro'] ?? ''))), fn($x) => strlen($x) >= 2) as $p) {
        $w[] = 'texto LIKE ?'; $par[] = '% ' . mem_raiz($p) . '%';
    }
    if (!empty($f['solo_stock'])) $w[] = 'en_stock = 1';
    $st = db()->prepare('SELECT id FROM nf_rep_idx' . ($w ? ' WHERE ' . implode(' AND ', $w) : ''));
    $st->execute($par);
    return $st->fetchAll(PDO::FETCH_COLUMN);
}
function aum_entra(array $r, array $f): bool {
    $kp = rep_txt((string)($f['proveedor'] ?? ''));
    if ($kp !== '' && !isset($r['precios_proveedor'][$kp])) return false;
    // Súper: categoría y proveedor al que se le compra (de los ingresos de mercadería)
    if (($f['categoria'] ?? '') !== '' && ($r['categoria'] ?? '') !== $f['categoria']) return false;
    if (($f['prov_id'] ?? '') !== '' && !isset($r['compras_prov'][$f['prov_id']])) return false;
    return (float)($r['precio_venta'] ?? 0) > 0;
}

function funcion_precios(string $nombre, array $p, array $u): void {
    if (!es_admin($u)) error_api('Solo el dueño puede cambiar los precios', 403);

    if ($nombre === 'stockAumentoPrecios') {
        @set_time_limit(0);
        $f = ['marca' => trim((string)($p['marca'] ?? '')), 'rubro' => trim((string)($p['rubro'] ?? '')), 'texto' => trim((string)($p['texto'] ?? '')),
              'proveedor' => trim((string)($p['proveedor'] ?? '')), 'solo_stock' => !empty($p['solo_stock']),
              'categoria' => preg_replace('/[^a-z_]/', '', (string)($p['categoria'] ?? '')), 'prov_id' => preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['prov_id'] ?? '')),
              'prov_nombre' => trim(mb_substr((string)($p['prov_nombre'] ?? ''), 0, 60))];
        $pct = (float)str_replace(',', '.', (string)($p['porcentaje'] ?? 0));
        $red = (int)($p['redondeo'] ?? 0);
        if ($pct == 0) error_api('Poné el porcentaje (por ejemplo 8 para subir 8%, o -5 para bajar 5%)');
        if ($pct < -50 || $pct > 300) error_api('El porcentaje tiene que estar entre -50% y 300%');
        $todo = $f['marca'] === '' && $f['rubro'] === '' && $f['texto'] === '' && $f['proveedor'] === '' && !$f['solo_stock'] && $f['categoria'] === '' && $f['prov_id'] === '';
        if ($todo && empty($p['confirmo_todo'])) error_api('Elegí al menos un filtro (categoría, proveedor, marca o descripción), o marcá que querés cambiar TODO el catálogo.');
        $ids = aum_ids($f);
        $factor = 1 + $pct / 100;

        // Vista previa: cuántos y ejemplos
        if (empty($p['aplicar'])) {
            $cant = 0; $antes = 0; $despues = 0; $ej = [];
            foreach (array_chunk($ids, 500) as $g) foreach (rep_cargar($g) as $r) {
                if (!aum_entra($r, $f)) continue;
                $v = (float)$r['precio_venta']; $n = aum_redondear($v * $factor, $red);
                $cant++; $antes += $v; $despues += $n;
                if (count($ej) < 8) $ej[] = ['codigo' => $r['codigo'] ?? '', 'marca' => $r['marca'] ?? '', 'nombre' => mb_substr((string)($r['nombre'] ?? ''), 0, 80), 'antes' => $v, 'despues' => $n];
            }
            responder(['cantidad' => $cant, 'ejemplos' => $ej, 'promedio_antes' => $cant ? $antes / $cant : 0, 'promedio_despues' => $cant ? $despues / $cant : 0]);
        }

        // Aplicar (en tandas, guardando los precios anteriores para poder deshacer)
        $aid = bin2hex(random_bytes(8));
        $previos = []; $hechos = 0; $total = count($ids);
        $upd = db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?');
        foreach (array_chunk($ids, 400) as $i => $g) {
            tarea_estado('Actualizando precios… ' . number_format(min($total, ($i + 1) * 400), 0, ',', '.') . ' de ' . number_format($total, 0, ',', '.'));
            $pdo = db(); $pdo->beginTransaction();
            foreach (rep_cargar($g) as $r) {
                if (!aum_entra($r, $f)) continue;
                $v = (float)$r['precio_venta']; $n = aum_redondear($v * $factor, $red);
                $previos[$r['id']] = [$v, $n];
                $id = $r['id']; unset($r['id']);
                $r['precio_venta'] = $n; $r['precio_actualizado'] = date('Y-m-d');
                $upd->execute([json_encode($r, JSON_UNESCAPED_UNICODE), ahora(), $id]);
                $hechos++;
            }
            if ($pdo->inTransaction()) $pdo->commit();
        }
        @file_put_contents(aum_dir() . "/$aid.json", json_encode($previos));
        $hist = json_decode((string)ajuste_leer('aumentos_precios'), true) ?: [];
        array_unshift($hist, ['id' => $aid, 'fecha' => date('Y-m-d H:i'), 'por' => $u['full_name'] ?: $u['email'], 'porcentaje' => $pct, 'redondeo' => $red, 'filtro' => $f, 'cantidad' => $hechos, 'deshecho' => false]);
        ajuste_guardar('aumentos_precios', json_encode(array_slice($hist, 0, 30), JSON_UNESCAPED_UNICODE));
        responder(['ok' => true, 'cantidad' => $hechos, 'id' => $aid]);
    }

    if ($nombre === 'stockAumentosHistorial') {
        responder(['aumentos' => json_decode((string)ajuste_leer('aumentos_precios'), true) ?: []]);
    }

    // Deshacer: vuelve al precio anterior (solo los que no se volvieron a cambiar después)
    if ($nombre === 'stockAumentoDeshacer') {
        @set_time_limit(0);
        $aid = preg_replace('/[^a-f0-9]/', '', (string)($p['id'] ?? ''));
        $arch = aum_dir() . "/$aid.json";
        $previos = is_file($arch) ? (json_decode((string)file_get_contents($arch), true) ?: []) : null;
        if ($previos === null) error_api('Ese aumento ya no se puede deshacer');
        $upd = db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?');
        $vueltos = 0; $tocados = 0;
        foreach (array_chunk(array_keys($previos), 400) as $g) {
            $pdo = db(); $pdo->beginTransaction();
            foreach (rep_cargar(array_map('strval', $g)) as $r) {
                [$antes, $nuevo] = $previos[$r['id']];
                if (abs((float)($r['precio_venta'] ?? 0) - (float)$nuevo) > 0.009) { $tocados++; continue; }
                $id = $r['id']; unset($r['id']);
                $r['precio_venta'] = (float)$antes;
                $upd->execute([json_encode($r, JSON_UNESCAPED_UNICODE), ahora(), $id]);
                $vueltos++;
            }
            if ($pdo->inTransaction()) $pdo->commit();
        }
        @unlink($arch);
        $hist = json_decode((string)ajuste_leer('aumentos_precios'), true) ?: [];
        foreach ($hist as &$h) if (($h['id'] ?? '') === $aid) $h['deshecho'] = true; unset($h);
        ajuste_guardar('aumentos_precios', json_encode($hist, JSON_UNESCAPED_UNICODE));
        responder(['ok' => true, 'vueltos' => $vueltos, 'cambiados_despues' => $tocados]);
    }
}
