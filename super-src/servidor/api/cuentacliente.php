<?php
// ============================================================
//  Infinosky Super — Cuenta del cliente: fiado + puntos
//  · Cada cliente tiene su cuenta (CuentaCorriente): lo que debe, su límite de fiado y sus puntos.
//  · El cliente ve su cuenta desde el celular con un link secreto (/mi-cuenta?t=…), sin usuario ni clave.
//  · Puntos: cada $X de compra pagada suma 1 punto; cada punto vale $Y de descuento en la caja.
// ============================================================
require_once __DIR__ . '/ia.php';     // ajuste_leer / ajuste_guardar
require_once __DIR__ . '/pagos.php';

const PTS_DEF = ['activo' => false, 'cada' => 1000, 'valor' => 10, 'minimo' => 100];

function pts_conf(): array {
    $c = json_decode((string)ajuste_leer('puntos_conf'), true);
    $c = is_array($c) ? array_merge(PTS_DEF, $c) : PTS_DEF;
    $c['activo'] = (bool)$c['activo'];
    $c['cada'] = max(1, (float)$c['cada']); $c['valor'] = max(0, (float)$c['valor']); $c['minimo'] = max(1, (int)$c['minimo']);
    return $c;
}

function cta_fila(string $id): ?array {
    $f = obtener_fila('CuentaCorriente', $id);
    if (!$f) return null;
    return ['id' => $f['id']] + (json_decode($f['datos'], true) ?: []);
}
function cta_guardar(array $c): void {
    $id = $c['id']; unset($c['id']);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($c, JSON_UNESCAPED_UNICODE), ahora(), $id]);
}
function cta_dni(string $d): string { return preg_replace('/\D/', '', $d); }

// Busca la cuenta del cliente: por id, por DNI o por nombre exacto (sin tildes ni mayúsculas)
function cta_buscar(string $id = '', string $dni = '', string $nombre = ''): ?array {
    if ($id !== '' && ($c = cta_fila($id))) return $c;
    $dni = cta_dni($dni); $nn = rep_txt($nombre);
    if (strlen($dni) < 6 && $nn === '') return null;
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'CuentaCorriente'");
    $st->execute();
    $porNombre = null;
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        if (strlen($dni) >= 6 && cta_dni((string)($d['dni'] ?? '')) === $dni) return ['id' => $f['id']] + $d;
        if (!$porNombre && $nn !== '' && rep_txt((string)($d['cliente_nombre'] ?? '')) === $nn) $porNombre = ['id' => $f['id']] + $d;
    }
    return $porNombre;
}
function cta_crear(string $nombre, string $dni, string $tel, array $u): array {
    $r = crear('CuentaCorriente', ['cliente_nombre' => trim(mb_substr($nombre, 0, 80)), 'dni' => cta_dni($dni), 'telefono' => trim(mb_substr($tel, 0, 30)),
        'saldo' => 0, 'notas' => '', 'negocio' => 'repuestos', 'movimientos' => [], 'puntos' => 0, 'puntos_mov' => []], $u);
    return cta_fila($r['id']);
}

// Suma o resta puntos y deja el renglón en su historial
function pts_mover(array &$c, int $delta, string $tipo, string $detalle, array $u): void {
    $c['puntos'] = max(0, (int)($c['puntos'] ?? 0) + $delta);
    $h = is_array($c['puntos_mov'] ?? null) ? $c['puntos_mov'] : [];
    $h[] = ['fecha' => date('Y-m-d'), 'hora' => date('H:i'), 'tipo' => $tipo, 'puntos' => $delta, 'saldo' => $c['puntos'], 'detalle' => mb_substr($detalle, 0, 120),
            'por' => trim((string)($u['full_name'] ?? '')) ?: (string)($u['email'] ?? '')];
    $c['puntos_mov'] = array_slice($h, -300);
}

// Lo llama la venta (caja o autocobro) antes de registrar los pagos: valida el canje y devuelve el descuento
function pts_preparar_venta(array $p, float $total, array $u): array {
    $conf = pts_conf();
    $usar = max(0, (int)($p['puntos_usar'] ?? 0));
    $c = cta_buscar((string)($p['cuenta_id'] ?? ''), (string)($p['cliente_dni'] ?? ''), (string)($p['cuenta_nombre'] ?? ''));
    $desc = 0.0;
    if ($usar > 0) {
        if (!$conf['activo']) error_api('Los puntos no están activados');
        if (!$c) error_api('Elegí el cliente para usar sus puntos');
        if ($usar > (int)($c['puntos'] ?? 0)) error_api('El cliente tiene ' . (int)($c['puntos'] ?? 0) . ' puntos, no alcanza para usar ' . $usar);
        if ($usar < $conf['minimo']) error_api('Se pueden usar a partir de ' . $conf['minimo'] . ' puntos');
        $desc = round(min($usar * $conf['valor'], $total), 2);
        $usar = (int)ceil($desc / max(0.01, $conf['valor'])); // si el descuento es mayor que la compra, se usan solo los puntos necesarios
    }
    return ['conf' => $conf, 'cuenta' => $c, 'usar' => $usar, 'descuento' => $desc];
}

// Después de cobrar: descuenta los usados y suma los ganados por lo que se pagó (lo fiado no suma hasta que se paga)
function pts_cerrar_venta(array $prep, array $p, float $pagado, string $ventaId, array $u): ?array {
    $conf = $prep['conf']; $c = $prep['cuenta'];
    if (!$conf['activo'] && !$prep['usar']) return null;
    if ($c) $c = cta_fila($c['id']) ?: $c; // se vuelve a leer: la misma venta pudo sumar fiado a esta cuenta
    if (!$c) {
        // Cliente nuevo: se le abre la cuenta (con DNI desde el autocobro, o con el nombre que escribió el cajero)
        $nombre = trim((string)($p['cuenta_nombre'] ?? ''));
        $dni = cta_dni((string)($p['cliente_dni'] ?? ''));
        if (mb_strlen($nombre) < 3 || cc_es_consumidor_final($nombre)) return null;
        $c = cta_buscar('', $dni, $nombre) ?: cta_crear($nombre, $dni, '', $u); // si en esta venta se le fió, la cuenta ya existe
    }
    $ganados = $conf['activo'] ? (int)floor($pagado / $conf['cada']) : 0;
    if ($prep['usar'] > 0) pts_mover($c, -$prep['usar'], 'canje', 'Descuento de ' . '$ ' . number_format($prep['descuento'], 0, ',', '.') . ' en la compra', $u);
    if ($ganados > 0) pts_mover($c, $ganados, 'suma', 'Compra de $ ' . number_format($pagado, 0, ',', '.'), $u);
    if (!$ganados && !$prep['usar']) return ['cuenta_id' => $c['id'], 'nombre' => $c['cliente_nombre'] ?? '', 'ganados' => 0, 'usados' => 0, 'total' => (int)($c['puntos'] ?? 0)];
    cta_guardar($c);
    return ['cuenta_id' => $c['id'], 'nombre' => $c['cliente_nombre'] ?? '', 'ganados' => $ganados, 'usados' => $prep['usar'], 'descuento' => $prep['descuento'], 'total' => (int)$c['puntos'], 'venta_id' => $ventaId];
}

// Al anular una venta: se devuelven los puntos usados y se sacan los ganados
function pts_anular_venta(array $lineaDatos, array $u): void {
    $id = (string)($lineaDatos['cuenta_id'] ?? '');
    if ($id === '' || !($c = cta_fila($id))) return;
    $g = (int)($lineaDatos['puntos_ganados'] ?? 0); $us = (int)($lineaDatos['puntos_usados'] ?? 0);
    if (!$g && !$us) return;
    if ($us) pts_mover($c, $us, 'anulacion', 'Venta anulada: se devuelven los puntos usados', $u);
    if ($g) pts_mover($c, -$g, 'anulacion', 'Venta anulada: se descuentan los puntos que había sumado', $u);
    cta_guardar($c);
}

function cta_token(array &$c, bool $nuevo = false): string {
    if ($nuevo || !preg_match('/^[a-f0-9]{32}$/', (string)($c['token_cliente'] ?? ''))) $c['token_cliente'] = bin2hex(random_bytes(16));
    return $c['token_cliente'];
}

function cta_resumen(array $c): array {
    return ['id' => $c['id'], 'nombre' => (string)($c['cliente_nombre'] ?? ''), 'dni' => (string)($c['dni'] ?? ''), 'telefono' => (string)($c['telefono'] ?? ''),
            'saldo' => round((float)($c['saldo'] ?? 0), 2), 'limite' => (float)($c['limite'] ?? 0), 'puntos' => (int)($c['puntos'] ?? 0)];
}

// ---- Página pública del cliente (sin sesión): solo con el link secreto
function cuenta_publica(string $token): void {
    if (!preg_match('/^[a-f0-9]{32}$/', $token)) { ip_falla('micuenta', 900); error_api('Link inválido', 404); }
    ip_frenar('micuenta', 15, 900);
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'CuentaCorriente' AND datos LIKE ?");
    $st->execute(['%' . $token . '%']);
    $c = null;
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (hash_equals((string)($d['token_cliente'] ?? ''), $token)) { $c = ['id' => $f['id']] + $d; break; } }
    if (!$c) { ip_falla('micuenta', 900); error_api('Este link ya no es válido. Pedile uno nuevo al comercio.', 404); }
    $cfg = db()->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetchColumn();
    $cfg = json_decode((string)$cfg, true) ?: [];
    $conf = pts_conf();
    $movs = array_map(fn($m) => array_intersect_key($m, array_flip(['fecha', 'hora', 'tipo', 'monto', 'saldo', 'detalle', 'medio', 'items'])),
        array_reverse(array_slice(is_array($c['movimientos'] ?? null) ? $c['movimientos'] : [], -150)));
    $pts = array_map(fn($m) => array_intersect_key($m, array_flip(['fecha', 'hora', 'tipo', 'puntos', 'saldo', 'detalle'])),
        array_reverse(array_slice(is_array($c['puntos_mov'] ?? null) ? $c['puntos_mov'] : [], -60)));
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    responder([
        'comercio' => ['nombre' => (string)($cfg['empresa_nombre'] ?? ''), 'direccion' => (string)($cfg['direccion'] ?? '')],
        'cliente' => (string)($c['cliente_nombre'] ?? ''), 'saldo' => round((float)($c['saldo'] ?? 0), 2), 'limite' => (float)($c['limite'] ?? 0),
        'movimientos' => $movs,
        'puntos' => $conf['activo'] || (int)($c['puntos'] ?? 0) > 0 ? ['total' => (int)($c['puntos'] ?? 0), 'valor' => $conf['valor'], 'cada' => $conf['cada'], 'minimo' => $conf['minimo'], 'movimientos' => $pts] : null,
    ]);
}

function funcion_cuentacliente(string $nombre, array $p, array $u): void {
    // Lista para la caja y la pantalla de clientes
    if ($nombre === 'ctaCliLista') {
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'CuentaCorriente'");
        $st->execute();
        $o = [];
        foreach ($st as $f) $o[] = cta_resumen(['id' => $f['id']] + (json_decode($f['datos'], true) ?: []));
        usort($o, fn($a, $b) => strcmp(rep_txt($a['nombre']), rep_txt($b['nombre'])));
        responder(['cuentas' => $o, 'puntos' => pts_conf()]);
    }

    if ($nombre === 'ctaCliPuntosConfig') {
        if (array_intersect_key($p, PTS_DEF)) {
            if (!es_admin($u)) error_api('Solo el dueño cambia los puntos', 403);
            $c = pts_conf();
            if (isset($p['activo'])) $c['activo'] = (bool)$p['activo'];
            if (isset($p['cada'])) { $v = (float)$p['cada']; if ($v < 1) error_api('El monto por punto tiene que ser mayor a 0'); $c['cada'] = $v; }
            if (isset($p['valor'])) { $v = (float)$p['valor']; if ($v < 0) error_api('Valor inválido'); $c['valor'] = $v; }
            if (isset($p['minimo'])) { $v = (int)$p['minimo']; if ($v < 1) error_api('El mínimo tiene que ser al menos 1'); $c['minimo'] = $v; }
            ajuste_guardar('puntos_conf', json_encode($c));
        }
        responder(pts_conf());
    }

    // Abrir cuenta a un cliente que todavía no fió (para que sume puntos o tenga su link)
    if ($nombre === 'ctaCliNueva') {
        $nom = trim((string)($p['nombre'] ?? ''));
        if (mb_strlen($nom) < 3) error_api('Poné el nombre y apellido');
        $dni = cta_dni((string)($p['dni'] ?? ''));
        if ($dni !== '' && strlen($dni) < 6) error_api('DNI inválido');
        if ($dni !== '' && ($y = cta_buscar('', $dni)) && cta_dni((string)($y['dni'] ?? '')) === $dni) error_api('Ese DNI ya tiene cuenta: ' . ($y['cliente_nombre'] ?? ''));
        if (($y = cta_buscar('', '', $nom))) error_api('Ya hay una cuenta con ese nombre');
        $c = cta_crear($nom, $dni, (string)($p['telefono'] ?? ''), $u);
        responder(['ok' => true, 'cuenta' => cta_resumen($c)]);
    }

    $c = cta_fila((string)($p['id'] ?? ''));
    if (!$c) error_api('No se encontró la cuenta del cliente', 404);

    // Link para que el cliente vea su cuenta. "nuevo" anula el anterior (si se lo pasó a otra persona).
    if ($nombre === 'ctaCliLink') {
        $nuevo = !empty($p['nuevo']);
        if ($nuevo && !es_admin($u)) error_api('Solo el dueño puede cambiar el link', 403);
        $tenia = (string)($c['token_cliente'] ?? '');
        $t = cta_token($c, $nuevo);
        if ($t !== $tenia) cta_guardar($c);
        responder(['ok' => true, 'ruta' => '/mi-cuenta?t=' . $t, 'telefono' => (string)($c['telefono'] ?? ''), 'nombre' => (string)($c['cliente_nombre'] ?? '')]);
    }

    // Datos del cliente: DNI, teléfono y límite de fiado (el límite solo el dueño)
    if ($nombre === 'ctaCliDatos') {
        if (isset($p['dni'])) {
            $dni = cta_dni((string)$p['dni']);
            if ($dni !== '' && strlen($dni) < 6) error_api('DNI inválido');
            if ($dni !== '' && ($y = cta_buscar('', $dni)) && $y['id'] !== $c['id'] && cta_dni((string)($y['dni'] ?? '')) === $dni) error_api('Ese DNI ya es de ' . ($y['cliente_nombre'] ?? 'otro cliente'));
            $c['dni'] = $dni;
        }
        if (isset($p['telefono'])) $c['telefono'] = trim(mb_substr((string)$p['telefono'], 0, 30));
        if (isset($p['limite'])) {
            if (!es_admin($u)) error_api('Solo el dueño pone el límite de fiado', 403);
            $c['limite'] = max(0, round((float)$p['limite'], 2));
        }
        cta_guardar($c);
        responder(['ok' => true, 'cuenta' => cta_resumen($c)]);
    }

    if ($nombre === 'ctaCliPuntosAjuste') {
        if (!es_admin($u)) error_api('Solo el dueño puede corregir puntos', 403);
        $d = (int)($p['puntos'] ?? 0);
        if (!$d) error_api('Poné cuántos puntos sumar o restar');
        $motivo = trim((string)($p['motivo'] ?? ''));
        if ($motivo === '') error_api('Escribí el motivo');
        if ((int)($c['puntos'] ?? 0) + $d < 0) error_api('No puede quedar en negativo');
        pts_mover($c, $d, 'ajuste', $motivo, $u);
        cta_guardar($c);
        responder(['ok' => true, 'cuenta' => cta_resumen($c), 'movimientos' => array_reverse($c['puntos_mov'])]);
    }

    if ($nombre === 'ctaCliPuntosHistorial') {
        responder(['movimientos' => array_reverse(is_array($c['puntos_mov'] ?? null) ? $c['puntos_mov'] : [])]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
