<?php
// ============================================================
//  Modo bar / restaurante
//  Mesas, comandas a cocina y barra, variantes de cada plato,
//  recetas (descuentan insumos), cobro por mesa con propina,
//  división de la cuenta y carta QR en cada mesa.
//  Las cuentas viven en la entidad CuentaMesa y solo se tocan
//  desde acá (la API genérica no la conoce).
// ============================================================

require_once __DIR__ . '/ia.php'; // ajuste_leer / ajuste_guardar

const G_ESTADOS_ITEM = ['por_confirmar', 'enviado', 'preparando', 'listo', 'entregado', 'anulado'];
const G_SECTORES = ['cocina', 'barra', ''];

function g_rubro(): string { return rubro_actual(); }
function g_conf(): array {
    $c = json_decode((string)ajuste_leer('gastro_conf'), true) ?: [];
    return $c + ['propinas' => [0, 10, 15], 'carta_pedir' => true, 'carta_llamar' => true, 'anular_minutos' => 3, 'demora_alerta' => 15];
}
function g_mesas(): array { $m = json_decode((string)ajuste_leer('gastro_mesas'), true); return is_array($m) ? $m : []; }
function g_mesa(string $id): ?array { foreach (g_mesas() as $m) if ($m['id'] === $id) return $m; return null; }
function g_mesa_token(string $t): ?array { if (strlen($t) < 10) return null; foreach (g_mesas() as $m) if (hash_equals((string)$m['token'], $t)) return $m; return null; }

// Un solo cambio a la vez (dos mozos cargando en la misma mesa)
function g_lock() {
    $f = fopen(tarea_dir() . '/gastro.lock', 'c');
    if ($f) flock($f, LOCK_EX);
    return $f;
}
function g_abiertas(): array {
    $o = [];
    foreach (db()->query("SELECT id, datos FROM nf_registros WHERE entidad = 'CuentaMesa' AND datos LIKE '%\"estado\":\"abierta\"%'") as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        if (($d['estado'] ?? '') === 'abierta') $o[] = ['id' => $f['id']] + $d;
    }
    return $o;
}
function g_cuenta(string $id): array {
    $f = obtener_fila('CuentaMesa', $id);
    if (!$f) error_api('No se encontró la cuenta de la mesa', 404);
    return ['id' => $f['id']] + (json_decode($f['datos'], true) ?: []);
}
function g_guardar(array $c): array {
    $id = $c['id']; unset($c['id']);
    db()->prepare("UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ? AND entidad = 'CuentaMesa'")->execute([json_encode($c, JSON_UNESCAPED_UNICODE), ahora(), $id]);
    return ['id' => $id] + $c;
}
function g_cuenta_de_mesa(string $mesaId): ?array { foreach (g_abiertas() as $c) if ($c['mesa_id'] === $mesaId) return $c; return null; }
function g_nueva_cuenta(array $mesa, array $u, int $personas = 0, string $origen = 'mozo'): array {
    $r = crear('CuentaMesa', ['mesa_id' => $mesa['id'], 'mesa_nombre' => $mesa['nombre'], 'estado' => 'abierta', 'personas' => max(0, min(99, $personas)),
        'mozo_id' => $origen === 'mozo' ? $u['id'] : '', 'mozo_nombre' => $origen === 'mozo' ? ($u['full_name'] ?: $u['email']) : '',
        'abierta_at' => date('c'), 'items' => [], 'avisos' => [], 'cobros' => [], 'origen' => $origen, 'fecha' => date('Y-m-d')], $u);
    return g_cuenta($r['id']);
}
// Lo que falta cobrar
function g_pendientes(array $c): array { return array_values(array_filter($c['items'] ?? [], fn($i) => empty($i['cobrado']) && !in_array($i['estado'], ['anulado', 'por_confirmar'], true))); }
function g_total(array $items): float { return round(array_sum(array_map(fn($i) => (float)$i['precio'] * (float)$i['cantidad'], $items)), 2); }
function g_resumen(array $c): array {
    $it = $c['items'] ?? [];
    $cuenta = fn($e) => count(array_filter($it, fn($i) => $i['estado'] === $e));
    return ['id' => $c['id'], 'mesa_id' => $c['mesa_id'], 'personas' => $c['personas'] ?? 0, 'mozo' => $c['mozo_nombre'] ?? '', 'abierta_at' => $c['abierta_at'] ?? null,
        'total' => g_total(array_filter($it, fn($i) => !in_array($i['estado'], ['anulado', 'por_confirmar'], true))), 'pendiente' => g_total(g_pendientes($c)),
        'por_confirmar' => $cuenta('por_confirmar'), 'en_cocina' => $cuenta('enviado') + $cuenta('preparando'), 'listos' => $cuenta('listo'),
        'avisos' => array_values($c['avisos'] ?? [])];
}
// Precio del renglón con las variantes elegidas (siempre los precios del sistema)
function g_linea(array $it, array $u, string $estado): array {
    $f = obtener_fila('Repuesto', (string)($it['repuesto_id'] ?? ''));
    if (!$f) error_api('No se encontró un producto de la carta');
    $d = json_decode($f['datos'], true) ?: [];
    $cant = (float)($it['cantidad'] ?? 1);
    if ($cant <= 0 || $cant > 99) error_api('Revisá la cantidad de "' . ($d['nombre'] ?? '') . '"');
    if (($d['unidad'] ?? '') !== 'kg') $cant = max(1, round($cant));
    $precio = (float)($d['precio_venta'] ?? 0);
    if ($precio <= 0) error_api('"' . ($d['nombre'] ?? '') . '" no tiene precio');
    $elegidas = [];
    foreach ((array)($it['variantes'] ?? []) as $v) $elegidas[mb_strtolower(trim((string)($v['grupo'] ?? '')))][] = trim((string)($v['opcion'] ?? ''));
    $vars = [];
    foreach ((array)($d['variantes'] ?? []) as $g) {
        $gn = trim((string)($g['nombre'] ?? '')); if ($gn === '') continue;
        $sel = array_values(array_filter($elegidas[mb_strtolower($gn)] ?? [], fn($x) => $x !== ''));
        $max = max(1, (int)($g['max'] ?? 1));
        if (!empty($g['obligatorio']) && !$sel) error_api('Elegí "' . $gn . '" de "' . ($d['nombre'] ?? '') . '"');
        if (count($sel) > $max) error_api('En "' . $gn . '" se pueden elegir hasta ' . $max);
        foreach ($sel as $s) {
            $op = null; foreach ((array)($g['opciones'] ?? []) as $o) if (mb_strtolower((string)$o['nombre']) === mb_strtolower($s)) $op = $o;
            if (!$op) error_api('La opción "' . $s . '" no está en "' . $gn . '"');
            $vars[] = ['grupo' => $gn, 'opcion' => (string)$op['nombre'], 'precio' => (float)($op['precio'] ?? 0)];
            $precio += (float)($op['precio'] ?? 0);
        }
    }
    $sector = in_array($d['sector'] ?? null, ['cocina', 'barra'], true) ? $d['sector'] : '';
    if ($sector === '' && $estado === 'enviado') $estado = 'entregado'; // lo que no se prepara (una gaseosa de heladera) se entrega en el momento
    return ['id' => substr(nuevo_id(), 0, 12), 'repuesto_id' => $f['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'cantidad' => $cant, 'precio' => round($precio, 2),
        'variantes' => $vars, 'nota' => mb_substr(trim((string)($it['nota'] ?? '')), 0, 120), 'sector' => $sector, 'estado' => $estado,
        'pedido_at' => date('c'), 'enviado_at' => in_array($estado, ['enviado', 'entregado'], true) ? date('c') : null,
        'entregado_at' => $estado === 'entregado' ? date('c') : null, 'por' => ($u['full_name'] ?? '') ?: ($u['email'] ?? 'Cliente (carta QR)')];
}

function g_publico_carta(): array {
    $o = [];
    foreach (db()->query("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"en_carta\":true%'") as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        if (empty($d['en_carta']) || (float)($d['precio_venta'] ?? 0) <= 0) continue;
        $o[] = ['id' => $f['id'], 'nombre' => (string)($d['nombre'] ?? ''), 'descripcion' => (string)($d['descripcion'] ?? ''), 'precio' => (float)$d['precio_venta'],
            'categoria' => (string)($d['carta_categoria'] ?? ($d['categoria'] ?? 'Otros')), 'foto' => (string)($d['foto'] ?? ''),
            'variantes' => array_values(array_map(fn($g) => ['nombre' => (string)$g['nombre'], 'obligatorio' => !empty($g['obligatorio']), 'max' => max(1, (int)($g['max'] ?? 1)),
                'opciones' => array_values(array_map(fn($x) => ['nombre' => (string)$x['nombre'], 'precio' => (float)($x['precio'] ?? 0)], (array)($g['opciones'] ?? [])))], (array)($d['variantes'] ?? []))),
            'agotado' => !empty($d['agotado']), 'orden' => (int)($d['carta_orden'] ?? 999), 'sector' => (string)($d['sector'] ?? '')];
    }
    usort($o, fn($a, $b) => [$a['categoria'], $a['orden'], $a['nombre']] <=> [$b['categoria'], $b['orden'], $b['nombre']]);
    return $o;
}

// ---------- Carta QR (sin usuario): ver la carta, llamar al mozo, pedir ----------
function g_accion_publica(string $accion, array $b): void {
    require_once __DIR__ . '/publico.php';
    require_once __DIR__ . '/promos.php';
    $conf = g_conf();
    $mesa = g_mesa_token((string)($b['m'] ?? ''));
    $cliente = ['id' => 'carta-qr', 'email' => 'carta-qr', 'full_name' => 'Cliente (carta QR)', 'role' => 'user'];
    if ($accion === 'carta_datos') {
        $res = ['comercio' => pub_comercio(), 'productos' => g_publico_carta(), 'promos' => array_map('promo_publica', promo_vigentes()), 'mesa' => null];
        if ($mesa) {
            $c = g_cuenta_de_mesa($mesa['id']);
            $res['mesa'] = ['nombre' => $mesa['nombre'], 'pedir' => !empty($conf['carta_pedir']), 'llamar' => !empty($conf['carta_llamar']),
                'pedido' => $c ? array_values(array_map(fn($i) => ['nombre' => $i['nombre'], 'cantidad' => $i['cantidad'], 'precio' => $i['precio'], 'variantes' => $i['variantes'], 'estado' => $i['estado']],
                    array_filter($c['items'], fn($i) => $i['estado'] !== 'anulado'))) : [],
                'total' => $c ? g_total(array_filter($c['items'], fn($i) => !in_array($i['estado'], ['anulado', 'por_confirmar'], true))) : 0,
                'avisos' => $c ? array_column($c['avisos'] ?? [], 'tipo') : []];
        }
        responder($res);
    }
    if (!$mesa) error_api('Este código QR no es de una mesa. Pedile al mozo.', 404);
    if ($accion === 'carta_llamar') {
        if (empty($conf['carta_llamar'])) error_api('Llamá al mozo con la mano 🙂');
        ip_frenar('carta', 12, 900); ip_falla('carta', 900);
        $tipo = ($b['tipo'] ?? '') === 'cuenta' ? 'cuenta' : 'mozo';
        $lk = g_lock();
        $c = g_cuenta_de_mesa($mesa['id']) ?: g_nueva_cuenta($mesa, $cliente, 0, 'qr');
        $av = array_values(array_filter($c['avisos'] ?? [], fn($a) => $a['tipo'] !== $tipo));
        $av[] = ['id' => substr(nuevo_id(), 0, 10), 'tipo' => $tipo, 'at' => date('c')];
        $c['avisos'] = $av; g_guardar($c);
        if ($lk) flock($lk, LOCK_UN);
        g_avisar_mozos(($tipo === 'cuenta' ? 'Pide la cuenta: ' : 'Llama al mozo: ') . $mesa['nombre'], 'Desde la carta QR');
        responder(['ok' => true, 'tipo' => $tipo]);
    }
    if ($accion === 'carta_pedir') {
        if (empty($conf['carta_pedir'])) error_api('En este local el pedido se hace con el mozo');
        ip_frenar('carta_pedido', 6, 1800); ip_falla('carta_pedido', 1800);
        $items = array_slice((array)($b['items'] ?? []), 0, 25);
        if (!$items) error_api('El pedido está vacío');
        $lineas = [];
        foreach ($items as $it) {
            $f = obtener_fila('Repuesto', (string)($it['repuesto_id'] ?? ''));
            $d = $f ? (json_decode($f['datos'], true) ?: []) : [];
            if (empty($d['en_carta'])) error_api('Un producto ya no está en la carta. Actualizá la página.');
            if (!empty($d['agotado'])) error_api('"' . ($d['nombre'] ?? '') . '" se agotó');
            $lineas[] = g_linea($it, $cliente, 'por_confirmar');
        }
        $lk = g_lock();
        $c = g_cuenta_de_mesa($mesa['id']) ?: g_nueva_cuenta($mesa, $cliente, 0, 'qr');
        $c['items'] = array_merge($c['items'] ?? [], $lineas);
        g_guardar($c);
        if ($lk) flock($lk, LOCK_UN);
        g_avisar_mozos('Pedido para confirmar: ' . $mesa['nombre'], count($lineas) . ' producto' . (count($lineas) > 1 ? 's' : '') . ' desde la carta QR');
        responder(['ok' => true, 'aviso' => 'Listo. El mozo confirma tu pedido en un momento y pasa a la cocina.']);
    }
    error_api('Acción desconocida', 404);
}

// Aviso a los mozos y al dueño (campanita y celular); si algo falla, la carta sigue igual
function g_avisar_mozos(string $titulo, string $cuerpo): void {
    try {
        require_once __DIR__ . '/push.php';
        $quien = db()->query("SELECT id FROM nf_usuarios WHERE estado = 'activo' AND role IN ('admin','user') AND email NOT LIKE '%@soporte.infinosky'")->fetchAll(PDO::FETCH_COLUMN);
        push_encolar($quien, 'mesas', $titulo, $cuerpo, '/mesas');
    } catch (Throwable $e) { }
}

// ---------- Funciones de la app ----------
function funcion_gastro(string $nombre, array $p, array $u): void {
    $admin = es_admin($u);
    $conf = g_conf();

    if ($nombre === 'gastroConfig') {
        if (!empty($p['guardar'])) {
            if (!$admin) error_api('Solo el dueño cambia esto', 403);
            if (isset($p['rubro']) && !rubro_fijo()) ajuste_guardar('rubro', $p['rubro'] === 'gastro' ? 'gastro' : 'super');
            $n = $conf;
            if (isset($p['propinas'])) $n['propinas'] = array_values(array_unique(array_map(fn($x) => max(0, min(50, (int)$x)), array_slice((array)$p['propinas'], 0, 5))));
            foreach (['carta_pedir', 'carta_llamar'] as $k) if (isset($p[$k])) $n[$k] = (bool)$p[$k];
            if (isset($p['anular_minutos'])) $n['anular_minutos'] = max(0, min(30, (int)$p['anular_minutos']));
            if (isset($p['demora_alerta'])) $n['demora_alerta'] = max(5, min(90, (int)$p['demora_alerta']));
            ajuste_guardar('gastro_conf', json_encode($n));
            if (isset($p['mesas'])) {
                $viejas = []; foreach (g_mesas() as $m) $viejas[$m['id']] = $m;
                $abiertas = array_column(g_abiertas(), 'mesa_id');
                $nuevas = []; $nombres = [];
                foreach (array_slice((array)$p['mesas'], 0, 200) as $m) {
                    $nom = trim(mb_substr((string)($m['nombre'] ?? ''), 0, 20)); if ($nom === '') continue;
                    if (isset($nombres[mb_strtolower($nom)])) error_api('Hay dos mesas con el nombre "' . $nom . '"');
                    $nombres[mb_strtolower($nom)] = 1;
                    $id = (string)($m['id'] ?? '');
                    $v = $viejas[$id] ?? null;
                    $nuevas[] = ['id' => $v ? $id : substr(nuevo_id(), 0, 10), 'nombre' => $nom, 'zona' => trim(mb_substr((string)($m['zona'] ?? 'Salón'), 0, 20)) ?: 'Salón', 'token' => $v['token'] ?? bin2hex(random_bytes(10))];
                }
                $ids = array_column($nuevas, 'id');
                foreach ($abiertas as $a) if (!in_array($a, $ids, true)) error_api('No se puede quitar una mesa que está ocupada (' . ($viejas[$a]['nombre'] ?? '') . ')');
                ajuste_guardar('gastro_mesas', json_encode($nuevas, JSON_UNESCAPED_UNICODE));
            }
            if (isset($p['qr_nuevo']) && $admin) { // si alguien se llevó la foto de un QR
                $ms = g_mesas(); foreach ($ms as &$m) if ($m['id'] === $p['qr_nuevo']) $m['token'] = bin2hex(random_bytes(10)); unset($m);
                ajuste_guardar('gastro_mesas', json_encode($ms, JSON_UNESCAPED_UNICODE));
            }
            $conf = g_conf();
        }
        responder(['rubro' => g_rubro(), 'conf' => $conf, 'mesas' => $admin ? g_mesas() : array_map(fn($m) => array_diff_key($m, ['token' => 1]), g_mesas())]);
    }

    if ($nombre === 'gastroMesas') {
        $ab = []; foreach (g_abiertas() as $c) $ab[$c['mesa_id']] = g_resumen($c);
        responder(['mesas' => array_map(fn($m) => ['id' => $m['id'], 'nombre' => $m['nombre'], 'zona' => $m['zona'], 'cuenta' => $ab[$m['id']] ?? null], g_mesas()),
            'conf' => ['propinas' => $conf['propinas'], 'anular_minutos' => $conf['anular_minutos'], 'demora_alerta' => $conf['demora_alerta']], 'hora' => date('c')]);
    }

    if ($nombre === 'gastroCuenta') {
        if (!empty($p['cuenta_id'])) responder(g_cuenta((string)$p['cuenta_id']));
        $c = g_cuenta_de_mesa((string)($p['mesa_id'] ?? ''));
        responder($c ?: ['vacia' => true]);
    }

    if ($nombre === 'gastroCarta') responder(['productos' => g_publico_carta()]);
    if ($nombre === 'gastroCocina') responder(['comandas' => g_cocina(in_array($p['sector'] ?? '', ['cocina', 'barra'], true) ? $p['sector'] : 'cocina'), 'demora_alerta' => $conf['demora_alerta'], 'hora' => date('c')]);
    if ($nombre === 'gastroResumen') {
        if (!$admin) error_api('Solo el dueño ve el resumen', 403);
        responder(g_resumen_dia(preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d')));
    }
    if ($nombre === 'gastroProducto') responder(g_producto_guardar($p, $u));

    // A partir de acá todo cambia cuentas: uno a la vez
    $lk = g_lock();

    if ($nombre === 'gastroAbrir') {
        $m = g_mesa((string)($p['mesa_id'] ?? '')); if (!$m) error_api('No existe esa mesa');
        if ($c = g_cuenta_de_mesa($m['id'])) {
            if (empty($c['mozo_id'])) { $c['mozo_id'] = $u['id']; $c['mozo_nombre'] = $u['full_name'] ?: $u['email']; }
            if (!empty($p['personas'])) $c['personas'] = max(0, min(99, (int)$p['personas']));
            responder(g_guardar($c));
        }
        responder(g_nueva_cuenta($m, $u, (int)($p['personas'] ?? 0)));
    }

    $c = g_cuenta((string)($p['cuenta_id'] ?? ''));
    if (($c['estado'] ?? '') !== 'abierta') error_api('Esa mesa ya se cerró. Actualizá la pantalla.');
    $mozo = $u['full_name'] ?: $u['email'];
    $buscar = function (string $id) use (&$c) { foreach ($c['items'] as $i => $it) if ($it['id'] === $id) return $i; error_api('Ese pedido ya no está. Actualizá la pantalla.'); };

    if ($nombre === 'gastroPedir') {
        $nuevos = [];
        foreach (array_slice((array)($p['items'] ?? []), 0, 60) as $it) $nuevos[] = g_linea($it, $u, 'enviado');
        if (!$nuevos) error_api('No hay nada para mandar');
        $tanda = 't' . substr(nuevo_id(), 0, 8);
        foreach ($nuevos as &$n) $n['tanda'] = $tanda; unset($n);
        $c['items'] = array_merge($c['items'], $nuevos);
        if (empty($c['mozo_id'])) { $c['mozo_id'] = $u['id']; $c['mozo_nombre'] = $mozo; }
        $c['avisos'] = array_values(array_filter($c['avisos'] ?? [], fn($a) => $a['tipo'] !== 'mozo'));
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroConfirmar') { // pedido hecho desde la carta QR: el mozo lo confirma en la mesa
        $ids = (array)($p['item_ids'] ?? []); $tanda = 't' . substr(nuevo_id(), 0, 8);
        foreach ($c['items'] as &$it) if ($it['estado'] === 'por_confirmar' && in_array($it['id'], $ids, true)) {
            $it['estado'] = $it['sector'] === '' ? 'entregado' : 'enviado'; $it['enviado_at'] = date('c'); $it['tanda'] = $tanda; $it['confirmo'] = $mozo;
            if ($it['estado'] === 'entregado') $it['entregado_at'] = date('c');
        }
        unset($it);
        if (empty($c['mozo_id'])) { $c['mozo_id'] = $u['id']; $c['mozo_nombre'] = $mozo; }
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroItem') {
        $i = $buscar((string)($p['item_id'] ?? ''));
        $it = &$c['items'][$i];
        $acc = (string)($p['accion'] ?? '');
        if (!empty($it['cobrado'])) error_api('Eso ya está cobrado');
        if ($acc === 'anular') {
            $min = (time() - strtotime((string)($it['enviado_at'] ?? $it['pedido_at']))) / 60;
            $libre = $it['estado'] === 'por_confirmar' || ($it['estado'] === 'enviado' && $min <= (float)$conf['anular_minutos'] && $it['por'] === $mozo);
            if (!$libre && !$admin) error_api('Ya pasó a la cocina. Solo el dueño o encargado lo puede anular.', 403);
            $motivo = trim(mb_substr((string)($p['motivo'] ?? ''), 0, 100));
            if (!$libre && mb_strlen($motivo) < 3) error_api('Poné el motivo de la anulación');
            $it['anulado_desde'] = $it['estado']; $it['estado'] = 'anulado'; $it['anulado_por'] = $mozo; $it['anulado_at'] = date('c'); $it['motivo'] = $motivo ?: ($it['anulado_desde'] === 'por_confirmar' ? 'Pedido QR rechazado' : 'Error de carga');
        } elseif (in_array($acc, ['preparando', 'listo', 'entregado', 'enviado'], true)) {
            $orden = ['enviado' => 1, 'preparando' => 2, 'listo' => 3, 'entregado' => 4];
            if (!isset($orden[$it['estado']])) error_api('Ese pedido no se puede mover');
            $it['estado'] = $acc; $it[$acc . '_at'] = date('c');
            if ($acc === 'listo') $it['listo_por'] = $mozo;
        } else error_api('Acción desconocida');
        unset($it);
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroTanda') { // la cocina marca toda la comanda junta
        $acc = (string)($p['accion'] ?? ''); $tanda = (string)($p['tanda'] ?? ''); $sector = (string)($p['sector'] ?? '');
        if (!in_array($acc, ['preparando', 'listo', 'entregado'], true)) error_api('Acción desconocida');
        foreach ($c['items'] as &$it) if (($it['tanda'] ?? '') === $tanda && $it['sector'] === $sector && in_array($it['estado'], ['enviado', 'preparando', 'listo'], true)) {
            $it['estado'] = $acc; $it[$acc . '_at'] = date('c'); if ($acc === 'listo') $it['listo_por'] = $mozo;
        }
        unset($it);
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroAvisoVisto') {
        $c['avisos'] = array_values(array_filter($c['avisos'] ?? [], fn($a) => $a['id'] !== ($p['aviso_id'] ?? '')));
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroDatos') { // personas y mozo de la mesa
        if (isset($p['personas'])) $c['personas'] = max(0, min(99, (int)$p['personas']));
        if (!empty($p['tomar'])) { $c['mozo_id'] = $u['id']; $c['mozo_nombre'] = $mozo; }
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroMover') { // cambiar de mesa o juntar dos mesas
        $dest = g_mesa((string)($p['mesa_id'] ?? '')); if (!$dest) error_api('No existe esa mesa');
        if ($dest['id'] === $c['mesa_id']) error_api('Es la misma mesa');
        $otra = g_cuenta_de_mesa($dest['id']);
        if ($otra) {
            if (!empty($c['cobros'])) error_api('Esta mesa ya tiene un cobro parcial: cobrá el resto antes de juntarla');
            $otra['items'] = array_merge($otra['items'], $c['items']);
            $otra['avisos'] = array_merge($otra['avisos'] ?? [], $c['avisos'] ?? []);
            $otra['personas'] = (int)($otra['personas'] ?? 0) + (int)($c['personas'] ?? 0);
            $c['estado'] = 'unida'; $c['unida_a'] = $otra['id']; $c['cerrada_at'] = date('c'); $c['items'] = [];
            g_guardar($c);
            responder(g_guardar($otra));
        }
        $c['mesa_id'] = $dest['id']; $c['mesa_nombre'] = $dest['nombre'];
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroLiberar') { // mesa que se abrió y no pidió nada (o todo anulado)
        if (array_filter($c['items'], fn($i) => !in_array($i['estado'], ['anulado', 'por_confirmar'], true) && empty($i['cobrado'])))
            error_api('La mesa tiene cosas sin cobrar. Cobralas o anulalas antes de liberarla.');
        $c['estado'] = 'cerrada'; $c['cerrada_at'] = date('c'); $c['cerro'] = $mozo;
        foreach ($c['items'] as &$it) if ($it['estado'] === 'por_confirmar') { $it['estado'] = 'anulado'; $it['motivo'] = 'Pedido QR sin confirmar al liberar la mesa'; $it['anulado_por'] = $mozo; }
        unset($it);
        responder(g_guardar($c));
    }

    if ($nombre === 'gastroCobrar') {
        $pend = g_pendientes($c);
        $ids = isset($p['item_ids']) && is_array($p['item_ids']) && $p['item_ids'] ? array_map('strval', $p['item_ids']) : array_column($pend, 'id');
        $sel = array_values(array_filter($pend, fn($i) => in_array($i['id'], $ids, true)));
        if (!$sel) error_api('No hay nada para cobrar en esta mesa');
        // renglones de la venta: mismo producto y mismo precio se juntan
        $grp = [];
        foreach ($sel as $i) { $k = $i['repuesto_id'] . '|' . $i['precio']; $grp[$k] = ['repuesto_id' => $i['repuesto_id'], 'cantidad' => ($grp[$k]['cantidad'] ?? 0) + (float)$i['cantidad'], 'precio_unitario' => (float)$i['precio']]; }
        $lineas = array_values($grp);
        require_once __DIR__ . '/promos.php';
        $promo = promo_aplicar($lineas, array_map('promo_publica', promo_vigentes()));
        $bruto = g_total($sel);
        $total = round($bruto - $promo['descuento'], 2);
        if (!empty($p['previa'])) responder(['bruto' => $bruto, 'descuento' => round($promo['descuento'], 2), 'promos' => $promo['detalle'], 'total' => $total, 'items' => $sel]);
        $propina = round(max(0, (float)($p['propina'] ?? 0)), 2);
        if ($propina > $total) error_api('La propina es más grande que la cuenta. Revisala.');
        require_once __DIR__ . '/stock.php';
        $GLOBALS['__precio_fijo'] = true; // los precios salen de la cuenta (con sus variantes), calculados acá
        $r = stock_salida_ejecutar([
            'items' => $lineas, 'tipo' => 'venta_mostrador', 'fecha' => date('Y-m-d'), 'caja' => true,
            'cliente_nombre' => (string)($p['cliente_nombre'] ?? '') ?: 'Consumidor final', 'cuenta_id' => (string)($p['cliente_cuenta_id'] ?? ''), 'cuenta_nombre' => (string)($p['cliente_nombre'] ?? ''),
            'puntos_usar' => (int)($p['puntos_usar'] ?? 0), 'medio_pago' => (string)($p['medio_pago'] ?? 'efectivo'), 'pagos' => $p['pagos'] ?? null,
            'concepto_prefijo' => 'Mesa ' . $c['mesa_nombre'] . ': ',
        ], $u);
        unset($GLOBALS['__precio_fijo']);
        $ventaId = $r['salidas'][0]['venta_id'] ?? '';
        if ($propina > 0) {
            $medioP = in_array($p['propina_medio'] ?? '', ['efectivo', 'transferencia', 'debito', 'credito', 'mercadopago'], true) ? $p['propina_medio'] : 'efectivo';
            crear('Movimiento', ['tipo' => 'ingreso', 'monto' => $propina, 'medio_pago' => $medioP, 'fecha' => date('Y-m-d'), 'categoria' => 'propina', 'negocio' => 'repuestos',
                'concepto' => 'Propina mesa ' . $c['mesa_nombre'] . ' (' . ($c['mozo_nombre'] ?: $mozo) . ')', 'venta_id' => $ventaId, 'mozo_id' => $c['mozo_id'] ?? '', 'mozo_nombre' => $c['mozo_nombre'] ?? ''], $u);
        }
        foreach ($c['items'] as &$it) if (in_array($it['id'], array_column($sel, 'id'), true)) { $it['cobrado'] = true; $it['venta_id'] = $ventaId; }
        unset($it);
        $c['cobros'][] = ['venta_id' => $ventaId, 'total' => $r['total'], 'propina' => $propina, 'medio' => (string)($p['medio_pago'] ?? ''), 'at' => date('c'), 'por' => $mozo];
        $c['avisos'] = array_values(array_filter($c['avisos'] ?? [], fn($a) => $a['tipo'] !== 'cuenta'));
        $queda = g_pendientes($c);
        if (!$queda) {
            $c['estado'] = 'cerrada'; $c['cerrada_at'] = date('c'); $c['cerro'] = $mozo;
            foreach ($c['items'] as &$it) if ($it['estado'] === 'por_confirmar') { $it['estado'] = 'anulado'; $it['motivo'] = 'Pedido QR sin confirmar al cerrar la mesa'; }
            unset($it);
        }
        g_guardar($c);
        responder(['venta_id' => $ventaId, 'total' => $r['total'], 'bruto' => $bruto, 'promos' => $r['promos'], 'puntos' => $r['puntos'], 'propina' => $propina,
            'items' => $sel, 'cerrada' => !$queda, 'queda' => g_total($queda), 'mesa' => $c['mesa_nombre'], 'mozo' => $c['mozo_nombre'] ?? '']);
    }
    error_api('Función desconocida', 404);
}

// Pantalla de cocina / barra (fuera del lock: solo lee)
function g_cocina(string $sector): array {
    $o = []; $lim = time() - 600;
    foreach (g_abiertas() as $c) {
        $porTanda = [];
        foreach ($c['items'] as $it) {
            if ($it['sector'] !== $sector) continue;
            $vivo = in_array($it['estado'], ['enviado', 'preparando'], true) || ($it['estado'] === 'listo' && strtotime((string)($it['listo_at'] ?? '')) > $lim);
            if (!$vivo) continue;
            $t = $it['tanda'] ?? $it['id'];
            $porTanda[$t][] = ['id' => $it['id'], 'nombre' => $it['nombre'], 'cantidad' => $it['cantidad'], 'variantes' => array_column($it['variantes'] ?? [], 'opcion'), 'nota' => $it['nota'], 'estado' => $it['estado'], 'enviado_at' => $it['enviado_at']];
        }
        foreach ($porTanda as $t => $its) {
            $listo = !array_filter($its, fn($i) => $i['estado'] !== 'listo');
            $o[] = ['cuenta_id' => $c['id'], 'tanda' => $t, 'mesa' => $c['mesa_nombre'], 'mozo' => $c['mozo_nombre'] ?? '', 'enviado_at' => min(array_column($its, 'enviado_at')),
                'estado' => $listo ? 'listo' : (array_filter($its, fn($i) => $i['estado'] === 'preparando') ? 'preparando' : 'enviado'), 'items' => $its];
        }
    }
    usort($o, fn($a, $b) => [$a['estado'] === 'listo', $a['enviado_at']] <=> [$b['estado'] === 'listo', $b['enviado_at']]);
    return $o;
}

// Resumen del día para el dueño: mesas, propinas por mozo, anulaciones y demoras
function g_resumen_dia(string $fecha): array {
    $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'CuentaMesa' AND (datos LIKE ? OR datos LIKE ?)");
    $st->execute(['%"fecha":"' . $fecha . '"%', '%"cerrada_at":"' . $fecha . '%']);
    $mesas = 0; $cubiertos = 0; $total = 0; $anul = []; $demoras = ['cocina' => [], 'barra' => []]; $abiertas = 0;
    foreach ($st as $f) {
        $c = json_decode($f['datos'], true) ?: [];
        if (($c['estado'] ?? '') === 'abierta') $abiertas++;
        if (($c['estado'] ?? '') === 'cerrada' && array_filter($c['items'] ?? [], fn($i) => !empty($i['cobrado']))) { $mesas++; $cubiertos += (int)($c['personas'] ?? 0); $total += array_sum(array_column($c['cobros'] ?? [], 'total')); }
        foreach ($c['items'] ?? [] as $i) {
            if ($i['estado'] === 'anulado' && ($i['anulado_desde'] ?? '') !== 'por_confirmar') $anul[] = ['mesa' => $c['mesa_nombre'], 'producto' => $i['nombre'], 'cantidad' => $i['cantidad'], 'importe' => round($i['precio'] * $i['cantidad'], 2), 'por' => $i['anulado_por'] ?? '', 'cargo' => $i['por'] ?? '', 'motivo' => $i['motivo'] ?? '', 'desde' => $i['anulado_desde'] ?? '', 'at' => $i['anulado_at'] ?? ''];
            if (!empty($i['listo_at']) && !empty($i['enviado_at']) && isset($demoras[$i['sector']])) $demoras[$i['sector']][] = (strtotime($i['listo_at']) - strtotime($i['enviado_at'])) / 60;
        }
    }
    $prop = [];
    $sp = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'Movimiento' AND datos LIKE '%\"categoria\":\"propina\"%' AND datos LIKE ?");
    $sp->execute(['%"fecha":"' . $fecha . '"%']);
    foreach ($sp as $f) { $m = json_decode($f['datos'], true) ?: []; $k = $m['mozo_nombre'] ?: 'Sin mozo'; $prop[$k] = round(($prop[$k] ?? 0) + (float)$m['monto'], 2); }
    arsort($prop);
    $prom = fn($a) => $a ? round(array_sum($a) / count($a), 1) : null;
    return ['fecha' => $fecha, 'mesas' => $mesas, 'abiertas' => $abiertas, 'cubiertos' => $cubiertos, 'total' => round($total, 2), 'ticket_promedio' => $mesas ? round($total / $mesas, 2) : 0,
        'propinas' => $prop, 'propinas_total' => round(array_sum($prop), 2), 'anulaciones' => $anul, 'anulado_total' => round(array_sum(array_column($anul, 'importe')), 2),
        'demora_cocina' => $prom($demoras['cocina']), 'demora_barra' => $prom($demoras['barra'])];
}

// Producto de la carta: sector, variantes, receta, descripción (solo el dueño)
function g_producto_guardar(array $p, array $u): array {
    // el personal solo puede marcar un plato como agotado (o volver a habilitarlo)
    if (!es_admin($u) && array_diff(array_keys($p), ['id', 'agotado'])) error_api('Solo el dueño arma la carta', 403);
    $id = (string)($p['id'] ?? '');
    $f = obtener_fila('Repuesto', $id); if (!$f) error_api('No se encontró el producto');
    $cambios = [];
    if (isset($p['en_carta'])) $cambios['en_carta'] = (bool)$p['en_carta'];
    if (isset($p['agotado'])) $cambios['agotado'] = (bool)$p['agotado'];
    if (isset($p['sector'])) $cambios['sector'] = in_array($p['sector'], G_SECTORES, true) ? $p['sector'] : '';
    if (isset($p['descripcion'])) $cambios['descripcion'] = mb_substr(trim((string)$p['descripcion']), 0, 300);
    if (isset($p['carta_categoria'])) $cambios['carta_categoria'] = mb_substr(trim((string)$p['carta_categoria']), 0, 40);
    if (isset($p['precio_venta']) && (float)$p['precio_venta'] > 0) $cambios['precio_venta'] = round((float)$p['precio_venta'], 2);
    if (isset($p['variantes'])) {
        $vs = [];
        foreach (array_slice((array)$p['variantes'], 0, 10) as $g) {
            $n = trim(mb_substr((string)($g['nombre'] ?? ''), 0, 40)); if ($n === '') continue;
            $ops = [];
            foreach (array_slice((array)($g['opciones'] ?? []), 0, 20) as $o) { $on = trim(mb_substr((string)($o['nombre'] ?? ''), 0, 40)); if ($on !== '') $ops[] = ['nombre' => $on, 'precio' => round((float)($o['precio'] ?? 0), 2)]; }
            if (!$ops) error_api('El grupo "' . $n . '" no tiene opciones');
            $vs[] = ['nombre' => $n, 'obligatorio' => !empty($g['obligatorio']), 'max' => max(1, min(10, (int)($g['max'] ?? 1))), 'opciones' => $ops];
        }
        $cambios['variantes'] = $vs;
    }
    if (isset($p['receta'])) {
        $rs = [];
        foreach (array_slice((array)$p['receta'], 0, 30) as $r) {
            $rid = (string)($r['repuesto_id'] ?? ''); $q = (float)($r['cantidad'] ?? 0);
            if ($rid === '' || $q <= 0) continue;
            if ($rid === $id) error_api('Un producto no puede ser ingrediente de sí mismo');
            $rf = obtener_fila('Repuesto', $rid); if (!$rf) error_api('No se encontró un ingrediente');
            $rd = json_decode($rf['datos'], true) ?: [];
            if (!empty($rd['receta'])) error_api('"' . ($rd['nombre'] ?? '') . '" ya tiene receta: usá sus ingredientes directamente');
            $rs[] = ['repuesto_id' => $rid, 'nombre' => (string)($rd['nombre'] ?? ''), 'cantidad' => $q, 'unidad' => ($rd['unidad'] ?? '') === 'kg' ? 'kg' : 'u'];
        }
        $cambios['receta'] = $rs;
    }
    return actualizar('Repuesto', $id, $cambios, $u);
}
