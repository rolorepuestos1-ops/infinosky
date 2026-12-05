<?php
// ============================================================
//  Clientes del mostrador: sus autos (patente, chasis, motor)
//  y todo su historial (ventas, presupuestos, encargues).
//  Se va armando solo con cada presupuesto, encargue o venta.
// ============================================================

// teléfono: se comparan los últimos 7 números (así "0341 15 555-9876" y "3415559876" son el mismo)
function cli_tel(string $t): string { $d = preg_replace('/\D/', '', $t); return strlen($d) >= 7 ? substr($d, -7) : ''; }
function cli_dni(string $d): string { return preg_replace('/\D/', '', $d); }
function cli_pat(string $p): string { return strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $p)); }
function cli_nombre(array $c): string { return trim(($c['nombre'] ?? '') . ' ' . ($c['apellido'] ?? '')); }

function cli_todos(string $entidad, int $max = 20000): array {
    $st = db()->prepare('SELECT id, datos, created_date FROM nf_registros WHERE entidad = ? ORDER BY created_date DESC LIMIT ' . (int)$max);
    $st->execute([$entidad]);
    $out = [];
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $d['created_date'] = $f['created_date']; $out[] = $d; }
    return $out;
}

// Busca el cliente por DNI, teléfono o nombre completo; si no existe, lo crea
function cliente_asegurar(string $nombre, string $tel, string $dni, array $u): ?string {
    $nombre = trim(preg_replace('/\s+/', ' ', $nombre));
    $t8 = cli_tel($tel); $dn = cli_dni($dni); $nn = rep_txt($nombre);
    if ($nn === '' && $t8 === '' && $dn === '') return null;
    foreach (cli_todos('Cliente') as $c) {
        if ($dn !== '' && strlen($dn) >= 7 && cli_dni((string)($c['dni_cuit'] ?? '')) === $dn) return $c['id'];
        if ($t8 !== '' && cli_tel((string)($c['telefono'] ?? '')) === $t8) return $c['id'];
        if ($nn !== '' && str_contains($nn, ' ') && rep_txt(cli_nombre($c)) === $nn) return $c['id'];
    }
    // un solo nombre suelto y sin teléfono ni DNI es muy poco para crear un cliente
    if ($t8 === '' && $dn === '' && !str_contains($nn, ' ')) return null;
    $partes = explode(' ', $nombre, 2);
    $nuevo = crear('Cliente', ['nombre' => $partes[0] ?: 'Cliente', 'apellido' => $partes[1] ?? '', 'telefono' => trim($tel), 'dni_cuit' => trim($dni),
        'direccion' => '', 'negocio' => 'repuestos', 'origen' => 'mostrador'], $u);
    return $nuevo['id'] ?? null;
}

// Auto del cliente: se reconoce por chasis o patente; si ya está, se completan los datos que faltaban
function vehiculo_asegurar(string $clienteId, array $v, array $u): ?string {
    $ch = cli_pat((string)($v['chasis'] ?? '')); $pa = cli_pat((string)($v['patente'] ?? ''));
    if ($ch === '' && $pa === '') return null;
    $campos = ['patente', 'chasis', 'motor', 'marca', 'modelo', 'anio', 'version', 'tipo', 'color', 'nota'];
    foreach (cli_todos('VehiculoCliente') as $x) {
        $mismo = ($ch !== '' && cli_pat((string)($x['chasis'] ?? '')) === $ch) || ($pa !== '' && cli_pat((string)($x['patente'] ?? '')) === $pa);
        if (!$mismo) continue;
        $cambios = [];
        foreach ($campos as $k) if (trim((string)($v[$k] ?? '')) !== '' && trim((string)($x[$k] ?? '')) === '') $cambios[$k] = trim((string)$v[$k]);
        if (($x['cliente_id'] ?? '') === '' ) $cambios['cliente_id'] = $clienteId;
        if ($cambios) actualizar('VehiculoCliente', $x['id'], $cambios, $u);
        return $x['id'];
    }
    $d = ['cliente_id' => $clienteId];
    foreach ($campos as $k) $d[$k] = trim((string)($v[$k] ?? ''));
    $d['patente'] = cli_pat($d['patente']); $d['chasis'] = cli_pat($d['chasis']);
    return crear('VehiculoCliente', $d, $u)['id'] ?? null;
}

// Auto del cliente que solo se conoce por cómo se escribió (sin patente ni chasis): no se repite
function vehiculo_por_texto(string $clienteId, array $v, string $texto, array $u): ?string {
    require_once __DIR__ . '/repidx.php';
    $partes = trim(implode(' ', array_filter([trim((string)$v['marca']), trim((string)$v['modelo']), trim((string)$v['anio'])])));
    $txt = $partes !== '' ? $partes : trim($texto);
    $clave = rep_txt($txt);
    if (strlen($clave) < 3) return null;
    foreach (cli_todos('VehiculoCliente') as $x) {
        if ((string)($x['cliente_id'] ?? '') !== $clienteId) continue;
        $tx = rep_txt(implode(' ', array_filter([$x['marca'] ?? '', $x['modelo'] ?? '', $x['anio'] ?? ''])));
        if ($tx === $clave) return $x['id'];
    }
    $d = ['cliente_id' => $clienteId, 'patente' => '', 'chasis' => '', 'motor' => trim((string)($v['motor'] ?? ''))];
    if ($partes !== '') { $d['marca'] = trim((string)$v['marca']); $d['modelo'] = trim((string)$v['modelo']); $d['anio'] = trim((string)$v['anio']); }
    else {
        // "Nissan note 2016" → marca Nissan, modelo Note, año 2016
        $anio = preg_match('/\b(19[5-9]\d|20[0-3]\d)\b/', $txt, $m) ? $m[1] : '';
        $resto = trim(preg_replace('/\s+/', ' ', str_replace($anio, '', $txt)));
        $pal = explode(' ', $resto, 2);
        $d['marca'] = mb_convert_case($pal[0] ?? '', MB_CASE_TITLE); $d['modelo'] = mb_convert_case($pal[1] ?? '', MB_CASE_TITLE); $d['anio'] = $anio;
    }
    return crear('VehiculoCliente', $d, $u)['id'] ?? null;
}

// Al guardar un presupuesto, encargue o venta del mostrador, queda vinculado al cliente (y a su auto)
function cli_vincular(string $entidad, array $datos, array $u): array {
    try {
        $nombre = (string)($datos['cliente'] ?? $datos['cliente_nombre'] ?? '');
        if (preg_match('/^\s*(consumidor\s*final|cf|c\.f\.)\s*$/i', $nombre) && empty($datos['telefono']) && empty($datos['cliente_dni'])) return $datos; // venta sin cliente
        $id = (string)($datos['cliente_id'] ?? '');
        if ($id === '') $id = (string)cliente_asegurar($nombre, (string)($datos['telefono'] ?? ''), (string)($datos['cliente_dni'] ?? ''), $u);
        if ($id === '') return $datos;
        $datos['cliente_id'] = $id;
        $v = ['patente' => $datos['patente'] ?? '', 'chasis' => $datos['chasis'] ?? '', 'motor' => $datos['motor'] ?? '',
              'marca' => $datos['auto_marca'] ?? '', 'modelo' => $datos['auto_modelo'] ?? '', 'anio' => $datos['auto_anio'] ?? ''];
        if (empty($datos['vehiculo_cliente_id']) && ($v['patente'] !== '' || $v['chasis'] !== '')) {
            $vid = vehiculo_asegurar($id, $v, $u);
            if ($vid) $datos['vehiculo_cliente_id'] = $vid;
        }
        // Sin patente ni chasis pero con el auto escrito ("Nissan Note 2016"): igual queda en la ficha del cliente
        elseif (empty($datos['vehiculo_cliente_id'])) {
            $vid = vehiculo_por_texto($id, $v, (string)($datos['vehiculo'] ?? ''), $u);
            if ($vid) $datos['vehiculo_cliente_id'] = $vid;
        }
    } catch (Throwable $e) { /* nunca frena el guardado */ }
    return $datos;
}

function cli_vehiculo_publico(array $v): array {
    return array_intersect_key($v, array_flip(['id', 'cliente_id', 'patente', 'chasis', 'motor', 'marca', 'modelo', 'anio', 'version', 'tipo', 'color', 'nota', 'origen']));
}

function funcion_clientes(string $nombre, array $p, array $u): void {
    // Buscar por nombre, teléfono, DNI, patente, chasis o número de motor
    if ($nombre === 'stockClientesBuscar') {
        $q = trim((string)($p['q'] ?? ''));
        $qt = array_values(array_filter(explode(' ', rep_txt($q)), fn($w) => strlen($w) >= 2));
        $qc = cli_pat($q);
        $vehs = cli_todos('VehiculoCliente');
        $porCli = [];
        foreach ($vehs as $v) $porCli[(string)($v['cliente_id'] ?? '')][] = cli_vehiculo_publico($v);
        $res = [];
        foreach (cli_todos('Cliente') as $c) {
            $vs = $porCli[$c['id']] ?? [];
            $pts = 0;
            if ($q === '') $pts = 1;
            else {
                $txt = ' ' . rep_txt(cli_nombre($c) . ' ' . ($c['telefono'] ?? '') . ' ' . ($c['dni_cuit'] ?? '')) . ' ';
                $hits = 0; foreach ($qt as $w) if (str_contains($txt, ' ' . $w)) $hits++;
                if ($qt && $hits === count($qt)) $pts = 2 + $hits;
                if (strlen($qc) >= 4) foreach ($vs as $v) {
                    foreach (['patente', 'chasis', 'motor'] as $k) { $val = cli_pat((string)($v[$k] ?? '')); if ($val !== '' && str_contains($val, $qc)) $pts = max($pts, $val === $qc ? 10 : 6); }
                }
                $tq = preg_replace('/\D/', '', $q);
                if (strlen($tq) >= 6 && str_contains(preg_replace('/\D/', '', (string)($c['telefono'] ?? '')), $tq)) $pts = max($pts, 8);
            }
            if ($pts > 0) $res[] = [$pts, ['id' => $c['id'], 'nombre' => cli_nombre($c), 'telefono' => $c['telefono'] ?? '', 'dni_cuit' => $c['dni_cuit'] ?? '', 'negocio' => $c['negocio'] ?? 'agencia', 'vehiculos' => $vs]];
            if ($q === '' && count($res) >= 30) break;
        }
        usort($res, fn($a, $b) => $b[0] <=> $a[0]);
        responder(['clientes' => array_map(fn($x) => $x[1], array_slice($res, 0, 20))]);
    }

    // Ficha del cliente: datos, autos e historial completo
    if ($nombre === 'stockClienteFicha') {
        $id = (string)($p['id'] ?? '');
        $f = obtener_fila('Cliente', $id);
        if (!$f) error_api('No encontré ese cliente', 404);
        $c = json_decode($f['datos'], true) ?: []; $c['id'] = $id;
        $vehs = array_values(array_map('cli_vehiculo_publico', array_filter(cli_todos('VehiculoCliente'), fn($v) => ($v['cliente_id'] ?? '') === $id)));
        $nn = rep_txt(cli_nombre($c)); $dn = cli_dni((string)($c['dni_cuit'] ?? ''));
        $hist = [];
        $deEl = fn(array $d) => ($d['cliente_id'] ?? '') === $id;
        foreach (cli_todos('SalidaRepuesto', 30000) as $s) {
            if (($s['tipo'] ?? '') !== 'venta_mostrador') continue;
            $es = $deEl($s) || ($dn !== '' && strlen($dn) >= 7 && cli_dni((string)($s['cliente_dni'] ?? '')) === $dn) || ($nn !== '' && str_contains($nn, ' ') && rep_txt((string)($s['cliente_nombre'] ?? '')) === $nn);
            if ($es) $hist[] = ['tipo' => 'venta', 'fecha' => $s['fecha'] ?? substr($s['created_date'], 0, 10), 'titulo' => ($s['cantidad'] ?? 1) . ' × ' . ($s['repuesto_nombre'] ?? ''), 'monto' => (float)($s['monto_total'] ?? 0), 'repuesto_id' => $s['repuesto_id'] ?? ''];
        }
        foreach (cli_todos('Presupuesto', 5000) as $s) if ($deEl($s)) $hist[] = ['tipo' => 'presupuesto', 'fecha' => substr($s['created_date'], 0, 10), 'titulo' => 'Presupuesto N° ' . str_pad((string)($s['numero'] ?? 0), 6, '0', STR_PAD_LEFT) . ' · ' . implode(', ', array_map(fn($i) => $i['descripcion'] ?? '', array_slice((array)($s['items'] ?? []), 0, 3))), 'monto' => (float)($s['total'] ?? 0), 'estado' => $s['estado'] ?? '', 'vehiculo' => $s['vehiculo'] ?? '', 'token' => $s['token'] ?? ''];
        foreach (cli_todos('Encargue', 5000) as $s) if ($deEl($s)) $hist[] = ['tipo' => 'encargue', 'fecha' => substr($s['created_date'], 0, 10), 'titulo' => (string)($s['texto'] ?? ''), 'estado' => $s['estado'] ?? '', 'vehiculo' => $s['vehiculo'] ?? ''];
        // autos que compró en la agencia
        foreach (cli_todos('Venta', 5000) as $s) {
            if (($s['cliente_id'] ?? '') !== $id) continue;
            $vf = !empty($s['vehiculo_id']) ? obtener_fila('Vehiculo', (string)$s['vehiculo_id']) : null;
            $vd = $vf ? (json_decode($vf['datos'], true) ?: []) : [];
            $hist[] = ['tipo' => 'auto', 'fecha' => $s['fecha'] ?? substr($s['created_date'], 0, 10), 'titulo' => 'Compró ' . trim(($vd['marca'] ?? '') . ' ' . ($vd['modelo'] ?? '') . ' ' . ($vd['anio'] ?? '')) . (!empty($vd['patente']) ? ' (' . $vd['patente'] . ')' : ''), 'monto' => ve_ganancias($u) ? (float)($s['precio_venta'] ?? 0) : null];
            if ($vd && !array_filter($vehs, fn($v) => cli_pat((string)($v['patente'] ?? '')) !== '' && cli_pat((string)$v['patente']) === cli_pat((string)($vd['patente'] ?? ''))))
                $vehs[] = ['id' => '', 'patente' => $vd['patente'] ?? '', 'chasis' => $vd['chasis'] ?? ($vd['numero_chasis'] ?? ''), 'motor' => $vd['motor'] ?? ($vd['numero_motor'] ?? ''), 'marca' => $vd['marca'] ?? '', 'modelo' => $vd['modelo'] ?? '', 'anio' => (string)($vd['anio'] ?? ''), 'origen' => 'Comprado en la agencia'];
        }
        usort($hist, fn($a, $b) => strcmp((string)$b['fecha'], (string)$a['fecha']));
        $gastado = array_sum(array_map(fn($h) => $h['tipo'] === 'venta' ? $h['monto'] : 0, $hist));
        responder(['cliente' => ['id' => $id, 'nombre' => cli_nombre($c), 'telefono' => $c['telefono'] ?? '', 'dni_cuit' => $c['dni_cuit'] ?? '', 'direccion' => $c['direccion'] ?? '', 'nota' => $c['nota'] ?? ''],
                   'vehiculos' => $vehs, 'historial' => array_slice($hist, 0, 300), 'total_repuestos' => $gastado]);
    }

    // Guardar o corregir un auto del cliente (a mano o con la foto de la cédula)
    if ($nombre === 'stockClienteVehiculo') {
        $cid = (string)($p['cliente_id'] ?? '');
        if (!obtener_fila('Cliente', $cid)) error_api('No encontré ese cliente', 404);
        $v = (array)($p['vehiculo'] ?? []);
        $d = ['cliente_id' => $cid];
        foreach (['patente', 'chasis', 'motor', 'marca', 'modelo', 'anio', 'version', 'tipo', 'color', 'nota'] as $k) $d[$k] = trim(mb_substr((string)($v[$k] ?? ''), 0, 80));
        $d['patente'] = cli_pat($d['patente']); $d['chasis'] = cli_pat($d['chasis']);
        if ($d['patente'] === '' && $d['chasis'] === '' && $d['modelo'] === '') error_api('Poné al menos la patente, el chasis o el modelo');
        $vid = (string)($v['id'] ?? '');
        if ($vid !== '' && obtener_fila('VehiculoCliente', $vid)) responder(['vehiculo' => cli_vehiculo_publico(actualizar('VehiculoCliente', $vid, $d, $u))]);
        // si ese chasis o patente ya estaba cargado (por ejemplo en otro cliente), se pasa a este
        foreach (cli_todos('VehiculoCliente') as $x) {
            if (($d['chasis'] !== '' && cli_pat((string)($x['chasis'] ?? '')) === $d['chasis']) || ($d['patente'] !== '' && cli_pat((string)($x['patente'] ?? '')) === $d['patente'])) {
                responder(['vehiculo' => cli_vehiculo_publico(actualizar('VehiculoCliente', $x['id'], array_filter($d, fn($y) => $y !== ''), $u))]);
            }
        }
        responder(['vehiculo' => cli_vehiculo_publico(crear('VehiculoCliente', $d, $u))]);
    }
}

// El teléfono se carga una sola vez: al guardar el cliente, su cuenta corriente (mismo nombre o vinculada) toma ese teléfono
function cli_nombre_norm(string $s): string {
    $s = mb_strtolower(trim($s));
    $s = strtr($s, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
    return trim(preg_replace('/\s+/', ' ', preg_replace('/[^a-z0-9 ]/', ' ', $s)));
}
function cli_telefono_a_cuentas(array $cli, array $u): void {
    try {
        $tel = trim((string)($cli['telefono'] ?? ''));
        $id = (string)($cli['id'] ?? '');
        if ($tel === '' || $id === '') return;
        $n = trim((string)($cli['nombre'] ?? '')); $a = trim((string)($cli['apellido'] ?? ''));
        $nombres = array_filter([cli_nombre_norm("$n $a"), cli_nombre_norm("$a $n")]);
        if (!$nombres) return;
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'CuentaCorriente'");
        $st->execute();
        foreach ($st->fetchAll() as $f) {
            $cc = json_decode($f['datos'], true) ?: [];
            $mismo = ($cc['cliente_id'] ?? '') === $id || in_array(cli_nombre_norm((string)($cc['cliente_nombre'] ?? '')), $nombres, true);
            if (!$mismo) continue;
            $cambios = [];
            if (trim((string)($cc['telefono'] ?? '')) !== $tel) $cambios['telefono'] = $tel;
            if (($cc['cliente_id'] ?? '') === '') $cambios['cliente_id'] = $id;
            if ($cambios) actualizar('CuentaCorriente', $f['id'], $cambios, $u);
        }
    } catch (Throwable $e) { /* nunca frena el guardado del cliente */ }
}
