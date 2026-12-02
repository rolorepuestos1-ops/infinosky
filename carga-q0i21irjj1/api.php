<?php
session_start();
if (empty($_SESSION['ok'])) { http_response_code(403); exit; }
$f = $_GET['f'] ?? '';
if ($f === 'info') {
    $ruta = __DIR__ . '/data/info.json';
} elseif (preg_match('/^ean\/(\d\d)$/', $f, $m)) {
    $ruta = __DIR__ . '/data/ean/' . $m[1] . '.json';
} else {
    http_response_code(404); exit;
}
if (!is_file($ruta)) { http_response_code(404); exit; }
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, max-age=3600');
readfile($ruta);
