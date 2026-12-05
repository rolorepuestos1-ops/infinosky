<?php
// ============================================================
//  Infinosky Super — Lo que se ve sin usuario
//  · Pantalla de ofertas para un televisor del local (link secreto)
//  · Tienda online: el cliente arma su pedido desde el celular (retiro o envío)
// ============================================================
require_once __DIR__ . '/ia.php';
require_once __DIR__ . '/stock.php';
require_once __DIR__ . '/promos.php';

function pub_comercio(): array {
    $f = db()->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetchColumn();
    $c = json_decode((string)$f, true) ?: [];
    require_once __DIR__ . '/ia.php';
    return ['rubro' => rubro_actual(), 'nombre' => (string)(($c['empresa_nombre'] ?? '') ?: 'Comercio'), 'direccion' => (string)($c['direccion'] ?? ''), 'logo' => (string)($c['logo'] ?? '')];
}
function pub_prod(array $r): array {
    return ['id' => $r['id'], 'nombre' => (string)($r['nombre'] ?? ''), 'marca' => (string)($r['marca'] ?? ''), 'foto' => (string)($r['foto'] ?? ''),
            'precio' => (float)($r['precio_venta'] ?? 0), 'categoria' => (string)($r['categoria'] ?? 'otros'), 'unidad' => (string)($r['unidad'] ?? ''),
            'contenido' => $r['contenido'] ?? null];
}
// Promos de hoy y productos en oferta (por vencimiento u oferta manual), listos para mostrar
function pub_ofertas(): array {
    $promos = promo_vigentes();
    $ids = [];
    foreach ($promos as $p) { foreach ((array)($p['productos'] ?? []) as $i) $ids[] = (string)$i; foreach ((array)($p['componentes'] ?? []) as $c) $ids[] = (string)$c['repuesto_id']; }
    $reps = []; foreach (rep_cargar(array_values(array_unique($ids))) as $r) $reps[$r['id']] = $r;
    $o = [];
    foreach ($promos as $p) {
        if ($p['tipo'] === 'combo') {
            $suelto = 0; $prods = [];
            foreach ((array)$p['componentes'] as $c) { $r = $reps[$c['repuesto_id']] ?? null; if (!$r) continue 2; $suelto += (float)$r['precio_venta'] * $c['cantidad']; $prods[] = pub_prod($r) + ['cantidad' => (int)$c['cantidad']]; }
            $o[] = ['tipo' => 'combo', 'titulo' => $p['nombre'], 'precio' => (float)$p['precio'], 'antes' => round($suelto, 2), 'productos' => $prods, 'dias' => $p['dias'] ?? [], 'hasta' => $p['hasta'] ?? ''];
        } else {
            $prods = array_values(array_filter(array_map(fn($i) => isset($reps[$i]) ? pub_prod($reps[$i]) : null, (array)$p['productos'])));
            if (!$prods) continue;
            $etq = $p['tipo'] === 'nxm' ? $p['n'] . 'x' . $p['m'] : '2da al ' . rtrim(rtrim(number_format((float)$p['pct'], 1, ',', ''), '0'), ',') . '%';
            $o[] = ['tipo' => $p['tipo'], 'titulo' => $p['nombre'], 'etiqueta' => $etq, 'productos' => $prods, 'dias' => $p['dias'] ?? [], 'hasta' => $p['hasta'] ?? ''];
        }
    }
    // Ofertas de precio (las que pone Vencimientos o el dueño)
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"oferta\":{%'"); $st->execute();
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: []; $of = $d['oferta'] ?? null;
        if (!is_array($of) || (float)($d['precio_venta'] ?? 0) <= 0) continue;
        $antes = (float)($of['precio_anterior'] ?? 0); if ($antes <= (float)$d['precio_venta']) continue;
        $d['id'] = $f['id'];
        $o[] = ['tipo' => 'precio', 'titulo' => (string)($d['nombre'] ?? ''), 'precio' => (float)$d['precio_venta'], 'antes' => $antes, 'productos' => [pub_prod($d)], 'hasta' => (string)($of['hasta'] ?? '')];
    }
    return $o;
}

// ---------- Pantalla de ofertas (TV) ----------
function tv_publica(string $t): void {
    $tok = (string)ajuste_leer('tv_token');
    if ($tok === '' || !hash_equals($tok, $t)) { ip_falla('tv', 900); error_api('Link de pantalla inválido', 404); }
    responder(['comercio' => pub_comercio(), 'ofertas' => pub_ofertas(), 'hora' => date('c')]);
}

function funcion_tv(string $nombre, array $p, array $u): void {
    if (!es_admin($u)) error_api('Solo el dueño', 403);
    if ($nombre === 'tvLink') {
        $t = (string)ajuste_leer('tv_token');
        if ($t === '' || !empty($p['nuevo'])) { $t = bin2hex(random_bytes(16)); ajuste_guardar('tv_token', $t); }
        responder(['token' => $t, 'cantidad' => count(pub_ofertas())]);
    }
    error_api('Función desconocida', 404);
}

// ---------- Tienda online ----------
const PEDIDO_ENT = 'PedidoOnline';
const PEDIDO_ESTADOS = ['sin_confirmar' => 'Falta confirmar por WhatsApp', 'esperando_pago' => 'Esperando el pago', 'nuevo' => 'Nuevo', 'preparando' => 'Preparando', 'listo' => 'Listo para retirar', 'en_camino' => 'En camino', 'entregado' => 'Entregado', 'cancelado' => 'Cancelado'];

function tienda_conf(): array {
    $c = json_decode((string)ajuste_leer('tienda_conf'), true);
    return (is_array($c) ? $c : []) + ['activa' => false, 'retiro' => true, 'envio' => false, 'costo_envio' => 0, 'envio_gratis_desde' => 0, 'minimo' => 0,
        'zona' => '', 'horario' => '', 'pago_mp' => true, 'pago_entrega' => true, 'whatsapp' => '', 'aviso' => '', 'tope_sin_pago' => 30000, 'horas_retiro' => 24];
}
// ---- Contra pedidos en broma ----
function tienda_tel7(string $t): string { return substr(preg_replace('/\D/', '', $t), -7); }
function tienda_bloqueados(): array { $b = json_decode((string)ajuste_leer('tienda_bloqueados'), true); return is_array($b) ? $b : []; }
// Cliente conocido: tiene cuenta (fiado o puntos) o ya retiró un pedido antes
function tienda_conocido(string $tel): bool {
    $t7 = tienda_tel7($tel); if (strlen($t7) < 7) return false;
    foreach ([['CuentaCorriente', 'telefono', null], [PEDIDO_ENT, 'telefono', 'entregado']] as [$ent, $campo, $estado]) {
        $st = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?'); $st->execute([$ent, '%' . substr($t7, -4) . '%']);
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (tienda_tel7((string)($d[$campo] ?? '')) === $t7 && ($estado === null || ($d['estado'] ?? '') === $estado)) return true; }
    }
    return false;
}
// Pedidos que nadie confirmó, no se pagaron o no se retiraron: se cancelan solos (y el que no retiró queda marcado)
function tienda_limpiar(): void {
    $c = tienda_conf();
    $sys = ['id' => 'tienda', 'email' => 'tienda', 'full_name' => 'Tienda online', 'role' => 'admin', 'ver_ganancias' => 1];
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = ? AND (datos LIKE '%\"estado\":\"sin_confirmar\"%' OR datos LIKE '%\"estado\":\"esperando_pago\"%' OR datos LIKE '%\"estado\":\"listo\"%')");
    $st->execute([PEDIDO_ENT]);
    foreach ($st->fetchAll() as $f) {
        $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id'];
        $edad = time() - strtotime((string)($d['fecha'] ?? 'now'));
        if (in_array($d['estado'], ['sin_confirmar', 'esperando_pago'], true) && $edad > 2 * 3600) {
            if ($d['estado'] === 'esperando_pago' && ($d = tienda_revisar_pago($d)) && !empty($d['pagado'])) continue;
            actualizar(PEDIDO_ENT, $f['id'], ['estado' => 'cancelado', 'motivo_cancelacion' => $d['estado'] === 'sin_confirmar' ? 'No se confirmó por WhatsApp' : 'No se pagó'], $sys);
        }
        $listo = strtotime((string)($d['estado_listo'] ?? $d['fecha'] ?? 'now'));
        if ($d['estado'] === 'listo' && empty($d['pagado']) && (int)$c['horas_retiro'] > 0 && time() - $listo > (int)$c['horas_retiro'] * 3600) {
            actualizar(PEDIDO_ENT, $f['id'], ['estado' => 'cancelado', 'motivo_cancelacion' => 'No lo retiró'], $sys);
            tienda_bloquear((string)$d['telefono'], (string)$d['nombre'], (int)$d['numero']);
        }
    }
}
function tienda_bloquear(string $tel, string $nombre, int $numero): void {
    $t7 = tienda_tel7($tel); if (strlen($t7) < 7) return;
    $b = tienda_bloqueados(); $b[$t7] = ['nombre' => $nombre, 'telefono' => $tel, 'pedido' => $numero, 'fecha' => date('Y-m-d')];
    ajuste_guardar('tienda_bloqueados', json_encode($b, JSON_UNESCAPED_UNICODE));
}
function tienda_mp_listo(): bool { return (string)ajuste_leer('mp_token') !== ''; }
function tienda_productos(): array {
    $o = [];
    foreach (array_chunk(rep_ids_en_stock(), 500) as $g) foreach (rep_cargar($g) as $r) {
        if ((float)($r['precio_venta'] ?? 0) <= 0 || (float)($r['cantidad'] ?? 0) < 1 || ($r['unidad'] ?? '') === 'kg' || !empty($r['no_tienda'])) continue;
        $o[] = pub_prod($r) + ['stock' => min(50, (int)floor((float)$r['cantidad']))];
    }
    usort($o, fn($a, $b) => strcmp($a['nombre'], $b['nombre']));
    return $o;
}
// Total del pedido con los precios y promos del sistema (nunca los del navegador)
function tienda_armar(array $items, string $entrega): array {
    $c = tienda_conf();
    $lin = [];
    foreach (array_slice($items, 0, 150) as $it) {
        $id = (string)($it['id'] ?? ''); $q = (int)($it['cantidad'] ?? 0);
        if ($q < 1) continue;
        $f = obtener_fila('Repuesto', $id); if (!$f) continue;
        $d = json_decode($f['datos'], true) ?: [];
        if ((float)($d['precio_venta'] ?? 0) <= 0 || ($d['unidad'] ?? '') === 'kg') continue;
        if ($q > (float)($d['cantidad'] ?? 0)) error_api('De "' . ($d['nombre'] ?? '') . '" quedan ' . max(0, (int)$d['cantidad']) . '. Cambiá la cantidad.');
        $lin[] = ['repuesto_id' => $id, 'nombre' => (string)($d['nombre'] ?? ''), 'cantidad' => $q, 'precio_unitario' => (float)$d['precio_venta']];
    }
    if (!$lin) error_api('El pedido está vacío');
    $promo = promo_aplicar($lin);
    $sub = round(array_sum(array_map(fn($x) => $x['precio_unitario'] * $x['cantidad'], $lin)) - $promo['descuento'], 2);
    if ((float)$c['minimo'] > 0 && $sub < (float)$c['minimo']) error_api('El pedido mínimo es de $ ' . number_format((float)$c['minimo'], 0, ',', '.'));
    $envio = 0.0;
    if ($entrega === 'envio') $envio = ((float)$c['envio_gratis_desde'] > 0 && $sub >= (float)$c['envio_gratis_desde']) ? 0.0 : (float)$c['costo_envio'];
    return ['lineas' => $lin, 'promo' => $promo, 'subtotal' => $sub, 'envio' => round($envio, 2), 'total' => round($sub + $envio, 2)];
}
function tienda_pedido_por_token(string $t): ?array {
    if (!preg_match('/^[a-f0-9]{32}$/', $t)) return null;
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?'); $st->execute([PEDIDO_ENT, '%' . $t . '%']);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (hash_equals((string)($d['token'] ?? ''), $t)) return ['id' => $f['id']] + $d; }
    return null;
}
// ¿Ya se pagó con Mercado Pago? (se pregunta por la referencia del pedido)
function tienda_revisar_pago(array $p): array {
    if (($p['pago'] ?? '') !== 'mp' || !empty($p['pagado']) || !tienda_mp_listo()) return $p;
    require_once __DIR__ . '/mp.php';
    $r = mp_pedido('GET', '/v1/payments/search?external_reference=' . urlencode($p['id']) . '&sort=date_created&criteria=desc', null, null, true);
    foreach ((array)($r['results'] ?? []) as $x) {
        if (($x['status'] ?? '') === 'approved' && abs((float)($x['transaction_amount'] ?? 0) - (float)$p['total']) < 1) {
            $sys = ['id' => 'sistema', 'email' => 'tienda', 'full_name' => 'Tienda online', 'role' => 'admin', 'ver_ganancias' => 1];
            $cam = ['pagado' => true, 'pago_id' => (string)($x['id'] ?? ''), 'pagado_en' => date('c')];
            if (($p['estado'] ?? '') === 'esperando_pago') $cam['estado'] = 'nuevo';
            actualizar(PEDIDO_ENT, $p['id'], $cam, $sys);
            $p = array_merge($p, $cam); break;
        }
    }
    return $p;
}
function tienda_publico(array $p): array {
    return ['numero' => $p['numero'], 'estado' => $p['estado'], 'estado_txt' => PEDIDO_ESTADOS[$p['estado']] ?? $p['estado'], 'items' => $p['items'], 'promos' => $p['promos'] ?? [],
            'subtotal' => $p['subtotal'], 'envio' => $p['envio'], 'total' => $p['total'], 'entrega' => $p['entrega'], 'pago' => $p['pago'], 'pagado' => !empty($p['pagado']),
            'nombre' => $p['nombre'], 'fecha' => $p['fecha'], 'pago_link' => $p['pago_link'] ?? '', 'motivo_cancelacion' => $p['motivo_cancelacion'] ?? ''];
}

// Acciones sin usuario (las llama la página /tienda)
function tienda_accion_publica(string $accion, array $b): void {
    $c = tienda_conf();
    if ($accion === 'tienda_datos') {
        if (empty($c['activa'])) responder(['activa' => false, 'comercio' => pub_comercio()]);
        responder(['activa' => true, 'comercio' => pub_comercio(), 'productos' => tienda_productos(), 'promos' => array_map('promo_publica', promo_vigentes()),
            'conf' => ['retiro' => !empty($c['retiro']), 'envio' => !empty($c['envio']), 'costo_envio' => (float)$c['costo_envio'], 'envio_gratis_desde' => (float)$c['envio_gratis_desde'],
                'minimo' => (float)$c['minimo'], 'zona' => $c['zona'], 'horario' => $c['horario'], 'aviso' => $c['aviso'], 'tope_sin_pago' => (float)$c['tope_sin_pago'], 'confirma_whatsapp' => $c['whatsapp'] !== '',
                'pago_mp' => !empty($c['pago_mp']) && tienda_mp_listo(), 'pago_entrega' => !empty($c['pago_entrega'])]]);
    }
    if ($accion === 'tienda_pedir') {
        if (empty($c['activa'])) error_api('La tienda online está cerrada');
        ip_frenar('tienda', 8, 3600);
        $nombre = trim(mb_substr((string)($b['nombre'] ?? ''), 0, 60)); $tel = preg_replace('/[^\d+]/', '', (string)($b['telefono'] ?? ''));
        if (mb_strlen($nombre) < 3) error_api('Poné tu nombre');
        if (strlen(preg_replace('/\D/', '', $tel)) < 8) error_api('Poné tu teléfono (con código de área) para avisarte');
        $entrega = ($b['entrega'] ?? '') === 'envio' ? 'envio' : 'retiro';
        if ($entrega === 'envio' && empty($c['envio'])) error_api('Este local no hace envíos');
        if ($entrega === 'retiro' && empty($c['retiro'])) error_api('Este local solo hace envíos');
        $dir = trim(mb_substr((string)($b['direccion'] ?? ''), 0, 160));
        if ($entrega === 'envio' && mb_strlen($dir) < 5) error_api('Poné la dirección de entrega');
        $pago = ($b['pago'] ?? '') === 'mp' ? 'mp' : 'entrega';
        if ($pago === 'mp' && !(!empty($c['pago_mp']) && tienda_mp_listo())) error_api('El pago con Mercado Pago no está disponible');
        if ($pago === 'entrega' && empty($c['pago_entrega'])) error_api('Este local pide pagar con Mercado Pago');
        $a = tienda_armar((array)($b['items'] ?? []), $entrega);
        // Seguridad contra pedidos en broma
        $estado = 'nuevo';
        if ($pago === 'entrega') {
            $mpOk = !empty($c['pago_mp']) && tienda_mp_listo();
            $alt = $mpOk ? ' Podés pagarlo ahora con Mercado Pago.' : '';
            if (isset(tienda_bloqueados()[tienda_tel7($tel)])) error_api('Para este teléfono el local pide pagar el pedido por adelantado.' . $alt);
            if ((float)$c['tope_sin_pago'] > 0 && $a['total'] > (float)$c['tope_sin_pago']) error_api('Los pedidos de más de $ ' . number_format((float)$c['tope_sin_pago'], 0, ',', '.') . ' se pagan por adelantado.' . $alt);
            // un solo pedido sin pagar a la vez por teléfono
            $st = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?'); $st->execute([PEDIDO_ENT, '%' . substr(tienda_tel7($tel), -4) . '%']);
            foreach ($st as $f) { $x = json_decode($f['datos'], true) ?: []; if (tienda_tel7((string)($x['telefono'] ?? '')) === tienda_tel7($tel) && empty($x['pagado']) && !in_array($x['estado'] ?? '', ['entregado', 'cancelado'], true)) error_api('Ya tenés un pedido en curso (#' . $x['numero'] . '). Cuando lo retires podés hacer otro.'); }
            if (!tienda_conocido($tel)) {
                if ($c['whatsapp'] === '') error_api('Como es tu primer pedido, hay que pagarlo por adelantado.' . $alt);
                $estado = 'sin_confirmar';
            }
        } else $estado = 'esperando_pago';
        $n = (int)(ajuste_leer('tienda_numero') ?? 0) + 1; ajuste_guardar('tienda_numero', (string)$n);
        $sys = ['id' => 'tienda', 'email' => 'tienda', 'full_name' => 'Tienda online', 'role' => 'admin', 'ver_ganancias' => 1];
        $tok = bin2hex(random_bytes(16));
        $ped = crear(PEDIDO_ENT, ['numero' => $n, 'token' => $tok, 'estado' => $estado, 'fecha' => date('c'), 'nombre' => $nombre, 'telefono' => $tel, 'entrega' => $entrega, 'direccion' => $dir,
            'nota' => trim(mb_substr((string)($b['nota'] ?? ''), 0, 300)), 'pago' => $pago, 'pagado' => false,
            'items' => array_map(fn($x) => $x + ['descuento' => 0], $a['lineas']), 'promos' => $a['promo']['detalle'], 'promo' => $a['promo'],
            'subtotal' => $a['subtotal'], 'envio' => $a['envio'], 'total' => $a['total']], $sys);
        ip_falla('tienda', 3600);
        try { // aviso a la gente del local (campanita y celular)
            require_once __DIR__ . '/push.php';
            $quien = db()->query("SELECT id FROM nf_usuarios WHERE estado = 'activo' AND role IN ('admin','user') AND email NOT LIKE '%@soporte.infinosky'")->fetchAll(PDO::FETCH_COLUMN);
            push_encolar($quien, 'pedidos_online', 'Pedido online #' . $n . ' · $ ' . number_format((float)$a['total'], 0, ',', '.'), $nombre . ' · ' . ($entrega === 'envio' ? 'para enviar' : 'retira') . ' · ' . count($a['lineas']) . (count($a['lineas']) === 1 ? ' producto' : ' productos'), '/pedidos');
        } catch (Throwable $e) { }
        $link = '';
        if ($pago === 'mp') {
            require_once __DIR__ . '/mp.php';
            $base = (isset($_SERVER['HTTP_HOST']) ? 'https://' . $_SERVER['HTTP_HOST'] : '');
            $pref = mp_pedido('POST', '/checkout/preferences', [
                'items' => [['title' => 'Pedido #' . $n . ' — ' . pub_comercio()['nombre'], 'quantity' => 1, 'unit_price' => (float)$a['total'], 'currency_id' => 'ARS']],
                'external_reference' => $ped['id'], 'back_urls' => ['success' => "$base/tienda/pedido?t=$tok", 'pending' => "$base/tienda/pedido?t=$tok", 'failure' => "$base/tienda/pedido?t=$tok"],
                'auto_return' => 'approved', 'statement_descriptor' => mb_substr(pub_comercio()['nombre'], 0, 20)], null, true);
            $link = (string)($pref['init_point'] ?? '');
            if ($link === '') error_api('No se pudo armar el pago con Mercado Pago' . (isset($pref['__error']) ? ': ' . $pref['__error'] : ''));
            actualizar(PEDIDO_ENT, $ped['id'], ['pago_link' => $link], $sys);
        }
        responder(['ok' => true, 'token' => $tok, 'numero' => $n, 'pago_link' => $link, 'estado' => $estado]);
    }
    if ($accion === 'tienda_estado') {
        $p = tienda_pedido_por_token((string)($b['t'] ?? ''));
        if (!$p) { ip_falla('tiendaver', 900); error_api('No se encontró el pedido', 404); }
        $p = tienda_revisar_pago($p);
        tienda_limpiar(); $p = tienda_pedido_por_token((string)($b['t'] ?? '')) ?? $p;
        responder(['pedido' => tienda_publico($p), 'comercio' => pub_comercio(), 'whatsapp' => tienda_conf()['whatsapp']]);
    }
    error_api('Acción desconocida', 404);
}

// Panel del súper: pedidos, estados y configuración
function funcion_tienda(string $nombre, array $p, array $u): void {
    if ($nombre === 'tiendaPedidos') {
        tienda_limpiar();
        $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND created_date >= ? ORDER BY created_date DESC'); $st->execute([PEDIDO_ENT, date('Y-m-d', strtotime('-30 days'))]);
        $l = [];
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; if (in_array($d['estado'], ['esperando_pago', 'nuevo', 'preparando', 'listo', 'en_camino'], true)) $d = tienda_revisar_pago($d); unset($d['promo']); $l[] = $d; }
        $c = tienda_conf();
        responder(['pedidos' => $l, 'activa' => !empty($c['activa']), 'nuevos' => count(array_filter($l, fn($x) => $x['estado'] === 'nuevo'))]);
    }
    if ($nombre === 'tiendaEstado') {
        $id = (string)($p['id'] ?? ''); $nuevo = (string)($p['estado'] ?? '');
        if (!isset(PEDIDO_ESTADOS[$nuevo])) error_api('Estado no válido');
        $f = obtener_fila(PEDIDO_ENT, $id); if (!$f) error_api('No se encontró el pedido');
        $d = json_decode($f['datos'], true) ?: []; $d['id'] = $id;
        if (in_array($d['estado'], ['entregado', 'cancelado'], true)) error_api('Ese pedido ya está ' . strtolower(PEDIDO_ESTADOS[$d['estado']]));
        $cambios = ['estado' => $nuevo, 'estado_' . $nuevo => date('c'), 'atendio' => trim((string)($u['full_name'] ?? '')) ?: $u['email']];
        // Entregado: se registra la venta (stock y caja). Si pagó con Mercado Pago entra como QR/MP; si no, con lo que pagó al recibir.
        if ($nuevo === 'entregado') {
            $d = tienda_revisar_pago($d);
            $medio = !empty($d['pagado']) ? 'mercadopago' : (in_array($p['medio'] ?? '', ['efectivo', 'debito', 'credito', 'transferencia', 'mercadopago', 'cuenta_corriente'], true) ? $p['medio'] : 'efectivo');
            // Fiado: va a la cuenta corriente del cliente elegido (respeta su límite)
            $ccNombre = trim(mb_substr((string)($p['cuenta_nombre'] ?? ''), 0, 80));
            if ($medio === 'cuenta_corriente' && $ccNombre === '') error_api('Elegí la cuenta del cliente para fiarle');
            $GLOBALS['__promo_fija'] = (array)($d['promo'] ?? ['descuento' => 0, 'detalle' => [], 'por_linea' => []]);
            $GLOBALS['__precio_fijo'] = true; // se cobra al precio que vio el cliente al pedir
            $items = array_map(fn($x) => ['repuesto_id' => $x['repuesto_id'], 'cantidad' => $x['cantidad'], 'precio_unitario' => $x['precio_unitario']], (array)$d['items']);
            $rv = stock_salida_ejecutar(['items' => $items, 'tipo' => 'venta_mostrador', 'caja' => true, 'cliente_nombre' => $medio === 'cuenta_corriente' ? $ccNombre : 'Pedido online #' . $d['numero'] . ' — ' . $d['nombre'], 'telefono' => (string)$d['telefono'],
                'cuenta_id' => (string)($p['cuenta_id'] ?? ''), 'cuenta_nombre' => $medio === 'cuenta_corriente' ? $ccNombre : '',
                'medio_pago' => $medio, 'concepto_prefijo' => 'Pedido online: ', 'pagos' => [['medio' => $medio, 'monto' => round((float)$d['total'] - (float)$d['envio'], 2)]]], $u);
            unset($GLOBALS['__promo_fija'], $GLOBALS['__precio_fijo']);
            // El envío entra a la caja aparte
            if ((float)$d['envio'] > 0) { require_once __DIR__ . '/pagos.php'; pagos_registrar([['medio' => $medio, 'monto' => (float)$d['envio']]], ['concepto' => 'Envío pedido online #' . $d['numero'], 'fecha' => date('Y-m-d'), 'categoria' => 'venta_repuesto', 'negocio' => 'repuestos'], $medio === 'cuenta_corriente' ? $ccNombre : (string)$d['nombre'], (string)$d['telefono'], $u); }
            $cambios += ['venta_id' => (string)($rv['salidas'][0]['venta_id'] ?? ''), 'medio_cobro' => $medio];
            // Factura electrónica si el súper factura cada venta (queda pendiente si ARCA no responde)
            require_once __DIR__ . '/arca.php';
            if ($cambios['venta_id'] !== '' && arca_listo() && !empty(arca_conf()['auto'])) {
                arca_marcar_pendiente($cambios['venta_id'], ['doc' => '', 'cond' => 5, 'nombre' => (string)$d['nombre']], 'Pedido online', $u);
                try { arca_reintentar($u, 1, true); } catch (Throwable $e) { /* sigue pendiente */ }
            }
        }
        if ($nuevo === 'cancelado' && !empty($p['no_retiro'])) { $cambios['motivo_cancelacion'] = 'No lo retiró'; tienda_bloquear((string)$d['telefono'], (string)$d['nombre'], (int)$d['numero']); }
        actualizar(PEDIDO_ENT, $id, $cambios, $u);
        responder(['ok' => true]);
    }
    if (!es_admin($u)) error_api('Solo el dueño configura la tienda', 403);
    if ($nombre === 'tiendaConfig') {
        $c = tienda_conf();
        if (!empty($p['guardar'])) {
            $n = ['activa' => !empty($p['activa']), 'retiro' => !empty($p['retiro']), 'envio' => !empty($p['envio']), 'costo_envio' => max(0, (float)($p['costo_envio'] ?? 0)),
                  'envio_gratis_desde' => max(0, (float)($p['envio_gratis_desde'] ?? 0)), 'minimo' => max(0, (float)($p['minimo'] ?? 0)),
                  'zona' => trim(mb_substr((string)($p['zona'] ?? ''), 0, 160)), 'horario' => trim(mb_substr((string)($p['horario'] ?? ''), 0, 160)), 'aviso' => trim(mb_substr((string)($p['aviso'] ?? ''), 0, 200)),
                  'pago_mp' => !empty($p['pago_mp']), 'pago_entrega' => !empty($p['pago_entrega']), 'whatsapp' => preg_replace('/[^\d+]/', '', (string)($p['whatsapp'] ?? '')),
                  'tope_sin_pago' => max(0, (float)($p['tope_sin_pago'] ?? 30000)), 'horas_retiro' => max(0, min(168, (int)($p['horas_retiro'] ?? 24)))];
            if ($n['activa'] && $n['pago_entrega'] && $n['whatsapp'] === '' && !($n['pago_mp'] && tienda_mp_listo())) error_api('Para que los clientes nuevos paguen al retirar hace falta el WhatsApp del local (para que confirmen el pedido) o el pago con Mercado Pago');
            if ($n['activa'] && !$n['retiro'] && !$n['envio']) error_api('Elegí retiro en el local, envío o los dos');
            if ($n['activa'] && !$n['pago_entrega'] && !($n['pago_mp'] && tienda_mp_listo())) error_api('Elegí al menos una forma de pago (para Mercado Pago, primero configurá el autocobro)');
            ajuste_guardar('tienda_conf', json_encode($n, JSON_UNESCAPED_UNICODE)); $c = $n;
        }
        if (!empty($p['desbloquear'])) { $b = tienda_bloqueados(); unset($b[(string)$p['desbloquear']]); ajuste_guardar('tienda_bloqueados', json_encode($b, JSON_UNESCAPED_UNICODE)); }
        responder(['conf' => $c, 'mp_listo' => tienda_mp_listo(), 'productos' => count(tienda_productos()), 'bloqueados' => tienda_bloqueados()]);
    }
    error_api('Función de la tienda desconocida', 404);
}
