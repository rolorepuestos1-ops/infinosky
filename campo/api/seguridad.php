<?php
// ============================================================
//  Infinosky Super — Seguridad del autocobro (opcional, lo activa el dueño)
//  1) Foto de cada compra: al pagar, la cámara de control saca una foto de lo que se embolsó.
//  2) Revisión con IA: compara la foto con el ticket y marca la compra si ve productos de más.
//  3) Aviso de producto sin escanear: lo maneja la pantalla del autocobro (solo cuenta los avisos acá).
//  Las fotos se guardan FUERA de la carpeta pública y solo el dueño las puede ver.
// ============================================================

require_once __DIR__ . '/ia.php';

function seg_conf(): array {
    return ['foto' => ajuste_leer('seg_foto') === '1', 'ia' => ajuste_leer('seg_ia') === '1', 'aviso' => ajuste_leer('seg_aviso') === '1'];
}

function seg_dir(): string {
    foreach ([dirname(preg_replace('/^sqlite:/', '', (string)($GLOBALS['CFG']['dsn'] ?? ''))) . '/fotos-autocobro', dirname(__DIR__, 3) . '/infinosky-super-datos/fotos-autocobro', dirname(__DIR__) . '/.datos/fotos-autocobro'] as $d) {
        if (is_dir($d) || @mkdir($d, 0750, true)) {
            if (!is_file($d . '/.htaccess')) @file_put_contents($d . '/.htaccess', "Require all denied\n");
            return $d;
        }
    }
    error_api('No se pudo guardar la foto en el servidor', 500);
}

function seg_registro(string $oid): ?array {
    $oid = preg_replace('/[^A-Za-z0-9_\-]/', '', $oid);
    if ($oid === '') return null;
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Autocobro' AND datos LIKE ?");
    $st->execute(['%' . $oid . '%']);
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['order_id'] ?? '') === $oid) return ['id' => $f['id'], 'd' => $d]; }
    return null;
}

function seg_guardar(array $reg, array $cambios): void {
    $d = array_merge($reg['d'], $cambios);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $reg['id']]);
}

function funcion_seguridad(string $nombre, array $p, array $u): void {
    if ($nombre === 'segConfig') {
        if (array_intersect(['foto', 'ia', 'aviso'], array_keys($p))) {
            if (!es_admin($u)) error_api('Solo el dueño puede cambiar esto', 403);
            foreach (['foto', 'ia', 'aviso'] as $k) if (array_key_exists($k, $p)) ajuste_guardar('seg_' . $k, !empty($p[$k]) ? '1' : '0');
            if (!empty($p['ia']) && ia_clave() === '') error_api('Para la revisión con IA primero hay que activar la IA en Configuración.');
        }
        responder(seg_conf() + ['ia_disponible' => ia_clave() !== '']);
    }

    // ---- La pantalla del autocobro manda la foto del momento del pago (y cuántos avisos hubo)
    if ($nombre === 'segFoto') {
        $reg = seg_registro((string)($p['order_id'] ?? ''));
        if (!$reg) error_api('Cobro no encontrado', 404);
        $cambios = ['avisos_sin_escanear' => max(0, min(99, (int)($p['avisos'] ?? 0)))];
        $img = (string)($p['imagen'] ?? '');
        if ($img !== '' && seg_conf()['foto']) {
            if (!preg_match('#^data:image/jpeg;base64,([A-Za-z0-9+/=]+)$#', $img, $m)) error_api('Foto inválida');
            $bin = base64_decode($m[1], true);
            if ($bin === false || strlen($bin) > 2000000 || substr($bin, 0, 2) !== "\xFF\xD8") error_api('Foto inválida');
            $archivo = 'AC-' . $reg['id'] . '.jpg';
            file_put_contents(seg_dir() . '/' . $archivo, $bin);
            // las fotos se guardan 60 días y después se borran solas
            if (random_int(1, 40) === 1) foreach (glob(seg_dir() . '/AC-*.jpg') ?: [] as $f) if (filemtime($f) < time() - 60 * 86400) @unlink($f);
            $cambios['foto'] = $archivo;
            $cambios['revision'] = ['estado' => seg_conf()['ia'] ? 'pendiente' : 'sin_ia'];
        }
        seg_guardar($reg, $cambios);
        responder(['ok' => true]);
    }

    // ---- Revisión con IA (se llama cuando el pago se aprueba). Sigue aunque la pantalla pase a otro cliente.
    if ($nombre === 'segRevisar') {
        ignore_user_abort(true); @set_time_limit(120);
        $reg = seg_registro((string)($p['order_id'] ?? ''));
        if (!$reg || empty($reg['d']['foto'])) responder(['ok' => false]);
        if (!seg_conf()['ia'] || ia_clave() === '') responder(['ok' => false]);
        if (($reg['d']['revision']['estado'] ?? '') !== 'pendiente') responder(['ok' => true, 'revision' => $reg['d']['revision'] ?? null]);
        $ruta = seg_dir() . '/' . basename((string)$reg['d']['foto']);
        if (!is_file($ruta)) responder(['ok' => false]);
        $ticket = [];
        foreach ((array)($reg['d']['lineas'] ?? []) as $l) $ticket[] = '- ' . ($l['nombre'] ?? 'producto') . ' × ' . rtrim(rtrim(number_format((float)$l['cantidad'], 3, '.', ''), '0'), '.');
        try {
            $txt = ia_pedir('Sos el control de seguridad de un autocobro de supermercado en Argentina. Respondés ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después.', [['role' => 'user', 'content' => [['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => 'image/jpeg', 'data' => base64_encode(file_get_contents($ruta))]], ['type' => 'text', 'text' => 'Esta foto la sacó la cámara de control de un autocobro de supermercado, en el momento en que el cliente pagó. Muestra la zona donde se escanean y embolsan los productos.
Lo que el cliente escaneó y pagó (ticket):
' . implode("\n", $ticket) . '

Tarea: contá los productos que se ven en la foto y compará con el ticket. Buscá productos visibles que NO estén en el ticket o cantidades mayores a las pagadas. Ignorá bolsas vacías, carteras, celulares, billeteras, llaves, el lector y objetos que no son mercadería. Si algo no se distingue bien, no lo marques: solo marcá diferencias claras.
Respondé este JSON:
{"coincide": true o false, "productos_vistos": ["…"], "diferencias": ["producto que se ve y no está pagado, con cantidad estimada"], "confianza": "alta" | "media" | "baja", "observacion": "una frase corta en español"}']]]], 900);
            $ini = strpos($txt, '{'); $fin = strrpos($txt, '}');
            $r = ($ini !== false && $fin !== false) ? json_decode(substr($txt, $ini, $fin - $ini + 1), true) : null;
            if (!is_array($r)) throw new RuntimeException('respuesta inválida');
            $dif = array_values(array_filter(array_map('strval', (array)($r['diferencias'] ?? []))));
            $marcar = (($r['coincide'] ?? true) === false || $dif) && ($r['confianza'] ?? 'media') !== 'baja';
            $rev = ['estado' => $marcar ? 'revisar' : 'ok', 'diferencias' => array_slice($dif, 0, 10),
                    'vistos' => array_slice(array_map('strval', (array)($r['productos_vistos'] ?? [])), 0, 30),
                    'confianza' => (string)($r['confianza'] ?? ''), 'observacion' => mb_substr((string)($r['observacion'] ?? ''), 0, 200), 'fecha' => date('c')];
        } catch (Throwable $e) {
            $rev = ['estado' => 'error', 'observacion' => 'No se pudo revisar con IA', 'fecha' => date('c')];
        }
        seg_guardar(seg_registro((string)$p['order_id']) ?? $reg, ['revision' => $rev]);
        responder(['ok' => true, 'revision' => $rev]);
    }

    // ---- Panel del dueño
    if ($nombre === 'segLista') {
        if (!es_admin($u)) error_api('Solo el dueño puede ver esto', 403);
        $dias = max(1, min(90, (int)($p['dias'] ?? 7)));
        $desde = date('Y-m-d', strtotime("-$dias days"));
        $st = db()->prepare("SELECT id, datos, created_date FROM nf_registros WHERE entidad = 'Autocobro' AND created_date >= ? ORDER BY created_date DESC LIMIT 500");
        $st->execute([$desde]);
        $o = []; $resumen = ['compras' => 0, 'revisar' => 0, 'avisos' => 0];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            if (($d['estado'] ?? '') !== 'pagado') continue;
            $rev = $d['revision'] ?? null;
            $resumen['compras']++;
            $resumen['avisos'] += (int)($d['avisos_sin_escanear'] ?? 0);
            $pendRev = ($rev['estado'] ?? '') === 'revisar' && empty($d['revisado']);
            if ($pendRev) $resumen['revisar']++;
            if (!empty($p['solo_revisar']) && !$pendRev && (int)($d['avisos_sin_escanear'] ?? 0) === 0) continue;
            $o[] = ['order_id' => $d['order_id'] ?? '', 'fecha' => $f['created_date'], 'total' => $d['total'] ?? 0, 'cliente' => $d['cliente_nombre'] ?? '',
                    'lineas' => array_map(fn($l) => ['nombre' => $l['nombre'] ?? 'producto', 'cantidad' => $l['cantidad'] ?? 0], (array)($d['lineas'] ?? [])),
                    'foto' => !empty($d['foto']), 'avisos' => (int)($d['avisos_sin_escanear'] ?? 0), 'revision' => $rev, 'revisado' => $d['revisado'] ?? null];
        }
        responder(['compras' => array_slice($o, 0, 200), 'resumen' => $resumen]);
    }

    if ($nombre === 'segFotoVer') {
        if (!es_admin($u)) error_api('Solo el dueño puede ver las fotos', 403);
        $reg = seg_registro((string)($p['order_id'] ?? ''));
        if (!$reg || empty($reg['d']['foto'])) error_api('Esta compra no tiene foto', 404);
        $ruta = seg_dir() . '/' . basename((string)$reg['d']['foto']);
        if (!is_file($ruta)) error_api('La foto ya no está', 404);
        responder(['imagen' => 'data:image/jpeg;base64,' . base64_encode(file_get_contents($ruta))]);
    }

    if ($nombre === 'segMarcar') {
        if (!es_admin($u)) error_api('Solo el dueño puede hacer esto', 403);
        $reg = seg_registro((string)($p['order_id'] ?? ''));
        if (!$reg) error_api('Compra no encontrada', 404);
        seg_guardar($reg, ['revisado' => ['estado' => ($p['estado'] ?? '') === 'problema' ? 'problema' : 'ok', 'nota' => mb_substr((string)($p['nota'] ?? ''), 0, 200), 'por' => (string)($u['full_name'] ?? ''), 'fecha' => date('c')]]);
        responder(['ok' => true]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
