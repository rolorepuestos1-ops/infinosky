<?php
// ============================================================
//  Infinosky Super — Proveedores y compras
//  · Cada ingreso de mercadería (con factura, remito o sin papel) guarda
//    cuánto se le pagó a cada proveedor por cada producto.
//  · Con eso: comparador de precios entre proveedores, aviso de aumentos,
//    ficha del proveedor y pedido sugerido para mandar por WhatsApp.
//  · El empleado puede cargar la mercadería, pero los precios de compra solo los ve el dueño.
// ============================================================
require_once __DIR__ . '/stock.php';

const PROV_ENT = 'Proveedor';
const COMPRA_ENT = 'CompraProveedor';
const LECTURA_ENT = 'CompraLeida';

function prov_clave(string $nombre): string { return rep_txt($nombre); }

function prov_todos(): array {
    $o = [];
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ?');
    $st->execute([PROV_ENT]);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $o[$f['id']] = $d; }
    return $o;
}
// Encuentra el proveedor por CUIT o por nombre (sin tildes ni mayúsculas); si no existe, lo crea
function prov_buscar_o_crear(string $nombre, string $cuit, array $u): ?array {
    $nombre = trim($nombre); $cuit = preg_replace('/\D/', '', $cuit);
    if ($nombre === '' && $cuit === '') return null;
    $k = prov_clave($nombre);
    foreach (prov_todos() as $p) {
        if ($cuit !== '' && strlen($cuit) >= 10 && preg_replace('/\D/', '', (string)($p['cuit'] ?? '')) === $cuit) return $p;
        if ($k !== '' && prov_clave((string)($p['nombre'] ?? '')) === $k) {
            if ($cuit !== '' && empty($p['cuit'])) { actualizar(PROV_ENT, $p['id'], ['cuit' => $cuit], $u); $p['cuit'] = $cuit; }
            return $p;
        }
    }
    if ($nombre === '') $nombre = 'CUIT ' . $cuit;
    $r = crear(PROV_ENT, ['nombre' => $nombre, 'cuit' => $cuit, 'telefono' => '', 'dias' => '', 'nota' => ''], $u);
    return $r;
}

// Guarda en el producto lo que se le pagó a ese proveedor. Devuelve el aumento si subió.
function compra_poner_precio(array &$rep, array $prov, float $costo, string $codProv, string $fecha): ?array {
    if ($costo <= 0) return null;
    $cp = is_array($rep['compras_prov'] ?? null) ? $rep['compras_prov'] : [];
    $k = $prov['id'];
    $ant = $cp[$k] ?? null;
    $e = ['proveedor' => (string)$prov['nombre'], 'proveedor_id' => $k, 'costo' => round($costo, 2), 'fecha' => $fecha];
    if ($codProv !== '') $e['codigo'] = $codProv; elseif (!empty($ant['codigo'])) $e['codigo'] = $ant['codigo'];
    $aum = null;
    if ($ant && (float)($ant['costo'] ?? 0) > 0) {
        if (abs((float)$ant['costo'] - $costo) >= 0.01) { $e['anterior'] = (float)$ant['costo']; $e['fecha_anterior'] = (string)($ant['fecha'] ?? ''); }
        else { if (isset($ant['anterior'])) { $e['anterior'] = $ant['anterior']; $e['fecha_anterior'] = $ant['fecha_anterior'] ?? ''; } }
        $pct = ((float)$costo / (float)$ant['costo'] - 1) * 100;
        if ($pct >= 2) $aum = ['nombre' => (string)($rep['nombre'] ?? ''), 'proveedor' => (string)$prov['nombre'], 'antes' => (float)$ant['costo'], 'ahora' => round($costo, 2), 'pct' => round($pct, 1)];
    }
    $cp[$k] = $e;
    $rep['compras_prov'] = $cp;
    return $aum;
}

// Lista de lo que pagó a cada proveedor, del más barato al más caro (se compara el último precio de cada uno)
function compra_lista(array $rep): array {
    $l = array_values(array_filter((array)($rep['compras_prov'] ?? []), fn($x) => is_array($x) && (float)($x['costo'] ?? 0) > 0));
    usort($l, fn($a, $b) => (float)$a['costo'] <=> (float)$b['costo']);
    return $l;
}

// Productos con compras registradas (de a tandas)
function compra_productos(callable $fn): void {
    $ult = '';
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND id > ? AND datos LIKE '%compras_prov%' ORDER BY id LIMIT 2000");
    do {
        $st->execute([$ult]); $filas = $st->fetchAll();
        foreach ($filas as $f) { $ult = $f['id']; $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $fn($d); }
    } while (count($filas) === 2000);
}

// Unidades vendidas de cada producto en los últimos N días
function compra_vendido(int $dias): array {
    $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND created_date >= ?");
    $st->execute([date('Y-m-d', strtotime("-$dias days"))]);
    $o = [];
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        if (($d['tipo'] ?? '') !== 'venta_mostrador') continue;
        $id = (string)($d['repuesto_id'] ?? ''); if ($id === '') continue;
        $o[$id] = ($o[$id] ?? 0) + (float)($d['cantidad'] ?? 0);
    }
    return $o;
}

function prov_publico(array $p): array {
    return ['id' => $p['id'], 'nombre' => (string)($p['nombre'] ?? ''), 'cuit' => (string)($p['cuit'] ?? ''), 'telefono' => (string)($p['telefono'] ?? ''),
            'dias' => (string)($p['dias'] ?? ''), 'nota' => (string)($p['nota'] ?? '')];
}

function compra_registro(array $f): array {
    $d = json_decode($f['datos'], true) ?: [];
    return ['id' => $f['id'], 'fecha' => (string)($d['fecha'] ?? substr($f['created_date'], 0, 10)), 'proveedor' => (string)($d['proveedor'] ?? ''), 'proveedor_id' => (string)($d['proveedor_id'] ?? ''),
            'numero' => (string)($d['numero'] ?? ''), 'papel' => (string)($d['papel'] ?? 'sin_papel'), 'total' => (float)($d['total'] ?? 0), 'imagen_url' => (string)($d['imagen_url'] ?? ''),
            'items' => (array)($d['items'] ?? []), 'sin_precio' => (int)($d['sin_precio'] ?? 0), 'cargado_por' => (string)($d['cargado_por'] ?? '')];
}

// Registra la compra y los precios por proveedor. Lo llama stockIngresar (dentro de su transacción).
//   $lineas: [['repuesto_id','nombre','cantidad','costo','codigo_prov']]
function compra_registrar(array $prov, array $lineas, array $cab, array $u): array {
    $aum = []; $total = 0; $sinPrecio = 0; $items = [];
    $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($cab['fecha'] ?? '')) ? $cab['fecha'] : date('Y-m-d');
    foreach ($lineas as $l) {
        $costo = (float)$l['costo'];
        $items[] = ['repuesto_id' => $l['repuesto_id'], 'nombre' => $l['nombre'], 'cantidad' => (float)$l['cantidad'], 'costo' => $costo > 0 ? round($costo, 2) : null];
        if ($costo <= 0) { $sinPrecio++; continue; }
        $total += $costo * (float)$l['cantidad'];
        $f = obtener_fila('Repuesto', $l['repuesto_id']); if (!$f) continue;
        $d = json_decode($f['datos'], true) ?: [];
        if ($a = compra_poner_precio($d, $prov, $costo, (string)($l['codigo_prov'] ?? ''), $fecha)) $aum[] = $a + ['repuesto_id' => $l['repuesto_id']];
        db()->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $l['repuesto_id']]);
        rep_idx_guardar($l['repuesto_id'], $d);
    }
    $c = crear(COMPRA_ENT, ['proveedor_id' => $prov['id'], 'proveedor' => (string)$prov['nombre'], 'numero' => (string)($cab['numero'] ?? ''), 'fecha' => $fecha,
        'papel' => in_array($cab['papel'] ?? '', ['factura', 'remito', 'ticket'], true) ? $cab['papel'] : 'sin_papel',
        'imagen_url' => (string)($cab['imagen_url'] ?? ''), 'total' => round($total, 2), 'items' => $items, 'sin_precio' => $sinPrecio,
        'aumentos' => count($aum), 'cargado_por' => trim((string)($u['full_name'] ?? '')) ?: (string)$u['email']], $u);
    return ['compra_id' => $c['id'], 'aumentos' => $aum, 'sin_precio' => $sinPrecio];
}

function funcion_compras(string $nombre, array $p, array $u): void {
    // Nombres de proveedores para elegir al ingresar mercadería (sin precios: lo puede ver el empleado)
    if ($nombre === 'compraNombres') {
        responder(['proveedores' => array_values(array_map(fn($x) => ['id' => $x['id'], 'nombre' => (string)($x['nombre'] ?? '')], prov_todos()))]);
    }
    if (!ve_ganancias($u)) error_api('Solo el dueño ve los proveedores y los precios de compra', 403);

    if ($nombre === 'compraProveedores') {
        $provs = prov_todos();
        $st = []; foreach ($provs as $id => $x) $st[$id] = ['productos' => 0, 'ultima' => '', 'mes' => 0.0, 'pendientes' => 0, 'aumentos' => 0];
        compra_productos(function ($d) use (&$st) { foreach ((array)$d['compras_prov'] as $k => $e) if (isset($st[$k])) $st[$k]['productos']++; });
        $q = db()->prepare('SELECT id, datos, created_date FROM nf_registros WHERE entidad = ? ORDER BY created_date DESC LIMIT 3000');
        $q->execute([COMPRA_ENT]);
        $mes = date('Y-m');
        foreach ($q as $f) {
            $c = compra_registro($f); $k = $c['proveedor_id']; if (!isset($st[$k])) continue;
            if ($c['fecha'] > $st[$k]['ultima']) $st[$k]['ultima'] = $c['fecha'];
            if (substr($c['fecha'], 0, 7) === $mes) $st[$k]['mes'] += $c['total'];
            if ($c['sin_precio'] > 0) $st[$k]['pendientes']++;
        }
        $l = []; foreach ($provs as $id => $x) $l[] = prov_publico($x) + $st[$id];
        usort($l, fn($a, $b) => strcmp($b['ultima'], $a['ultima']) ?: strcmp($a['nombre'], $b['nombre']));
        responder(['proveedores' => $l]);
    }

    if ($nombre === 'compraProveedorGuardar') {
        if (!es_admin($u)) error_api('Solo el dueño edita proveedores', 403);
        $nom = trim((string)($p['nombre'] ?? ''));
        if ($nom === '') error_api('Escribí el nombre del proveedor');
        $dat = ['nombre' => $nom, 'cuit' => preg_replace('/\D/', '', (string)($p['cuit'] ?? '')), 'telefono' => trim((string)($p['telefono'] ?? '')),
                'dias' => trim((string)($p['dias'] ?? '')), 'nota' => trim((string)($p['nota'] ?? ''))];
        $id = (string)($p['id'] ?? '');
        foreach (prov_todos() as $x) if ($x['id'] !== $id && prov_clave((string)$x['nombre']) === prov_clave($nom)) error_api('Ya hay un proveedor con ese nombre');
        if ($id !== '') {
            if (!obtener_fila(PROV_ENT, $id)) error_api('No encontré ese proveedor');
            $r = actualizar(PROV_ENT, $id, $dat, $u);
            // el nombre nuevo también en los productos
            compra_productos(function ($d) use ($id, $nom) {
                if (!isset($d['compras_prov'][$id]) || $d['compras_prov'][$id]['proveedor'] === $nom) return;
                $d['compras_prov'][$id]['proveedor'] = $nom; $rid = $d['id']; unset($d['id']);
                db()->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $rid]);
            });
        } else $r = crear(PROV_ENT, $dat, $u);
        responder(['proveedor' => prov_publico($r + ['id' => $r['id']])]);
    }

    // Ficha: datos, productos que le compra (con su último precio y si otro es más barato) y últimas compras
    if ($nombre === 'compraFicha') {
        $id = (string)($p['id'] ?? ''); $f = obtener_fila(PROV_ENT, $id);
        if (!$f) error_api('No encontré ese proveedor');
        $prov = json_decode($f['datos'], true) ?: []; $prov['id'] = $id;
        $prods = [];
        compra_productos(function ($d) use ($id, &$prods) {
            $e = $d['compras_prov'][$id] ?? null; if (!$e) return;
            $l = compra_lista($d); $mejor = $l[0] ?? null;
            $prods[] = ['id' => $d['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'costo' => (float)$e['costo'], 'fecha' => (string)$e['fecha'], 'anterior' => $e['anterior'] ?? null,
                'stock' => (float)($d['cantidad'] ?? 0), 'precio_venta' => (float)($d['precio_venta'] ?? 0),
                'mas_barato' => $mejor && $mejor['proveedor_id'] !== $id && (float)$mejor['costo'] < (float)$e['costo'] - 0.009 ? ['proveedor' => $mejor['proveedor'], 'costo' => (float)$mejor['costo']] : null];
        });
        usort($prods, fn($a, $b) => strcmp($a['nombre'], $b['nombre']));
        $q = db()->prepare("SELECT id, datos, created_date FROM nf_registros WHERE entidad = ? AND datos LIKE ? ORDER BY created_date DESC LIMIT 30");
        $q->execute([COMPRA_ENT, '%' . $id . '%']);
        $compras = array_values(array_filter(array_map('compra_registro', $q->fetchAll()), fn($c) => $c['proveedor_id'] === $id));
        responder(['proveedor' => prov_publico($prov), 'productos' => $prods, 'compras' => $compras]);
    }

    // Comparador: cada producto con lo que pagó en cada proveedor
    if ($nombre === 'compraComparar') {
        $q = rep_txt((string)($p['q'] ?? '')); $soloVarios = !empty($p['solo_varios']);
        $out = []; $ahorroTotal = 0;
        compra_productos(function ($d) use ($q, $soloVarios, &$out, &$ahorroTotal) {
            $l = compra_lista($d); if (!$l) return;
            if ($soloVarios && count($l) < 2) return;
            if ($q !== '' && !str_contains(rep_txt(($d['nombre'] ?? '') . ' ' . ($d['marca'] ?? '') . ' ' . implode(' ', array_column($l, 'proveedor'))), $q)) return;
            $dif = count($l) > 1 ? round((float)end($l)['costo'] - (float)$l[0]['costo'], 2) : 0;
            $out[] = ['id' => $d['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'precio_venta' => (float)($d['precio_venta'] ?? 0), 'precio_costo' => (float)($d['precio_costo'] ?? 0),
                      'proveedores' => array_map(fn($x) => ['proveedor' => $x['proveedor'], 'proveedor_id' => $x['proveedor_id'], 'costo' => (float)$x['costo'], 'fecha' => $x['fecha']], $l),
                      'diferencia' => $dif, 'pct' => $dif > 0 ? round($dif / (float)$l[0]['costo'] * 100) : 0];
        });
        usort($out, fn($a, $b) => $b['pct'] <=> $a['pct'] ?: strcmp($a['nombre'], $b['nombre']));
        responder(['productos' => array_slice($out, 0, 400), 'total' => count($out)]);
    }

    // Aumentos: lo que subió desde la compra anterior (últimos 45 días), con el precio de venta sugerido
    if ($nombre === 'compraAumentos') {
        $lim = date('Y-m-d', strtotime('-45 days'));
        $out = [];
        compra_productos(function ($d) use ($lim, &$out) {
            foreach ((array)$d['compras_prov'] as $e) {
                if (!is_array($e) || empty($e['anterior']) || ($e['fecha'] ?? '') < $lim) continue;
                $pct = ((float)$e['costo'] / (float)$e['anterior'] - 1) * 100;
                if ($pct < 2) continue;
                $pv = (float)($d['precio_venta'] ?? 0);
                $margenAntes = $pv > 0 && (float)$e['anterior'] > 0 ? ($pv / (float)$e['anterior'] - 1) * 100 : null;
                // sugerido: mantener el mismo % de ganancia que tenía con el costo anterior
                $sug = $margenAntes !== null ? ceil((float)$e['costo'] * (1 + $margenAntes / 100) / 10) * 10 : precio_con_margen((float)$e['costo']);
                $out[] = ['id' => $d['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'proveedor' => $e['proveedor'], 'antes' => (float)$e['anterior'], 'ahora' => (float)$e['costo'],
                          'fecha' => $e['fecha'], 'pct' => round($pct, 1), 'precio_venta' => $pv, 'sugerido' => $sug > $pv ? $sug : null,
                          'ganancia' => $pv > 0 ? round($pv - (float)$e['costo'], 2) : null];
            }
        });
        usort($out, fn($a, $b) => strcmp($b['fecha'], $a['fecha']) ?: $b['pct'] <=> $a['pct']);
        responder(['aumentos' => $out]);
    }

    // Cambiar el precio de venta (desde Aumentos): la etiqueta queda marcada para reimprimir
    if ($nombre === 'compraPrecioVenta') {
        if (!es_admin($u)) error_api('Solo el dueño cambia precios', 403);
        $id = (string)($p['repuesto_id'] ?? ''); $pv = numero_ar($p['precio'] ?? 0);
        if ($pv <= 0) error_api('Precio inválido');
        if (!obtener_fila('Repuesto', $id)) error_api('No encontré el producto');
        actualizar('Repuesto', $id, ['precio_venta' => $pv], $u);
        responder(['ok' => true]);
    }

    // Historial de compras
    if ($nombre === 'compraLista') {
        $q = db()->prepare('SELECT id, datos, created_date FROM nf_registros WHERE entidad = ? ORDER BY created_date DESC LIMIT 200');
        $q->execute([COMPRA_ENT]);
        $l = array_map('compra_registro', $q->fetchAll());
        usort($l, fn($a, $b) => ($b['sin_precio'] > 0) <=> ($a['sin_precio'] > 0) ?: strcmp($b['fecha'], $a['fecha']));
        responder(['compras' => $l]);
    }

    // Completar los precios de una compra que se cargó sin precios (remito sin precios o la cargó un empleado)
    if ($nombre === 'compraCompletar') {
        $f = obtener_fila(COMPRA_ENT, (string)($p['id'] ?? ''));
        if (!$f) error_api('No encontré esa compra');
        $d = json_decode($f['datos'], true) ?: [];
        $prov = obtener_fila(PROV_ENT, (string)($d['proveedor_id'] ?? ''));
        if (!$prov) error_api('El proveedor de esa compra ya no existe');
        $pv = json_decode($prov['datos'], true) ?: []; $pv['id'] = $prov['id'];
        $precios = (array)($p['precios'] ?? []);
        $pdo = db(); $pdo->beginTransaction();
        $aum = []; $total = 0; $sin = 0;
        foreach ($d['items'] as $i => $it) {
            $c = isset($precios[$i]) ? numero_ar($precios[$i]) : (float)($it['costo'] ?? 0);
            if ($c > 0 && !((float)($it['costo'] ?? 0) > 0) && ($rf = obtener_fila('Repuesto', (string)$it['repuesto_id']))) {
                $rd = json_decode($rf['datos'], true) ?: [];
                if ($a = compra_poner_precio($rd, $pv, $c, '', (string)$d['fecha'])) $aum[] = $a + ['repuesto_id' => $it['repuesto_id']];
                $rd['precio_costo'] = $c;
                db()->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?')->execute([json_encode($rd, JSON_UNESCAPED_UNICODE), $rf['id']]);
                rep_idx_guardar($rf['id'], $rd);
                $d['items'][$i]['costo'] = round($c, 2);
            }
            if ((float)($d['items'][$i]['costo'] ?? 0) > 0) $total += (float)$d['items'][$i]['costo'] * (float)$it['cantidad']; else $sin++;
        }
        actualizar(COMPRA_ENT, $f['id'], ['items' => $d['items'], 'total' => round($total, 2), 'sin_precio' => $sin], $u);
        $pdo->commit();
        responder(['ok' => true, 'aumentos' => $aum, 'sin_precio' => $sin]);
    }

    // Pedido sugerido para un proveedor: lo que le compra y hace falta reponer
    if ($nombre === 'compraPedido') {
        $id = (string)($p['proveedor_id'] ?? ''); $f = obtener_fila(PROV_ENT, $id);
        if (!$f) error_api('No encontré ese proveedor');
        $vend = compra_vendido(14);
        $l = [];
        compra_productos(function ($d) use ($id, $vend, &$l) {
            $e = $d['compras_prov'][$id] ?? null; if (!$e) return;
            $stock = (float)($d['cantidad'] ?? 0); $min = (float)($d['stock_minimo'] ?? 0); $v14 = (float)($vend[$d['id']] ?? 0);
            // objetivo: lo que se vende en 2 semanas, y como mínimo el doble del stock mínimo
            $objetivo = max(ceil($v14), $min * 2);
            $falta = (int)ceil($objetivo - $stock);
            $bajo = $min > 0 && $stock < $min;
            if ($falta <= 0 && !$bajo) return;
            $falta = max($falta, 1);
            $mejor = compra_lista($d)[0] ?? null;
            $l[] = ['id' => $d['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'stock' => $stock, 'minimo' => $min, 'vendido_14' => $v14, 'cantidad' => $falta,
                    'costo' => (float)$e['costo'], 'codigo' => (string)($e['codigo'] ?? ''), 'bajo' => $bajo,
                    'mas_barato' => $mejor && $mejor['proveedor_id'] !== $id && (float)$mejor['costo'] < (float)$e['costo'] - 0.009 ? ['proveedor' => $mejor['proveedor'], 'costo' => (float)$mejor['costo']] : null];
        });
        usort($l, fn($a, $b) => $b['bajo'] <=> $a['bajo'] ?: strcmp($a['nombre'], $b['nombre']));
        $pv = json_decode($f['datos'], true) ?: []; $pv['id'] = $id;
        responder(['proveedor' => prov_publico($pv), 'items' => $l]);
    }

    // Resumen para el panel del dueño
    if ($nombre === 'compraResumen') {
        $lim = date('Y-m-d', strtotime('-7 days')); $aum = 0;
        compra_productos(function ($d) use ($lim, &$aum) {
            foreach ((array)$d['compras_prov'] as $e) if (is_array($e) && !empty($e['anterior']) && ($e['fecha'] ?? '') >= $lim && (float)$e['costo'] >= (float)$e['anterior'] * 1.02) $aum++;
        });
        $q = db()->prepare("SELECT COUNT(*) FROM nf_registros WHERE entidad = ? AND datos LIKE '%\"sin_precio\":%' AND datos NOT LIKE '%\"sin_precio\":0%'");
        $q->execute([COMPRA_ENT]);
        responder(['aumentos_semana' => $aum, 'compras_sin_precio' => (int)$q->fetchColumn()]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
