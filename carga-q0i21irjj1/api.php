<?php
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
if (empty($_SESSION['ok'])) { http_response_code(403); echo '{"error":"sin acceso"}'; exit; }

function responder($datos, int $codigo = 200): void {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}
function ean_ok(string $c): bool {
    if (!preg_match('/^\d{13,14}$/', $c)) return false;
    $d = array_map('intval', str_split($c)); $dv = array_pop($d); $t = 0;
    foreach (array_reverse($d) as $i => $n) $t += $n * ($i % 2 === 0 ? 3 : 1);
    return (10 - $t % 10) % 10 === $dv;
}
function texto($v, int $max = 120): string {
    return mb_substr(trim(preg_replace('/\s+/', ' ', (string)$v)), 0, $max);
}

// ---------- Base de productos (archivos generados por GitHub, solo lectura)
$f = $_GET['f'] ?? '';
if ($f === 'info' || preg_match('/^ean\/(\d\d)$/', $f, $m)) {
    $ruta = $f === 'info' ? __DIR__ . '/data/info.json' : __DIR__ . '/data/ean/' . $m[1] . '.json';
    if (!is_file($ruta)) responder(['error' => 'no existe'], 404);
    header('Cache-Control: private, max-age=3600');
    readfile($ruta);
    exit;
}

require __DIR__ . '/db.php';
try {
    $db = db();

    // ---------- Consultas
    if ($f === 'producto') {                       // producto cargado por el comercio
        $ean = preg_replace('/\D/', '', $_GET['ean'] ?? '');
        $st = $db->prepare('SELECT ean, nombre, marca, presentacion, categoria, propio FROM productos WHERE ean = ?');
        $st->execute([$ean]);
        responder($st->fetch() ?: null);
    }
    if ($f === 'stock') {
        $filas = $db->query('
            SELECT p.ean, p.nombre, p.marca, p.presentacion, SUM(m.cantidad) AS cantidad, MAX(m.fecha) AS ultima
            FROM movimientos m JOIN productos p ON p.ean = m.ean
            WHERE m.anulado = 0
            GROUP BY p.ean HAVING SUM(m.cantidad) <> 0
            ORDER BY ultima DESC')->fetchAll();
        $tot = $db->query('SELECT COUNT(DISTINCT ean) AS productos, COALESCE(SUM(cantidad),0) AS unidades FROM movimientos WHERE anulado = 0')->fetch();
        responder(['items' => $filas, 'totales' => $tot]);
    }
    if ($f === 'movimientos') {
        $filas = $db->query('
            SELECT m.id, m.ean, p.nombre, m.cantidad, m.usuario, m.fecha, m.anulado
            FROM movimientos m JOIN productos p ON p.ean = m.ean
            ORDER BY m.id DESC LIMIT 30')->fetchAll();
        responder($filas);
    }

    // ---------- Acciones
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $in = json_decode(file_get_contents('php://input'), true) ?: [];
        $accion = $in['accion'] ?? '';

        if ($accion === 'cargar') {
            $ean = preg_replace('/\D/', '', (string)($in['ean'] ?? ''));
            $cant = (int)($in['cantidad'] ?? 0);
            $nombre = texto($in['nombre'] ?? '');
            if (!ean_ok($ean)) responder(['error' => 'Código inválido'], 400);
            if ($cant === 0 || abs($cant) > 100000) responder(['error' => 'Cantidad inválida'], 400);
            if ($nombre === '') responder(['error' => 'Falta el nombre'], 400);
            $db->beginTransaction();
            // Guarda el producto la primera vez; si ya existe, no pisa lo que haya.
            $db->prepare('INSERT OR IGNORE INTO productos (ean, nombre, marca, presentacion, categoria, propio) VALUES (?,?,?,?,?,?)')
               ->execute([$ean, $nombre, texto($in['marca'] ?? ''), texto($in['presentacion'] ?? '', 40),
                          texto($in['categoria'] ?? ''), !empty($in['propio']) ? 1 : 0]);
            $db->prepare('INSERT INTO movimientos (ean, cantidad, usuario) VALUES (?,?,?)')
               ->execute([$ean, $cant, texto($in['usuario'] ?? '', 40)]);
            $id = (int)$db->lastInsertId();
            $db->commit();
            $total = $db->prepare('SELECT COALESCE(SUM(cantidad),0) FROM movimientos WHERE ean = ? AND anulado = 0');
            $total->execute([$ean]);
            responder(['ok' => true, 'id' => $id, 'stock' => (int)$total->fetchColumn()]);
        }

        if ($accion === 'deshacer') {
            $st = $db->prepare('UPDATE movimientos SET anulado = 1 WHERE id = ? AND anulado = 0');
            $st->execute([(int)($in['id'] ?? 0)]);
            responder(['ok' => $st->rowCount() === 1]);
        }
    }
    responder(['error' => 'Pedido desconocido'], 404);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('infinosky api: ' . $e->getMessage());
    responder(['error' => 'Error del servidor. Probá de nuevo.'], 500);
}
