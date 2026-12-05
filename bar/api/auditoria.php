<?php
// ============================================================
//  Auditoría de una lista de proveedor: compara el Excel del
//  proveedor renglón por renglón contra lo que quedó cargado,
//  explica por qué no coinciden y sugiere la columna correcta.
// ============================================================

function auditar_lista(array $p, array $u): void {
    if (!es_admin($u)) error_api('Solo el dueño puede revisar las listas', 403);
    @set_time_limit(0); @ini_set('memory_limit', '768M');
    $proveedor = trim((string)($p['proveedor'] ?? ''));
    if ($proveedor === '') error_api('Elegí de qué proveedor es la lista');
    $kp = rep_txt($proveedor);
    $pv = prov_datos()[$kp] ?? [];
    tarea_estado('Leyendo el Excel…');
    $col = isset($p['col_precio']) && $p['col_precio'] !== '' ? (int)$p['col_precio'] : null;
    $l = leer_lista((string)($p['file_url'] ?? ''), $col);
    $filas = $l['filas'];
    if (!$filas) error_api('El archivo no tiene renglones con artículos');
    tarea_estado('Comparando ' . number_format(count($filas), 0, ',', '.') . ' renglones con lo cargado…');
    $claves = rep_mapa_claves();
    $sel = db()->prepare("SELECT datos FROM nf_registros WHERE id = ? AND entidad = 'Repuesto'");
    $cuenta = ['renglones' => count($filas), 'iguales' => 0, 'distintos' => 0, 'no_cargados' => 0, 'sin_precio_proveedor' => 0, 'sin_precio_en_archivo' => 0, 'repetidos' => 0];
    $ej = ['distintos' => [], 'no_cargados' => [], 'sin_precio_proveedor' => [], 'repetidos' => []];
    $ratios = []; $vistos = []; $codVistos = [];
    $iva = (float)($pv['iva'] ?? 0); $bonif = (float)($pv['bonif'] ?? 0);
    $guardadoPorFila = []; // para probar las otras columnas
    foreach ($filas as $i => $f) {
        $cod = trim((string)($f['codigo'] ?? '')); $n = rep_cod($cod);
        if ($n === '') continue;
        $marca = trim((string)($f['marca'] ?? ''));
        $kc = rep_txt($marca) . '|' . $n;
        $precio = (float)($f['precio'] ?? 0);
        if (isset($codVistos[$kc])) {
            $cuenta['repetidos']++;
            if (abs($codVistos[$kc] - $precio) > 0.5 && count($ej['repetidos']) < 10) $ej['repetidos'][] = ['codigo' => $cod, 'marca' => $marca, 'precio_1' => $codVistos[$kc], 'precio_2' => $precio];
            continue;
        }
        $codVistos[$kc] = $precio;
        if ($precio <= 0) { $cuenta['sin_precio_en_archivo']++; continue; }
        $id = rep_clave_buscar($claves, substr(rep_txt($marca), 0, 80), substr($n, 0, 80)) ?? rep_cruce_buscar($claves, $marca, $cod);
        if ($id === null) { $cuenta['no_cargados']++; if (count($ej['no_cargados']) < 10) $ej['no_cargados'][] = ['codigo' => $cod, 'marca' => $marca, 'descripcion' => mb_substr((string)$f['descripcion'], 0, 70), 'precio' => $precio]; continue; }
        $sel->execute([$id]);
        $r = json_decode((string)$sel->fetchColumn(), true) ?: [];
        $e = $r['precios_proveedor'][$kp] ?? null;
        if (!$e) { $cuenta['sin_precio_proveedor']++; if (count($ej['sin_precio_proveedor']) < 10) $ej['sin_precio_proveedor'][] = ['codigo' => $cod, 'marca' => $marca, 'precio' => $precio, 'otros' => implode(', ', array_map(fn($x) => $x['proveedor'] ?? '', (array)($r['precios_proveedor'] ?? [])))]; continue; }
        // lo que quedó guardado como "precio de lista" de este proveedor (antes de IVA y bonificación)
        $lista = isset($e['lista']) ? (float)$e['lista'] : ((float)($e['costo'] ?? 0) / ((1 - (float)($e['bonif'] ?? 0) / 100) * (1 + (float)($e['iva'] ?? 0) / 100) ?: 1));
        $guardadoPorFila[$i] = $lista;
        if (abs($lista - $precio) <= max(1, $precio * 0.005)) { $cuenta['iguales']++; continue; }
        $cuenta['distintos']++;
        if ($lista > 0) $ratios[] = $lista / $precio;
        if (count($ej['distintos']) < 25) $ej['distintos'][] = ['codigo' => $cod, 'marca' => $marca, 'descripcion' => mb_substr((string)($f['descripcion'] ?? ''), 0, 70),
            'en_archivo' => $precio, 'cargado_lista' => round($lista, 2), 'cargado_costo' => (float)($e['costo'] ?? 0), 'venta' => (float)($r['precio_venta'] ?? 0), 'fecha_carga' => $e['fecha'] ?? '', 'id' => $id];
    }
    // ¿Hay un patrón? (todos multiplicados por lo mismo)
    $diagnostico = [];
    if ($ratios) {
        sort($ratios); $med = $ratios[intdiv(count($ratios), 2)];
        $parecidos = count(array_filter($ratios, fn($x) => abs($x - $med) / $med < 0.02)) / count($ratios);
        if ($parecidos > 0.6) {
            if (abs($med - 1.21) < 0.02) $diagnostico[] = 'Lo cargado es 21% MÁS que el Excel en la mayoría: parece que se sumó el IVA dos veces, o la lista ya traía IVA.';
            elseif (abs($med - 1 / 1.21) < 0.02) $diagnostico[] = 'Lo cargado es 21% MENOS que el Excel: parece que el Excel trae el precio con IVA y se cargó sin IVA.';
            elseif (abs($med - 1000) < 20 || abs($med - 0.001) < 0.00002 || abs($med - 100) < 2 || abs($med - 0.01) < 0.0002) $diagnostico[] = 'Los precios están corridos de decimales (multiplicados o divididos por 100 o 1000): problema de puntos y comas en el archivo.';
            else $diagnostico[] = 'La mayoría difiere en la misma proporción (' . round(($med - 1) * 100, 1) . '%): puede ser una bonificación o un aumento general de la lista.';
        } else $diagnostico[] = 'Las diferencias no siguen un patrón: lo más probable es que el Excel sea una lista más nueva (precios actualizados) o que se haya tomado otra columna de precio.';
    }
    if ($cuenta['sin_precio_proveedor'] > 0) $diagnostico[] = $cuenta['sin_precio_proveedor'] . ' artículos del Excel existen en el catálogo pero NO tienen precio de ' . $proveedor . ' (se cargaron con otro proveedor o se unieron mal).';
    if ($cuenta['no_cargados'] > $cuenta['renglones'] * 0.2) $diagnostico[] = 'Muchos artículos del Excel no están en el catálogo: esta lista no se terminó de importar o se importó con otro nombre de proveedor.';
    // Probar cada columna con números: ¿cuál coincide con lo cargado?
    $cands = $l['candidatos'] ?? [];
    if ($cands && $guardadoPorFila && in_array(pathinfo((string)$p['file_url'], PATHINFO_EXTENSION), ['xlsx', 'csv', 'txt', 'dbf'], true)) {
        foreach ($cands as &$c) {
            $l2 = $c['indice'] === ($l['indices']['precio'] ?? -1) ? $l : leer_lista((string)$p['file_url'], (int)$c['indice']);
            $ok = 0; $tot = 0;
            foreach (array_slice($guardadoPorFila, 0, 800, true) as $i => $g) { $v = (float)($l2['filas'][$i]['precio'] ?? 0); if ($v <= 0) continue; $tot++; if (abs($g - $v) <= max(1, $v * 0.005)) $ok++; }
            $c['coincide'] = $tot ? round(100 * $ok / $tot) : 0;
            $c['usada'] = $c['indice'] === ($l['indices']['precio_con_iva'] ?? ($l['indices']['precio'] ?? -1));
            $t = texto_norm($c['titulo']);
            $c['parece'] = preg_match('/public|sugerid|venta al public|pvp|minorista/', $t) ? 'precio al público (no es tu costo)' : (preg_match('/costo|neto|lista|mayorista|distribuid|bonif/', $t) ? 'parece tu costo' : (preg_match('/iva/', $t) ? 'con IVA' : ''));
        }
        unset($c);
    }
    responder(['proveedor' => $proveedor, 'iva_proveedor' => $iva, 'bonif_proveedor' => $bonif, 'columnas' => $l['columnas'], 'candidatos' => $cands,
               'resumen' => $cuenta, 'diagnostico' => $diagnostico, 'ejemplos' => $ej, 'file_url' => (string)$p['file_url']]);
}
