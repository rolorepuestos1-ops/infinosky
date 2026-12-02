<?php
session_start();
require __DIR__ . '/config.php';

$error = '';
if (isset($_POST['clave'])) {
    if (hash_equals(CLAVE_SHA256, hash('sha256', (string)$_POST['clave']))) {
        session_regenerate_id(true);
        $_SESSION['ok'] = true;
        header('Location: ./');
        exit;
    }
    $error = 'Clave incorrecta';
    usleep(800000); // frena intentos repetidos
}
if (isset($_GET['salir'])) {
    session_destroy();
    header('Location: ./');
    exit;
}

if (!empty($_SESSION['ok'])) {
    $html = file_get_contents(__DIR__ . '/escanear/index.html');
    // La pantalla pide los datos a api.php (protegido) en vez de leer la carpeta data.
    echo str_replace('<script src=', "<script>window.API = 'api.php';</script>\n<script src=", $html);
    exit;
}
?><!DOCTYPE html>
<html lang="es-AR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Infinosky — Acceso</title>
<style>
 body{font-family:system-ui,-apple-system,sans-serif;background:#070b1f;color:#eef2ff;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:20px}
 form{background:#111836;border:1.5px solid #26305e;border-radius:18px;padding:26px;width:100%;max-width:360px}
 h1{font-size:1.3rem;margin:0 0 6px}p{color:#b7c0e0;margin:0 0 18px}
 input{width:100%;box-sizing:border-box;font-size:1.2rem;padding:14px;border-radius:12px;border:1.5px solid #26305e;background:#0b1030;color:#eef2ff}
 button{width:100%;margin-top:12px;padding:15px;font-size:1.1rem;font-weight:700;border:0;border-radius:12px;background:linear-gradient(90deg,#38e1ff,#8b7bff);color:#070b1f}
 .e{color:#ff7a8a;margin-top:10px}
</style></head><body>
<form method="post">
 <h1>Cargar mercadería</h1><p>Demo privada de Infinosky</p>
 <input type="password" name="clave" placeholder="Clave" autofocus autocomplete="current-password">
 <button>Entrar</button>
 <?php if ($error) echo '<p class="e">' . htmlspecialchars($error) . '</p>'; ?>
</form></body></html>
