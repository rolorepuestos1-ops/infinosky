<?php
// ============================================================
//  Soporte técnico sin ver los datos del negocio
//  1) Control técnico: un link secreto que muestra SOLO si el
//     sistema anda (versión, copias, errores, ARCA, Mercado Pago,
//     espacio). Nada de ventas, productos, clientes ni montos.
//  2) Acceso de soporte: lo activa el dueño por unas horas; se
//     crea un usuario temporal, todo lo que hace queda registrado
//     y al vencer se borra solo.
// ============================================================

require_once __DIR__ . '/ia.php'; // ajuste_leer / ajuste_guardar

const SOPORTE_DOMINIO = '@soporte.infinosky';

function soporte_es(?array $u): bool { return $u && str_ends_with(strtolower((string)$u['email']), SOPORTE_DOMINIO); }
function soporte_datos(): array { $d = json_decode((string)ajuste_leer('soporte'), true); return is_array($d) ? $d : []; }
function soporte_registro(): array { $r = json_decode((string)ajuste_leer('soporte_registro'), true); return is_array($r) ? $r : []; }
function soporte_anotar(string $que, string $detalle = ''): void {
    $r = soporte_registro();
    // lo mismo repetido en pocos minutos (ej: abrir varias veces la misma pantalla) se anota una sola vez
    foreach (array_slice($r, -40) as $x) if ($x['que'] === $que && $x['detalle'] === mb_substr($detalle, 0, 160) && strtotime($x['fecha']) > time() - 600) return;
    $r[] = ['fecha' => date('c'), 'que' => $que, 'detalle' => mb_substr($detalle, 0, 160)];
    ajuste_guardar('soporte_registro', json_encode(array_slice($r, -400), JSON_UNESCAPED_UNICODE));
}
// Borra el usuario de soporte (al vencer o cuando el dueño lo corta)
function soporte_cerrar(string $motivo): void {
    $d = soporte_datos();
    foreach (db()->query("SELECT id, email FROM nf_usuarios")->fetchAll() as $f) {
        if (str_ends_with(strtolower((string)$f['email']), SOPORTE_DOMINIO)) db()->prepare('DELETE FROM nf_usuarios WHERE id = ?')->execute([$f['id']]);
    }
    if ($d) { ajuste_guardar('soporte', null); soporte_anotar($motivo); }
}
// ¿Sigue vigente? Si venció, se cierra en el momento
function soporte_vigente(): ?array {
    $d = soporte_datos();
    if (!$d) return null;
    if (strtotime((string)$d['vence']) <= time()) { soporte_cerrar('Venció el acceso de soporte (se borró el usuario temporal)'); return null; }
    return $d;
}
// Lo que el usuario de soporte NO puede hacer aunque tenga permiso de dueño
function soporte_prohibido(string $accion, array $cuerpo): ?string {
    $nombre = (string)($cuerpo['nombre'] ?? '');
    if (in_array($accion, ['usuarios_actualizar', 'usuarios_eliminar', 'respaldo_descargar', 'actualizar_me'], true)) return 'usuarios y copias';
    if ($accion === 'funcion' && ($nombre === 'enviarInvitacion' || str_starts_with($nombre, 'soporte') || str_starts_with($nombre, 'respaldo'))) return 'usuarios, copias y soporte';
    if (in_array($accion, ['crear', 'crear_varios', 'actualizar', 'eliminar'], true) && ($cuerpo['entidad'] ?? '') === 'Invitacion') return 'invitaciones';
    return null;
}
// Texto corto de cada pedido del soporte, para el registro
function soporte_detalle(string $accion, array $cuerpo): string {
    if ($accion === 'funcion') return 'Función ' . (string)($cuerpo['nombre'] ?? '');
    $verbos = ['listar' => 'Lista de', 'obtener' => 'Ficha de', 'crear' => 'Nuevo registro en', 'crear_varios' => 'Varios registros nuevos en', 'actualizar' => 'Modificación en', 'eliminar' => 'Borrado en', 'eliminar_varios' => 'Borrado de varios en', 'importar' => 'Importación en'];
    if (isset($cuerpo['entidad'])) return ($verbos[$accion] ?? ucfirst($accion)) . ' ' . (string)$cuerpo['entidad'];
    return ucfirst(str_replace('_', ' ', $accion));
}

// ---------- Control técnico ----------
function tecnico_token(bool $crear = true): string {
    $t = (string)ajuste_leer('tecnico_token');
    if ($t === '' && $crear) { $t = bin2hex(random_bytes(20)); ajuste_guardar('tecnico_token', $t); }
    return $t;
}
function tecnico_link(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $base = ($https ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'localhost');
    $salud = $base . '/api/?accion=salud&t=' . tecnico_token();
    $panel = (string)($GLOBALS['CFG']['tecnico_panel'] ?? 'https://super.infinosky.com/tecnico.html');
    return $panel . '#agregar=' . rtrim(strtr(base64_encode($salud), '+/', '-_'), '=');
}
// Responde el estado técnico. Sin datos del negocio.
function tecnico_salud(string $t): void {
    header('Access-Control-Allow-Origin: *');
    $ok = tecnico_token(false);
    if ($ok === '' || !hash_equals($ok, $t)) { ip_falla('salud', 900); error_api('Link de control no válido', 403); }
    $raiz = dirname(__DIR__);
    $cfg = $GLOBALS['CFG'];
    $out = ['sistema' => 'Infinosky Super', 'hora' => date('c'), 'php' => PHP_VERSION];
    // nombre del local (para reconocerlo en la lista)
    try { $c = json_decode((string)db()->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetchColumn(), true) ?: []; $out['local'] = (string)($c['empresa_nombre'] ?? ''); } catch (Throwable $e) { $out['local'] = ''; }
    $out['version'] = is_file($raiz . '/index.html') ? date('Y-m-d H:i', filemtime($raiz . '/index.html')) : null;
    // base de datos
    $base = ['ok' => true];
    try {
        db()->query('SELECT 1')->fetchColumn();
        $base['con_dueno'] = (int)db()->query("SELECT COUNT(*) FROM nf_usuarios WHERE role = 'admin'")->fetchColumn() > 0;
        $dsn = (string)($cfg['dsn'] ?? '');
        if (str_starts_with($dsn, 'sqlite:')) {
            $f = substr($dsn, 7);
            if (is_file($f)) { $base['mb'] = round(filesize($f) / 1048576, 1); $base['ultima_escritura'] = date('c', max(filemtime($f), is_file($f . '-wal') ? filemtime($f . '-wal') : 0)); }
        } else {
            $base['mb'] = round((float)db()->query('SELECT SUM(data_length + index_length) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn() / 1048576, 1);
        }
    } catch (Throwable $e) { $base = ['ok' => false, 'error' => mb_substr($e->getMessage(), 0, 120)]; }
    $out['base'] = $base;
    $libre = @disk_free_space($raiz);
    $out['disco_libre_gb'] = $libre ? round($libre / 1073741824, 1) : null;
    // copias de seguridad
    require_once __DIR__ . '/respaldo.php';
    $cop = respaldo_lista();
    $out['respaldo'] = ['ultima' => $cop[0]['fecha'] ?? null, 'mb' => $cop[0]['mb'] ?? null, 'cantidad' => count($cop)];
    // errores del servidor de las últimas 24 horas (solo el texto técnico)
    $err = []; $desde = date('Y-m-d H:i:s', time() - 86400);
    $log = tarea_dir() . '/errores.log';
    if (is_file($log)) foreach (array_slice(file($log, FILE_IGNORE_NEW_LINES) ?: [], -300) as $l) if (substr($l, 0, 19) >= $desde) $err[] = mb_substr($l, 0, 160);
    $out['errores_24h'] = count($err);
    $out['errores_ultimos'] = array_slice($err, -5);
    // servicios conectados: solo si están configurados y si quedaron cosas trabadas
    $out['ia'] = ia_clave() !== '';
    $out['mercado_pago'] = ['configurado' => ajuste_leer('mp_token') !== null, 'posnet' => (string)ajuste_leer('mp_point_terminal') !== ''];
    try {
        require_once __DIR__ . '/arca.php';
        $ac = arca_conf();
        $st = db()->prepare('SELECT COUNT(*) FROM nf_registros WHERE entidad = ? AND datos LIKE ?');
        $st->execute([ARCA_ENT, '%"estado":"pendiente"%']); $pend = (int)$st->fetchColumn();
        $vence = null;
        if (($crt = (string)ajuste_leer('arca_crt')) !== '' && ($x = @openssl_x509_parse($crt))) $vence = date('Y-m-d', (int)$x['validTo_time_t']);
        $out['arca'] = ['configurado' => arca_listo(), 'entorno' => $ac['entorno'] === 'prod' ? 'producción' : 'homologación', 'pendientes' => $pend, 'certificado_vence' => $vence];
    } catch (Throwable $e) { $out['arca'] = ['configurado' => false, 'error' => mb_substr($e->getMessage(), 0, 120)]; }
    $sv = soporte_vigente();
    $out['soporte_hasta'] = $sv['vence'] ?? null;
    responder($out);
}

// ---------- Funciones de la app (solo el dueño) ----------
function funcion_soporte(string $nombre, array $p, array $u): void {
    if (!es_admin($u) || soporte_es($u)) error_api('Solo el dueño maneja el soporte técnico', 403);
    $estado = function () {
        $d = soporte_vigente();
        return ['activo' => (bool)$d, 'vence' => $d['vence'] ?? null, 'email' => $d['email'] ?? null, 'desde' => $d['desde'] ?? null,
                'link_tecnico' => tecnico_link(), 'registro' => array_reverse(array_slice(soporte_registro(), -60))];
    };
    if ($nombre === 'soporteEstado') responder($estado());
    if ($nombre === 'soporteActivar') {
        $horas = (int)($p['horas'] ?? 2);
        if (!in_array($horas, [1, 2, 4, 8, 24], true)) error_api('Elegí por cuántas horas');
        soporte_cerrar('Se reemplazó el acceso de soporte anterior');
        $email = 'soporte-' . bin2hex(random_bytes(3)) . SOPORTE_DOMINIO;
        $letras = 'abcdefghjkmnpqrstuvwxyz23456789'; $clave = '';
        for ($i = 0; $i < 12; $i++) $clave .= $letras[random_int(0, strlen($letras) - 1)];
        $id = nuevo_id(); $t = ahora();
        db()->prepare('INSERT INTO nf_usuarios (id, email, clave, full_name, role, estado, ver_ganancias, created_date, updated_date) VALUES (?,?,?,?,?,?,1,?,?)')
            ->execute([$id, $email, password_hash($clave, PASSWORD_DEFAULT), 'Soporte técnico (temporal)', 'admin', 'activo', $t, $t]);
        $vence = date('c', time() + $horas * 3600);
        ajuste_guardar('soporte', json_encode(['uid' => $id, 'email' => $email, 'vence' => $vence, 'desde' => date('c'), 'por' => $u['full_name'] ?: $u['email']], JSON_UNESCAPED_UNICODE));
        soporte_anotar('Activó el acceso de soporte por ' . $horas . ($horas === 1 ? ' hora' : ' horas'), 'Lo activó ' . ($u['full_name'] ?: $u['email']));
        responder($estado() + ['clave' => $clave]);
    }
    if ($nombre === 'soporteCortar') { soporte_cerrar('El dueño cortó el acceso de soporte'); responder($estado()); }
    if ($nombre === 'soporteCodigoNuevo') {
        ajuste_guardar('tecnico_token', bin2hex(random_bytes(20)));
        soporte_anotar('Se cambió el link de control técnico (el anterior dejó de andar)');
        responder($estado());
    }
    error_api('Función desconocida', 404);
}
