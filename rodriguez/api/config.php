<?php
// ============================================================
//  CONFIGURACIÓN DE INFINOSKY SUPER
//  La base de datos es SQLite y se guarda FUERA de la carpeta pública
//  (y fuera de lo que publica GitHub): un nuevo despliegue nunca la borra
//  y nadie la puede descargar desde internet.
//  Para usar MySQL en otra instalación: crear config.local.php con
//  db_host / db_nombre / db_usuario / db_clave y 'dsn' => ''.
// ============================================================

// Cada instalación (carpeta del sitio: super, fedea, bar…) tiene su propia base de datos, fuera del sitio
$instalacion = preg_replace('/[^a-z0-9_-]/', '', strtolower(basename(dirname(__DIR__))));
$carpeta = dirname(__DIR__, 3) . '/infinosky-' . ($instalacion === 'super' || $instalacion === '' ? 'super' : $instalacion) . '-datos';
if (!is_dir($carpeta)) @mkdir($carpeta, 0750, true);
if (!is_dir($carpeta) || !is_writable($carpeta)) {        // respaldo dentro del sitio, bloqueado por .htaccess
    $carpeta = dirname(__DIR__) . '/.datos';
    if (!is_dir($carpeta)) @mkdir($carpeta, 0750, true);
    if (!is_file("$carpeta/.htaccess")) @file_put_contents("$carpeta/.htaccess", "Require all denied\n");
}

// Rubro fijo según la instalación (la del súper deja elegir entre súper y bar)
$rubros = ['super' => 'super', 'campo' => 'campo', 'agro' => 'agro', 'agroquimicos' => 'agro', 'fedea' => 'agro', 'bar' => 'gastro', 'rodriguez' => 'campo', 'compras' => 'compras'];

return [
    'rubro'       => $rubros[$instalacion] ?? null,
    'dsn'         => 'sqlite:' . $carpeta . '/super.sqlite',
    'db_host'     => 'localhost',
    'db_nombre'   => '',
    'db_usuario'  => '',
    'db_clave'    => '',

    // La clave de inteligencia artificial (voz y escaneo) se carga desde la app:
    // Configuración → Inteligencia artificial.
    'ia_modelo' => 'claude-opus-5-5',
    'zona_horaria' => 'America/Argentina/Buenos_Aires',
    'max_archivo_mb' => 60,
];
