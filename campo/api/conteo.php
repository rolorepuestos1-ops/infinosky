<?php
// ============================================================
//  Infinosky Super — Control diario contra el robo hormiga
//  Cada día el sistema elige pocos productos para contar (los que más se roban, los más caros,
//  los que más se mueven y los que ya dieron diferencia). El empleado cuenta "a ciegas"
//  (no ve cuántos debería haber). La diferencia ajusta el stock y le queda al dueño
//  en un resumen: cuánta plata faltó, de qué productos y en qué categorías.
// ============================================================
require_once __DIR__ . '/ia.php';
require_once __DIR__ . '/sucursales.php';

const CONTEO_ENT = 'ConteoStock';
// Lo que más se roba en un súper (por palabra en el nombre o por categoría)
const CONTEO_RIESGO_PAL = ['fernet', 'whisky', 'vodka', 'gin', 'ron', 'vino', 'espumante', 'champagne', 'cerveza', 'aperitivo', 'licor', 'afeitar', 'gillette', 'maquinita',
    'desodorante', 'perfume', 'shampoo', 'acondicionador', 'crema', 'pañal', 'panal', 'leche en polvo', 'chocolate', 'bombon', 'alfajor', 'pilas', 'pila', 'cafe', 'yerba', 'aceite', 'queso', 'jamon', 'cigarrillo', 'encendedor'];
const CONTEO_RIESGO_CAT = ['perfumeria' => 3, 'golosinas' => 2, 'fiambreria' => 2, 'bebidas' => 2, 'bebes' => 2, 'almacen' => 1, 'limpieza' => 1];

function conteo_cuantos(): int { $n = (int)(ajuste_leer('conteo_cantidad') ?? 10); return max(3, min(40, $n ?: 10)); }
function conteo_clave(string $fecha): string { $c = suc_contexto(); return 'conteo_' . $fecha . ($c['activo'] ? '_' . $c['crear'] : ''); }

// Elige los productos del día (una sola vez por día y por sucursal)
function conteo_lista_hoy(): array {
    $hoy = date('Y-m-d'); $k = conteo_clave($hoy);
    $l = json_decode((string)ajuste_leer($k), true);
    if (is_array($l)) return $l;
    $ids = rep_ids_en_stock();
    // ventas de los últimos 30 días y diferencias de conteos anteriores
    $vend = []; $desde = date('Y-m-d', strtotime('-30 days'));
    $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND created_date >= ?"); $st->execute([$desde]);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['tipo'] ?? '') === 'venta_mostrador') $vend[$d['repuesto_id']] = ($vend[$d['repuesto_id']] ?? 0) + (float)$d['cantidad']; }
    $ult = []; $dif = [];
    $st = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ? AND created_date >= ?'); $st->execute([CONTEO_ENT, date('Y-m-d', strtotime('-90 days'))]);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $id = (string)($d['repuesto_id'] ?? ''); $ult[$id] = max($ult[$id] ?? '', (string)$d['fecha']); if ((float)($d['diferencia'] ?? 0) < 0) $dif[$id] = ($dif[$id] ?? 0) + 1; }
    $cand = [];
    foreach (array_chunk($ids, 500) as $g) foreach (rep_cargar($g) as $r) {
        if (($r['unidad'] ?? '') === 'kg' || (float)($r['precio_venta'] ?? 0) <= 0) continue;   // lo que se vende por kilo no se cuenta así
        if (isset($ult[$r['id']]) && $ult[$r['id']] > date('Y-m-d', strtotime('-10 days'))) continue; // contado hace poco
        $nom = rep_txt((string)($r['nombre'] ?? ''));
        $p = 1.0;
        foreach (CONTEO_RIESGO_PAL as $w) if (str_contains(' ' . $nom . ' ', ' ' . rep_txt($w))) { $p += 3; break; }
        $p += CONTEO_RIESGO_CAT[$r['categoria'] ?? ''] ?? 0;
        $p += min(4, log(1 + (float)($r['precio_venta'] ?? 0) / 1000, 2));       // más caro, más riesgo
        $p += min(3, ($vend[$r['id']] ?? 0) / 10);                                // más se mueve, más se descuenta
        $p += 4 * ($dif[$r['id']] ?? 0);                                          // ya faltó antes
        $cand[] = ['id' => $r['id'], 'p' => $p * (0.6 + mt_rand() / mt_getrandmax() * 0.8)]; // algo de azar para que no sea predecible
    }
    usort($cand, fn($a, $b) => $b['p'] <=> $a['p']);
    $l = array_map(fn($x) => $x['id'], array_slice($cand, 0, conteo_cuantos()));
    ajuste_guardar($k, json_encode($l));
    return $l;
}
function conteo_hechos(string $fecha): array {
    $c = suc_contexto(); $o = [];
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?'); $st->execute([CONTEO_ENT, '%"fecha":"' . $fecha . '"%']);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if ($c['activo'] && suc_de($d) !== $c['crear']) continue; $d['id'] = $f['id']; $o[(string)$d['repuesto_id']] = $d; }
    return $o;
}

function funcion_conteo(string $nombre, array $p, array $u): void {
    $admin = es_admin($u); $verPlata = ve_ganancias($u);
    // ---- Lista del día: el empleado NO ve cuántos debería haber
    if ($nombre === 'conteoHoy') {
        $ids = conteo_lista_hoy(); $hechos = conteo_hechos(date('Y-m-d'));
        $l = [];
        foreach (rep_cargar($ids) as $r) {
            $h = $hechos[$r['id']] ?? null;
            $x = ['id' => $r['id'], 'nombre' => (string)($r['nombre'] ?? ''), 'marca' => (string)($r['marca'] ?? ''), 'codigo_barras' => (string)($r['codigo_barras'] ?? ''), 'foto' => (string)($r['foto'] ?? ''),
                  'contado' => $h ? (float)$h['contado'] : null, 'por' => $h['por'] ?? null];
            if ($h && $admin) $x += ['esperado' => (float)$h['esperado'], 'diferencia' => (float)$h['diferencia'], 'valor' => (float)$h['valor']];
            $l[] = $x;
        }
        responder(['fecha' => date('Y-m-d'), 'productos' => $l, 'hechos' => count($hechos), 'total' => count($ids)]);
    }
    // ---- Guardar lo contado: ajusta el stock a lo que hay de verdad y anota la diferencia
    if ($nombre === 'conteoGuardar') {
        $id = (string)($p['repuesto_id'] ?? '');
        $cont = round((float)str_replace(',', '.', (string)($p['cantidad'] ?? '')), 3);
        if ($cont < 0 || (string)($p['cantidad'] ?? '') === '') error_api('Poné cuántos contaste (0 si no hay ninguno)');
        if (!in_array($id, conteo_lista_hoy(), true) && !$admin) error_api('Ese producto no está en el control de hoy');
        $fecha = date('Y-m-d');
        if (($ya = conteo_hechos($fecha)[$id] ?? null) && !$admin) error_api('Ese producto ya se contó hoy');
        $f = obtener_fila('Repuesto', $id); if (!$f) error_api('No se encontró el producto');
        $d = json_decode($f['datos'], true) ?: [];
        $sc = suc_contexto();
        $esperado = $sc['activo'] ? (float)(suc_stock($d)[$sc['crear']] ?? 0) : (float)($d['cantidad'] ?? 0);
        $ajuste = round($cont - $esperado, 3);
        // Recuento del dueño el mismo día: la diferencia se mide contra lo que había antes del primer conteo
        if ($ya) { $ajuste = round($cont - (float)$ya['contado'], 3); $esperado = (float)$ya['esperado']; }
        $dif = round($cont - $esperado, 3);
        $costo = (float)($d['precio_costo'] ?? 0) ?: (float)($d['precio_venta'] ?? 0) * 0.7;
        $valor = round($dif * $costo, 2);
        if (abs($ajuste) > 0.0005) {
            $GLOBALS['__permitir_negativo'] = true;
            mover_stock($id, $ajuste, $u, 'ajuste', 'Control de stock: ' . ($dif < 0 ? 'faltan ' . abs($dif) : 'sobran ' . $dif) . ' (contado ' . $cont . ', sistema ' . $esperado . ')');
        }
        $reg = ['repuesto_id' => $id, 'nombre' => (string)($d['nombre'] ?? ''), 'categoria' => (string)($d['categoria'] ?? ''), 'fecha' => $fecha, 'hora' => date('H:i'),
                'esperado' => $esperado, 'contado' => $cont, 'diferencia' => $dif, 'valor' => $valor, 'por' => trim((string)($u['full_name'] ?? '')) ?: (string)$u['email']];
        if ($sc['activo']) $reg['sucursal_id'] = $sc['crear'];
        if ($ya) actualizar(CONTEO_ENT, $ya['id'], $reg + ['recontado' => true], $u); else crear(CONTEO_ENT, $reg, $u);
        // el empleado no ve la diferencia (así no "acomoda" el número); el dueño sí
        responder(['ok' => true] + ($admin ? ['esperado' => $esperado, 'diferencia' => $dif, 'valor' => $valor] : []));
    }
    if (!$verPlata) error_api('Solo el dueño ve el resumen del control', 403);
    // ---- Resumen para el dueño
    if ($nombre === 'conteoResumen') {
        $dias = max(1, min(90, (int)($p['dias'] ?? 30)));
        $desde = date('Y-m-d', strtotime('-' . ($dias - 1) . ' days'));
        $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND created_date >= ?'); $st->execute([CONTEO_ENT, date('Y-m-d', strtotime($desde . ' -1 day'))]);
        $falta = 0; $sobra = 0; $n = 0; $conDif = 0; $porProd = []; $porCat = []; $porDia = []; $ultimos = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            if (($d['fecha'] ?? '') < $desde || !suc_coincide($d)) continue;
            $n++; $v = (float)$d['valor'];
            if ($v < 0) { $falta += -$v; $conDif++; } elseif ($v > 0) { $sobra += $v; $conDif++; }
            if ((float)$d['diferencia'] < 0) {
                $k = $d['repuesto_id'];
                $porProd[$k] = ['nombre' => $d['nombre'], 'unidades' => ($porProd[$k]['unidades'] ?? 0) + -(float)$d['diferencia'], 'valor' => ($porProd[$k]['valor'] ?? 0) + -$v];
                $porCat[$d['categoria'] ?: 'otros'] = ($porCat[$d['categoria'] ?: 'otros'] ?? 0) + -$v;
            }
            $porDia[$d['fecha']] = ($porDia[$d['fecha']] ?? 0) + $v;
            $ultimos[] = $d + ['id' => $f['id']];
        }
        usort($porProd, fn($a, $b) => $b['valor'] <=> $a['valor']);
        arsort($porCat);
        usort($ultimos, fn($a, $b) => strcmp($b['fecha'] . $b['hora'], $a['fecha'] . $a['hora']));
        $hoy = conteo_hechos(date('Y-m-d'));
        responder(['dias' => $dias, 'contados' => $n, 'con_diferencia' => $conDif, 'faltante' => round($falta, 2), 'sobrante' => round($sobra, 2),
                   'productos' => array_slice(array_values($porProd), 0, 10), 'categorias' => $porCat, 'por_dia' => $porDia, 'ultimos' => array_slice($ultimos, 0, 40),
                   'hoy' => ['hechos' => count($hoy), 'total' => count(conteo_lista_hoy())], 'cantidad_diaria' => conteo_cuantos()]);
    }
    if ($nombre === 'conteoConfig') {
        if (!$admin) error_api('Solo el dueño', 403);
        ajuste_guardar('conteo_cantidad', (string)max(3, min(40, (int)($p['cantidad'] ?? 10))));
        responder(['ok' => true, 'cantidad' => conteo_cuantos()]);
    }
    error_api('Función de control de stock desconocida', 404);
}
