<?php
// ============================================================
//  Libreta de campo (productor mixto: agricultura + ganadería)
//  Campos y lotes, lluvias, labores (siembra, aplicación,
//  fertilización, cosecha), hacienda por categoría, sanidad,
//  caravanas electrónicas, galpón de insumos y plata por lote.
//  Todo se guarda como "registros" con fecha: los saldos (stock
//  de hacienda, insumos, márgenes) se calculan a partir de ellos.
// ============================================================

require_once __DIR__ . '/ia.php';

const CAMPO_CATEGORIAS = ['vacas' => 'Vacas', 'vaquillonas' => 'Vaquillonas', 'terneros' => 'Terneros', 'terneras' => 'Terneras', 'novillos' => 'Novillos', 'novillitos' => 'Novillitos', 'toros' => 'Toros'];
const CAMPO_USOS = ['cultivo' => 'Cultivo', 'pastura' => 'Pastura', 'verdeo' => 'Verdeo', 'rastrojo' => 'Rastrojo', 'campo_natural' => 'Campo natural', 'otro' => 'Otro'];
const CAMPO_TIPOS = ['lluvia', 'siembra', 'aplicacion', 'fertilizacion', 'cosecha', 'labor', 'hacienda', 'sanidad', 'caravanas', 'compra_insumo', 'gasto', 'ingreso', 'nota', 'pastoreo'];
const CAMPO_INSUMOS = ['semilla' => 'Semilla', 'agroquimico' => 'Agroquímico', 'fertilizante' => 'Fertilizante', 'veterinario' => 'Veterinario', 'alimento' => 'Alimento / rollos', 'combustible' => 'Combustible', 'otro' => 'Otro'];

function campo_conf(): array {
    $c = json_decode((string)ajuste_leer('campo_conf'), true) ?: [];
    $m = (int)date('n'); $y = (int)date('Y');
    return $c + ['campana' => $m >= 7 ? $y . '/' . substr((string)($y + 1), 2) : ($y - 1) . '/' . substr((string)$y, 2), 'productor' => ''];
}
function campo_lock() { $f = fopen(tarea_dir() . '/campo.lock', 'c'); if ($f) flock($f, LOCK_EX); return $f; }
function campo_todos(string $ent): array {
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ?');
    $st->execute([$ent]);
    $o = [];
    foreach ($st as $f) $o[] = ['id' => $f['id']] + (json_decode($f['datos'], true) ?: []);
    return $o;
}
function campo_uno(string $ent, string $id): array {
    $f = obtener_fila($ent, $id);
    if (!$f) error_api('No se encontró', 404);
    return ['id' => $f['id']] + (json_decode($f['datos'], true) ?: []);
}
function campo_set(string $ent, array $r): void {
    $id = $r['id']; unset($r['id']);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ? AND entidad = ?')->execute([json_encode($r, JSON_UNESCAPED_UNICODE), ahora(), $id, $ent]);
}
function campo_t($v, int $max = 120): string { return trim(mb_substr((string)$v, 0, $max)); }
function campo_n($v): float { return round((float)str_replace(',', '.', (string)$v), 3); }
function campo_f($v): string { $v = (string)$v; return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : date('Y-m-d'); }
function campo_plata($v): float { $s = preg_replace('/[^\d,.-]/', '', (string)$v); if (preg_match('/^\d{1,3}(\.\d{3})+(,\d+)?$/', $s)) $s = str_replace('.', '', $s); return round((float)str_replace(',', '.', $s), 2); }

// Campaña agrícola de una fecha (de julio a junio)
function campo_campana_de(string $f): string { $y = (int)substr($f, 0, 4); $m = (int)substr($f, 5, 2); return $m >= 7 ? $y . '/' . substr((string)($y + 1), 2) : ($y - 1) . '/' . substr((string)$y, 2); }

// Feriados nacionales de Argentina (fijos, trasladables en su fecha base, Carnaval y Semana Santa)
function campo_feriados(int $y): array {
    $f = [];
    foreach (['01-01', '03-24', '04-02', '05-01', '05-25', '06-17', '06-20', '07-09', '08-17', '10-12', '11-20', '12-08', '12-25'] as $md) $f["$y-$md"] = 1;
    $pascua = easter_date_safe($y);
    foreach ([-48, -47, -3, -2] as $d) $f[date('Y-m-d', strtotime("$d days", $pascua))] = 1; // carnaval lunes y martes, jueves y viernes santo
    return $f;
}
function easter_date_safe(int $y): int {
    if (function_exists('easter_date')) return easter_date($y);
    $a = $y % 19; $b = intdiv($y, 100); $c = $y % 100; $d = intdiv($b, 4); $e = $b % 4; $g = intdiv(8 * $b + 13, 25);
    $h = (19 * $a + $b - $d - $g + 15) % 30; $i = intdiv($c, 4); $k = $c % 4; $l = (32 + 2 * $e + 2 * $i - $h - $k) % 7;
    $m = intdiv($a + 11 * $h + 19 * $l, 433); $mes = intdiv($h + $l - 7 * $m + 90, 25); $dia = ($h + $l - 7 * $m + 33 * $mes + 19) % 32;
    return strtotime(sprintf('%04d-%02d-%02d 12:00', $y, $mes, $dia));
}
// Días hábiles: sin sábados, domingos ni feriados nacionales
function campo_habiles(string $desde, int $dias): string {
    $t = strtotime($desde . ' 12:00'); $n = 0; $fer = campo_feriados((int)date('Y', $t)) + campo_feriados((int)date('Y', $t) + 1);
    while ($n < $dias) { $t = strtotime('+1 day', $t); if ((int)date('N', $t) < 6 && !isset($fer[date('Y-m-d', $t)])) $n++; }
    return date('Y-m-d', $t);
}

// Valida y arma un registro a partir de lo que mandó la pantalla (o la anotación rápida)
function campo_armar(array $p, array $lotes, array $insumos, array $campos): array {
    $tipo = (string)($p['tipo'] ?? '');
    if (!in_array($tipo, CAMPO_TIPOS, true)) error_api('Tipo de registro desconocido');
    $r = ['tipo' => $tipo, 'fecha' => campo_f($p['fecha'] ?? ''), 'nota' => campo_t($p['nota'] ?? '', 300)];
    $r['campana'] = campo_campana_de($r['fecha']);
    $lote = null;
    if (!empty($p['lote_id'])) { foreach ($lotes as $l) if ($l['id'] === $p['lote_id']) $lote = $l; if (!$lote) error_api('No se encontró el lote'); $r['lote_id'] = $lote['id']; $r['lote'] = $lote['nombre']; $r['campo_id'] = $lote['campo_id']; }
    if (!empty($p['campo_id']) && empty($r['campo_id'])) { foreach ($campos as $c) if ($c['id'] === $p['campo_id']) $r['campo_id'] = $c['id']; }
    if (empty($r['campo_id']) && count($campos) === 1) $r['campo_id'] = $campos[0]['id'];
    $ins = function ($id) use ($insumos) { foreach ($insumos as $i) if ($i['id'] === $id) return $i; error_api('No se encontró el insumo en el galpón'); };
    $costo = campo_plata($p['costo'] ?? 0); if ($costo > 0) $r['costo'] = $costo;
    $r['contratista'] = campo_t($p['contratista'] ?? '', 60);
    switch ($tipo) {
        case 'lluvia':
            $r['mm'] = campo_n($p['mm'] ?? 0); if ($r['mm'] <= 0 || $r['mm'] > 500) error_api('Poné los milímetros (entre 1 y 500)');
            if (empty($r['campo_id'])) error_api('Elegí en qué campo llovió');
            break;
        case 'siembra':
            if (!$lote) error_api('Elegí el lote');
            $r['cultivo'] = campo_t($p['cultivo'] ?? '', 40); if ($r['cultivo'] === '') error_api('Poné el cultivo');
            $r['variedad'] = campo_t($p['variedad'] ?? '', 60); $r['ha'] = campo_n($p['ha'] ?? $lote['ha']); $r['densidad'] = campo_t($p['densidad'] ?? '', 40);
            break;
        case 'aplicacion': case 'fertilizacion':
            if (!$lote) error_api('Elegí el lote');
            $r['ha'] = campo_n($p['ha'] ?? $lote['ha']); if ($r['ha'] <= 0) error_api('Poné las hectáreas');
            $r['productos'] = [];
            foreach (array_slice((array)($p['productos'] ?? []), 0, 8) as $x) {
                $i = $ins((string)($x['insumo_id'] ?? '')); $dosis = campo_n($x['dosis'] ?? 0);
                if ($dosis <= 0) error_api('Poné la dosis por hectárea de ' . $i['nombre']);
                $r['productos'][] = ['insumo_id' => $i['id'], 'nombre' => $i['nombre'], 'unidad' => $i['unidad'], 'dosis' => $dosis, 'total' => round($dosis * $r['ha'], 3), 'costo_unit' => (float)($i['costo'] ?? 0)];
            }
            if (!$r['productos']) error_api('Agregá al menos un producto');
            $r['receta'] = campo_t($p['receta'] ?? '', 30);
            break;
        case 'cosecha':
            if (!$lote) error_api('Elegí el lote');
            $r['ha'] = campo_n($p['ha'] ?? $lote['ha']); $r['kg'] = round(campo_n($p['tn'] ?? 0) * 1000);
            if ($r['kg'] <= 0) error_api('Poné las toneladas cosechadas');
            $r['cultivo'] = campo_t($p['cultivo'] ?? ($lote['cultivo'] ?? ''), 40);
            $r['rinde'] = $r['ha'] > 0 ? round($r['kg'] / $r['ha']) : 0; // kg/ha
            $r['destino'] = campo_t($p['destino'] ?? '', 60);
            break;
        case 'labor':
            if (!$lote) error_api('Elegí el lote');
            $r['labor'] = campo_t($p['labor'] ?? '', 60); if ($r['labor'] === '') error_api('Poné qué labor se hizo');
            $r['ha'] = campo_n($p['ha'] ?? $lote['ha']);
            break;
        case 'pastoreo':
            if (!$lote) error_api('Elegí el lote o potrero');
            $r['cabezas'] = (int)($p['cabezas'] ?? 0); $r['dias'] = (int)($p['dias'] ?? 0);
            if ($r['cabezas'] <= 0 || $r['dias'] <= 0) error_api('Poné cuántos animales y cuántos días');
            break;
        case 'hacienda':
            $mov = (string)($p['mov'] ?? '');
            if (!in_array($mov, ['nacimiento', 'compra', 'venta', 'muerte', 'cambio', 'recuento', 'destete'], true)) error_api('Elegí el movimiento');
            $r['mov'] = $mov; $r['cantidad'] = (int)($p['cantidad'] ?? 0);
            $cat = (string)($p['categoria'] ?? '');
            if ($mov === 'nacimiento' && $cat === '') $cat = 'terneros';
            if (!isset(CAMPO_CATEGORIAS[$cat])) error_api('Elegí la categoría');
            $r['categoria'] = $cat;
            if ($mov === 'cambio') { $a = (string)($p['a_categoria'] ?? ''); if (!isset(CAMPO_CATEGORIAS[$a]) || $a === $cat) error_api('Elegí a qué categoría pasan'); $r['a_categoria'] = $a; }
            if ($mov === 'recuento' ? $r['cantidad'] < 0 : $r['cantidad'] <= 0) error_api('Poné la cantidad de animales');
            if (in_array($mov, ['compra', 'venta'], true)) { $r['kg'] = campo_n($p['kg'] ?? 0); $r['precio'] = campo_plata($p['precio'] ?? 0); $r['contraparte'] = campo_t($p['contraparte'] ?? '', 60); }
            if ($mov === 'muerte') $r['causa'] = campo_t($p['causa'] ?? '', 60);
            if (empty($r['campo_id'])) error_api('Elegí el campo');
            break;
        case 'sanidad':
            $r['tratamiento'] = campo_t($p['tratamiento'] ?? '', 60); if ($r['tratamiento'] === '') error_api('Poné la vacuna o el tratamiento');
            $r['cabezas'] = (int)($p['cabezas'] ?? 0); if ($r['cabezas'] <= 0) error_api('Poné cuántos animales');
            $r['categoria'] = isset(CAMPO_CATEGORIAS[$p['categoria'] ?? '']) ? $p['categoria'] : '';
            if (!empty($p['insumo_id'])) { $i = $ins((string)$p['insumo_id']); $r['productos'] = [['insumo_id' => $i['id'], 'nombre' => $i['nombre'], 'unidad' => $i['unidad'], 'total' => campo_n($p['cantidad_insumo'] ?? 0), 'costo_unit' => (float)($i['costo'] ?? 0)]]; }
            $r['proxima'] = !empty($p['proxima']) ? campo_f($p['proxima']) : '';
            break;
        case 'caravanas':
            $r['cantidad'] = (int)($p['cantidad'] ?? 0); if ($r['cantidad'] <= 0) error_api('Poné cuántos animales se caravanearon');
            $r['desde'] = campo_t($p['desde'] ?? '', 20); $r['hasta'] = campo_t($p['hasta'] ?? '', 20);
            $r['declarar_antes'] = campo_habiles($r['fecha'], 10); $r['declarado'] = false;
            break;
        case 'compra_insumo':
            $i = $ins((string)($p['insumo_id'] ?? '')); $q = campo_n($p['cantidad'] ?? 0); if ($q <= 0) error_api('Poné la cantidad');
            $r['insumo_id'] = $i['id']; $r['insumo'] = $i['nombre']; $r['unidad'] = $i['unidad']; $r['cantidad'] = $q;
            $r['precio_unit'] = campo_plata($p['precio_unit'] ?? 0); $r['proveedor'] = campo_t($p['proveedor'] ?? '', 60);
            $r['costo'] = round($q * $r['precio_unit'], 2);
            break;
        case 'gasto': case 'ingreso':
            $r['monto'] = campo_plata($p['monto'] ?? 0); if ($r['monto'] <= 0) error_api('Poné el monto');
            $r['concepto'] = campo_t($p['concepto'] ?? '', 80); if ($r['concepto'] === '') error_api('Poné el concepto');
            $r['actividad'] = in_array($p['actividad'] ?? '', ['agricultura', 'ganaderia', 'general'], true) ? $p['actividad'] : ($lote ? 'agricultura' : 'general');
            if ($tipo === 'gasto') unset($r['costo']);
            break;
        case 'nota':
            if ($r['nota'] === '') error_api('Escribí la nota');
            break;
    }
    return $r;
}

// Saldos: hacienda por campo y categoría, stock de insumos, lluvias, estado de lotes, márgenes
function campo_saldos(array $regs, array $lotes, array $insumos, string $campana): array {
    usort($regs, fn($a, $b) => [$a['fecha'], $a['creado'] ?? ''] <=> [$b['fecha'], $b['creado'] ?? '']);
    $hac = []; $stock = []; $lluvia = []; $estado = []; $marg = []; $avisos = []; $hoy = date('Y-m-d');
    foreach ($insumos as $i) $stock[$i['id']] = 0.0;
    foreach ($lotes as $l) $marg[$l['id']] = ['ingresos' => 0, 'costos' => 0, 'kg' => 0];
    $act = ['agricultura' => ['ingresos' => 0, 'costos' => 0], 'ganaderia' => ['ingresos' => 0, 'costos' => 0], 'general' => ['ingresos' => 0, 'costos' => 0]];
    foreach ($regs as $r) {
        if (!empty($r['anulado'])) continue;
        $c = $r['campo_id'] ?? '';
        $enCamp = ($r['campana'] ?? '') === $campana;
        $costoIns = 0.0;
        foreach ($r['productos'] ?? [] as $x) { if (isset($stock[$x['insumo_id']])) $stock[$x['insumo_id']] -= (float)$x['total']; $costoIns += (float)$x['total'] * (float)($x['costo_unit'] ?? 0); }
        switch ($r['tipo']) {
            case 'lluvia':
                $mes = substr($r['fecha'], 0, 7);
                $lluvia[$c]['meses'][$mes] = ($lluvia[$c]['meses'][$mes] ?? 0) + $r['mm'];
                if ($enCamp) $lluvia[$c]['campana'] = ($lluvia[$c]['campana'] ?? 0) + $r['mm'];
                $lluvia[$c]['ultima'] = ['fecha' => $r['fecha'], 'mm' => $r['mm']];
                break;
            case 'hacienda':
                $h = &$hac[$c];
                $k = $r['categoria']; $n = (int)$r['cantidad'];
                if (in_array($r['mov'], ['nacimiento', 'compra'], true)) $h[$k] = ($h[$k] ?? 0) + $n;
                elseif (in_array($r['mov'], ['venta', 'muerte'], true)) $h[$k] = ($h[$k] ?? 0) - $n;
                elseif ($r['mov'] === 'cambio') { $h[$k] = ($h[$k] ?? 0) - $n; $h[$r['a_categoria']] = ($h[$r['a_categoria']] ?? 0) + $n; }
                elseif ($r['mov'] === 'recuento') $h[$k] = $n;
                unset($h);
                if ($enCamp && in_array($r['mov'], ['compra', 'venta'], true)) { $tot = (float)($r['precio'] ?? 0); $act['ganaderia'][$r['mov'] === 'venta' ? 'ingresos' : 'costos'] += $tot; }
                break;
            case 'compra_insumo':
                if (isset($stock[$r['insumo_id']])) $stock[$r['insumo_id']] += (float)$r['cantidad'];
                break;
            case 'siembra':
                $estado[$r['lote_id']] = ['cultivo' => $r['cultivo'], 'variedad' => $r['variedad'] ?? '', 'siembra' => $r['fecha'], 'campana' => $r['campana']];
                break;
            case 'cosecha':
                if (isset($estado[$r['lote_id']])) $estado[$r['lote_id']]['cosecha'] = $r['fecha'];
                if ($enCamp && isset($marg[$r['lote_id']])) $marg[$r['lote_id']]['kg'] += $r['kg'];
                break;
            case 'sanidad':
                if (!empty($r['proxima']) && $r['proxima'] >= date('Y-m-d', strtotime('-30 days'))) $avisos[] = ['tipo' => 'sanidad', 'fecha' => $r['proxima'], 'texto' => 'Repetir ' . $r['tratamiento'] . ' (' . $r['cabezas'] . ' animales)', 'id' => $r['id']];
                break;
            case 'caravanas':
                if (empty($r['declarado'])) $avisos[] = ['tipo' => 'caravanas', 'fecha' => $r['declarar_antes'], 'texto' => 'Declarar en SENASA ' . $r['cantidad'] . ' caravanas electrónicas colocadas el ' . date('d/m', strtotime($r['fecha'])), 'id' => $r['id']];
                break;
        }
        if (!$enCamp) continue;
        // plata de la campaña: por lote si tiene lote, si no por actividad
        $costo = (float)($r['costo'] ?? 0) + $costoIns;
        if ($r['tipo'] === 'compra_insumo') $costo = 0; // el insumo se carga como costo cuando se usa, no cuando se compra
        if ($r['tipo'] === 'gasto') $costo = (float)$r['monto'];
        $ing = $r['tipo'] === 'ingreso' ? (float)$r['monto'] : 0;
        if (!empty($r['lote_id']) && isset($marg[$r['lote_id']]) && $r['tipo'] !== 'pastoreo') { $marg[$r['lote_id']]['costos'] += $costo; $marg[$r['lote_id']]['ingresos'] += $ing; $act['agricultura']['costos'] += $costo; $act['agricultura']['ingresos'] += $ing; }
        elseif ($r['tipo'] === 'sanidad') $act['ganaderia']['costos'] += $costo;
        elseif (in_array($r['tipo'], ['gasto', 'ingreso'], true)) { $a = $r['actividad'] ?? 'general'; $act[$a]['costos'] += $costo; $act[$a]['ingresos'] += $ing; }
        elseif ($costo > 0) $act['general']['costos'] += $costo;
    }
    foreach ($insumos as $i) if ((float)($i['minimo'] ?? 0) > 0 && $stock[$i['id']] < (float)$i['minimo']) $avisos[] = ['tipo' => 'insumo', 'fecha' => $hoy, 'texto' => 'Queda poco ' . $i['nombre'] . ' (' . round($stock[$i['id']], 1) . ' ' . $i['unidad'] . ')', 'id' => $i['id']];
    usort($avisos, fn($a, $b) => strcmp($a['fecha'], $b['fecha']));
    foreach ($hac as &$h) $h = array_filter($h, fn($n) => $n != 0); unset($h);
    return ['hacienda' => $hac, 'stock' => array_map(fn($x) => round($x, 2), $stock), 'lluvia' => $lluvia, 'estado' => $estado, 'margen' => $marg, 'actividad' => $act, 'avisos' => $avisos];
}

// Anotación rápida: entiende frases comunes sin IA; si hay IA configurada, la usa para lo demás
// "cuarenta y cinco" → 45, "un ternero" → 1 ternero (el dictado a veces escribe los números en letras)
function campo_numeros(string $t): string {
    $U = ['un' => 1, 'uno' => 1, 'una' => 1, 'dos' => 2, 'tres' => 3, 'cuatro' => 4, 'cinco' => 5, 'seis' => 6, 'siete' => 7, 'ocho' => 8, 'nueve' => 9, 'diez' => 10, 'once' => 11, 'doce' => 12, 'trece' => 13,
        'catorce' => 14, 'quince' => 15, 'dieciséis' => 16, 'dieciseis' => 16, 'diecisiete' => 17, 'dieciocho' => 18, 'diecinueve' => 19, 'veinte' => 20, 'veintiuno' => 21, 'veintiún' => 21, 'veintiun' => 21, 'veintiuna' => 21,
        'veintidós' => 22, 'veintidos' => 22, 'veintitrés' => 23, 'veintitres' => 23, 'veinticuatro' => 24, 'veinticinco' => 25, 'veintiséis' => 26, 'veintiseis' => 26, 'veintisiete' => 27, 'veintiocho' => 28, 'veintinueve' => 29,
        'treinta' => 30, 'cuarenta' => 40, 'cincuenta' => 50, 'sesenta' => 60, 'setenta' => 70, 'ochenta' => 80, 'noventa' => 90, 'cien' => 100, 'ciento' => 100, 'doscientos' => 200, 'doscientas' => 200, 'trescientos' => 300,
        'trescientas' => 300, 'cuatrocientos' => 400, 'quinientos' => 500, 'seiscientos' => 600, 'setecientos' => 700, 'ochocientos' => 800, 'novecientos' => 900, 'mil' => 1000, 'medio' => 0.5];
    $pal = preg_split('/(\s+)/u', $t, -1, PREG_SPLIT_DELIM_CAPTURE); $out = ''; $acc = null; $pend = '';
    $cerrar = function () use (&$acc, &$out, &$pend) { if ($acc !== null) { $out .= rtrim((string)$acc); $acc = null; } $out .= $pend; $pend = ''; };
    foreach ($pal as $w) {
        $k = trim($w);
        if ($k === '') { if ($acc !== null) $pend .= $w; else $out .= $w; continue; }
        if (isset($U[$k]) && !($k === 'medio' && $acc === null)) {
            $v = $U[$k];
            if ($acc === null) $acc = $v; elseif ($k === 'mil') $acc = $acc * 1000; else $acc += $v;
            $pend = ''; continue;
        }
        if ($k === 'y' && $acc !== null) { $pend .= ' y'; continue; }
        if ($acc !== null) { if (str_ends_with($pend, ' y')) { $out .= $acc . ' y'; $acc = null; $pend = substr($pend, 0, -2); } $cerrar(); }
        $out .= $w;
    }
    if ($acc !== null) $cerrar();
    return $out;
}

function campo_entender(string $txt, array $lotes, array $campos, array $insumos): array {
    $t = campo_numeros(mb_strtolower(trim($txt)));
    $num = function ($s) { return (float)str_replace(',', '.', $s); };
    $buscaLote = function () use ($t, $lotes) { $m = null; foreach ($lotes as $l) if (str_contains($t, mb_strtolower($l['nombre'])) && (!$m || mb_strlen($l['nombre']) > mb_strlen($m['nombre']))) $m = $l; return $m; };
    $buscaCampo = function () use ($t, $campos) { foreach ($campos as $c) if (str_contains($t, mb_strtolower($c['nombre']))) return $c; return count($campos) === 1 ? $campos[0] : null; };
    $fecha = date('Y-m-d');
    if (str_contains($t, 'ayer')) $fecha = date('Y-m-d', strtotime('-1 day'));
    if (preg_match('/anteayer|antes de ayer/', $t)) $fecha = date('Y-m-d', strtotime('-2 days'));
    $cats = ['vaca' => 'vacas', 'vaquillona' => 'vaquillonas', 'ternero' => 'terneros', 'ternera' => 'terneras', 'novillito' => 'novillitos', 'novillo' => 'novillos', 'toro' => 'toros'];
    $cat = function () use ($t, $cats) { foreach ($cats as $k => $v) if (preg_match('/\b' . $k . 's?\b/u', $t)) return $v; return ''; };
    $lote = $buscaLote(); $campo = $buscaCampo();
    $base = ['fecha' => $fecha, 'lote_id' => $lote['id'] ?? '', 'campo_id' => $lote['campo_id'] ?? ($campo['id'] ?? ''), 'nota' => $txt];
    // lluvia: "llovió 40", "cayeron 25 mm", "40 milímetros en el Ombú", "agua 12"
    if (preg_match('/(llov|lluvia|cayeron|cay[oó]|agua|\bmm\b|mil[ií]metros|pluvi[oó]metro)/u', $t) && !$cat()
        && (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:mm|mil[ií]metros)/u', $t, $m) || preg_match('/(?:llov\w*|lluvia\w*|cayeron|cay[oó]|agua|pluvi[oó]metro\w*)\D{0,15}?(\d+(?:[.,]\d+)?)/u', $t, $m)))
        return $base + ['tipo' => 'lluvia', 'mm' => $num($m[1])];
    // hacienda: la palabra del movimiento en cualquier lugar y la cantidad antes o después ("tuve 25 nacimientos", "nacieron 25", "parieron 12 vacas")
    $n1 = preg_match('/(\d+)/', $t, $nn) ? (int)$nn[1] : 0;
    $hay = fn($re) => (bool)preg_match($re, $t);
    if ($hay('/(naci(?:eron|ó|o|miento|mientos|da|das|do|dos)\b|pari(?:eron|ó|o|ción|cion|ciones)|parto|terner[oa]s? nuev[oa]s|nuev[oa]s terner)/u') && $n1 > 0)
        return $base + ['tipo' => 'hacienda', 'mov' => 'nacimiento', 'cantidad' => $n1, 'categoria' => preg_match('/ternera|hembra/u', $t) ? 'terneras' : 'terneros'];
    if ($hay('/(muri(?:ó|o|eron)|muert[oa]s?\b|muertes?\b|mortandad|se me (?:fue|fueron)|perd[ií](?:mos)?\s+\d+\s+(?:terner|vac|novill|toro))/u'))
        return $base + ['tipo' => 'hacienda', 'mov' => 'muerte', 'cantidad' => max(1, $n1), 'categoria' => $cat()];
    if ($hay('/(vend[ií](?:mos)?|se vendieron|venta de|ventas? de|cargu[eé]|cargamos|salieron)/u') && $cat() && $n1 > 0)
        return $base + ['tipo' => 'hacienda', 'mov' => 'venta', 'cantidad' => $n1, 'categoria' => $cat()];
    if ($hay('/(compr[eé]|compramos|entraron|llegaron|ingresaron)/u') && $cat() && $n1 > 0)
        return $base + ['tipo' => 'hacienda', 'mov' => 'compra', 'cantidad' => $n1, 'categoria' => $cat()];
    if (preg_match('/(vacun|desparasit|sangr|dosifiq|aftosa|brucelosis|carbunclo|mancha)/u', $t)) {
        preg_match('/(\d+)/', $t, $n);
        $tr = 'Vacunación'; foreach (['aftosa' => 'Aftosa', 'brucelosis' => 'Brucelosis', 'carbunclo' => 'Carbunclo', 'mancha' => 'Mancha y gangrena', 'desparasit' => 'Desparasitación', 'clostridi' => 'Clostridiales'] as $k => $v) if (str_contains($t, $k)) $tr = $v;
        return $base + ['tipo' => 'sanidad', 'tratamiento' => $tr, 'cabezas' => (int)($n[1] ?? 0), 'categoria' => $cat()];
    }
    if (preg_match('/caravan/u', $t) && preg_match('/(\d+)/', $t, $n)) return $base + ['tipo' => 'caravanas', 'cantidad' => (int)$n[1]];
    if (preg_match('/(cosech|trill)/u', $t) && preg_match('/(\d+(?:[.,]\d+)?)\s*(tn|tt|toneladas|ton)/u', $t, $m)) return $base + ['tipo' => 'cosecha', 'tn' => $num($m[1])];
    if (preg_match('/sembr/u', $t)) { $cul = ''; foreach (['soja', 'maíz', 'maiz', 'trigo', 'girasol', 'cebada', 'avena', 'sorgo', 'centeno', 'alfalfa', 'raigrás', 'raigras'] as $k) if (str_contains($t, $k)) $cul = ucfirst(str_replace(['maiz', 'raigras'], ['maíz', 'raigrás'], $k)); return $base + ['tipo' => 'siembra', 'cultivo' => $cul]; }
    if (preg_match('/(gast[eé]|pagu[eé]|gasto|pago)\D*\$?\s*([\d.,]+)/u', $t, $m)) return $base + ['tipo' => 'gasto', 'monto' => campo_plata($m[2]), 'concepto' => campo_t(preg_replace('/(gast[eé]|pagu[eé]|gasto|pago)\D*\$?\s*[\d.,]+\s*(de|en|por)?/u', '', $txt), 80) ?: 'Gasto'];
    // lo demás: con IA si está configurada, si no queda como nota
    if (ia_clave() !== '') {
        try {
            $lst = implode(', ', array_map(fn($l) => $l['nombre'] . ' (id ' . $l['id'] . ')', $lotes));
            $j = ia_json("Un productor agropecuario de Argentina anotó en su libreta de campo: \"$txt\". Lotes: $lst. Devolvé JSON con: tipo (uno de: " . implode(', ', CAMPO_TIPOS) . "), fecha (YYYY-MM-DD), lote_id (o vacío), y los campos que correspondan: mm, cultivo, tn, mov (nacimiento|compra|venta|muerte|cambio|recuento), categoria (" . implode('|', array_keys(CAMPO_CATEGORIAS)) . "), cantidad, tratamiento, cabezas, monto, concepto, labor, dias. Si no encaja, tipo nota.", [], 600);
            if (in_array($j['tipo'] ?? '', CAMPO_TIPOS, true)) return array_merge($base, array_filter($j, fn($v) => $v !== '' && $v !== null), ['nota' => $txt]);
        } catch (Throwable $e) { /* sin IA: nota */ }
    }
    return $base + ['tipo' => 'nota'];
}

function funcion_campo(string $nombre, array $p, array $u): void {
    $admin = es_admin($u);
    $conf = campo_conf();

    if ($nombre === 'campoDatos') {
        $campos = campo_todos('CampoEst'); $lotes = campo_todos('CampoLote'); $ins = campo_todos('CampoInsumo');
        $regs = campo_todos('CampoReg');
        $camp = preg_match('/^\d{4}\/\d{2}$/', (string)($p['campana'] ?? '')) ? $p['campana'] : $conf['campana'];
        usort($campos, fn($a, $b) => strcasecmp($a['nombre'], $b['nombre']));
        usort($lotes, fn($a, $b) => strnatcasecmp($a['nombre'], $b['nombre']));
        usort($ins, fn($a, $b) => strcasecmp($a['nombre'], $b['nombre']));
        $ult = $regs; usort($ult, fn($a, $b) => [$b['fecha'], $b['creado'] ?? ''] <=> [$a['fecha'], $a['creado'] ?? '']);
        $camps = array_values(array_unique(array_merge([$conf['campana']], array_column($regs, 'campana')))); rsort($camps);
        responder(['conf' => $conf, 'campana' => $camp, 'campanas' => $camps, 'campos' => $campos, 'lotes' => $lotes, 'insumos' => $ins, 'saldos' => campo_saldos($regs, $lotes, $ins, $camp),
            'ultimos' => array_slice($ult, 0, 40), 'categorias' => CAMPO_CATEGORIAS, 'usos' => CAMPO_USOS, 'tipos_insumo' => CAMPO_INSUMOS, 'admin' => $admin]);
    }
    if ($nombre === 'campoRegistros') {
        $regs = campo_todos('CampoReg');
        if (!empty($p['lote_id'])) $regs = array_values(array_filter($regs, fn($r) => ($r['lote_id'] ?? '') === $p['lote_id']));
        if (!empty($p['tipo'])) $regs = array_values(array_filter($regs, fn($r) => in_array($r['tipo'], (array)$p['tipo'], true)));
        usort($regs, fn($a, $b) => [$b['fecha'], $b['creado'] ?? ''] <=> [$a['fecha'], $a['creado'] ?? '']);
        responder(['registros' => array_slice($regs, 0, 500)]);
    }

    $lk = campo_lock();

    if ($nombre === 'campoConfig') {
        if (!$admin) error_api('Solo el dueño', 403);
        if (isset($p['campana']) && preg_match('/^\d{4}\/\d{2}$/', $p['campana'])) $conf['campana'] = $p['campana'];
        if (isset($p['productor'])) $conf['productor'] = campo_t($p['productor'], 80);
        ajuste_guardar('campo_conf', json_encode($conf, JSON_UNESCAPED_UNICODE));
        responder($conf);
    }
    if ($nombre === 'campoCampoGuardar') {
        if (!$admin) error_api('Solo el dueño carga campos', 403);
        $d = ['nombre' => campo_t($p['nombre'] ?? '', 50), 'localidad' => campo_t($p['localidad'] ?? '', 60), 'renspa' => campo_t($p['renspa'] ?? '', 30), 'ha' => campo_n($p['ha'] ?? 0)];
        if (mb_strlen($d['nombre']) < 2) error_api('Poné el nombre del campo');
        if (!empty($p['id'])) { $x = campo_uno('CampoEst', $p['id']); campo_set('CampoEst', array_merge($x, $d)); responder(campo_uno('CampoEst', $x['id'])); }
        $r = crear('CampoEst', $d, $u); responder(campo_uno('CampoEst', $r['id']));
    }
    if ($nombre === 'campoLoteGuardar') {
        if (!$admin) error_api('Solo el dueño carga lotes', 403);
        $campoId = (string)($p['campo_id'] ?? ''); campo_uno('CampoEst', $campoId);
        $d = ['campo_id' => $campoId, 'nombre' => campo_t($p['nombre'] ?? '', 40), 'ha' => campo_n($p['ha'] ?? 0), 'uso' => isset(CAMPO_USOS[$p['uso'] ?? '']) ? $p['uso'] : 'cultivo', 'propio' => !isset($p['propio']) || !empty($p['propio']),
            'arrendamiento' => campo_t($p['arrendamiento'] ?? '', 60)];
        if (mb_strlen($d['nombre']) < 1) error_api('Poné el nombre del lote');
        if ($d['ha'] <= 0) error_api('Poné las hectáreas');
        foreach (campo_todos('CampoLote') as $x) if ($x['id'] !== ($p['id'] ?? '') && $x['campo_id'] === $campoId && mb_strtolower($x['nombre']) === mb_strtolower($d['nombre'])) error_api('Ya hay un lote con ese nombre en ese campo');
        if (!empty($p['id'])) { $x = campo_uno('CampoLote', $p['id']); campo_set('CampoLote', array_merge($x, $d)); responder(campo_uno('CampoLote', $x['id'])); }
        $r = crear('CampoLote', $d, $u); responder(campo_uno('CampoLote', $r['id']));
    }
    if ($nombre === 'campoInsumoGuardar') {
        $d = ['nombre' => campo_t($p['nombre'] ?? '', 60), 'tipo' => isset(CAMPO_INSUMOS[$p['tipo'] ?? '']) ? $p['tipo'] : 'otro', 'unidad' => campo_t($p['unidad'] ?? 'L', 10) ?: 'L',
            'costo' => campo_plata($p['costo'] ?? 0), 'minimo' => campo_n($p['minimo'] ?? 0)];
        if (mb_strlen($d['nombre']) < 2) error_api('Poné el nombre del insumo');
        if (!empty($p['id'])) { if (!$admin) error_api('Solo el dueño cambia insumos', 403); $x = campo_uno('CampoInsumo', $p['id']); campo_set('CampoInsumo', array_merge($x, $d)); responder(campo_uno('CampoInsumo', $x['id'])); }
        foreach (campo_todos('CampoInsumo') as $x) if (mb_strtolower($x['nombre']) === mb_strtolower($d['nombre'])) error_api('Ese insumo ya está en el galpón');
        $r = crear('CampoInsumo', $d, $u); responder(campo_uno('CampoInsumo', $r['id']));
    }

    if ($nombre === 'campoRegistrar') {
        // cid: identificador que pone el celular, para no duplicar si se manda dos veces (sin señal)
        $cid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($p['cid'] ?? ''));
        if ($cid !== '') { $st = db()->prepare("SELECT id FROM nf_registros WHERE entidad = 'CampoReg' AND datos LIKE ?"); $st->execute(['%"cid":"' . $cid . '"%']); if ($id = $st->fetchColumn()) responder(campo_uno('CampoReg', $id) + ['repetido' => true]); }
        $r = campo_armar($p, campo_todos('CampoLote'), campo_todos('CampoInsumo'), campo_todos('CampoEst'));
        $r['cid'] = $cid; $r['por'] = $u['full_name'] ?: $u['email']; $r['creado'] = date('c');
        if (!empty($p['origen'])) $r['origen'] = campo_t($p['origen'], 20);
        // el último precio de compra queda como costo del insumo (para valorizar lo que se usa)
        if ($r['tipo'] === 'compra_insumo' && $r['precio_unit'] > 0) { $i = campo_uno('CampoInsumo', $r['insumo_id']); $i['costo'] = $r['precio_unit']; campo_set('CampoInsumo', $i); }
        // la siembra deja el lote con su cultivo
        if ($r['tipo'] === 'siembra') { $l = campo_uno('CampoLote', $r['lote_id']); $l['cultivo'] = $r['cultivo']; $l['uso'] = in_array(mb_strtolower($r['cultivo']), ['avena', 'centeno', 'raigrás', 'cebada forrajera'], true) ? 'verdeo' : (in_array(mb_strtolower($r['cultivo']), ['alfalfa', 'pastura'], true) ? 'pastura' : 'cultivo'); campo_set('CampoLote', $l); }
        $x = crear('CampoReg', $r, $u);
        responder(campo_uno('CampoReg', $x['id']));
    }
    // Anotar hablando: si se entendió completo se guarda directo; si falta algo, se pregunta solo eso
    if ($nombre === 'campoAnotar') {
        $txt = campo_t($p['texto'] ?? '', 400); if (mb_strlen($txt) < 2) error_api('Decí o escribí qué pasó');
        $cid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($p['cid'] ?? ''));
        if ($cid !== '') { $st = db()->prepare("SELECT id FROM nf_registros WHERE entidad = 'CampoReg' AND datos LIKE ?"); $st->execute(['%"cid":"' . $cid . '"%']); if ($id = $st->fetchColumn()) responder(['guardado' => campo_uno('CampoReg', $id)]); }
        $lotes = campo_todos('CampoLote'); $campos = campo_todos('CampoEst'); $ins = campo_todos('CampoInsumo');
        $prop = campo_entender($txt, $lotes, $campos, $ins);
        if (!empty($p['campo_id'])) $prop['campo_id'] = (string)$p['campo_id'];
        if (empty($prop['campo_id']) && in_array($prop['tipo'], ['hacienda', 'sanidad', 'caravanas'], true)) {
            $con = array_values(array_unique(array_filter(array_map(fn($r) => $r['tipo'] === 'hacienda' ? ($r['campo_id'] ?? '') : '', campo_todos('CampoReg')))));
            if (count($con) === 1) $prop['campo_id'] = $con[0];
        }
        $falta = '';
        $GLOBALS['__agro_interno'] = true; // validar sin cortar la respuesta
        require_once __DIR__ . '/agro.php';
        try { $r = campo_armar($prop, $lotes, $ins, $campos); }
        catch (RuntimeException $e) { $falta = $e->getMessage(); }
        finally { unset($GLOBALS['__agro_interno']); }
        if ($falta !== '') {
            $pideCampo = empty($prop['campo_id']) && count($campos) > 1 && in_array($prop['tipo'], ['lluvia', 'hacienda', 'sanidad', 'caravanas'], true);
            responder(['propuesta' => $prop, 'falta' => $falta, 'pide_campo' => $pideCampo]);
        }
        $r['cid'] = $cid; $r['por'] = $u['full_name'] ?: $u['email']; $r['creado'] = date('c'); $r['origen'] = 'voz';
        $x = crear('CampoReg', $r, $u);
        responder(['guardado' => campo_uno('CampoReg', $x['id'])]);
    }
    if ($nombre === 'campoEntender') {
        $txt = campo_t($p['texto'] ?? '', 400); if (mb_strlen($txt) < 3) error_api('Escribí o dictá qué pasó');
        $prop = campo_entender($txt, campo_todos('CampoLote'), campo_todos('CampoEst'), campo_todos('CampoInsumo'));
        // si hay varios campos pero la hacienda está en uno solo, va a ese
        if (empty($prop['campo_id']) && in_array($prop['tipo'], ['hacienda', 'sanidad', 'caravanas'], true)) {
            $con = array_values(array_unique(array_filter(array_map(fn($r) => $r['tipo'] === 'hacienda' ? ($r['campo_id'] ?? '') : '', campo_todos('CampoReg')))));
            if (count($con) === 1) $prop['campo_id'] = $con[0];
        }
        responder(['propuesta' => $prop]);
    }
    if ($nombre === 'campoAnular') {
        $r = campo_uno('CampoReg', (string)($p['id'] ?? ''));
        if (!$admin && ($r['por'] ?? '') !== ($u['full_name'] ?: $u['email'])) error_api('Solo el dueño o quien lo cargó lo puede anular', 403);
        $r['anulado'] = ['por' => $u['full_name'] ?: $u['email'], 'fecha' => date('c')]; campo_set('CampoReg', $r);
        responder($r);
    }
    if ($nombre === 'campoDeclarado') { // caravanas ya declaradas en SENASA
        $r = campo_uno('CampoReg', (string)($p['id'] ?? '')); if ($r['tipo'] !== 'caravanas') error_api('No es un registro de caravanas');
        $r['declarado'] = true; $r['declarado_fecha'] = date('Y-m-d'); campo_set('CampoReg', $r); responder($r);
    }
    if ($nombre === 'campoDemo') {
        if (!$admin) error_api('Solo el dueño', 403);
        if (($p['accion'] ?? '') === 'borrar') { db()->exec("DELETE FROM nf_registros WHERE entidad IN ('CampoEst','CampoLote','CampoInsumo','CampoReg')"); responder(['ok' => true]); }
        if (campo_todos('CampoEst')) error_api('Ya hay campos cargados. Para cargar el ejemplo, primero borrá todo.');
        if ($lk) flock($lk, LOCK_UN);
        campo_cargar_demo($u); responder(['ok' => true]);
    }
    error_api('Función desconocida', 404);
}

function campo_cargar_demo(array $u): void {
    $c1 = crear('CampoEst', ['nombre' => 'La Esperanza', 'localidad' => 'Pellegrini', 'renspa' => '00.000.0.00000/00', 'ha' => 420], $u)['id'];
    $c2 = crear('CampoEst', ['nombre' => 'El Ombú', 'localidad' => 'Salliqueló', 'renspa' => '', 'ha' => 180], $u)['id'];
    $L = [];
    foreach ([[$c1, 'Lote 1', 95, 'cultivo'], [$c1, 'Lote 2', 110, 'cultivo'], [$c1, 'Lote 3', 80, 'pastura'], [$c1, 'Potrero del molino', 60, 'campo_natural'], [$c1, 'Lote 4', 75, 'verdeo'], [$c2, 'Lote A', 100, 'cultivo'], [$c2, 'Lote B', 80, 'rastrojo']] as $x)
        $L[$x[1]] = crear('CampoLote', ['campo_id' => $x[0], 'nombre' => $x[1], 'ha' => $x[2], 'uso' => $x[3], 'propio' => $x[1] !== 'Lote A', 'arrendamiento' => $x[1] === 'Lote A' ? '10 qq de soja por ha' : ''], $u)['id'];
    $I = [];
    foreach ([['Glifosato 66%', 'agroquimico', 'L', 8500, 40], ['Atrazina 90%', 'agroquimico', 'kg', 12000, 10], ['Semilla de soja', 'semilla', 'kg', 950, 0], ['Semilla de maíz (bolsa)', 'semilla', 'bolsa', 320000, 0], ['Urea', 'fertilizante', 'kg', 780, 500], ['Vacuna aftosa', 'veterinario', 'dosis', 1500, 50], ['Gasoil', 'combustible', 'L', 1450, 300], ['Rollos de alfalfa', 'alimento', 'rollo', 45000, 10]] as $x)
        $I[$x[0]] = crear('CampoInsumo', ['nombre' => $x[0], 'tipo' => $x[1], 'unidad' => $x[2], 'costo' => $x[3], 'minimo' => $x[4]], $u)['id'];
    $d = fn($n) => date('Y-m-d', strtotime("-$n days"));
    $reg = function (array $p) use ($u) { $GLOBALS['__agro_interno'] = true; try { funcion_campo('campoRegistrar', $p, $u); } catch (AgroRespuesta $e) { } finally { unset($GLOBALS['__agro_interno']); } };
    require_once __DIR__ . '/agro.php'; // clase AgroRespuesta para las llamadas internas
    foreach ([['Glifosato 66%', 600, 8500], ['Atrazina 90%', 60, 12000], ['Semilla de soja', 6000, 950], ['Semilla de maíz (bolsa)', 45, 320000], ['Urea', 15000, 780], ['Vacuna aftosa', 400, 1500], ['Gasoil', 2000, 1450], ['Rollos de alfalfa', 60, 45000]] as $x)
        $reg(['tipo' => 'compra_insumo', 'fecha' => $d(100), 'insumo_id' => $I[$x[0]], 'cantidad' => $x[1], 'precio_unit' => $x[2], 'proveedor' => 'Agronomía de ejemplo']);
    foreach ([[95, $c1, 32], [80, $c1, 18], [60, $c1, 45], [41, $c1, 12], [33, $c1, 27], [20, $c1, 55], [9, $c1, 8], [3, $c1, 22], [60, $c2, 38], [20, $c2, 40], [3, $c2, 15]] as $x) $reg(['tipo' => 'lluvia', 'fecha' => $d($x[0]), 'campo_id' => $x[1], 'mm' => $x[2]]);
    $reg(['tipo' => 'aplicacion', 'fecha' => $d(70), 'lote_id' => $L['Lote 2'], 'productos' => [['insumo_id' => $I['Glifosato 66%'], 'dosis' => 2.5], ['insumo_id' => $I['Atrazina 90%'], 'dosis' => 0.5]], 'costo' => 1100000, 'contratista' => 'Pulverizaciones del Oeste', 'receta' => 'RAO-1234']);
    $reg(['tipo' => 'siembra', 'fecha' => $d(55), 'lote_id' => $L['Lote 2'], 'cultivo' => 'Maíz', 'variedad' => 'Híbrido de ejemplo', 'densidad' => '75.000 pl/ha', 'costo' => 2750000, 'contratista' => 'Siembras Martínez']);
    $reg(['tipo' => 'fertilizacion', 'fecha' => $d(54), 'lote_id' => $L['Lote 2'], 'productos' => [['insumo_id' => $I['Urea'], 'dosis' => 120]]]);
    $reg(['tipo' => 'aplicacion', 'fecha' => $d(40), 'lote_id' => $L['Lote 1'], 'productos' => [['insumo_id' => $I['Glifosato 66%'], 'dosis' => 2]], 'costo' => 950000]);
    $reg(['tipo' => 'siembra', 'fecha' => $d(30), 'lote_id' => $L['Lote 1'], 'cultivo' => 'Soja', 'variedad' => 'Variedad de ejemplo', 'densidad' => '70 kg/ha', 'costo' => 2300000]);
    $reg(['tipo' => 'siembra', 'fecha' => $d(25), 'lote_id' => $L['Lote A'], 'cultivo' => 'Soja', 'densidad' => '70 kg/ha', 'costo' => 2400000]);
    $reg(['tipo' => 'labor', 'fecha' => $d(150), 'lote_id' => $L['Lote 4'], 'labor' => 'Siembra de avena', 'costo' => 900000]);
    $reg(['tipo' => 'cosecha', 'fecha' => $d(152), 'lote_id' => $L['Lote B'], 'cultivo' => 'Trigo', 'tn' => 296, 'destino' => 'Cooperativa']);
    foreach ([['vacas', 180], ['vaquillonas', 40], ['toros', 8], ['novillitos', 60], ['terneros', 35], ['terneras', 32]] as $x) $reg(['tipo' => 'hacienda', 'fecha' => $d(120), 'campo_id' => $c1, 'mov' => 'recuento', 'categoria' => $x[0], 'cantidad' => $x[1]]);
    $reg(['tipo' => 'hacienda', 'fecha' => $d(45), 'campo_id' => $c1, 'mov' => 'nacimiento', 'categoria' => 'terneros', 'cantidad' => 22]);
    $reg(['tipo' => 'hacienda', 'fecha' => $d(44), 'campo_id' => $c1, 'mov' => 'nacimiento', 'categoria' => 'terneras', 'cantidad' => 19]);
    $reg(['tipo' => 'hacienda', 'fecha' => $d(30), 'campo_id' => $c1, 'mov' => 'venta', 'categoria' => 'novillitos', 'cantidad' => 30, 'kg' => 11400, 'precio' => 34200000, 'contraparte' => 'Remate feria de ejemplo']);
    $reg(['tipo' => 'hacienda', 'fecha' => $d(12), 'campo_id' => $c1, 'mov' => 'muerte', 'categoria' => 'terneros', 'cantidad' => 1, 'causa' => 'Diarrea']);
    $reg(['tipo' => 'sanidad', 'fecha' => $d(35), 'campo_id' => $c1, 'tratamiento' => 'Aftosa', 'cabezas' => 320, 'insumo_id' => $I['Vacuna aftosa'], 'cantidad_insumo' => 320, 'proxima' => date('Y-m-d', strtotime('+150 days'))]);
    $reg(['tipo' => 'sanidad', 'fecha' => $d(20), 'campo_id' => $c1, 'tratamiento' => 'Desparasitación', 'categoria' => 'terneros', 'cabezas' => 56, 'proxima' => date('Y-m-d', strtotime('+10 days'))]);
    $reg(['tipo' => 'caravanas', 'fecha' => $d(4), 'campo_id' => $c1, 'cantidad' => 41, 'desde' => '032000000001', 'hasta' => '032000000041']);
    $reg(['tipo' => 'pastoreo', 'fecha' => $d(15), 'lote_id' => $L['Lote 4'], 'cabezas' => 60, 'dias' => 20]);
    $reg(['tipo' => 'gasto', 'fecha' => $d(10), 'concepto' => 'Sueldo del encargado', 'monto' => 1200000, 'actividad' => 'general']);
    $reg(['tipo' => 'gasto', 'fecha' => $d(8), 'concepto' => 'Veterinario (tacto)', 'monto' => 380000, 'actividad' => 'ganaderia']);
    $reg(['tipo' => 'ingreso', 'fecha' => $d(150), 'lote_id' => $L['Lote B'], 'concepto' => 'Venta trigo (296 tn)', 'monto' => 59000000]);
}
