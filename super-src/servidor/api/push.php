<?php
// ============================================================================
//  Avisos al celular (Web Push): llegan aunque la app esté cerrada.
//  Sin servicios pagos: el servidor firma y cifra cada aviso (VAPID + aes128gcm,
//  RFC 8291/8292) y lo entrega al servicio de notificaciones del teléfono.
// ============================================================================

require_once __DIR__ . '/ia.php';

const PUSH_PREFS = ['anotaciones' => 'Lo que anotan los demás', 'tareas' => 'Tareas (asignadas y terminadas)', 'vencimientos' => 'Vencimientos y avisos del día',
    'pedidos' => 'Pedidos nuevos para comprar', 'aprobaciones' => 'Compras para aprobar y aprobadas', 'mis_pedidos' => 'Cómo van mis pedidos',
    'mesas' => 'Mesas que llaman o piden desde la carta QR', 'pedidos_online' => 'Pedidos nuevos de la tienda online'];

// Bandeja de avisos de cada usuario (la campanita): queda guardado aunque no tenga las notificaciones activadas
function push_tabla(): void {
    static $hecho = false; if ($hecho) return;
    try { db()->query('SELECT id FROM nf_avisos LIMIT 1'); $hecho = true; return; } catch (Throwable $e) { /* falta */ }
    $mysql = db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    db()->exec('CREATE TABLE IF NOT EXISTS nf_avisos (id VARCHAR(32) PRIMARY KEY, usuario_id VARCHAR(64) NOT NULL, titulo VARCHAR(200), cuerpo ' . ($mysql ? 'TEXT' : 'TEXT') . ', url VARCHAR(300), etiqueta VARCHAR(40), creado VARCHAR(40), visto INTEGER DEFAULT 0)' . ($mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ''));
    try { db()->exec('CREATE INDEX nf_avisos_u ON nf_avisos (usuario_id, visto)'); } catch (Throwable $e) { }
    $hecho = true;
}
function push_guardar_bandeja(array $usuarios, string $pref, string $titulo, string $cuerpo, string $url): void {
    try {
        push_tabla();
        $st = db()->prepare('INSERT INTO nf_avisos (id, usuario_id, titulo, cuerpo, url, etiqueta, creado, visto) VALUES (?, ?, ?, ?, ?, ?, ?, 0)');
        foreach ($usuarios as $uid) $st->execute([bin2hex(random_bytes(12)), (string)$uid, mb_substr($titulo, 0, 200), mb_substr($cuerpo, 0, 500), mb_substr($url, 0, 300), $pref, date('c')]);
        if (random_int(1, 40) === 1) db()->prepare('DELETE FROM nf_avisos WHERE creado < ?')->execute([date('c', strtotime('-60 days'))]);
    } catch (Throwable $e) { }
}
function push_no_vistos(string $uid): int {
    try { push_tabla(); $st = db()->prepare('SELECT COUNT(*) FROM nf_avisos WHERE usuario_id = ? AND visto = 0'); $st->execute([$uid]); return (int)$st->fetchColumn(); } catch (Throwable $e) { return 0; }
}
// Qué avisos puede elegir cada usuario según el sistema
function push_prefs(array $u): array {
    $rub = function_exists('rubro_actual') ? rubro_actual() : (string)($GLOBALS['CFG']['rubro'] ?? '');
    if ($rub === 'gastro') return array_intersect_key(PUSH_PREFS, ['mesas' => 1]);
    if ($rub === 'super') return array_intersect_key(PUSH_PREFS, ['pedidos_online' => 1]);
    if ($rub === 'agro') return [];
    if ($rub === 'compras') {
        $comp = es_admin($u) || in_array($u['id'], (json_decode((string)ajuste_leer('compras_conf'), true) ?: [])['compradores'] ?? [], true);
        return array_intersect_key(PUSH_PREFS, array_flip($comp ? ['pedidos', 'aprobaciones', 'mis_pedidos'] : ['mis_pedidos']));
    }
    return array_intersect_key(PUSH_PREFS, array_flip(es_admin($u) ? ['anotaciones', 'tareas', 'vencimientos'] : ['tareas', 'vencimientos']));
}

function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function b64u_dec(string $s): string { return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4)); }

// Clave pública cruda (65 bytes) a una clave que entiende OpenSSL
function push_pem_publica(string $raw): string {
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}
function push_raw_publica($key): string {
    $d = openssl_pkey_get_details($key);
    return "\x04" . str_pad($d['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['ec']['y'], 32, "\0", STR_PAD_LEFT);
}
function push_nueva_clave() {
    $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    if (!$k) throw new RuntimeException('No se pudo crear la clave de avisos');
    return $k;
}

// Claves VAPID de esta instalación (se crean una sola vez)
function push_vapid(): array {
    $v = json_decode((string)ajuste_leer('push_vapid'), true);
    if (!empty($v['pub']) && !empty($v['priv'])) return $v;
    $k = push_nueva_clave();
    openssl_pkey_export($k, $pem);
    $v = ['pub' => b64u(push_raw_publica($k)), 'priv' => $pem];
    ajuste_guardar('push_vapid', json_encode($v));
    return $v;
}

// Firma ES256 en formato JWT (r||s de 32 bytes cada uno)
function push_jwt(string $aud, array $v): string {
    $h = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $c = b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => 'mailto:avisos@infinosky.com']));
    openssl_sign("$h.$c", $der, openssl_pkey_get_private($v['priv']), OPENSSL_ALGO_SHA256);
    // DER: 30 len 02 lenR R 02 lenS S
    $p = 2; if (ord($der[1]) & 0x80) $p += ord($der[1]) & 0x7f;
    $lr = ord($der[$p + 1]); $r = substr($der, $p + 2, $lr); $p += 2 + $lr;
    $ls = ord($der[$p + 1]); $s = substr($der, $p + 2, $ls);
    $fix = fn($x) => str_pad(ltrim($x, "\0"), 32, "\0", STR_PAD_LEFT);
    return "$h.$c." . b64u($fix($r) . $fix($s));
}

// Cifrado del mensaje para un teléfono (RFC 8291, aes128gcm)
function push_cifrar(string $texto, string $p256dh, string $auth): string {
    $ua = b64u_dec($p256dh); $au = b64u_dec($auth);
    if (strlen($ua) !== 65 || strlen($au) !== 16) throw new RuntimeException('Suscripción inválida');
    $eph = push_nueva_clave(); $as = push_raw_publica($eph);
    $ecdh = openssl_pkey_derive(openssl_pkey_get_public(push_pem_publica($ua)), $eph, 32);
    if ($ecdh === false) throw new RuntimeException('No se pudo cifrar el aviso');
    $ikm = hash_hkdf('sha256', $ecdh, 32, "WebPush: info\0" . $ua . $as, $au);
    $salt = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
    $ct = openssl_encrypt($texto . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    return $salt . pack('N', 4096) . chr(65) . $as . $ct . $tag;
}

// Entrega a un teléfono. Devuelve el código HTTP (404/410 = el teléfono ya no está suscripto)
function push_mandar(array $sub, array $msg): int {
    $v = push_vapid();
    $u = parse_url($sub['endpoint']);
    if (($u['scheme'] ?? '') !== 'https' || empty($u['host'])) return 400;
    $cuerpo = push_cifrar(json_encode($msg, JSON_UNESCAPED_UNICODE), $sub['p256dh'], $sub['auth']);
    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $cuerpo, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_TIMEOUT => 6,
        CURLOPT_HTTPHEADER => ['Content-Type: application/octet-stream', 'Content-Encoding: aes128gcm', 'TTL: 86400', 'Urgency: normal',
            'Authorization: vapid t=' . push_jwt($u['scheme'] . '://' . $u['host'] . (isset($u['port']) ? ':' . $u['port'] : ''), $v) . ', k=' . $v['pub']]]);
    curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return $code;
}

function push_subs(): array {
    $st = db()->query("SELECT id, datos FROM nf_registros WHERE entidad = 'PushSub'");
    $out = []; foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $out[] = $d; }
    return $out;
}

// Los avisos se mandan después de responder, para que la app no espere
function push_encolar(array $usuarios, string $pref, string $titulo, string $cuerpo, string $url = '/'): void {
    $usuarios = array_values(array_unique(array_filter(array_map('strval', $usuarios))));
    if (!$usuarios) return;
    push_guardar_bandeja($usuarios, $pref, $titulo, $cuerpo, $url);
    if (empty($GLOBALS['__push_cola'])) {
        $GLOBALS['__push_cola'] = [];
        register_shutdown_function(function () {
            if (function_exists('litespeed_finish_request')) @litespeed_finish_request();
            elseif (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
            push_vaciar();
        });
    }
    $GLOBALS['__push_cola'][] = [$usuarios, $pref, $titulo, $cuerpo, $url];
}
function push_vaciar(): int {
    $cola = $GLOBALS['__push_cola'] ?? []; $GLOBALS['__push_cola'] = [];
    if (!$cola) return 0;
    $n = 0;
    try {
        $subs = push_subs();
        foreach ($cola as [$usuarios, $pref, $titulo, $cuerpo, $url]) foreach ($subs as $s) {
            if (!in_array($s['usuario_id'] ?? '', $usuarios, true) || empty(($s['prefs'] ?? [])[$pref])) continue;
            try {
                $code = push_mandar($s, ['titulo' => $titulo, 'cuerpo' => $cuerpo, 'url' => $url, 'etiqueta' => $pref, 'n' => push_no_vistos((string)$s['usuario_id'])]);
                if ($code === 404 || $code === 410) db()->prepare("DELETE FROM nf_registros WHERE id = ? AND entidad = 'PushSub'")->execute([$s['id']]);
                elseif ($code >= 200 && $code < 300) $n++;
            } catch (Throwable $e) { }
        }
    } catch (Throwable $e) { }
    return $n;
}

function push_admins(): array { return db()->query("SELECT id FROM nf_usuarios WHERE role = 'admin' AND estado = 'activo'")->fetchAll(PDO::FETCH_COLUMN); }
function push_id_de_nombre(string $nombre): string {
    if ($nombre === '') return '';
    $st = db()->prepare("SELECT id FROM nf_usuarios WHERE full_name = ? AND estado = 'activo' LIMIT 1"); $st->execute([$nombre]);
    return (string)($st->fetchColumn() ?: '');
}

function funcion_push(string $nombre, array $p, array $u): void {
    $mios = fn() => array_values(array_filter(push_subs(), fn($s) => ($s['usuario_id'] ?? '') === $u['id']));
    if ($nombre === 'pushEstado') {
        $m = $mios();
        responder(['clave' => push_vapid()['pub'], 'prefs_disponibles' => push_prefs($u),
            'dispositivos' => array_map(fn($s) => ['endpoint' => $s['endpoint'], 'nombre' => $s['dispositivo'] ?? '', 'prefs' => $s['prefs'] ?? []], $m)]);
    }
    if ($nombre === 'pushAvisos') { // la campanita: últimos avisos y cuántos sin ver
        push_tabla();
        $st = db()->prepare('SELECT id, titulo, cuerpo, url, etiqueta, creado, visto FROM nf_avisos WHERE usuario_id = ? ORDER BY creado DESC LIMIT 40'); $st->execute([$u['id']]);
        responder(['avisos' => array_map(fn($r) => $r + ['visto' => (bool)$r['visto']], $st->fetchAll(PDO::FETCH_ASSOC)), 'no_vistos' => push_no_vistos($u['id'])]);
    }
    if ($nombre === 'pushVistos') {
        push_tabla(); db()->prepare('UPDATE nf_avisos SET visto = 1 WHERE usuario_id = ? AND visto = 0')->execute([$u['id']]);
        responder(['ok' => true]);
    }
    if ($nombre === 'pushSuscribir') {
        $s = (array)($p['sub'] ?? []); $ep = (string)($s['endpoint'] ?? ''); $k = (array)($s['keys'] ?? []);
        if (!preg_match('#^https://#', $ep) || strlen($ep) > 800 || empty($k['p256dh']) || empty($k['auth'])) error_api('No se pudo activar los avisos en este teléfono');
        $disp = push_prefs($u); $prefs = []; foreach (PUSH_PREFS as $kk => $_) $prefs[$kk] = isset($disp[$kk]);
        if (is_array($p['prefs'] ?? null)) foreach ($p['prefs'] as $kk => $vv) if (isset($disp[$kk])) $prefs[$kk] = (bool)$vv;
        foreach (push_subs() as $x) if ($x['endpoint'] === $ep) db()->prepare("DELETE FROM nf_registros WHERE id = ?")->execute([$x['id']]);
        crear('PushSub', ['usuario_id' => $u['id'], 'endpoint' => $ep, 'p256dh' => (string)$k['p256dh'], 'auth' => (string)$k['auth'], 'prefs' => $prefs, 'dispositivo' => mb_substr((string)($p['dispositivo'] ?? ''), 0, 60), 'creado' => date('c')], $u);
        responder(['ok' => true, 'prefs' => $prefs]);
    }
    if ($nombre === 'pushPrefs') {
        $ep = (string)($p['endpoint'] ?? '');
        foreach ($mios() as $x) if ($x['endpoint'] === $ep) {
            $disp = push_prefs($u); $pr = $x['prefs'] ?? []; foreach ((array)($p['prefs'] ?? []) as $kk => $vv) if (isset($disp[$kk])) $pr[$kk] = (bool)$vv;
            $id = $x['id']; unset($x['id']); $x['prefs'] = $pr;
            db()->prepare("UPDATE nf_registros SET datos = ? WHERE id = ?")->execute([json_encode($x, JSON_UNESCAPED_UNICODE), $id]);
            responder(['ok' => true, 'prefs' => $pr]);
        }
        error_api('Este teléfono no tiene los avisos activados');
    }
    if ($nombre === 'pushQuitar') {
        $ep = (string)($p['endpoint'] ?? '');
        foreach ($mios() as $x) if ($x['endpoint'] === $ep) db()->prepare("DELETE FROM nf_registros WHERE id = ?")->execute([$x['id']]);
        responder(['ok' => true]);
    }
    if ($nombre === 'pushProbar') {
        $ep = (string)($p['endpoint'] ?? ''); $m = array_values(array_filter($mios(), fn($s) => $s['endpoint'] === $ep));
        if (!$m) error_api('Este teléfono no tiene los avisos activados');
        $code = push_mandar($m[0], ['titulo' => 'Infinosky', 'cuerpo' => '¡Listo! Los avisos llegan a este teléfono.', 'url' => '/', 'etiqueta' => 'prueba']);
        if ($code < 200 || $code >= 300) error_api('El servicio de avisos del teléfono no lo aceptó (código ' . $code . '). Probá desactivar y volver a activar.');
        responder(['ok' => true]);
    }
    error_api('Función desconocida', 404);
}
