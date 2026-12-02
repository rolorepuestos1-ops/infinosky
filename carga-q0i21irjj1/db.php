<?php
// Base de datos del stock (SQLite).
// Se guarda FUERA de la carpeta pública y fuera de lo que publica GitHub,
// así un nuevo despliegue nunca la borra y nadie la puede descargar.

function carpeta_datos(): string {
    $candidatas = [
        dirname(__DIR__, 2) . '/infinosky-datos',   // .../domains/infinosky.com/infinosky-datos (fuera de public_html)
        dirname(__DIR__) . '/.infinosky-datos',     // respaldo dentro del sitio (bloqueado por .htaccess)
    ];
    foreach ($candidatas as $dir) {
        if (is_dir($dir) || @mkdir($dir, 0750, true)) {
            if (is_writable($dir)) {
                if (!is_file("$dir/.htaccess")) @file_put_contents("$dir/.htaccess", "Require all denied\n");
                return $dir;
            }
        }
    }
    throw new RuntimeException('No hay carpeta con permiso de escritura para la base de datos.');
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $pdo = new PDO('sqlite:' . carpeta_datos() . '/stock.sqlite');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    $pdo->exec('
        CREATE TABLE IF NOT EXISTS productos (
            ean TEXT PRIMARY KEY,
            nombre TEXT NOT NULL,
            marca TEXT DEFAULT "",
            presentacion TEXT DEFAULT "",
            categoria TEXT DEFAULT "",
            propio INTEGER DEFAULT 0,          -- 1 = lo cargó el comercio (no estaba en la base)
            creado TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS movimientos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ean TEXT NOT NULL REFERENCES productos(ean),
            cantidad INTEGER NOT NULL,
            usuario TEXT DEFAULT "",
            fecha TEXT DEFAULT CURRENT_TIMESTAMP,
            anulado INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_mov_ean ON movimientos(ean);
        CREATE INDEX IF NOT EXISTS idx_mov_fecha ON movimientos(fecha);
    ');
    return $pdo;
}
