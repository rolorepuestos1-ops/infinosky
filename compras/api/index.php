<?php
// ============================================================
//  Infinosky Super — servidor propio (reemplaza a Base44)
//  Todas las llamadas de la app entran por este archivo.
// ============================================================

declare(strict_types=1);

// config.local.php (si existe) completa o reemplaza datos de config.php, por ejemplo la contraseña
$CFG = array_merge(
    require __DIR__ . '/config.php',
    file_exists(__DIR__ . '/config.local.php') ? (require __DIR__ . '/config.local.php') : []
);

date_default_timezone_set($CFG['zona_horaria'] ?? 'America/Argentina/Buenos_Aires');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

// ---------- Utilidades ----------
function responder($data, int $code = 200): void {
    // llamada interna (ej: armar datos de ejemplo): no corta, sigue con lo próximo
    if (!empty($GLOBALS['__agro_interno'])) {
        if ($code >= 400) throw new RuntimeException((string)($data['error'] ?? 'Error'));
        throw new AgroRespuesta('ok');
    }
    $GLOBALS['__codigo'] = $code;
    if (!headers_sent()) http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function error_api(string $msg, int $code = 400): void { responder(['error' => $msg, 'message' => $msg], $code); }
// ---------- Tareas en segundo plano ----------
function tarea_dir(): string {
    $d = __DIR__ . '/tareas';
    if (!is_dir($d)) { @mkdir($d, 0700, true); @file_put_contents($d . '/.htaccess', "Require all denied\n"); }
    return $d;
}
function tarea_ruta(string $id): string { return tarea_dir() . '/' . preg_replace('/[^a-f0-9]/', '', $id) . '.json'; }
function tarea_estado(string $texto): void {
    if (empty($GLOBALS['__tarea'])) return;
    $f = tarea_ruta($GLOBALS['__tarea']);
    $d = json_decode((string)@file_get_contents($f), true) ?: [];
    $d['estado'] = $texto;
    @file_put_contents($f, json_encode($d, JSON_UNESCAPED_UNICODE));
}
function tarea_empezar(array $u): void {
    $id = bin2hex(random_bytes(12));
    // limpiar tareas viejas (más de 1 hora)
    foreach (glob(tarea_dir() . '/*.json') ?: [] as $v) if (filemtime($v) < time() - 3600) @unlink($v);
    file_put_contents(tarea_ruta($id), json_encode(['usuario' => $u['id'], 'listo' => false, 'estado' => 'Empezando…'], JSON_UNESCAPED_UNICODE));
    $GLOBALS['__tarea'] = $id;
    ignore_user_abort(true);
    @set_time_limit(0);
    $resp = json_encode(['tarea' => $id]);
    http_response_code(202);
    header('Content-Length: ' . strlen($resp));
    header('Connection: close');
    echo $resp;
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
    else { while (ob_get_level() > 0) ob_end_flush(); flush(); }
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); // que las consultas de avance no esperen
    // lo que la función "responda" de acá en adelante se guarda como resultado de la tarea
    ob_start();
    register_shutdown_function(function () use ($id) {
        $salida = (string)ob_get_clean();
        $codigo = (int)($GLOBALS['__codigo'] ?? 200);
        $d = json_decode((string)@file_get_contents(tarea_ruta($id)), true) ?: [];
        $d['listo'] = true; $d['codigo'] = $codigo;
        $d['datos'] = json_decode($salida, true);
        if ($d['datos'] === null) {
            $err = error_get_last();
            $det = $err ? ($err['message'] . ' (' . basename((string)$err['file']) . ':' . $err['line'] . ')') : 'sin respuesta';
            @file_put_contents(tarea_dir() . '/errores.log', date('Y-m-d H:i:s') . ' ' . ($GLOBALS['__tarea_nombre'] ?? '') . ' ' . $det . "\n", FILE_APPEND);
            $tiempo = $err && stripos($err['message'], 'execution time') !== false;
            $d['codigo'] = 500;
            $d['datos'] = ['error' => $tiempo ? 'La consulta tardó más de lo que permite el servidor. Probá de nuevo (la segunda vez suele salir más rápido).' : 'La tarea se cortó en el servidor. Probá de nuevo.', 'detalle' => mb_substr($det, 0, 300)];
        }
        @file_put_contents(tarea_ruta($id), json_encode($d, JSON_UNESCAPED_UNICODE));
    });
}
function tarea_leer(string $id, array $u): array {
    $d = json_decode((string)@file_get_contents(tarea_ruta($id)), true);
    if (!$d || ($d['usuario'] ?? '') !== $u['id']) error_api('No encontré esa tarea', 404);
    if (empty($d['listo'])) return ['listo' => false, 'estado' => $d['estado'] ?? 'Trabajando…'];
    @unlink(tarea_ruta($id));
    return ['listo' => true, 'codigo' => $d['codigo'], 'datos' => $d['datos']];
}
// ---------- Límite de intentos por conexión (contra adivinar contraseñas o PIN) ----------
function ip_archivo(string $que): string {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    return tarea_dir() . '/lim-' . $que . '-' . substr(hash('sha256', $ip . '|infinosky'), 0, 24) . '.json';
}
function ip_frenar(string $que, int $max, int $ventana): void {
    $d = json_decode((string)@file_get_contents(ip_archivo($que)), true) ?: [];
    $t = array_filter((array)($d['t'] ?? []), fn($x) => $x > time() - $ventana);
    if (count($t) >= $max) error_api('Demasiados intentos desde esta conexión. Esperá unos minutos.', 429);
}
function ip_falla(string $que, int $ventana): void {
    $f = ip_archivo($que);
    $d = json_decode((string)@file_get_contents($f), true) ?: [];
    $t = array_values(array_filter((array)($d['t'] ?? []), fn($x) => $x > time() - $ventana));
    $t[] = time();
    @file_put_contents($f, json_encode(['t' => array_slice($t, -100)]), LOCK_EX);
    if (random_int(1, 50) === 1) foreach (glob(tarea_dir() . '/lim-*.json') ?: [] as $v) if (filemtime($v) < time() - 86400) @unlink($v);
}
function ip_limpiar(string $que): void { @unlink(ip_archivo($que)); }

function ahora(): string { return (new DateTime())->format('Y-m-d\TH:i:s.vP'); }
function nuevo_id(): string { return bin2hex(random_bytes(12)); }

// ---------- Control técnico (sin usuario y sin datos del negocio) ----------
// Lo consulta el panel del técnico desde otro sitio: solo dice si el sistema anda.
if (($_GET['accion'] ?? '') === 'salud') {
    header('Access-Control-Allow-Origin: *');
    try {
        ip_frenar('salud', 30, 900);
        require_once __DIR__ . '/soporte.php';
        tecnico_salud((string)($_GET['t'] ?? ''));
    } catch (Throwable $e) {
        error_api('El sistema respondió con un error: ' . mb_substr($e->getMessage(), 0, 120), 500);
    }
}

// ---------- Avisos del día (lo llama la tarea programada de Hostinger, sin usuario) ----------
// Desde la tarea programada del servidor: php api/index.php accion=avisos (sin clave: solo se puede correr adentro del servidor)
if (PHP_SAPI === 'cli') { parse_str(implode('&', array_slice($argv ?? [], 1)), $argvGet); $_GET = $argvGet + $_GET; }
if (($_GET['accion'] ?? '') === 'avisos') {
    try {
        require_once __DIR__ . '/ia.php';
        if (PHP_SAPI !== 'cli') {
            ip_frenar('avisos', 20, 3600);
            $tok = (string)ajuste_leer('avisos_token');
            if ($tok === '' || !hash_equals($tok, (string)($_GET['t'] ?? ''))) error_api('No autorizado', 403);
        }
        require_once __DIR__ . '/push.php';
        require_once __DIR__ . '/campo.php';
        responder(['ok' => true, 'enviados' => campo_avisos_dia(true)]);
    } catch (Throwable $e) {
        error_api('Error: ' . mb_substr($e->getMessage(), 0, 120), 500);
    }
}

// ---------- Sesión ----------
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
ini_set('display_errors', '0');
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_name('nf_sesion');
session_set_cookie_params(['lifetime' => 60 * 60 * 24 * 30, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
session_start();

// revisión temporal (se borra después)
// Protección básica: solo aceptamos pedidos hechos por la propia app
if (($_SERVER['HTTP_X_NF_APP'] ?? '') !== '1') error_api('Pedido no permitido', 403);

// ---------- Base de datos ----------
function db(): PDO {
    static $pdo = null;
    static $usado = 0;
    global $CFG;
    // Después de una espera larga (la IA buscando en internet) MySQL corta la conexión por inactividad:
    // si pasó un rato, se comprueba y, si se cortó, se vuelve a conectar sola.
    if ($pdo && time() - $usado > 3 && !$pdo->inTransaction()) {
        try { @$pdo->query('SELECT 1'); } catch (Throwable $e) { $pdo = null; }
    }
    $usado = time();
    if ($pdo) return $pdo;
    if (empty($CFG['dsn']) && ($CFG['db_clave'] ?? '') === 'CLAVE_DE_LA_BASE') {
        error_api('Falta terminar la instalación: entrá a super.infinosky.com/api/instalar.php', 503);
    }
    try {
        if (!empty($CFG['dsn'])) {
            $pdo = new PDO($CFG['dsn']);
        } else {
            $pdo = new PDO(
                "mysql:host={$CFG['db_host']};dbname={$CFG['db_nombre']};charset=utf8mb4",
                $CFG['db_usuario'], $CFG['db_clave']
            );
        }
    } catch (Throwable $e) {
        error_api('No se pudo conectar a la base de datos. Revisá los datos en api/config.php', 500);
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
        // varios usuarios a la vez sin bloquearse
        $pdo->exec('PRAGMA busy_timeout = 8000');
        $pdo->exec('PRAGMA journal_mode = WAL');
        // ventas por fecha rápidas aunque haya cientos de miles de renglones (no hace nada si ya existe)
        try { $pdo->exec('CREATE INDEX IF NOT EXISTS idx_nf_entidad_fecha ON nf_registros (entidad, created_date)'); } catch (Throwable $e) {}
    }
    instalar($pdo);
    return $pdo;
}

function instalar(PDO $pdo): void {
    $marca = __DIR__ . '/.instalado';
    if (file_exists($marca)) return;
    $mysql = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    $extra = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $texto = $mysql ? 'LONGTEXT' : 'TEXT';
    $pdo->exec("CREATE TABLE IF NOT EXISTS nf_registros (
        id VARCHAR(32) PRIMARY KEY,
        entidad VARCHAR(40) NOT NULL,
        datos $texto NOT NULL,
        created_date VARCHAR(40) NOT NULL,
        updated_date VARCHAR(40) NOT NULL,
        created_by_id VARCHAR(32),
        created_by VARCHAR(190)
    )$extra");
    try { $pdo->exec("CREATE INDEX idx_nf_entidad ON nf_registros (entidad)"); } catch (Throwable $e) {}
    // Supermercado: miles de renglones de venta por día; las búsquedas por entidad + fecha tienen que ser rápidas
    try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_nf_entidad_fecha ON nf_registros (entidad, created_date)"); } catch (Throwable $e) {}
    $pdo->exec("CREATE TABLE IF NOT EXISTS nf_usuarios (
        id VARCHAR(32) PRIMARY KEY,
        email VARCHAR(190) NOT NULL UNIQUE,
        clave VARCHAR(255) NOT NULL,
        full_name VARCHAR(190),
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
        ver_ganancias INT NOT NULL DEFAULT 0,
        intentos INT NOT NULL DEFAULT 0,
        bloqueado_hasta VARCHAR(40),
        created_date VARCHAR(40) NOT NULL,
        updated_date VARCHAR(40) NOT NULL
    )$extra");
    @file_put_contents($marca, ahora());
}

require_once __DIR__ . '/repidx.php';

// ---------- Usuarios ----------
function usuario_publico(array $u): array {
    return [
        'id' => $u['id'], 'email' => $u['email'], 'full_name' => $u['full_name'] ?: $u['email'],
        'role' => $u['role'], 'estado' => $u['estado'], 'ver_ganancias' => (bool)$u['ver_ganancias'],
        'created_date' => $u['created_date'], 'updated_date' => $u['updated_date'],
    ];
}
function buscar_usuario(string $id): ?array {
    $st = db()->prepare('SELECT * FROM nf_usuarios WHERE id = ?');
    $st->execute([$id]);
    return $st->fetch() ?: null;
}
function usuario_actual(): ?array {
    static $u = false;
    if ($u !== false) return $u;
    $u = empty($_SESSION['uid']) ? null : buscar_usuario($_SESSION['uid']);
    // Usuario temporal de soporte técnico: si venció el permiso del dueño, se borra y queda afuera
    if ($u && str_ends_with(strtolower((string)$u['email']), '@soporte.infinosky')) {
        require_once __DIR__ . '/soporte.php';
        $sv = soporte_vigente();
        if (!$sv) $u = null; // soporte_vigente ya lo borró
        elseif (($sv['uid'] ?? '') !== $u['id']) { db()->prepare('DELETE FROM nf_usuarios WHERE id = ?')->execute([$u['id']]); $u = null; }
    }
    return $u;
}
function requiere_login(): array {
    $u = usuario_actual();
    if (!$u) error_api('Tenés que iniciar sesión', 401);
    return $u;
}
function requiere_activo(): array {
    $u = requiere_login();
    if ($u['estado'] !== 'activo') error_api('Tu usuario todavía no fue aprobado por el administrador', 403);
    return $u;
}
function es_admin(array $u): bool { return $u['role'] === 'admin'; }
function ve_ganancias(array $u): bool { return es_admin($u) || (bool)$u['ver_ganancias']; }

// ---------- Entidades y permisos (copiados de Base44) ----------
// 'todos' = cualquier usuario activo, 'admin' = solo el dueño
const ENTIDADES = [
    'Cheque'          => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    'Cliente'         => ['read' => 'todos', 'create' => 'todos', 'update' => 'todos', 'delete' => 'admin'],
    'Comprobante'     => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    'Config'          => ['read' => 'todos', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    'CuentaCorriente' => ['read' => 'todos', 'create' => 'todos', 'update' => 'todos', 'delete' => 'admin'],
    'Cuota'           => ['read' => 'admin', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    'Eliminado'       => ['read' => 'admin', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    'Invitacion'      => ['read' => 'admin', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    'Movimiento'      => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    // Productos: el cajero puede dar de alta uno que falta (sin stock); precios y datos los cambia solo el dueño
    'Repuesto'        => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    'SalidaRepuesto'  => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    // Encargues del mostrador (lo que el cliente pidió y no había): los anota y resuelve cualquiera; borra el dueño
    'Encargue'        => ['read' => 'todos', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    // Presupuestos que se mandan al cliente (por WhatsApp)
    'Presupuesto'     => ['read' => 'todos', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    // Autos de los clientes (patente, chasis, motor) para buscar repuestos exactos
    'VehiculoCliente' => ['read' => 'admin', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    // Cierres de caja: cierra cualquiera; corregir o borrar, el dueño
    'CierreCaja'      => ['read' => 'todos', 'create' => 'todos', 'update' => 'admin', 'delete' => 'admin'],
    'Vehiculo'        => ['read' => 'admin', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    'Venta'           => ['read' => 'admin', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
    // Historial de entradas/salidas de repuestos: lo escribe solo el servidor
    'MovimientoStock' => ['read' => 'todos', 'create' => 'admin', 'update' => 'admin', 'delete' => 'admin'],
];

// Datos que un empleado sin permiso de "ver ganancias" no puede ver ni modificar
const CAMPOS_PRIVADOS = [
    'Venta'    => ['costo_compra', 'ganancia_neta', 'permuta_valor', 'gastos_vehiculo'],
    'Vehiculo' => ['precio_compra'],
    'Repuesto' => ['precio_costo', 'precios_proveedor', 'compras_prov'],
    'SalidaRepuesto' => ['costo_unitario'],
];
const CAMPOS_SISTEMA = ['id', 'created_date', 'updated_date', 'created_by', 'created_by_id'];

function permitir(string $entidad, string $accion, array $u): void {
    if (!isset(ENTIDADES[$entidad])) error_api('Sección desconocida: ' . $entidad, 404);
    if (ENTIDADES[$entidad][$accion] === 'admin' && !es_admin($u)) {
        error_api('Solo el administrador puede hacer esto', 403);
    }
}

function fila_a_registro(array $f, array $u): array {
    $d = json_decode($f['datos'], true) ?: [];
    if (!ve_ganancias($u)) {
        // En una venta con permuta, "pagado" y "total" incluyen el valor de toma:
        // al empleado se los mostramos sin él (el saldo pendiente queda igual).
        if ($f['entidad'] === 'Venta' && !empty($d['permuta']) && ($pv = (float)($d['permuta_valor'] ?? 0)) > 0) {
            foreach (['monto_total', 'monto_pagado'] as $c) if (isset($d[$c])) $d[$c] = max(0, (float)$d[$c] - $pv);
        }
        // Repuesto puesto en un auto: se carga al costo, así que el empleado no ve el importe
        if ($f['entidad'] === 'SalidaRepuesto' && ($d['tipo'] ?? '') === 'uso_interno') unset($d['precio_unitario'], $d['monto_total']);
        foreach (CAMPOS_PRIVADOS[$f['entidad']] ?? [] as $c) unset($d[$c]);
    }
    if ($f['entidad'] === 'Config' && !es_admin($u)) unset($d['pin_eliminados']); // el PIN del dueño no sale nunca hacia un empleado
    return array_merge($d, [
        'id' => $f['id'], 'created_date' => $f['created_date'], 'updated_date' => $f['updated_date'],
        'created_by_id' => $f['created_by_id'], 'created_by' => $f['created_by'],
    ]);
}

function limpiar_datos($datos): array {
    if (!is_array($datos)) error_api('Datos inválidos');
    foreach (CAMPOS_SISTEMA as $c) unset($datos[$c]);
    return $datos;
}

function cumple(array $reg, array $q): bool {
    foreach ($q as $k => $v) {
        $actual = $reg[$k] ?? null;
        if (is_array($v)) {
            if (isset($v['$in']) && is_array($v['$in'])) { if (!in_array($actual, $v['$in'], false)) return false; continue; }
            if (array_key_exists('$ne', $v)) { if ($actual == $v['$ne']) return false; continue; }
            if (isset($v['$gte']) && !($actual >= $v['$gte'])) return false;
            if (isset($v['$lte']) && !($actual <= $v['$lte'])) return false;
            if (isset($v['$gt']) && !($actual > $v['$gt'])) return false;
            if (isset($v['$lt']) && !($actual < $v['$lt'])) return false;
            continue;
        }
        if (is_bool($v)) { if ((bool)$actual !== $v) return false; continue; }
        if ((string)$actual !== (string)$v) return false;
    }
    return true;
}

function listar(string $entidad, array $u, array $q = [], ?string $orden = null, ?int $limite = null, int $saltar = 0): array {
    if ($entidad === 'Repuesto' && isset($q['stock_minimo']['$gt'])) {
        // "Mi stock": se toma del índice, sin leer todo el catálogo del proveedor
        $ids = rep_ids_en_stock();
        $filas = [];
        foreach (array_chunk($ids, 500) as $g) {
            $st = db()->prepare("SELECT * FROM nf_registros WHERE entidad = 'Repuesto' AND id IN (" . implode(',', array_fill(0, count($g), '?')) . ')');
            $st->execute($g);
            foreach ($st as $f) $filas[] = $f;
        }
        unset($q['stock_minimo']);
    } else {
        $st = db()->prepare('SELECT * FROM nf_registros WHERE entidad = ?');
        $st->execute([$entidad]);
        $filas = $st;
    }
    $regs = [];
    // Varias sucursales: cada uno ve la suya (el dueño, la elegida o todas)
    $sucF = null;
    if (in_array($entidad, ['Movimiento', 'SalidaRepuesto', 'MovimientoStock', 'CierreCaja', 'Autocobro', 'Repuesto'], true)) {
        require_once __DIR__ . '/sucursales.php';
        $sc = suc_contexto(); if ($sc['activo'] && $sc['ver'] !== 'todas') $sucF = $sc['ver'];
    }
    foreach ($filas as $f) {
        $r = fila_a_registro($f, $u);
        if ($sucF !== null) {
            if ($entidad === 'Repuesto') { $ss = suc_stock($r); $r['cantidad_total'] = $r['cantidad'] ?? 0; $r['cantidad'] = $ss[$sucF] ?? 0; }
            elseif (suc_de($r) !== $sucF) continue;
        }
        if (cumple($r, $q)) $regs[] = $r;
    }
    $orden = $orden ?: '-created_date';
    $desc = $orden[0] === '-';
    $campo = ltrim($orden, '-+');
    usort($regs, function ($a, $b) use ($campo, $desc) {
        $x = $a[$campo] ?? null; $y = $b[$campo] ?? null;
        $c = (is_numeric($x) && is_numeric($y)) ? ($x <=> $y) : strcmp((string)$x, (string)$y);
        return $desc ? -$c : $c;
    });
    if ($saltar > 0) $regs = array_slice($regs, $saltar);
    if ($limite !== null && $limite > 0) $regs = array_slice($regs, 0, $limite);
    return $regs;
}

function obtener_fila(string $entidad, string $id): ?array {
    $st = db()->prepare('SELECT * FROM nf_registros WHERE entidad = ? AND id = ?');
    $st->execute([$entidad, $id]);
    return $st->fetch() ?: null;
}

// Gastos de reacondicionamiento de un auto: comprobantes de egreso vinculados + repuestos de uso interno
function gastos_vehiculo(string $vid): float {
    $total = 0.0;
    $st = db()->prepare("SELECT entidad, datos FROM nf_registros WHERE entidad IN ('Comprobante','SalidaRepuesto')");
    $st->execute();
    foreach ($st as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        if ((string)($d['vehiculo_id'] ?? '') !== $vid) continue;
        if ($f['entidad'] === 'Comprobante' && ($d['tipo_movimiento'] ?? 'egreso') === 'egreso') $total += (float)($d['monto_total'] ?? 0);
        if ($f['entidad'] === 'SalidaRepuesto' && ($d['tipo'] ?? '') === 'uso_interno') $total += (float)($d['monto_total'] ?? 0);
    }
    return $total;
}

function crear(string $entidad, array $datos, array $u): array {
    $datos = limpiar_datos($datos);
    if ($entidad === 'Repuesto' && !es_admin($u)) {
        // el cajero da de alta un producto que faltaba: sin stock ni costo; queda marcado para que el dueño lo revise
        unset($datos['precio_costo'], $datos['precios_proveedor']);
        $datos['cantidad'] = 0; $datos['alta_empleado'] = true;
    }
    // Costo y ganancia de la venta: siempre los calcula el servidor con los datos reales
    // ganancia = precio de venta - precio de compra (o toma) - gastos cargados a ese auto
    if ($entidad === 'Venta' && !empty($datos['vehiculo_id'])) {
        $veh = obtener_fila('Vehiculo', (string)$datos['vehiculo_id']);
        if ($veh) {
            $costo = (float)((json_decode($veh['datos'], true)['precio_compra'] ?? 0));
            $gastos = gastos_vehiculo((string)$datos['vehiculo_id']);
            $datos['costo_compra'] = $costo;
            $datos['gastos_vehiculo'] = $gastos;
            $datos['ganancia_neta'] = (float)($datos['precio_venta'] ?? 0) - $costo - $gastos;
        } elseif (!ve_ganancias($u)) {
            unset($datos['costo_compra'], $datos['ganancia_neta']);
        }
    }
    // Presupuestos, encargues y ventas del mostrador quedan en el historial del cliente (y su auto)
    if (in_array($entidad, ['Presupuesto', 'Encargue', 'SalidaRepuesto'], true)) {
        require_once __DIR__ . '/clientes.php';
        $datos = cli_vincular($entidad, $datos, $u);
    }
    // Presupuestos: número correlativo que pone el servidor
    if ($entidad === 'Presupuesto') {
        $st = db()->prepare("SELECT COUNT(*) FROM nf_registros WHERE entidad = 'Presupuesto'"); $st->execute();
        $datos['numero'] = (int)$st->fetchColumn() + 1;
        $datos['token'] = bin2hex(random_bytes(12)); // para el link que recibe el cliente
    }
    // Varias sucursales: lo nuevo queda marcado con la sucursal en la que se trabaja
    if (in_array($entidad, ['Movimiento', 'SalidaRepuesto', 'MovimientoStock', 'CierreCaja', 'Autocobro'], true) && empty($datos['sucursal_id'])) {
        require_once __DIR__ . '/sucursales.php';
        $sc = suc_contexto(); if ($sc['activo']) $datos['sucursal_id'] = $sc['crear'];
    }
    $id = nuevo_id(); $t = ahora();
    db()->prepare('INSERT INTO nf_registros (id, entidad, datos, created_date, updated_date, created_by_id, created_by) VALUES (?,?,?,?,?,?,?)')
        ->execute([$id, $entidad, json_encode($datos, JSON_UNESCAPED_UNICODE), $t, $t, $u['id'], $u['email']]);
    if ($entidad === 'Repuesto') rep_idx_guardar($id, $datos);
    return fila_a_registro(obtener_fila($entidad, $id), $u);
}

function actualizar(string $entidad, string $id, array $cambios, array $u): array {
    $f = obtener_fila($entidad, $id);
    if (!$f) error_api('No se encontró el registro', 404);
    $cambios = limpiar_datos($cambios);
    $actual = json_decode($f['datos'], true) ?: [];
    if (!ve_ganancias($u)) {
        foreach (CAMPOS_PRIVADOS[$entidad] ?? [] as $c) unset($cambios[$c]);
        if ($entidad === 'Venta' && !empty($actual['permuta']) && ($pv = (float)($actual['permuta_valor'] ?? 0)) > 0) {
            foreach (['monto_total', 'monto_pagado'] as $c) if (isset($cambios[$c]) && is_numeric($cambios[$c])) $cambios[$c] = (float)$cambios[$c] + $pv;
        }
    }
    $datos = array_merge($actual, $cambios);
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')
        ->execute([json_encode($datos, JSON_UNESCAPED_UNICODE), ahora(), $id]);
    if ($entidad === 'Repuesto') rep_idx_guardar($id, $datos);
    return fila_a_registro(obtener_fila($entidad, $id), $u);
}

// ---------- Ruteo ----------
// Limpieza de la revisión temporal (ya no existe)
foreach (array_merge(glob(dirname(__DIR__) . '/uploads/diag*_*.json') ?: [], glob(__DIR__ . '/tareas/prueba_fondo.txt') ?: [], glob(__DIR__ . '/tareas/diag*') ?: []) as $__f) @unlink($__f);
$accion = $_GET['accion'] ?? '';
$cuerpo = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
// Usuario "Pantalla de autocobro" (kiosco): solo puede hacer lo que necesita el autocobro, nada más del sistema
if (($uk = usuario_actual()) && $uk['role'] === 'kiosco') {
    $kFunc = ['mpEstado', 'mpCrearOrden', 'mpEstadoOrden', 'mpCancelarOrden', 'mpSalirKiosco', 'caraIdentificar', 'segFoto', 'segRevisar', 'stockBuscar', 'buscarProductoBase', 'promoVigentes', 'promoCalcular', 'arcaFacturar', 'arcaEstadoCaja', 'arcaFacturaVer'];
    $ok = in_array($accion, ['me', 'logout', 'login', 'registro_estado'], true)
        || ($accion === 'funcion' && in_array((string)($cuerpo['nombre'] ?? ''), $kFunc, true) && empty($cuerpo['fondo']))
        || ($accion === 'listar' && ($cuerpo['entidad'] ?? '') === 'Config');
    if (!$ok) error_api('La pantalla de autocobro no tiene permiso para esto', 403);
}
// Usuario temporal de soporte: no puede tocar usuarios, copias ni el propio acceso; todo lo que hace queda registrado
if (($us = usuario_actual()) && str_ends_with(strtolower((string)$us['email']), '@soporte.infinosky')) {
    require_once __DIR__ . '/soporte.php';
    if ($proh = soporte_prohibido($accion, $cuerpo)) { soporte_anotar('Intentó algo no permitido', soporte_detalle($accion, $cuerpo)); error_api('El acceso de soporte no puede tocar ' . $proh, 403); }
    if (!in_array($accion, ['me', 'tarea', 'login'], true)) {
        $que = in_array($accion, ['listar', 'obtener', 'usuarios_listar', 'ia_estado'], true) ? 'Miró' : ($accion === 'funcion' ? 'Usó' : 'Cambió');
        soporte_anotar($que, soporte_detalle($accion, $cuerpo));
    }
}
// Resumen del día por correo al dueño: sale solo, una vez por día (con la primera actividad después de las 21 hs)
if (!empty($_SESSION['uid']) && $accion !== 'tarea' && $accion !== 'respaldo_descargar' && empty($cuerpo['fondo'])) register_shutdown_function(function () {
    $GLOBALS['__suc_todas'] = true; unset($GLOBALS['__suc_ctx']); // el resumen del dueño es de todas las sucursales
    require_once __DIR__ . '/ia.php';
    // Facturas que quedaron pendientes porque ARCA no respondía: se reintentan solas (cada 2 minutos como mucho)
    $marca = tarea_dir() . '/arca_reintento.txt';
    if (!is_file($marca) || filemtime($marca) < time() - 120) {
        @touch($marca);
        try { require_once __DIR__ . '/arca.php'; if (($ua = usuario_actual()) && arca_listo()) arca_reintentar($ua); } catch (Throwable $e) { /* se intenta la próxima vez */ }
    }
    require_once __DIR__ . '/reportes.php';
    require_once __DIR__ . '/respaldo.php';
    respaldo_si_toca();
    resumen_correo_si_toca();
});

try {
switch ($accion) {

    // ===== Sesión =====
    // ¿Se puede crear cuenta sin invitación? Solo cuando todavía no hay ningún usuario (el dueño)
    // Página del cliente (sin usuario): ve lo que debe y sus puntos con su link secreto
    // Pantalla de ofertas para el televisor del local (sin usuario, con link secreto)
    case 'pantalla_ofertas':
        ip_frenar('tv', 30, 900);
        require_once __DIR__ . '/publico.php';
        tv_publica((string)($cuerpo['t'] ?? ''));

    // Tienda online (sin usuario): catálogo, pedido y estado del pedido
    case 'tienda_datos':
    case 'tienda_pedir':
    case 'tienda_estado':
        require_once __DIR__ . '/publico.php';
        tienda_accion_publica($accion, $cuerpo);

    // Carta QR del bar / restaurante (sin usuario): ver la carta, llamar al mozo, pedir desde la mesa
    case 'carta_datos':
    case 'carta_llamar':
    case 'carta_pedir':
        ip_frenar('carta_ver', 120, 600);
        require_once __DIR__ . '/gastro.php';
        g_accion_publica($accion, $cuerpo);

    case 'mi_cuenta':
        require_once __DIR__ . '/cuentacliente.php';
        cuenta_publica((string)($cuerpo['t'] ?? ''));

    case 'registro_estado':
        responder(['abierto' => (int)db()->query('SELECT COUNT(*) FROM nf_usuarios')->fetchColumn() === 0]);

    case 'me': {
        $u = requiere_login();
        $extra = [];
        require_once __DIR__ . '/ia.php';
        $extra['rubro'] = rubro_actual(); $extra['rubro_fijo'] = rubro_fijo();
        if (es_admin($u)) {
            require_once __DIR__ . '/soporte.php';
            if ($sv = soporte_vigente()) $extra = soporte_es($u) ? ['soporte_vence' => $sv['vence']] : ['soporte_activo_hasta' => $sv['vence']];
        }
        responder(usuario_publico($u) + $extra);
    }

    case 'login': {
        ip_frenar('login', 20, 900);
        $email = strtolower(trim((string)($cuerpo['email'] ?? '')));
        $clave = (string)($cuerpo['password'] ?? '');
        $st = db()->prepare('SELECT * FROM nf_usuarios WHERE email = ?');
        $st->execute([$email]);
        $u = $st->fetch();
        if ($u && $u['bloqueado_hasta'] && $u['bloqueado_hasta'] > ahora()) {
            error_api('Demasiados intentos fallidos. Esperá 15 minutos.', 429);
        }
        if (!$u || !password_verify($clave, $u['clave'])) {
            if ($u) {
                $n = (int)$u['intentos'] + 1;
                $bloq = $n >= 5 ? (new DateTime('+15 minutes'))->format('Y-m-d\TH:i:s.vP') : null;
                db()->prepare('UPDATE nf_usuarios SET intentos = ?, bloqueado_hasta = ? WHERE id = ?')->execute([$bloq ? 0 : $n, $bloq, $u['id']]);
            }
            ip_falla('login', 900);
            sleep(1);
            error_api('Email o contraseña incorrectos', 401);
        }
        if (str_ends_with($email, '@soporte.infinosky')) {
            require_once __DIR__ . '/soporte.php';
            $sv = soporte_vigente();
            if (!$sv || ($sv['uid'] ?? '') !== $u['id']) error_api('El acceso de soporte venció o fue cortado por el dueño', 401);
            soporte_anotar('El técnico entró al sistema');
        }
        db()->prepare('UPDATE nf_usuarios SET intentos = 0, bloqueado_hasta = NULL WHERE id = ?')->execute([$u['id']]);
        session_regenerate_id(true);
        $_SESSION['uid'] = $u['id'];
        responder(usuario_publico($u));
    }

    case 'logout':
        $_SESSION = [];
        session_destroy();
        responder(['ok' => true]);

    case 'registrar': {
        ip_frenar('registro', 10, 3600); ip_falla('registro', 3600); // como máximo 10 cuentas nuevas por hora desde una misma conexión
        $email = strtolower(trim((string)($cuerpo['email'] ?? '')));
        $clave = (string)($cuerpo['password'] ?? '');
        $nombre = trim((string)($cuerpo['full_name'] ?? ''));
        $token = (string)($cuerpo['token'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) error_api('El email no es válido');
        if (strlen($clave) < 8) error_api('La contraseña debe tener al menos 8 caracteres');
        $st = db()->prepare('SELECT id FROM nf_usuarios WHERE email = ?');
        $st->execute([$email]);
        if ($st->fetch()) error_api('Ya existe una cuenta con ese email. Iniciá sesión.');

        $hayUsuarios = (int)db()->query('SELECT COUNT(*) FROM nf_usuarios')->fetchColumn() > 0;
        $role = 'user'; $estado = 'pendiente'; $inv = null;
        // Sistema privado: después del dueño, solo se entra con una invitación
        if ($hayUsuarios && $token === '') error_api('Este sistema es privado: para entrar, pedile al dueño una invitación.', 403);
        if (!$hayUsuarios) {
            // El primero en registrarse es el dueño
            $role = 'admin'; $estado = 'activo';
        } elseif ($token !== '') {
            $st = db()->prepare("SELECT * FROM nf_registros WHERE entidad = 'Invitacion'");
            $st->execute();
            foreach ($st as $f) {
                $d = json_decode($f['datos'], true) ?: [];
                if (hash_equals((string)($d['token'] ?? ''), $token) && ($d['estado'] ?? '') === 'pendiente') { $inv = ['id' => $f['id']] + $d; break; }
            }
            if (!$inv) error_api('La invitación no es válida o ya fue usada');
            if (!empty($inv['vence']) && $inv['vence'] < date('c')) error_api('La invitación venció. Pedile al dueño una nueva.');
            if (strtolower($inv['email']) !== $email) error_api('El email no coincide con la invitación');
            $role = in_array($inv['role'] ?? '', ['admin', 'kiosco'], true) ? $inv['role'] : 'user';
            $estado = 'activo';
        }
        $id = nuevo_id(); $t = ahora();
        db()->prepare('INSERT INTO nf_usuarios (id, email, clave, full_name, role, estado, ver_ganancias, created_date, updated_date) VALUES (?,?,?,?,?,?,0,?,?)')
            ->execute([$id, $email, password_hash($clave, PASSWORD_DEFAULT), $nombre ?: $email, $role, $estado, $t, $t]);
        if ($inv) {
            $d = $inv; unset($d['id']); $d['estado'] = 'completada';
            db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $t, $inv['id']]);
        }
        session_regenerate_id(true);
        $_SESSION['uid'] = $id;
        responder(usuario_publico(buscar_usuario($id)));
    }

    case 'actualizar_me': {
        $u = requiere_login();
        $nombre = trim((string)($cuerpo['full_name'] ?? ''));
        if ($nombre !== '') db()->prepare('UPDATE nf_usuarios SET full_name = ?, updated_date = ? WHERE id = ?')->execute([$nombre, ahora(), $u['id']]);
        if (!empty($cuerpo['password'])) {
            if (strlen((string)$cuerpo['password']) < 8) error_api('La contraseña debe tener al menos 8 caracteres');
            if (!password_verify((string)($cuerpo['password_actual'] ?? ''), $u['clave'])) error_api('La contraseña actual no es correcta');
            db()->prepare('UPDATE nf_usuarios SET clave = ? WHERE id = ?')->execute([password_hash((string)$cuerpo['password'], PASSWORD_DEFAULT), $u['id']]);
        }
        responder(usuario_publico(buscar_usuario($u['id'])));
    }

    // ===== Usuarios (pantalla Configuración) =====
    case 'usuarios_listar': {
        $u = requiere_activo();
        $filas = db()->query('SELECT * FROM nf_usuarios ORDER BY created_date')->fetchAll();
        $lista = array_map('usuario_publico', $filas);
        if (!es_admin($u)) $lista = array_map(fn($x) => ['id' => $x['id'], 'full_name' => $x['full_name'], 'email' => $x['email'], 'role' => $x['role']], $lista);
        responder($lista);
    }

    case 'usuarios_actualizar': {
        $u = requiere_activo();
        if (!es_admin($u)) error_api('Solo el administrador puede modificar usuarios', 403);
        $id = (string)($cuerpo['id'] ?? '');
        $obj = buscar_usuario($id);
        if (!$obj) error_api('Usuario no encontrado', 404);
        $c = $cuerpo['datos'] ?? [];
        $sets = []; $vals = [];
        if (isset($c['role']) && in_array($c['role'], ['admin', 'user', 'kiosco'], true)) {
            if ($id === $u['id'] && $c['role'] !== 'admin') error_api('No podés quitarte el rol de administrador a vos mismo');
            $sets[] = 'role = ?'; $vals[] = $c['role'];
        }
        if (isset($c['estado']) && in_array($c['estado'], ['pendiente', 'activo', 'rechazado'], true)) {
            if ($id === $u['id'] && $c['estado'] !== 'activo') error_api('No podés desactivar tu propio usuario');
            $sets[] = 'estado = ?'; $vals[] = $c['estado'];
        }
        if (array_key_exists('ver_ganancias', $c)) { $sets[] = 'ver_ganancias = ?'; $vals[] = $c['ver_ganancias'] ? 1 : 0; }
        if (isset($c['full_name']) && trim((string)$c['full_name']) !== '') { $sets[] = 'full_name = ?'; $vals[] = trim((string)$c['full_name']); }
        if (!empty($c['password'])) {
            if (strlen((string)$c['password']) < 8) error_api('La contraseña debe tener al menos 8 caracteres');
            $sets[] = 'clave = ?'; $vals[] = password_hash((string)$c['password'], PASSWORD_DEFAULT);
            $sets[] = 'intentos = 0'; $sets[] = 'bloqueado_hasta = NULL';
        }
        if ($sets) {
            $sets[] = 'updated_date = ?'; $vals[] = ahora(); $vals[] = $id;
            db()->prepare('UPDATE nf_usuarios SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($vals);
        }
        responder(usuario_publico(buscar_usuario($id)));
    }

    case 'usuarios_eliminar': {
        $u = requiere_activo();
        if (!es_admin($u)) error_api('Solo el administrador puede eliminar usuarios', 403);
        $id = (string)($cuerpo['id'] ?? '');
        if ($id === $u['id']) error_api('No podés eliminar tu propio usuario');
        db()->prepare('DELETE FROM nf_usuarios WHERE id = ?')->execute([$id]);
        responder(['ok' => true]);
    }

    // ===== Datos =====
    case 'listar': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'read', $u);
        $lim = isset($cuerpo['limite']) ? (int)$cuerpo['limite'] : null;
        responder(listar($e, $u, is_array($cuerpo['filtro'] ?? null) ? $cuerpo['filtro'] : [], $cuerpo['orden'] ?? null, $lim, (int)($cuerpo['saltar'] ?? 0)));
    }

    case 'obtener': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'read', $u);
        $f = obtener_fila($e, (string)($cuerpo['id'] ?? ''));
        if (!$f) error_api('No se encontró el registro', 404);
        responder(fila_a_registro($f, $u));
    }

    case 'crear': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'create', $u);
        $r = crear($e, $cuerpo['datos'] ?? [], $u);
        if ($e === 'Cliente') { require_once __DIR__ . '/clientes.php'; cli_telefono_a_cuentas($r, $u); }
        responder($r);
    }

    case 'crear_varios': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'create', $u);
        $items = $cuerpo['items'] ?? [];
        if (!is_array($items)) error_api('Datos inválidos');
        $pdo = db(); $pdo->beginTransaction();
        $res = [];
        foreach ($items as $it) $res[] = crear($e, $it, $u);
        if ($pdo->inTransaction()) $pdo->commit();
        responder($res);
    }

    case 'actualizar': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'update', $u);
        $datosAct = is_array($cuerpo['datos'] ?? null) ? $cuerpo['datos'] : [];
        // En las cuentas de fiado el empleado solo corrige datos de contacto: el saldo y el historial los mueve el servidor
        if ($e === 'CuentaCorriente' && !es_admin($u)) $datosAct = array_intersect_key($datosAct, array_flip(['cliente_nombre', 'telefono', 'notas']));
        $r = actualizar($e, (string)($cuerpo['id'] ?? ''), $datosAct, $u);
        if ($e === 'Cliente') { require_once __DIR__ . '/clientes.php'; cli_telefono_a_cuentas($r, $u); }
        responder($r);
    }

    case 'eliminar': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'delete', $u);
        db()->prepare('DELETE FROM nf_registros WHERE entidad = ? AND id = ?')->execute([$e, (string)($cuerpo['id'] ?? '')]);
        if ($e === 'Repuesto') rep_idx_borrar((string)($cuerpo['id'] ?? ''));
        responder(['ok' => true]);
    }

    case 'eliminar_varios': {
        $u = requiere_activo();
        $e = (string)($cuerpo['entidad'] ?? '');
        permitir($e, 'delete', $u);
        $q = is_array($cuerpo['filtro'] ?? null) ? $cuerpo['filtro'] : [];
        $ids = array_column(listar($e, $u, $q), 'id');
        $pdo = db(); $pdo->beginTransaction();
        $st = $pdo->prepare('DELETE FROM nf_registros WHERE entidad = ? AND id = ?');
        foreach ($ids as $id) { $st->execute([$e, $id]); if ($e === 'Repuesto') rep_idx_borrar($id); }
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'eliminados' => count($ids)]);
    }

    // ===== Copia de seguridad: restaurar / traer datos desde Base44 =====
    // Conserva los id originales para que no se pierdan los vínculos
    // (cuota → venta, venta → cliente, etc.). Si el registro ya existe, se actualiza.
    case 'importar': {
        $u = requiere_activo();
        if (!es_admin($u)) error_api('Solo el administrador puede restaurar datos', 403);
        $e = (string)($cuerpo['entidad'] ?? '');
        if (!isset(ENTIDADES[$e]) || $e === 'Invitacion') error_api('Sección desconocida: ' . $e);
        $items = $cuerpo['items'] ?? [];
        if (!is_array($items)) error_api('Datos inválidos');
        $pdo = db(); $pdo->beginTransaction();
        $ins = $pdo->prepare('INSERT INTO nf_registros (id, entidad, datos, created_date, updated_date, created_by_id, created_by) VALUES (?,?,?,?,?,?,?)');
        $upd = $pdo->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ? AND entidad = ?');
        $nuevos = 0; $actualizados = 0;
        foreach ($items as $it) {
            if (!is_array($it)) continue;
            $id = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($it['id'] ?? '')) ?: nuevo_id();
            $id = substr($id, 0, 32);
            $creado = (string)($it['created_date'] ?? '') ?: ahora();
            $actual = (string)($it['updated_date'] ?? '') ?: $creado;
            $porId = (string)($it['created_by_id'] ?? '') ?: null;
            $por = (string)($it['created_by'] ?? '') ?: null;
            $datos = json_encode(limpiar_datos($it), JSON_UNESCAPED_UNICODE);
            if (obtener_fila($e, $id)) { $upd->execute([$datos, $actual, $id, $e]); $actualizados++; }
            else { $ins->execute([$id, $e, $datos, $creado, $actual, $porId, $por]); $nuevos++; }
            if ($e === 'Repuesto') rep_idx_guardar($id, json_decode($datos, true) ?: []);
        }
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'nuevos' => $nuevos, 'actualizados' => $actualizados]);
    }

    // ===== Archivos (fotos de comprobantes, cheques, etc.) =====
    case 'subir': {
        requiere_activo();
        global $CFG;
        $f = $_FILES['file'] ?? null;
        if ($f && in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) error_api('El archivo supera el tamaño máximo que permite el hosting (' . ini_get('upload_max_filesize') . ').');
        if (!$f || $f['error'] !== UPLOAD_ERR_OK) error_api('No se pudo subir el archivo');
        if ($f['size'] > ($CFG['max_archivo_mb'] ?? 15) * 1024 * 1024) error_api('El archivo es demasiado grande');
        $ext = strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION));
        $permitidas = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'pdf', 'webm', 'mp3', 'm4a', 'ogg', 'wav', 'mp4', 'xlsx', 'xls', 'csv', 'dbf', 'txt'];
        if (!in_array($ext, $permitidas, true)) error_api('Tipo de archivo no permitido');
        $dir = dirname(__DIR__) . '/uploads/' . date('Y-m');
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $nombre = bin2hex(random_bytes(16)) . '.' . $ext;
        if (!move_uploaded_file($f['tmp_name'], "$dir/$nombre")) error_api('No se pudo guardar el archivo', 500);
        responder(['file_url' => '/uploads/' . date('Y-m') . '/' . $nombre]);
    }

    // ===== Video del vehículo: llega en partes de pocos MB (así no lo frena el límite del hosting) =====
    case 'subir_video': {
        requiere_activo();
        $id = (string)($_GET['id'] ?? '');
        if (!preg_match('/^[a-f0-9]{24}$/', $id)) error_api('Pedido inválido');
        $ext = ($_GET['ext'] ?? '') === 'webm' ? 'webm' : 'mp4';
        $desde = (int)($_GET['desde'] ?? 0);
        $fin = ($_GET['fin'] ?? '') === '1';
        $base = dirname(__DIR__) . '/uploads/videos';
        $partes = $base . '/partes';
        if (!is_dir($partes)) {
            @mkdir($partes, 0755, true);
            @file_put_contents($partes . '/.htaccess', "Require all denied\n");
        }
        foreach (glob($partes . '/*.part') ?: [] as $viejo) if (filemtime($viejo) < time() - 86400) @unlink($viejo);
        $dato = (string)file_get_contents('php://input');
        $largo = strlen($dato);
        if ($largo === 0) error_api('No llegó la parte del video. Probá de nuevo.');
        if ($largo > 16 * 1024 * 1024) error_api('Parte del video demasiado grande');
        $tmp = "$partes/$id.part";
        clearstatcache(true, $tmp);
        $actual = is_file($tmp) ? filesize($tmp) : 0;
        if ($actual === $desde) {
            if ($desde + $largo > 500 * 1024 * 1024) { @unlink($tmp); error_api('El video es demasiado largo (máximo 500 MB)'); }
            if (file_put_contents($tmp, $dato, $desde === 0 ? 0 : FILE_APPEND | LOCK_EX) !== $largo) error_api('No se pudo guardar el video en el hosting', 500);
        } elseif ($actual !== $desde + $largo) {
            // ni es la parte que sigue ni un reintento de la última: se perdió algo en el camino
            error_api('Se cortó la subida del video. Tocá "Publicar" de nuevo.', 409);
        }
        if (!$fin) responder(['ok' => true, 'recibido' => $desde + $largo]);

        $cabeza = (string)file_get_contents($tmp, false, null, 0, 12);
        $valido = $ext === 'mp4' ? substr($cabeza, 4, 4) === 'ftyp' : substr($cabeza, 0, 4) === "\x1A\x45\xDF\xA3";
        if (!$valido) { @unlink($tmp); error_api('El archivo no es un video válido'); }
        $final = "$base/$id.$ext";
        if (!@rename($tmp, $final)) error_api('No se pudo guardar el video en el hosting', 500);
        @chmod($final, 0644);
        // el video anterior de ese vehículo ya no se usa
        $anterior = (string)($_GET['anterior'] ?? '');
        if (preg_match('#^/uploads/videos/([a-f0-9]{24})\.(mp4|webm)$#', $anterior, $m) && $m[1] !== $id) @unlink("$base/{$m[1]}.{$m[2]}");
        responder(['file_url' => "/uploads/videos/$id.$ext"]);
    }

    // ===== Copia de seguridad: descarga (solo el dueño) =====
    case 'respaldo_descargar': {
        $u = requiere_activo();
        if (!es_admin($u)) error_api('Solo el dueño puede descargar las copias', 403);
        require_once __DIR__ . '/ia.php';
        require_once __DIR__ . '/respaldo.php';
        respaldo_descargar((string)($_GET['f'] ?? ''));
    }

    // ===== Funciones especiales =====
    case 'tarea': {
        $u = requiere_activo();
        responder(tarea_leer((string)($cuerpo['id'] ?? ''), $u));
    }

    case 'funcion': {
        $nombre = (string)($cuerpo['nombre'] ?? '');
        $p = $cuerpo['parametros'] ?? [];
        // Tareas largas (IA con búsqueda en internet): se responde enseguida con un número de tarea y se sigue trabajando;
        // la app pregunta cada pocos segundos. Así el hosting nunca corta la conexión por demora.
        if (!empty($cuerpo['fondo'])) { $GLOBALS['__tarea_nombre'] = (string)$nombre; tarea_empezar(requiere_activo()); }

        // Base de productos Infinosky (58 mil códigos de barras de Argentina): datos del producto, sin precios
        if ($nombre === 'buscarProductoBase') {
            requiere_activo();
            $ean = preg_replace('/\D/', '', (string)($p['ean'] ?? ''));
            if (strlen($ean) === 8 || strlen($ean) === 12) $ean = str_pad($ean, 13, '0', STR_PAD_LEFT);
            if (strlen($ean) < 13) responder(['encontrado' => false]);
            $dir = $CFG['base_productos'] ?? (dirname(__DIR__, 2) . '/carga-q0i21irjj1/data');
            $frag = $dir . '/ean/' . substr($ean, -2) . '.json';
            $datos = is_file($frag) ? (json_decode((string)file_get_contents($frag), true) ?: []) : [];
            $x = $datos[$ean] ?? null;
            if (!$x) responder(['encontrado' => false, 'ean' => $ean]);
            responder(['encontrado' => true, 'ean' => $ean, 'nombre' => $x[0] ?? '', 'marca' => $x[1] ?? '',
                       'presentacion' => $x[2] ?? '', 'categoria' => $x[3] ?? '']);
        }

        if ($nombre === 'enviarInvitacion') {
            $u = requiere_activo();
            if (!es_admin($u)) error_api('Solo el administrador puede invitar usuarios', 403);
            $email = strtolower(trim((string)($p['email'] ?? '')));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) error_api('El email no es válido');
            $token = bin2hex(random_bytes(16));
            crear('Invitacion', ['email' => $email, 'role' => in_array($p['role'] ?? '', ['admin', 'kiosco'], true) ? $p['role'] : 'user', 'token' => $token, 'estado' => 'pendiente', 'vence' => date('c', time() + 7 * 86400), 'creado_por_nombre' => $u['full_name'] ?: $u['email']], $u);
            $base = rtrim((string)($p['appUrl'] ?? ''), '/');
            responder(['ok' => true, 'link' => $base . '/registro-invitado?token=' . $token]);
        }

        if ($nombre === 'completarInvitacion') {
            $token = (string)($p['token'] ?? '');
            if ($token === '') error_api('Falta el código de invitación');
            $st = db()->prepare("SELECT * FROM nf_registros WHERE entidad = 'Invitacion'");
            $st->execute();
            foreach ($st as $f) {
                $d = json_decode($f['datos'], true) ?: [];
                if (hash_equals((string)($d['token'] ?? ''), $token)) {
                    responder(['email' => $d['email'], 'role' => $d['role'], 'estado' => $d['estado']]);
                }
            }
            error_api('La invitación no es válida', 404);
        }

        // Stock de la casa de repuestos
        if (in_array($nombre, ['stockPresupuestoAceptar', 'stockEncargueSena', 'stockConcretarEncargue', 'stockVentaCliente', 'stockVentasLista', 'ccMovimiento', 'cuotaCobrar', 'cuotaAnularCobro'], true)) {
            require_once __DIR__ . '/stock.php';
            require_once __DIR__ . '/circuito.php';
            funcion_circuito($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (in_array($nombre, ['respaldoLista', 'respaldoHacer'], true)) {
            require_once __DIR__ . '/ia.php';
            require_once __DIR__ . '/respaldo.php';
            funcion_respaldo($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (in_array($nombre, ['reporteResumenDia', 'reporteRentabilidad'], true)) {
            require_once __DIR__ . '/ia.php';
            require_once __DIR__ . '/reportes.php';
            funcion_reportes($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (in_array($nombre, ['stockClientesBuscar', 'stockClienteFicha', 'stockClienteVehiculo'], true)) {
            require_once __DIR__ . '/clientes.php';
            funcion_clientes($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Seguridad del autocobro (foto de cada compra, revisión con IA)
        if (str_starts_with($nombre, 'seg')) {
            require_once __DIR__ . '/seguridad.php';
            funcion_seguridad($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Clientes habilitados por reconocimiento facial para el autocobro
        if (str_starts_with($nombre, 'cara')) {
            require_once __DIR__ . '/caras.php';
            funcion_caras($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Cuenta del cliente: link para que vea su cuenta, límite de fiado y puntos
        if (str_starts_with($nombre, 'ctaCli')) {
            require_once __DIR__ . '/cuentacliente.php';
            funcion_cuentacliente($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Fotos de productos: biblioteca propia, bases libres y foto con el celular
        if (str_starts_with($nombre, 'foto')) {
            require_once __DIR__ . '/ia.php';
            require_once __DIR__ . '/fotos.php';
            funcion_fotos($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Ficha de producto desde la foto del envase (productos que no están en la base)
        if (str_starts_with($nombre, 'ficha')) {
            require_once __DIR__ . '/ficha.php';
            funcion_ficha($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Vencimientos: fecha leída con la cámara, avisos por categoría y ofertas
        if (str_starts_with($nombre, 'venc')) {
            require_once __DIR__ . '/vencimientos.php';
            funcion_vencimientos($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Pantalla de ofertas (TV) y tienda online
        if (str_starts_with($nombre, 'tv') || str_starts_with($nombre, 'tienda')) {
            require_once __DIR__ . '/publico.php';
            if (str_starts_with($nombre, 'tv')) funcion_tv($nombre, is_array($p) ? $p : [], requiere_activo());
            else funcion_tienda($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Control diario de stock (robo hormiga)
        if (str_starts_with($nombre, 'campo')) {
            require_once __DIR__ . '/campo.php';
            funcion_campo($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'agro')) {
            require_once __DIR__ . '/agro.php';
            funcion_agro($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'gastro')) {
            require_once __DIR__ . '/gastro.php';
            funcion_gastro($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'push')) {
            require_once __DIR__ . '/push.php';
            funcion_push($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'soporte')) {
            require_once __DIR__ . '/soporte.php';
            funcion_soporte($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'conteo')) {
            require_once __DIR__ . '/stock.php';
            require_once __DIR__ . '/conteo.php';
            funcion_conteo($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Factura electrónica de ARCA
        if (str_starts_with($nombre, 'arca')) {
            require_once __DIR__ . '/arca.php';
            funcion_arca($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Varias sucursales
        if (str_starts_with($nombre, 'suc')) {
            require_once __DIR__ . '/sucursales.php';
            funcion_sucursales($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Caja sin internet: copia liviana de productos y promociones para el equipo
        if (str_starts_with($nombre, 'offline')) {
            require_once __DIR__ . '/stock.php';
            require_once __DIR__ . '/offline.php';
            funcion_offline($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Promociones: 2x1, 2da unidad al X %, combos
        if (str_starts_with($nombre, 'promo')) {
            require_once __DIR__ . '/stock.php';
            require_once __DIR__ . '/promos.php';
            funcion_promos($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Compras y coordinación de empresas: pedidos internos, compras con aprobación y seguimiento
        if (str_starts_with($nombre, 'coord')) {
            require_once __DIR__ . '/coordinacion.php';
            funcion_coord($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Proveedores y compras: comparador de precios, aumentos, ficha y pedido sugerido
        if (str_starts_with($nombre, 'compra')) {
            require_once __DIR__ . '/compras.php';
            funcion_compras($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Carnicería: media res, despostada, conteo de cámara e informe
        if (str_starts_with($nombre, 'carne')) {
            require_once __DIR__ . '/carniceria.php';
            funcion_carniceria($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        // Autocobro con QR de Mercado Pago
        if (str_starts_with($nombre, 'mp')) {
            require_once __DIR__ . '/mp.php';
            funcion_mp($nombre, is_array($p) ? $p : [], requiere_activo());
        }
        if (str_starts_with($nombre, 'stock')) {
            require_once __DIR__ . '/stock.php';
            funcion_stock($nombre, is_array($p) ? $p : [], requiere_activo());
            error_api('Función desconocida: ' . $nombre, 404);
        }

        if ($nombre === 'registrarVenta') {
            $u = requiere_activo();
            permitir('Venta', 'create', $u);
            $v = is_array($p['venta'] ?? null) ? $p['venta'] : error_api('Faltan los datos de la venta');
            $vid = (string)($v['vehiculo_id'] ?? '');
            $vehFila = $vid !== '' ? obtener_fila('Vehiculo', $vid) : null;
            if (!$vehFila) error_api('Elegí un vehículo del stock');
            $veh = json_decode($vehFila['datos'], true) ?: [];
            if (!in_array($veh['estado'] ?? 'en_stock', ['en_stock', 'reservado', 'reacondicionamiento'], true)) {
                error_api('Ese vehículo ya figura como vendido. Actualizá la pantalla.');
            }
            $forma = (string)($v['forma_pago'] ?? 'contado');
            $cuotas = is_array($p['cuotas'] ?? null) ? $p['cuotas'] : [];
            if (in_array($forma, ['cuotas', 'mixto'], true) && (!$cuotas || (float)($v['monto_cuota'] ?? 0) <= 0)) {
                error_api('Completá la cantidad de cuotas y el monto de cada cuota');
            }
            $pv = !empty($v['permuta']) ? (float)($v['permuta_valor'] ?? 0) : 0;
            if (!empty($v['permuta']) && $pv <= 0) error_api('Ingresá el valor de toma del vehículo usado');
            $permVeh = is_array($p['permuta_vehiculo'] ?? null) ? $p['permuta_vehiculo'] : null;
            $norm = fn($x) => strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)$x));
            if ($permVeh) {
                $pat = $norm($permVeh['patente'] ?? '');
                if ($pat === '') error_api('Falta la patente del vehículo tomado en permuta');
                $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'Vehiculo'");
                $st->execute();
                foreach ($st as $f) {
                    $d = json_decode($f['datos'], true) ?: [];
                    if ($norm($d['patente'] ?? '') === $pat && ($d['estado'] ?? '') !== 'vendido') {
                        error_api('Ya hay un vehículo en stock con la patente ' . $pat . '. Revisá la patente del usado.');
                    }
                }
                $permVeh['patente'] = $pat;
                $permVeh['precio_compra'] = $pv;        // la toma es el costo del usado
                $permVeh['estado'] = $permVeh['estado'] ?? 'reacondicionamiento';
            }
            $pdo = db(); $pdo->beginTransaction();
            $venta = crear('Venta', $v, $u);
            foreach ($cuotas as $c) {
                if (!is_array($c)) continue;
                $c['venta_id'] = $venta['id'];
                crear('Cuota', $c, $u);
            }
            actualizar('Vehiculo', $vid, ['estado' => 'vendido', 'cliente_id' => (string)($v['cliente_id'] ?? '')], $u);
            if ($permVeh) crear('Vehiculo', $permVeh, $u);
            foreach ((array)($p['movimientos'] ?? []) as $m) if (is_array($m) && (float)($m['monto'] ?? 0) > 0) crear('Movimiento', $m, $u);
            if ($pdo->inTransaction()) $pdo->commit();
            responder(['ok' => true, 'venta' => fila_a_registro(obtener_fila('Venta', $venta['id']), $u)]);
        }

        // Video del vehículo filmado de corrido: la IA mira cuadros de todo el video y dice qué muestra cada uno
        if ($nombre === 'videoAutoAnalizar') {
            requiere_activo();
            require_once __DIR__ . '/ia.php';
            @set_time_limit(0);
            // el celular manda "hojas" con hasta 12 cuadros numerados cada una (subidas como fotos)
            $hojas = array_slice(array_values(array_filter((array)($p['hojas'] ?? []), 'is_string')), 0, 8);
            $n = max(1, min(96, (int)($p['n'] ?? 0)));
            if (!$hojas || empty($p['n'])) error_api('No llegaron imágenes del video');
            $adj = [];
            foreach ($hojas as $i => $url) {
                if (!preg_match('#^/uploads/\d{4}-\d{2}/[a-f0-9]{32}\.jpg$#', $url)) error_api('Imagen del video inválida');
                $adj[] = ['type' => 'text', 'text' => 'Hoja ' . ($i + 1) . ':'];
                $adj[] = ia_adjunto($url);
            }
            $tipo = ($p['tipo'] ?? '') === 'moto' ? 'una moto' : (($p['tipo'] ?? '') === 'auto' ? 'un auto' : 'un vehículo (auto, camioneta o moto)');
            $nh = count($hojas);
            $d = ia_json("Hay $n cuadros, en orden, de UN video que filmó una agencia de autos mostrando $tipo usado para venderlo. Lo filmaron de corrido con el celular, caminando alrededor del vehículo y después adentro.
Te los paso en $nh hoja(s): cada hoja es una grilla de hasta 12 cuadros (4 por fila, de izquierda a derecha y de arriba a abajo) y cada cuadro tiene su NÚMERO en un recuadro amarillo arriba a la izquierda. Usá ese número.
Para CADA cuadro (del 1 al $n) decí qué parte del vehículo muestra principalmente:
- frente: la trompa, parrilla, ópticas delanteras, el vehículo visto de adelante o en diagonal desde adelante
- lateral: un costado (cualquiera de los dos), puertas, llantas vistas de costado
- atras: la cola, ópticas traseras, portón o tapa del baúl cerrada
- interior: asientos, butacas, techo, puertas por dentro, volante visto desde atrás
- tablero: tablero de instrumentos, cuentakilómetros, pantalla, consola, climatizador
- baul: baúl o portón ABIERTO mostrando el espacio de carga o la rueda de auxilio
- motor: capot abierto con el motor a la vista
- detalle: primer plano de una llanta, una óptica, un emblema o algo puntual del vehículo
Y si el cuadro SIRVE para mostrarle a un cliente: sirve=false si está muy movido o borroso, apunta al piso, al cielo o a otra cosa, hay un dedo o una persona tapando, o casi no se ve el vehículo.
Los cuadros seguidos suelen mostrar lo mismo: mantené la coherencia y cambiá de parte solo cuando de verdad cambia.
Si en algún cuadro se leen claramente los kilómetros del tablero, ponelos en \"km\" (solo el número); si no, null.
Devolvé SOLO este JSON: {\"cuadros\":[{\"n\":1,\"parte\":\"frente\",\"sirve\":true}],\"km\":null} con exactamente $n elementos en \"cuadros\".", $adj, 4000, ia_modelo_potente());
            $validas = ['frente', 'lateral', 'atras', 'interior', 'tablero', 'baul', 'motor', 'detalle'];
            $res = array_fill(0, $n, ['parte' => 'x', 'sirve' => false]);
            foreach ((array)($d['cuadros'] ?? []) as $k => $c) {
                if (!is_array($c)) continue;
                $i = isset($c['n']) && is_numeric($c['n']) ? (int)$c['n'] - 1 : (int)$k;
                if ($i < 0 || $i >= $n) continue;
                $parte = strtolower(solo_texto($c['parte'] ?? ''));
                $res[$i] = ['parte' => in_array($parte, $validas, true) ? $parte : 'x', 'sirve' => ($c['sirve'] ?? true) !== false];
            }
            $km = isset($d['km']) && is_numeric($d['km']) ? (int)$d['km'] : null;
            responder(['cuadros' => $res, 'km' => $km]);
        }

        // WhatsApp que aparece en la página pública de los vehículos (/autos)
        if ($nombre === 'autosAjustes') {
            $u = requiere_activo();
            require_once __DIR__ . '/ia.php';
            if (is_array($p) && array_key_exists('whatsapp', $p)) {
                if (!es_admin($u)) error_api('Solo el dueño puede cambiar el WhatsApp de la página', 403);
                $wa = preg_replace('/\D/', '', (string)$p['whatsapp']);
                if ($wa !== '') {
                    if (str_starts_with($wa, '549')) { /* ya está completo */ }
                    elseif (str_starts_with($wa, '54')) $wa = '549' . substr($wa, 2);
                    else {
                        $wa = ltrim($wa, '0');
                        if (strlen($wa) !== 10) error_api('Escribí el número con la característica, sin 0 ni 15. Ej: 2392 412345');
                        $wa = '549' . $wa;
                    }
                    if (strlen($wa) !== 13) error_api('El número de WhatsApp no es válido. Ej: 2392 412345');
                }
                ajuste_guardar('autos_whatsapp', $wa);
            }
            responder(['whatsapp' => (string)ajuste_leer('autos_whatsapp')]);
        }

        // Voz, escaneo de cheques/comprobantes y asistente de chat
        require_once __DIR__ . '/ia.php';
        funcion_ia($nombre, is_array($p) ? $p : [], requiere_activo());
    }

    // ===== Inteligencia artificial: estado y clave (Configuración) =====
    case 'ia_estado': {
        $u = requiere_activo();
        require_once __DIR__ . '/ia.php';
        $clave = ia_clave();
        $uso = explode('|', (string)ajuste_leer('ia_modelo_en_uso'));
        responder(['activa' => $clave !== '', 'clave' => es_admin($u) && $clave !== '' ? substr($clave, 0, 12) . '…' . substr($clave, -4) : null,
                   'modelo_en_uso' => $uso[0] ?: null, 'modelo_fecha' => $uso[1] ?? null,
                   'errores' => es_admin($u) && is_file(tarea_dir() . '/errores.log') ? array_slice(file(tarea_dir() . '/errores.log', FILE_IGNORE_NEW_LINES) ?: [], -3) : []]);
    }

    case 'ia_guardar': {
        $u = requiere_activo();
        if (!es_admin($u)) error_api('Solo el administrador puede cambiar esto', 403);
        require_once __DIR__ . '/ia.php';
        $clave = trim((string)($cuerpo['clave'] ?? ''));
        if ($clave !== '' && !preg_match('/^sk-ant-[A-Za-z0-9_\-]{20,}$/', $clave)) error_api('Esa no parece una clave de Anthropic. Tiene que empezar con sk-ant-');
        $anterior = ia_clave();
        ajuste_guardar('ia_clave', $clave);
        if ($clave !== '') {
            try {
                $r = ia_pedir('Respondé solo con la palabra OK.', [['role' => 'user', 'content' => 'Prueba']], 5);
            } catch (Throwable $e) { ajuste_guardar('ia_clave', $anterior); throw $e; }
        }
        responder(['ok' => true, 'activa' => $clave !== '']);
    }

    default:
        error_api('Acción desconocida', 404);
}
} catch (IAError $e) {
    error_api($e->getMessage(), $e->getCode() ?: 502);
} catch (PDOException $e) {
    if (db()->inTransaction()) db()->rollBack();
    error_api('Error de base de datos: ' . $e->getMessage(), 500);
}
