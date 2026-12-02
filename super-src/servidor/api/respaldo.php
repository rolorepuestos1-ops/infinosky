<?php
// ============================================================
//  Copia de seguridad diaria de TODA la información
//  (registros, usuarios y ajustes) en archivos comprimidos.
//  Se hace sola una vez por día y se guardan las últimas 14.
//  El dueño las puede descargar a su computadora desde Configuración.
// ============================================================

const RESPALDO_DIAS = 14;

function respaldo_dir(): string {
    $d = tarea_dir() . '/respaldos'; // carpeta protegida (nadie la puede abrir desde internet)
    if (!is_dir($d)) @mkdir($d, 0700, true);
    return $d;
}
function respaldo_lista(): array {
    $out = [];
    foreach (glob(respaldo_dir() . '/nf-*.json.gz') ?: [] as $f) $out[] = ['archivo' => basename($f), 'fecha' => date('Y-m-d H:i', filemtime($f)), 'mb' => round(filesize($f) / 1048576, 1)];
    usort($out, fn($a, $b) => strcmp($b['archivo'], $a['archivo']));
    return $out;
}
// Arma la copia: un renglón JSON por registro, comprimido (se escribe de a poco, no ocupa memoria)
function respaldo_hacer(): array {
    @set_time_limit(0);
    $nombre = 'nf-' . date('Y-m-d_His') . '.json.gz';
    $tmp = respaldo_dir() . '/' . $nombre . '.parcial';
    $gz = gzopen($tmp, 'wb6');
    if (!$gz) throw new RuntimeException('No se pudo crear el archivo de la copia');
    $cuenta = ['registros' => 0, 'usuarios' => 0, 'ajustes' => 0];
    gzwrite($gz, json_encode(['tipo' => 'cabecera', 'sistema' => 'Infinosky Super', 'fecha' => date('c'), 'version' => 1]) . "\n");
    // de a 2000 por vez, para no llenar la memoria con 150.000 artículos
    $ultimo = ''; $st = db()->prepare('SELECT * FROM nf_registros WHERE id > ? ORDER BY id LIMIT 2000');
    do {
        $st->execute([$ultimo]); $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        foreach ($filas as $f) { gzwrite($gz, json_encode(['t' => 'r'] + $f, JSON_UNESCAPED_UNICODE) . "\n"); $cuenta['registros']++; $ultimo = $f['id']; }
    } while (count($filas) === 2000);
    foreach (db()->query('SELECT * FROM nf_usuarios') as $f) { gzwrite($gz, json_encode(['t' => 'u'] + $f, JSON_UNESCAPED_UNICODE) . "\n"); $cuenta['usuarios']++; }
    foreach (db()->query('SELECT * FROM nf_ajustes') as $f) {
        if (in_array($f['clave'], ['ia_clave'], true)) continue; // la clave de la IA no viaja en la copia
        gzwrite($gz, json_encode(['t' => 'a'] + $f, JSON_UNESCAPED_UNICODE) . "\n"); $cuenta['ajustes']++;
    }
    gzwrite($gz, json_encode(['tipo' => 'fin'] + $cuenta) . "\n");
    gzclose($gz);
    rename($tmp, respaldo_dir() . '/' . $nombre);
    // se guardan las últimas
    $todas = respaldo_lista();
    foreach (array_slice($todas, RESPALDO_DIAS) as $v) @unlink(respaldo_dir() . '/' . $v['archivo']);
    foreach (glob(respaldo_dir() . '/*.parcial') ?: [] as $p) if (filemtime($p) < time() - 3600) @unlink($p);
    ajuste_guardar('respaldo_ultimo', date('Y-m-d'));
    return ['archivo' => $nombre] + $cuenta;
}
// Una vez por día, con la primera actividad del día (después de responderle al usuario)
function respaldo_si_toca(): void {
    try {
        if ((string)ajuste_leer('respaldo_ultimo') === date('Y-m-d')) return;
        ajuste_guardar('respaldo_ultimo', date('Y-m-d')); // se marca antes, así dos usuarios a la vez no hacen dos copias
        if (function_exists('litespeed_finish_request')) @litespeed_finish_request(); elseif (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
        respaldo_hacer();
    } catch (Throwable $e) {
        @file_put_contents(tarea_dir() . '/errores.log', date('Y-m-d H:i:s') . ' respaldo ' . $e->getMessage() . "\n", FILE_APPEND);
    }
}

function funcion_respaldo(string $nombre, array $p, array $u): void {
    if (!es_admin($u)) error_api('Solo el dueño maneja las copias de seguridad', 403);
    if ($nombre === 'respaldoLista') responder(['copias' => respaldo_lista(), 'dias' => RESPALDO_DIAS]);
    if ($nombre === 'respaldoHacer') { $r = respaldo_hacer(); responder(['ok' => true] + $r + ['copias' => respaldo_lista()]); }
}
// Descarga de una copia (solo el dueño)
function respaldo_descargar(string $archivo): void {
    $archivo = basename($archivo);
    if (!preg_match('/^nf-[0-9_\-]+\.json\.gz$/', $archivo)) error_api('Archivo no válido', 400);
    $ruta = respaldo_dir() . '/' . $archivo;
    if (!is_file($ruta)) error_api('Esa copia ya no existe', 404);
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: application/gzip');
    header('Content-Disposition: attachment; filename="' . $archivo . '"');
    header('Content-Length: ' . filesize($ruta));
    readfile($ruta);
    exit;
}
