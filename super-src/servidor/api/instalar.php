<?php
// ============================================================
//  Infinosky Super — Instalación inicial (se usa UNA sola vez)
//  Pide la contraseña de la base de datos, la prueba y la guarda
//  en config.php. Cuando ya está configurado, esta página se
//  bloquea sola.
// ============================================================

declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('X-Frame-Options: DENY');

// La contraseña se guarda en config.local.php (no viene en las actualizaciones,
// así cada actualización automática del sistema no la borra).
$local = __DIR__ . '/config.local.php';
$cfg = require __DIR__ . '/config.php';
$instalado = file_exists($local) || ($cfg['db_clave'] ?? '') !== 'CLAVE_DE_LA_BASE';
$mensaje = ''; $ok = false;

if (!$instalado && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $clave = (string)($_POST['clave'] ?? '');
    if ($clave === '') {
        $mensaje = 'Escribí la contraseña de la base de datos.';
    } else {
        try {
            new PDO("mysql:host={$cfg['db_host']};dbname={$cfg['db_nombre']};charset=utf8mb4", $cfg['db_usuario'], $clave, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 10]);
            $contenido = "<?php\n// Generado por instalar.php. No borrar: tiene la contraseña de la base.\nreturn " . var_export(['db_clave' => $clave], true) . ";\n";
            if (file_put_contents($local, $contenido) === false) {
                $mensaje = 'La contraseña es correcta, pero no se pudo guardar. Avisale a Claude.';
            } else {
                $ok = true; $instalado = true;
            }
        } catch (Throwable $e) {
            sleep(2);
            $mensaje = 'No se pudo conectar: la contraseña no es correcta. Revisala en hPanel → Bases de datos.';
        }
    }
}
?><!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Instalación — Infinosky Super</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #0b1220; color: #e5e7eb; margin: 0; padding: 24px 16px; }
  .caja { max-width: 420px; margin: 40px auto; background: #111a2e; border: 1px solid #23304d; border-radius: 16px; padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  p { line-height: 1.5; color: #b6c0d4; }
  label { display: block; font-weight: 600; margin: 16px 0 6px; }
  input { width: 100%; box-sizing: border-box; font-size: 17px; padding: 12px; border-radius: 10px; border: 1px solid #33415f; background: #0b1220; color: #fff; }
  button, .boton { display: block; width: 100%; box-sizing: border-box; text-align: center; margin-top: 16px; padding: 14px; font-size: 17px; font-weight: 600; border: 0; border-radius: 10px; background: #2563eb; color: #fff; text-decoration: none; }
  .error { background: #3b1220; color: #fecaca; padding: 12px; border-radius: 10px; margin-top: 12px; }
  .ok { background: #0f2e1d; color: #bbf7d0; padding: 12px; border-radius: 10px; margin-top: 12px; }
  code { background: #0b1220; padding: 2px 6px; border-radius: 6px; }
</style>
</head>
<body>
<div class="caja">
<?php if ($ok): ?>
  <h1>✅ ¡Instalación lista!</h1>
  <div class="ok">La base de datos quedó conectada.</div>
  <p>Ahora entrá al sistema y tocá <strong>"Crear una"</strong> cuenta. <strong>La primera cuenta queda como dueño.</strong></p>
  <a class="boton" href="/register">Crear mi cuenta de dueño</a>
<?php elseif ($instalado): ?>
  <h1>Ya está instalado</h1>
  <p>El sistema ya tiene la base de datos configurada. Esta página quedó bloqueada por seguridad.</p>
  <a class="boton" href="/">Ir al sistema</a>
<?php else: ?>
  <h1>Instalación de Infinosky Super</h1>
  <p>Base de datos: <code><?= htmlspecialchars($cfg['db_nombre']) ?></code><br>Usuario: <code><?= htmlspecialchars($cfg['db_usuario']) ?></code></p>
  <form method="post" autocomplete="off">
    <label for="clave">Contraseña de la base de datos</label>
    <input id="clave" name="clave" type="password" required autofocus>
    <button type="submit">Conectar</button>
  </form>
  <?php if ($mensaje): ?><div class="error"><?= htmlspecialchars($mensaje) ?></div><?php endif; ?>
  <p style="font-size:13px">Es la contraseña que pusiste al crear la base en hPanel. Se usa una sola vez.</p>
<?php endif; ?>
</div>
</body>
</html>
