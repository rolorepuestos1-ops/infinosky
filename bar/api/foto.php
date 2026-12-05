<?php
// Sirve la foto de un producto (pública: es para el catálogo). Solo números de código o fotos propias.
require_once __DIR__ . '/fotos.php';
$e = (string)($_GET['e'] ?? '');
if (!preg_match('/^(\d{8,14}|p\w{1,40})$/', $e)) { http_response_code(404); exit; }
$r = foto_dir() . "/$e.jpg";
if (!is_file($r)) { http_response_code(404); exit; }
header('Content-Type: image/jpeg');
header('Cache-Control: public, max-age=2592000');
header('X-Content-Type-Options: nosniff');
header('Content-Length: ' . filesize($r));
readfile($r);
