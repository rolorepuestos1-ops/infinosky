<?php
// ============================================================
//  Infinosky Super — Vencimientos
//  · Al ingresar mercadería, la fecha se lee con la cámara (IA) y siempre se confirma.
//  · Cada categoría tiene sus días de aviso (yogur 3 días, arroz 30…).
//  · Se estima cuánto queda de cada lote: se vende primero lo que vence antes.
//  · Oferta por vencimiento: baja el precio hasta la fecha y después vuelve solo al precio anterior.
// ============================================================
require_once __DIR__ . '/ia.php';

const VENC_DEF = [
    'lacteos' => [3, true], 'fiambreria' => [3, true], 'panaderia' => [2, true], 'congelados' => [15, true],
    'almacen' => [30, true], 'bebidas' => [30, true], 'golosinas' => [30, true], 'bebes' => [30, true], 'mascotas' => [30, true],
    'carniceria' => [2, false], 'verduleria' => [2, false], 'limpieza' => [60, false], 'perfumeria' => [60, false],
    'bazar' => [0, false], 'otros' => [15, false],
];

function venc_conf(): array {
    $g = json_decode((string)ajuste_leer('venc_conf'), true) ?: [];
    $o = [];
    foreach (VENC_DEF as $cat => [$dias, $pedir]) {
        $x = is_array($g[$cat] ?? null) ? $g[$cat] : [];
        $o[$cat] = ['dias' => max(0, min(365, (int)($x['dias'] ?? $dias))), 'pedir' => (bool)($x['pedir'] ?? $pedir)];
    }
    return $o;
}
function venc_cat(array $d): string { $c = (string)($d['categoria'] ?? ''); return isset(VENC_DEF[$c]) ? $c : 'otros'; }
function venc_dias_hasta(string $f): int { return (int)floor((strtotime($f . ' 00:00:00') - strtotime(date('Y-m-d') . ' 00:00:00')) / 86400); }

// Cuánto queda de cada lote: el stock de hoy se reparte primero en los lotes que vencen más tarde
// (lo que vence antes es lo primero que se vende). Un lote que ya se vendió entero no avisa.
function venc_lotes_vivos(array $d): array {
    $lotes = array_values(array_filter((array)($d['vencimientos'] ?? []), fn($l) => is_array($l) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($l['fecha'] ?? ''))));
    usort($lotes, fn($a, $b) => strcmp($b['fecha'], $a['fecha']));
    $resto = max(0, (float)($d['cantidad'] ?? 0));
    $o = [];
    foreach ($lotes as $l) {
        $q = min((float)($l['cantidad'] ?? 0), $resto);
        $resto -= $q;
        if ($q > 0) $o[] = ['fecha' => $l['fecha'], 'cantidad' => round($q, 3)];
    }
    return array_reverse($o); // el que vence antes, primero
}

// Ofertas por vencimiento que ya terminaron: vuelven al precio anterior (si nadie cambió el precio mientras tanto)
function venc_ofertas_cerrar(): int {
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"oferta\":{%'");
    $st->execute();
    $n = 0;
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        $of = $d['oferta'] ?? null;
        if (!is_array($of) || ($of['hasta'] ?? '9999') >= date('Y-m-d')) continue;
        venc_oferta_quitar($f['id'], $d);
        $n++;
    }
    return $n;
}
function venc_oferta_quitar(string $id, array $d): array {
    $of = $d['oferta'] ?? null;
    if (is_array($of) && abs((float)($d['precio_venta'] ?? 0) - (float)($of['precio'] ?? -1)) < 0.01) $d['precio_venta'] = (float)$of['precio_anterior'];
    unset($d['oferta']);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
    rep_idx_guardar($id, $d);
    return $d;
}

function venc_lista(bool $todos = false): array {
    venc_ofertas_cerrar();
    $conf = venc_conf();
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"vencimientos\":[{%'");
    $st->execute();
    $o = [];
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        $cat = venc_cat($d);
        foreach (venc_lotes_vivos($d) as $l) {
            $dias = venc_dias_hasta($l['fecha']);
            if (!$todos && $dias > $conf[$cat]['dias']) continue;
            $o[] = ['repuesto_id' => $f['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'marca' => (string)($d['marca'] ?? ''), 'categoria' => $cat,
                'fecha' => $l['fecha'], 'dias' => $dias, 'cantidad' => $l['cantidad'], 'precio' => (float)($d['precio_venta'] ?? 0),
                'oferta' => is_array($d['oferta'] ?? null) ? $d['oferta'] : null,
                'estado' => $dias < 0 ? 'vencido' : ($dias === 0 ? 'hoy' : 'pronto')];
        }
    }
    usort($o, fn($a, $b) => [$a['fecha'], $a['nombre']] <=> [$b['fecha'], $b['nombre']]);
    return $o;
}

// Para el resumen diario por correo
function venc_resumen_html(): string {
    try {
        $l = venc_lista();
        if (!$l) return '';
        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $ven = array_filter($l, fn($x) => $x['dias'] <= 0);
        $pro = array_filter($l, fn($x) => $x['dias'] > 0);
        $h = '<h3 style="margin:18px 0 6px">⏰ Vencimientos</h3>';
        if ($ven) { $h .= '<p style="margin:4px 0"><b>Retirar hoy (' . count($ven) . '):</b></p><ul style="margin:0">'; foreach (array_slice($ven, 0, 30) as $x) $h .= '<li>' . $e($x['nombre']) . ' — ' . $e(rtrim(rtrim(number_format($x['cantidad'], 3, ',', ''), '0'), ',')) . ' u. — ' . ($x['dias'] < 0 ? 'venció el ' : 'vence hoy ') . date('d/m', strtotime($x['fecha'])) . '</li>'; $h .= '</ul>'; }
        if ($pro) { $h .= '<p style="margin:8px 0 4px"><b>Por vencer (' . count($pro) . '):</b> conviene ponerlos en oferta</p><ul style="margin:0">'; foreach (array_slice($pro, 0, 30) as $x) $h .= '<li>' . $e($x['nombre']) . ' — vence ' . date('d/m', strtotime($x['fecha'])) . ' (en ' . $x['dias'] . ' día' . ($x['dias'] === 1 ? '' : 's') . ')' . ($x['oferta'] ? ' · ya en oferta' : '') . '</li>'; $h .= '</ul>'; }
        return $h;
    } catch (Throwable $t) { return ''; }
}

// Fecha de vencimiento leída de la foto: la IA la saca del envase; el empleado siempre la confirma
function venc_leer_foto(string $img): array {
    if (preg_match('/^data:image\/(jpeg|png|webp);base64,/', $img, $m)) { $tipo = 'image/' . $m[1]; $img = substr($img, strpos($img, ',') + 1); } else $tipo = 'image/jpeg';
    $bin = base64_decode($img, true);
    if ($bin === false || strlen($bin) < 2000) error_api('La foto no llegó bien. Probá de nuevo.');
    if (strlen($bin) > 4 * 1024 * 1024) error_api('La foto es muy grande.');
    $hoy = date('Y-m-d');
    try {
        $txt = ia_pedir('Leés fechas de vencimiento impresas en envases de supermercado de Argentina. Respondés ÚNICAMENTE con un objeto JSON válido.', [['role' => 'user', 'content' => [
            ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $tipo, 'data' => base64_encode($bin)]],
            ['type' => 'text', 'text' => 'Hoy es ' . $hoy . '. Buscá en la foto la fecha de VENCIMIENTO del producto (puede decir VTO, VENC, VENCE, EXP, CONSUMIR ANTES DE, CONS. PREF., BB, o estar sola). Formato argentino: día/mes/año. No la confundas con la fecha de elaboración (ELAB, FAB, ENV), el lote (L, LOTE) ni la hora.
Si solo tiene mes y año (ej. 05/27 o MAY 2027), devolvé el último día de ese mes. Año de 2 cifras = 20XX.
Respondé este JSON: {"fecha": "AAAA-MM-DD" o null si no se ve una fecha de vencimiento, "texto": "lo que dice impreso, tal cual", "confianza": "alta" | "media" | "baja"}']]]], 400, 'claude-sonnet-5-5', ['output_config' => ['effort' => 'low']]);
    } catch (IAError $e) { error_api($e->getMessage(), 502); }
    $ini = strpos($txt, '{'); $fin = strrpos($txt, '}');
    $r = ($ini !== false && $fin !== false) ? json_decode(substr($txt, $ini, $fin - $ini + 1), true) : null;
    $f = is_array($r) ? (string)($r['fecha'] ?? '') : '';
    $ok = preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $x) && checkdate((int)$x[2], (int)$x[3], (int)$x[1])
        && $f >= date('Y-m-d', strtotime('-2 years')) && $f <= date('Y-m-d', strtotime('+8 years'));
    return ['fecha' => $ok ? $f : null, 'texto' => mb_substr((string)($r['texto'] ?? ''), 0, 80), 'confianza' => in_array($r['confianza'] ?? '', ['alta', 'media', 'baja'], true) ? $r['confianza'] : 'baja'];
}

function funcion_vencimientos(string $nombre, array $p, array $u): void {
    if ($nombre === 'vencConfig') {
        if (is_array($p['categorias'] ?? null)) {
            if (!es_admin($u)) error_api('Solo el dueño cambia los avisos', 403);
            $c = venc_conf();
            foreach ($p['categorias'] as $cat => $x) {
                if (!isset($c[$cat]) || !is_array($x)) continue;
                if (isset($x['dias'])) $c[$cat]['dias'] = max(0, min(365, (int)$x['dias']));
                if (isset($x['pedir'])) $c[$cat]['pedir'] = (bool)$x['pedir'];
            }
            ajuste_guardar('venc_conf', json_encode($c));
        }
        responder(['categorias' => venc_conf()]);
    }

    if ($nombre === 'vencLeerFoto') responder(venc_leer_foto((string)($p['imagen'] ?? '')));

    if ($nombre === 'vencLista') responder(['lotes' => venc_lista(!empty($p['todos'])), 'categorias' => venc_conf()]);

    $id = (string)($p['repuesto_id'] ?? '');
    $f = obtener_fila('Repuesto', $id);
    if (!$f) error_api('No se encontró el producto', 404);
    $d = json_decode($f['datos'], true) ?: [];

    // Oferta para vender antes de que venza: baja el precio hasta la fecha elegida (por defecto, el día que vence)
    if ($nombre === 'vencOferta') {
        if (!es_admin($u)) error_api('Solo el dueño pone ofertas', 403);
        $pct = (float)($p['porcentaje'] ?? 0);
        if ($pct < 5 || $pct > 90) error_api('El descuento tiene que ser entre 5% y 90%');
        $hasta = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['hasta'] ?? '')) ? $p['hasta'] : date('Y-m-d');
        if ($hasta < date('Y-m-d')) error_api('La oferta tiene que terminar hoy o después');
        $base = is_array($d['oferta'] ?? null) ? (float)$d['oferta']['precio_anterior'] : (float)($d['precio_venta'] ?? 0);
        if ($base <= 0) error_api('El producto no tiene precio de venta');
        $nuevo = max(10, round($base * (1 - $pct / 100) / 10) * 10);
        $d['oferta'] = ['precio_anterior' => $base, 'precio' => $nuevo, 'porcentaje' => $pct, 'hasta' => $hasta, 'motivo' => 'vencimiento', 'desde' => date('Y-m-d'), 'por' => (string)($u['full_name'] ?? '')];
        $d['precio_venta'] = $nuevo;
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        rep_idx_guardar($id, $d);
        responder(['ok' => true, 'precio' => $nuevo, 'precio_anterior' => $base, 'hasta' => $hasta]);
    }

    if ($nombre === 'vencQuitarOferta') {
        if (!es_admin($u)) error_api('Solo el dueño quita ofertas', 403);
        if (!is_array($d['oferta'] ?? null)) error_api('Ese producto no está en oferta');
        $d = venc_oferta_quitar($id, $d);
        responder(['ok' => true, 'precio' => (float)($d['precio_venta'] ?? 0)]);
    }

    // Lote retirado de la góndola: si se tira, se da de baja como "vencido"; si ya no estaba, solo se saca del aviso
    if ($nombre === 'vencRetirado') {
        $fecha = (string)($p['fecha'] ?? '');
        $vivo = null; foreach (venc_lotes_vivos($d) as $l) if ($l['fecha'] === $fecha) $vivo = $l;
        $tirar = !empty($p['baja']) ? round((float)($p['cantidad'] ?? ($vivo['cantidad'] ?? 0)), 3) : 0;
        if ($tirar > 0) { // la baja abre y cierra su propia transacción
            require_once __DIR__ . '/stock.php';
            stock_salida_ejecutar(['items' => [['repuesto_id' => $id, 'cantidad' => min($tirar, max(0, (float)($d['cantidad'] ?? 0)))]], 'tipo' => 'merma', 'motivo' => 'vencido', 'nota' => 'Lote que vencía el ' . date('d/m/Y', strtotime($fecha))], $u);
            $d = json_decode(obtener_fila('Repuesto', $id)['datos'], true) ?: [];
        }
        $d['vencimientos'] = array_values(array_filter((array)($d['vencimientos'] ?? []), fn($l) => is_array($l) && ($l['fecha'] ?? '') !== $fecha));
        $quedan = venc_lotes_vivos($d);
        $d['proximo_vence'] = $quedan[0]['fecha'] ?? null;
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        rep_idx_guardar($id, $d);
        if (is_array($d['oferta'] ?? null) && !$quedan) venc_oferta_quitar($id, $d); // ya no queda nada por vencer: vuelve el precio normal
        responder(['ok' => true, 'dado_de_baja' => $tirar]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
