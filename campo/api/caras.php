<?php
// ============================================================
//  Infinosky Super — Clientes habilitados para el autocobro por reconocimiento facial
//  No se guardan fotos: solo la "firma" numérica de la cara (128 números por muestra),
//  que no se puede volver a convertir en imagen. La comparación se hace acá, en el servidor:
//  las firmas nunca salen hacia las pantallas.
//  La entidad ClienteCara NO está en ENTIDADES, así que la API general no la puede leer.
// ============================================================

require_once __DIR__ . '/ia.php';  // ajuste_leer / ajuste_guardar

const CARA_UMBRAL = 0.50;     // distancia máxima para aceptar (más chico = más exigente)
const CARA_MARGEN = 0.06;     // diferencia mínima con el segundo más parecido; si no, pide los 3 números del DNI

function cara_vector($v): ?array {
    if (!is_array($v) || count($v) !== 128) return null;
    $o = [];
    foreach ($v as $x) { if (!is_numeric($x)) return null; $o[] = round((float)$x, 5); }
    return $o;
}

function cara_distancia(array $a, array $b): float {
    $s = 0.0;
    for ($i = 0; $i < 128; $i++) { $d = $a[$i] - $b[$i]; $s += $d * $d; }
    return sqrt($s);
}

function cara_secreto(): string {
    $s = ajuste_leer('cara_secreto');
    if (!$s) { $s = bin2hex(random_bytes(32)); ajuste_guardar('cara_secreto', $s); }
    return $s;
}

// Pase firmado que dura 15 minutos: con esto el autocobro puede crear el cobro a nombre del cliente
function cara_pase(string $id): string {
    $exp = time() + 900;
    return $id . '.' . $exp . '.' . hash_hmac('sha256', $id . '.' . $exp, cara_secreto());
}
function cara_pase_valido(string $pase): ?array {
    $p = explode('.', $pase);
    if (count($p) !== 3 || (int)$p[1] < time()) return null;
    if (!hash_equals(hash_hmac('sha256', $p[0] . '.' . $p[1], cara_secreto()), $p[2])) return null;
    $f = obtener_fila('ClienteCara', $p[0]);
    if (!$f) return null;
    $d = json_decode($f['datos'], true) ?: [];
    if (($d['estado'] ?? '') !== 'habilitado') return null;
    return ['id' => $f['id']] + $d;
}

function cara_todos(): array {
    $st = db()->prepare("SELECT id, datos, created_date FROM nf_registros WHERE entidad = 'ClienteCara'");
    $st->execute();
    $o = [];
    foreach ($st as $f) $o[] = ['id' => $f['id'], 'creado' => $f['created_date']] + (json_decode($f['datos'], true) ?: []);
    return $o;
}

function cara_guardar_datos(string $id, array $d): void {
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
}

function funcion_caras(string $nombre, array $p, array $u): void {
    // ---- Configuración: ¿el autocobro pide la cara?
    if ($nombre === 'caraConfig') {
        if (array_key_exists('activo', $p)) {
            if (!es_admin($u)) error_api('Solo el dueño puede cambiar esto', 403);
            ajuste_guardar('autocobro_cara', !empty($p['activo']) ? '1' : '0');
        }
        responder(['activo' => ajuste_leer('autocobro_cara') === '1']);
    }

    // ---- Lista de clientes (sin las firmas)
    if ($nombre === 'caraClientes') {
        $o = array_map(fn($c) => [
            'id' => $c['id'], 'nombre' => $c['nombre'] ?? '', 'dni' => $c['dni'] ?? '', 'telefono' => $c['telefono'] ?? '',
            'estado' => $c['estado'] ?? 'pendiente', 'muestras' => count($c['muestras'] ?? []), 'usos' => (int)($c['usos'] ?? 0),
            'ultimo_uso' => $c['ultimo_uso'] ?? null, 'consentimiento' => $c['consentimiento'] ?? null, 'alta_por' => $c['alta_por'] ?? '', 'creado' => $c['creado'],
        ], cara_todos());
        usort($o, fn($a, $b) => strcmp($b['creado'], $a['creado']));
        responder(['clientes' => $o]);
    }

    // ---- Alta (o nuevas muestras de la cara). Si la hace un empleado queda pendiente hasta que el dueño la apruebe.
    if ($nombre === 'caraAlta') {
        $nom = trim(mb_substr((string)($p['nombre'] ?? ''), 0, 80));
        $dni = preg_replace('/\D/', '', (string)($p['dni'] ?? ''));
        if (mb_strlen($nom) < 3) error_api('Falta el nombre y apellido');
        if (strlen($dni) < 7 || strlen($dni) > 8) error_api('El DNI tiene que tener 7 u 8 números');
        if (empty($p['consiente'])) error_api('El cliente tiene que aceptar el uso de su cara para identificarlo');
        $muestras = array_values(array_filter(array_map('cara_vector', array_slice((array)($p['muestras'] ?? []), 0, 5))));
        if (count($muestras) < 3) error_api('Faltan muestras de la cara. Volvé a tomarlas.');
        // las muestras tienen que ser de la misma persona
        foreach ($muestras as $m) if (cara_distancia($m, $muestras[0]) > 0.55) error_api('Las muestras no parecen de la misma persona. Que mire de frente y repetí.');
        // y no puede ser alguien que ya está cargado con otro DNI
        foreach (cara_todos() as $c) {
            if (($c['dni'] ?? '') === $dni) continue;
            foreach ($c['muestras'] ?? [] as $m) if (cara_distancia($m, $muestras[0]) < 0.42) error_api('Esa cara ya está cargada a nombre de ' . ($c['nombre'] ?? 'otro cliente') . '.');
        }
        $existe = null;
        foreach (cara_todos() as $c) if (($c['dni'] ?? '') === $dni) { $existe = $c; break; }
        $d = [
            'nombre' => $nom, 'dni' => $dni, 'telefono' => preg_replace('/[^\d+ ]/', '', (string)($p['telefono'] ?? '')),
            'muestras' => $muestras, 'estado' => es_admin($u) ? 'habilitado' : 'pendiente',
            'consentimiento' => date('c'), 'consentimiento_texto' => 'Acepto que el comercio guarde una firma numérica de mi cara (no una foto) solo para identificarme en el autocobro. Puedo pedir que la borren cuando quiera.',
            'alta_por' => (string)($u['full_name'] ?? $u['email'] ?? ''),
            'usos' => (int)($existe['usos'] ?? 0), 'ultimo_uso' => $existe['ultimo_uso'] ?? null,
        ];
        if ($existe) { if (!es_admin($u)) $d['estado'] = $existe['estado'] ?? 'pendiente'; cara_guardar_datos($existe['id'], $d); $id = $existe['id']; }
        else $id = crear('ClienteCara', $d, $u)['id'];
        responder(['ok' => true, 'id' => $id, 'estado' => $d['estado']]);
    }

    // ---- Habilitar / suspender / borrar (solo el dueño)
    if ($nombre === 'caraEstado' || $nombre === 'caraBorrar') {
        if (!es_admin($u)) error_api('Solo el dueño puede hacer esto', 403);
        $f = obtener_fila('ClienteCara', (string)($p['id'] ?? ''));
        if (!$f) error_api('Cliente no encontrado', 404);
        if ($nombre === 'caraBorrar') {
            db()->prepare('DELETE FROM nf_registros WHERE id = ?')->execute([$f['id']]); // se borra de verdad: es un dato biométrico
            responder(['ok' => true]);
        }
        $d = json_decode($f['datos'], true) ?: [];
        $d['estado'] = ($p['estado'] ?? '') === 'habilitado' ? 'habilitado' : 'suspendido';
        cara_guardar_datos($f['id'], $d);
        responder(['ok' => true, 'estado' => $d['estado']]);
    }

    // ---- Identificar en el autocobro: llega la firma de la cara (y, si hizo falta, los últimos 3 números del DNI)
    if ($nombre === 'caraIdentificar') {
        $v = cara_vector($p['descriptor'] ?? null);
        if (!$v) error_api('No se pudo leer la cara');
        $dni3 = preg_replace('/\D/', '', (string)($p['dni3'] ?? ''));
        $cands = [];
        foreach (cara_todos() as $c) {
            // se compara contra TODOS (también suspendidos y pendientes): si el más parecido no está habilitado,
            // no entra, aunque se parezca a otro cliente que sí lo está
            if (empty($c['muestras'])) continue;
            if ($dni3 !== '' && substr((string)($c['dni'] ?? ''), -3) !== $dni3) continue;
            $best = 9.0;
            foreach ($c['muestras'] as $m) $best = min($best, cara_distancia($v, $m));
            $cands[] = ['c' => $c, 'dist' => $best];
        }
        usort($cands, fn($a, $b) => $a['dist'] <=> $b['dist']);
        $uno = $cands[0] ?? null; $dos = $cands[1] ?? null;
        if (!$uno || $uno['dist'] > CARA_UMBRAL) {
            if ($dni3 !== '') { sleep(1); }
            responder(['resultado' => 'no']);
        }
        if (($uno['c']['estado'] ?? '') !== 'habilitado') responder(['resultado' => 'no']);
        if ($dni3 === '' && $dos && $dos['dist'] - $uno['dist'] < CARA_MARGEN) responder(['resultado' => 'dudoso']);
        $c = $uno['c'];
        $d = $c; unset($d['id'], $d['creado']);
        $d['usos'] = (int)($d['usos'] ?? 0) + 1; $d['ultimo_uso'] = date('c');
        cara_guardar_datos($c['id'], $d);
        $partes = preg_split('/\s+/', trim($c['nombre']));
        responder(['resultado' => 'ok', 'pase' => cara_pase($c['id']), 'nombre' => $partes[0] ?? $c['nombre'], 'distancia' => round($uno['dist'], 3)]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
