<?php
// ============================================================
//  Compras y coordinación (para cualquier empresa)
//  Pedidos internos (dictados), compras con seguimiento,
//  aprobación del dueño desde un monto y avisos al celular.
//  Pedido:  pendiente → en_compra → comprado → entregado  (o rechazado / cancelado)
//  Compra:  esperando_aprobacion → aprobada → comprada → en_camino → entregada  (o rechazada / cancelada)
// ============================================================

require_once __DIR__ . '/ia.php';
require_once __DIR__ . '/campo.php';   // lector de frases, números y fechas (sin IA)

const COM_UNIDADES = ['litros' => 'litros', 'litro' => 'litros', 'lts' => 'litros', 'kilos' => 'kilos', 'kilo' => 'kilos', 'kg' => 'kilos', 'kgs' => 'kilos', 'bolsas' => 'bolsas', 'bolsa' => 'bolsas',
    'cajas' => 'cajas', 'caja' => 'cajas', 'metros' => 'metros', 'metro' => 'metros', 'mts' => 'metros', 'rollos' => 'rollos', 'rollo' => 'rollos', 'bidones' => 'bidones', 'bidon' => 'bidones',
    'unidades' => 'unidades', 'unidad' => 'unidades', 'paquetes' => 'paquetes', 'paquete' => 'paquetes', 'docenas' => 'docenas', 'docena' => 'docenas', 'toneladas' => 'toneladas', 'tn' => 'toneladas',
    'pares' => 'pares', 'par' => 'pares', 'juegos' => 'juegos', 'juego' => 'juegos', 'latas' => 'latas', 'lata' => 'latas', 'tambores' => 'tambores', 'tambor' => 'tambores', 'chapas' => 'chapas', 'chapa' => 'chapas',
    'cubiertas' => 'cubiertas', 'cubierta' => 'cubiertas', 'personas' => 'personas'];
const COM_LUGAR_TIPOS = 'campo|obra|sucursal|planta|deposito|galpon|local|estancia|oficina|taller|fabrica|establecimiento|base|chacra|tambo|feedlot|acopio';

function com_t($v, int $max = 200): string { return mb_substr(trim(preg_replace('/\s+/', ' ', (string)$v)), 0, $max); }
function com_n($v): float { return round(max(0, (float)str_replace(',', '.', (string)$v)), 2); }
function com_todos(string $e): array { $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ?'); $st->execute([$e]); $o = []; foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $o[] = $d; } return $o; }
function com_uno(string $e, string $id): array { $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE id = ? AND entidad = ?'); $st->execute([$id, $e]); $f = $st->fetch(PDO::FETCH_ASSOC); if (!$f) error_api('No se encontró', 404); $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; return $d; }
function com_set(string $e, array $d): void { $id = $d['id']; unset($d['id']); db()->prepare('UPDATE nf_registros SET datos = ? WHERE id = ? AND entidad = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $id, $e]); }

function com_conf(): array {
    $c = json_decode((string)ajuste_leer('compras_conf'), true) ?: [];
    return $c + ['monto_aprobacion' => 300000, 'monto_aprobacion_usd' => 300, 'compradores' => []];
}
function com_quien(array $u): string { return $u['full_name'] ?: $u['email']; }
function com_es_comprador(array $u): bool { return es_admin($u) || in_array($u['id'], com_conf()['compradores'], true); }
function com_compradores(): array { // ids que reciben los pedidos: los compradores, y si no hay, los dueños
    $ids = array_values(array_intersect(com_conf()['compradores'], db()->query("SELECT id FROM nf_usuarios WHERE estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN)));
    return $ids ?: db()->query("SELECT id FROM nf_usuarios WHERE role = 'admin' AND estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN);
}
function com_avisar(array $ids, string $pref, string $titulo, string $cuerpo, string $url): void {
    if (!is_file(__DIR__ . '/push.php')) return;
    require_once __DIR__ . '/push.php';
    push_encolar($ids, $pref, $titulo, $cuerpo, $url);
}
function com_fecha_corta(string $f): string { return $f ? date('d/m', strtotime($f)) : ''; }
function com_desc(array $p): string {
    $c = (float)($p['cantidad'] ?? 0);
    $it = (string)$p['item']; if ($c > 0 && preg_match('/^\p{Lu}\p{Ll}/u', $it)) $it = mb_strtolower(mb_substr($it, 0, 1)) . mb_substr($it, 1);
    return ($c > 0 ? rtrim(rtrim(number_format($c, 2, ',', '.'), '0'), ',') . ' ' . ($p['unidad'] && $p['unidad'] !== 'unidades' ? $p['unidad'] . ' de ' : '') : '') . $it;
}

// ---------------------------------------------------------------------------
// Lector de pedidos: "necesito 2 filtros de aceite para el tractor del campo norte para el viernes, urgente"
// ---------------------------------------------------------------------------
function com_entender(string $txt, array $lugares): array {
    $t = ' ' . cl_normalizar($txt) . ' ';
    $para = cl_fecha_futura($t);
    $urg = (bool)preg_match('/\b(urgente|urgencia|cuanto antes|lo antes posible|hoy mismo|ya mismo|apurado|para ayer)\b/', $t);
    $t = preg_replace('/\b(urgente|urgencia|cuanto antes|lo antes posible|hoy mismo|ya mismo|apurado|para ayer)\b/', ' ', $t);
    // lugar: uno cargado, o "en el campo norte" / "para la obra San Martín" (se crea solo)
    $lug = cl_buscar($t, $lugares, ['campo', 'obra', 'sucursal', 'planta', 'deposito', 'galpon', 'local', 'estancia', 'oficina', 'taller']);
    $lugNuevo = '';
    if ($lug) $t = preg_replace('/\s*,?\s*\b(?:(?:en|para|del|de|al|a)\s+)?(?:(?:el|la|los|las)\s+)?' . preg_quote($lug['_txt'], '/') . '\b/u', ' ', $t, 1);
    elseif (preg_match('/\b(?:(?:en|para|de|a)\s+(?:el|la)|del|al)\s+((?:' . COM_LUGAR_TIPOS . ')(?:\s+(?!(?:para|que|con|de|del|y|el|la|por|en|a)\b)[a-z0-9]+){1,2})\b/', $t, $m)) {
        $lugNuevo = mb_convert_case(trim($m[1]), MB_CASE_TITLE); $t = str_replace($m[0], ' ', $t);
    }
    // varias cosas: "2 filtros de aceite y 3 de aire", "20 litros de aceite, 4 cubiertas"
    $t = preg_replace('/^\s*(?:hola\s+)?(?:necesito|necesitamos|necesitaria|necesitariamos|hace falta|hacen falta|falta|faltan|nos falta|nos faltan|se necesita|se necesitan|quiero|queremos|pedir|pedime|pedi|comprar|compra|comprame|compren|traer|traeme|traigan|conseguir|conseguime|pedido de|pedido|habria que comprar|hay que comprar|anota|anotame|me hace falta|me faltan|me falta)\b\s*/', '', $t);
    $t = preg_replace('/\b(?:por favor|porfa|gracias)\b/', ' ', $t);
    $partes = [];
    $acc = '';
    foreach (preg_split('/\s*(?:,|;|\by\b|\bademas\b|\btambien\b)\s*/', trim($t)) as $p) {
        $p = trim($p); if ($p === '') continue;
        if ($acc !== '' && preg_match('/^(?:\d|un\b|una\b)/', $p) && preg_match('/\d/', $acc . $p)) { $partes[] = $acc; $acc = $p; }
        else $acc = $acc === '' ? $p : $acc . ' y ' . $p;
    }
    if ($acc !== '') $partes[] = $acc;
    $out = []; $prevItem = '';
    foreach ($partes as $p) {
        $p = trim(preg_replace('/^(?:que\s+|de\s+|el\s+|la\s+|los\s+|las\s+)/', '', $p));
        $cant = 0; $uni = 'unidades';
        $mismo = false;
        if (preg_match('/^(\d+(?:\.\d+)?)\s*(' . implode('|', array_map('preg_quote', array_keys(COM_UNIDADES))) . ')?\b\s*(.*)$/', $p, $m)) {
            $cant = (float)$m[1]; $resto = trim($m[3]);
            if (!empty($m[2]) && preg_match('/^de\s+/', $resto)) { $uni = COM_UNIDADES[$m[2]]; $p = trim(preg_replace('/^de\s+/', '', $resto)); }
            elseif (!empty($m[2])) { $p = trim($m[2] . ' ' . $resto); } // "4 cubiertas": la unidad es lo que se pide
            elseif ($prevItem !== '' && preg_match('/^de\s+/', $resto)) { $p = $resto; $mismo = true; } // "3 de aire" después de "2 filtros de aceite"
            else $p = $resto;
            if ($uni === 'personas') { $p = 'para ' . rtrim(rtrim(number_format($cant, 2, ',', ''), '0'), ',') . ' personas' . ($p ? ' ' . $p : ''); $uni = 'unidades'; $cant = 0; $p = 'comida ' . trim($p); }
        } elseif (preg_match('/^(?:un|una|unos|unas)\s+(.*)$/', $p, $m)) { $cant = 1; $p = trim($m[1]); }
        // "3 de aire" después de "2 filtros de aceite": el mismo artículo
        if ($mismo) $p = preg_replace('/\s+de\s+.*$/', '', $prevItem) . ' ' . $p;
        $p = trim(preg_replace('/\s+/', ' ', $p), " ,.");
        if ($p === '' && $prevItem !== '') $p = $prevItem;
        if ($p === '') continue;
        $out[] = ['item' => com_t(mb_strtoupper(mb_substr($p, 0, 1)) . mb_substr($p, 1), 120), 'cantidad' => $cant, 'unidad' => $cant ? $uni : '', 'para' => $para, 'urgente' => $urg,
            'lugar_id' => $lug['id'] ?? '', 'lugar_nuevo' => $lugNuevo];
        $prevItem = $p;
    }
    return $out;
}

// Los textos de un pedido con tildes, como se dijeron
function com_con_tildes(string $s, string $orig): string {
    $pal = preg_split('/[^\p{L}0-9]+/u', $orig, -1, PREG_SPLIT_NO_EMPTY);
    $map = []; foreach ($pal as $o) $map[cl_sin_tildes(mb_strtolower($o))] = $o;
    $r = preg_replace_callback('/\p{L}+/u', fn($m) => $map[mb_strtolower($m[0])] ?? $m[0], $s);
    return mb_strtoupper(mb_substr($r, 0, 1)) . mb_substr($r, 1);
}

function com_lugar_crear(string $nombre, array $u): array {
    foreach (com_todos('ComLugar') as $l) if (mb_strtolower($l['nombre']) === mb_strtolower($nombre)) return $l;
    $x = crear('ComLugar', ['nombre' => com_t($nombre, 60)], $u); return com_uno('ComLugar', $x['id']);
}
function com_pedido_crear(array $d, array $u, string $cid = ''): array {
    $lugares = com_todos('ComLugar'); $lug = null;
    foreach ($lugares as $l) if ($l['id'] === ($d['lugar_id'] ?? '')) $lug = $l;
    if (!$lug && !empty($d['lugar_nuevo'])) $lug = com_lugar_crear($d['lugar_nuevo'], $u);
    $p = ['item' => com_t($d['item'] ?? '', 120), 'cantidad' => com_n($d['cantidad'] ?? 0), 'unidad' => com_t($d['unidad'] ?? '', 20), 'para' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($d['para'] ?? '')) ? $d['para'] : '',
        'urgente' => !empty($d['urgente']), 'lugar_id' => $lug['id'] ?? '', 'lugar' => $lug['nombre'] ?? '', 'nota' => com_t($d['nota'] ?? '', 300), 'texto' => com_t($d['texto'] ?? '', 400),
        'estado' => 'pendiente', 'por' => com_quien($u), 'por_id' => $u['id'], 'creado' => date('c'), 'cid' => $cid, 'compra_id' => ''];
    if (mb_strlen($p['item']) < 2) error_api('Decí qué necesitás');
    if ($p['cantidad'] > 0 && $p['unidad'] === '') $p['unidad'] = 'unidades';
    $x = crear('ComPedido', $p, $u);
    return com_uno('ComPedido', $x['id']);
}
function com_visible_pedido(array $p, array $u): bool { return com_es_comprador($u) || ($p['por_id'] ?? '') === $u['id']; }
function com_historial(array &$c, string $estado, array $u, string $nota = ''): void { $c['estado'] = $estado; $c['historial'][] = ['estado' => $estado, 'por' => com_quien($u), 'fecha' => date('c'), 'nota' => com_t($nota, 200)]; }
function com_pedidos_de(array $c): array { return array_values(array_filter(array_map(function ($id) { try { return com_uno('ComPedido', $id); } catch (Throwable $e) { return null; } }, $c['pedidos'] ?? []))); }
function com_monto_txt(float $m, string $mon): string { return ($mon === 'USD' ? 'US$ ' : '$ ') . number_format($m, $mon === 'USD' ? 2 : 0, ',', '.'); }

function funcion_coord(string $nombre, array $p, array $u): void {
    $admin = es_admin($u); $comp = com_es_comprador($u); $yo = com_quien($u);

    if ($nombre === 'coordDatos') {
        $conf = com_conf();
        $ped = array_values(array_filter(com_todos('ComPedido'), fn($x) => com_visible_pedido($x, $u)));
        usort($ped, fn($a, $b) => [in_array($a['estado'], ['entregado', 'rechazado', 'cancelado'], true), !$a['urgente'], $a['para'] ?: '9999', $a['creado']] <=> [in_array($b['estado'], ['entregado', 'rechazado', 'cancelado'], true), !$b['urgente'], $b['para'] ?: '9999', $b['creado']]);
        $cps = $comp ? com_todos('ComCompra') : array_values(array_filter(com_todos('ComCompra'), fn($c) => array_intersect($c['pedidos'] ?? [], array_column($ped, 'id'))));
        usort($cps, fn($a, $b) => strcmp($b['creado'] ?? '', $a['creado'] ?? ''));
        $usuarios = db()->query("SELECT id, full_name, email, role FROM nf_usuarios WHERE estado = 'activo' AND email NOT LIKE '%@soporte.infinosky'")->fetchAll(PDO::FETCH_ASSOC);
        responder(['pedidos' => array_slice($ped, 0, 400), 'compras' => array_slice($cps, 0, 300), 'lugares' => com_todos('ComLugar'), 'conf' => $admin ? $conf : ['monto_aprobacion' => $conf['monto_aprobacion'], 'monto_aprobacion_usd' => $conf['monto_aprobacion_usd']],
            'soy_comprador' => $comp, 'usuarios' => $admin ? array_map(fn($x) => ['id' => $x['id'], 'nombre' => $x['full_name'] ?: $x['email'], 'role' => $x['role']], $usuarios) : [], 'yo' => $yo, 'yo_id' => $u['id']]);
    }

    // Pedir hablando o escribiendo (una frase puede traer varias cosas)
    if ($nombre === 'coordPedir') {
        $txt = com_t($p['texto'] ?? '', 400); if (mb_strlen($txt) < 2) error_api('Decí qué necesitás');
        $cid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($p['cid'] ?? ''));
        if ($cid !== '') { $st = db()->prepare("SELECT id FROM nf_registros WHERE entidad = 'ComPedido' AND datos LIKE ?"); $st->execute(['%"cid":"' . $cid . '%']); $ids = $st->fetchAll(PDO::FETCH_COLUMN); if ($ids) responder(['pedidos' => array_map(fn($i) => com_uno('ComPedido', $i), $ids)]); }
        $items = com_entender($txt, com_todos('ComLugar'));
        if (!$items) error_api('No entendí qué necesitás. Probá: "necesito 2 filtros de aceite para el campo norte"');
        $hechos = [];
        foreach ($items as $k => $it) { $it['item'] = com_con_tildes($it['item'], $txt); if ($it['lugar_nuevo']) $it['lugar_nuevo'] = mb_convert_case(com_con_tildes($it['lugar_nuevo'], $txt), MB_CASE_TITLE); $it['texto'] = $txt; $hechos[] = com_pedido_crear($it, $u, $cid === '' ? '' : $cid . '-' . $k); }
        $h0 = $hechos[0];
        com_avisar(array_diff(com_compradores(), [$u['id']]), 'pedidos', ($h0['urgente'] ? 'URGENTE · ' : '') . 'Pedido de ' . $yo, implode(' · ', array_map('com_desc', $hechos)) . ($h0['lugar'] ? ' · ' . $h0['lugar'] : '') . ($h0['para'] ? ' · para el ' . com_fecha_corta($h0['para']) : ''), '/compras/pedidos');
        responder(['pedidos' => $hechos]);
    }
    if ($nombre === 'coordPedidoGuardar') { // formulario o corrección
        if (!empty($p['id'])) {
            $x = com_uno('ComPedido', (string)$p['id']);
            if (!$comp && $x['por_id'] !== $u['id']) error_api('No es tu pedido', 403);
            if ($x['estado'] !== 'pendiente') error_api('Ya se está comprando: avisale al comprador');
            foreach (['item', 'nota', 'unidad'] as $k) if (array_key_exists($k, $p)) $x[$k] = com_t($p[$k], $k === 'nota' ? 300 : 120);
            if (array_key_exists('cantidad', $p)) $x['cantidad'] = com_n($p['cantidad']);
            if (array_key_exists('para', $p)) $x['para'] = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$p['para']) ? $p['para'] : '';
            if (array_key_exists('urgente', $p)) $x['urgente'] = !empty($p['urgente']);
            if (array_key_exists('lugar_id', $p)) { $x['lugar_id'] = ''; $x['lugar'] = ''; foreach (com_todos('ComLugar') as $l) if ($l['id'] === $p['lugar_id']) { $x['lugar_id'] = $l['id']; $x['lugar'] = $l['nombre']; } }
            if (mb_strlen($x['item']) < 2) error_api('Decí qué necesitás');
            com_set('ComPedido', $x); responder(com_uno('ComPedido', $x['id']));
        }
        $x = com_pedido_crear($p, $u);
        com_avisar(array_diff(com_compradores(), [$u['id']]), 'pedidos', ($x['urgente'] ? 'URGENTE · ' : '') . 'Pedido de ' . $yo, com_desc($x) . ($x['lugar'] ? ' · ' . $x['lugar'] : ''), '/compras/pedidos');
        responder($x);
    }
    if ($nombre === 'coordPedidoCancelar') { // el que pidió (si todavía no se compró) o el comprador
        $x = com_uno('ComPedido', (string)($p['id'] ?? ''));
        if (!$comp && $x['por_id'] !== $u['id']) error_api('No es tu pedido', 403);
        if (!in_array($x['estado'], ['pendiente', 'en_compra'], true) && !$comp) error_api('Ya se compró: avisale al comprador');
        if (!empty($p['borrar']) && $x['por_id'] === $u['id'] && $x['estado'] === 'pendiente' && (time() - strtotime($x['creado'])) < 600) { // deshacer recién dictado
            db()->prepare("DELETE FROM nf_registros WHERE id = ? AND entidad = 'ComPedido'")->execute([$x['id']]); responder(['ok' => true]);
        }
        $rech = $comp && $x['por_id'] !== $u['id'];
        $x['estado'] = $rech ? 'rechazado' : 'cancelado'; $x['motivo'] = com_t($p['motivo'] ?? '', 200); $x['cerrado_por'] = $yo; $x['cerrado'] = date('c');
        com_set('ComPedido', $x);
        if ($rech) com_avisar([$x['por_id']], 'mis_pedidos', 'No se va a comprar: ' . com_desc($x), $x['motivo'] ?: ('lo decidió ' . $yo), '/compras');
        responder(com_uno('ComPedido', $x['id']));
    }

    // Armar una compra con uno o varios pedidos
    if ($nombre === 'coordCompraCrear') {
        if (!$comp) error_api('Solo el comprador arma compras', 403);
        $ids = array_values(array_unique(array_filter((array)($p['pedidos'] ?? []), 'is_string')));
        $peds = array_map(fn($i) => com_uno('ComPedido', $i), $ids);
        foreach ($peds as $x) if ($x['estado'] !== 'pendiente') error_api('"' . $x['item'] . '" ya está en otra compra');
        $titulo = com_t($p['titulo'] ?? '', 120) ?: com_t(implode(', ', array_map('com_desc', $peds)), 120);
        if (mb_strlen($titulo) < 2) error_api('Elegí al menos un pedido o escribí qué se compra');
        $mon = ($p['moneda'] ?? '') === 'USD' ? 'USD' : 'ARS'; $monto = com_n($p['monto'] ?? 0);
        $conf = com_conf();
        $tope = $mon === 'USD' ? (float)$conf['monto_aprobacion_usd'] : (float)$conf['monto_aprobacion'];
        $necesita = !$admin && ($monto <= 0 || $monto >= $tope);
        $c = ['titulo' => $titulo, 'pedidos' => $ids, 'proveedor' => com_t($p['proveedor'] ?? '', 80), 'monto' => $monto, 'moneda' => $mon, 'nota' => com_t($p['nota'] ?? '', 300),
            'entrega' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['entrega'] ?? '')) ? $p['entrega'] : '', 'creado' => date('c'), 'por' => $yo, 'por_id' => $u['id'], 'historial' => []];
        com_historial($c, $necesita ? 'esperando_aprobacion' : 'aprobada', $u, $necesita ? '' : ($admin ? 'La armó el dueño' : 'Menos del monto que necesita aprobación'));
        if (!$necesita) { $c['aprobado_por'] = $admin ? $yo : 'automática'; }
        $x = crear('ComCompra', $c, $u); $c = com_uno('ComCompra', $x['id']);
        foreach ($peds as $pe) { $pe['estado'] = 'en_compra'; $pe['compra_id'] = $c['id']; com_set('ComPedido', $pe); }
        if ($necesita) com_avisar(array_diff(db()->query("SELECT id FROM nf_usuarios WHERE role = 'admin' AND estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN), [$u['id']]), 'aprobaciones', 'Para aprobar: ' . com_monto_txt($monto, $mon), $titulo . ($c['proveedor'] ? ' · ' . $c['proveedor'] : '') . ' · la armó ' . $yo, '/compras/compras?ver=' . $c['id']);
        responder($c);
    }
    // Cambios de estado de una compra
    if ($nombre === 'coordCompraEstado') {
        $c = com_uno('ComCompra', (string)($p['id'] ?? '')); $a = (string)($p['accion'] ?? ''); $nota = com_t($p['nota'] ?? '', 200);
        $peds = com_pedidos_de($c); $autores = array_values(array_unique(array_column($peds, 'por_id')));
        if (in_array($a, ['aprobar', 'rechazar'], true)) {
            if (!$admin) error_api('Solo el dueño aprueba', 403);
            if ($c['estado'] !== 'esperando_aprobacion') error_api('Esta compra no está esperando aprobación');
            if ($a === 'aprobar') {
                if (array_key_exists('monto', $p)) $c['monto'] = com_n($p['monto']);
                $c['aprobado_por'] = $yo; com_historial($c, 'aprobada', $u, $nota);
                com_avisar([$c['por_id']], 'aprobaciones', 'Aprobada: ' . $c['titulo'], com_monto_txt($c['monto'], $c['moneda']) . ' · aprobó ' . $yo, '/compras/compras?ver=' . $c['id']);
            } else {
                com_historial($c, 'rechazada', $u, $nota); $c['motivo'] = $nota;
                foreach ($peds as $pe) { $pe['estado'] = 'pendiente'; $pe['compra_id'] = ''; com_set('ComPedido', $pe); } // vuelven a la lista para comprarse de otra forma
                com_avisar([$c['por_id']], 'aprobaciones', 'Rechazada: ' . $c['titulo'], $nota ?: ('no la aprobó ' . $yo), '/compras/compras?ver=' . $c['id']);
            }
        } elseif (in_array($a, ['comprada', 'en_camino', 'entregada', 'cancelar'], true)) {
            if (!$comp) error_api('Solo el comprador cambia el estado', 403);
            $orden = ['aprobada' => 1, 'comprada' => 2, 'en_camino' => 3, 'entregada' => 4];
            if ($a === 'cancelar') {
                if ($c['estado'] === 'entregada') error_api('Ya se entregó');
                com_historial($c, 'cancelada', $u, $nota);
                foreach ($peds as $pe) { $pe['estado'] = 'pendiente'; $pe['compra_id'] = ''; com_set('ComPedido', $pe); }
            } else {
                if (!isset($orden[$c['estado']])) error_api($c['estado'] === 'esperando_aprobacion' ? 'Falta que la apruebe el dueño' : 'Esta compra está ' . str_replace('_', ' ', $c['estado']));
                if ($orden[$a] <= $orden[$c['estado']]) error_api('Ya está ' . str_replace('_', ' ', $c['estado']));
                if ($a === 'comprada' || $a === 'en_camino') {
                    if (array_key_exists('monto', $p) && com_n($p['monto']) > 0) $c['monto'] = com_n($p['monto']);
                    if (!empty($p['proveedor'])) $c['proveedor'] = com_t($p['proveedor'], 80);
                    if (!empty($p['entrega']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$p['entrega'])) $c['entrega'] = $p['entrega'];
                }
                if ($a === 'entregada') $c['recibio'] = com_t($p['recibio'] ?? $yo, 60) ?: $yo;
                com_historial($c, $a, $u, $nota);
                $estPed = ['comprada' => 'comprado', 'en_camino' => 'comprado', 'entregada' => 'entregado'][$a];
                foreach ($peds as $pe) { if (in_array($pe['estado'], ['cancelado', 'rechazado'], true)) continue; $pe['estado'] = $estPed; com_set('ComPedido', $pe); }
                if ($a === 'comprada' || $a === 'en_camino') foreach ($autores as $au) { $mis = array_filter($peds, fn($x) => $x['por_id'] === $au); com_avisar([$au], 'mis_pedidos', ($a === 'comprada' ? 'Ya se compró: ' : 'En camino: ') . implode(', ', array_map('com_desc', $mis)), $c['entrega'] ? 'llega el ' . com_fecha_corta($c['entrega']) : ($c['proveedor'] ?: 'Infinosky Compras'), '/compras'); }
                if ($a === 'entregada') foreach ($autores as $au) { $mis = array_filter($peds, fn($x) => $x['por_id'] === $au); com_avisar([$au], 'mis_pedidos', 'Llegó: ' . implode(', ', array_map('com_desc', $mis)), 'lo recibió ' . $c['recibio'] . (($mis ? reset($mis)['lugar'] : '') ? ' · ' . reset($mis)['lugar'] : ''), '/compras'); }
            }
        } else error_api('Acción desconocida');
        com_set('ComCompra', $c);
        responder(com_uno('ComCompra', $c['id']));
    }

    // Configuración (dueño): monto de aprobación, compradores y lugares
    if ($nombre === 'coordConfig') {
        if (!$admin) error_api('Solo el dueño', 403);
        $c = com_conf();
        if (array_key_exists('monto_aprobacion', $p)) $c['monto_aprobacion'] = com_n($p['monto_aprobacion']);
        if (array_key_exists('monto_aprobacion_usd', $p)) $c['monto_aprobacion_usd'] = com_n($p['monto_aprobacion_usd']);
        if (array_key_exists('compradores', $p)) { $val = db()->query("SELECT id FROM nf_usuarios WHERE estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN); $c['compradores'] = array_values(array_intersect(array_map('strval', (array)$p['compradores']), $val)); }
        ajuste_guardar('compras_conf', json_encode($c));
        responder($c);
    }
    if ($nombre === 'coordLugarGuardar') {
        if (!$admin) error_api('Solo el dueño', 403);
        $n = com_t($p['nombre'] ?? '', 60); if (mb_strlen($n) < 2) error_api('Poné el nombre del lugar');
        if (!empty($p['id'])) { $l = com_uno('ComLugar', (string)$p['id']); $l['nombre'] = $n; com_set('ComLugar', $l); responder($l); }
        responder(com_lugar_crear($n, $u));
    }
    if ($nombre === 'coordLugarBorrar') {
        if (!$admin) error_api('Solo el dueño', 403);
        $l = com_uno('ComLugar', (string)($p['id'] ?? ''));
        foreach (com_todos('ComPedido') as $x) if (($x['lugar_id'] ?? '') === $l['id'] && in_array($x['estado'], ['pendiente', 'en_compra', 'comprado'], true)) error_api('Hay pedidos abiertos para ese lugar');
        db()->prepare("DELETE FROM nf_registros WHERE id = ? AND entidad = 'ComLugar'")->execute([$l['id']]); responder(['ok' => true]);
    }
    error_api('Función desconocida', 404);
}
