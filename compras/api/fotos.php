<?php
// ============================================================
//  Infinosky Super — Fotos de productos (para el catálogo)
//  Búsqueda en cadena al escanear: 1) biblioteca propia (compartida por todos los súper del servidor)
//  2) Open Food Facts / Open Products Facts / Open Beauty Facts (libres, CC BY-SA)
//  3) Go-UPC, solo si el dueño cargó una clave (paga, se prueba antes)
//  4) foto sacada con el celular. Cada foto encontrada o sacada queda en la biblioteca.
// ============================================================

function foto_dir(): string {
    $d = dirname(__DIR__, 3) . '/infinosky-fotos-productos';
    if (!is_dir($d)) @mkdir($d, 0750, true);
    if (!is_dir($d) || !is_writable($d)) { $d = dirname(__DIR__) . '/.datos/fotos-productos'; if (!is_dir($d)) @mkdir($d, 0750, true); }
    return $d;
}
function foto_ean(string $c): string { $c = preg_replace('/\D/', '', $c); return strlen($c) === 12 || strlen($c) === 8 ? str_pad($c, 13, '0', STR_PAD_LEFT) : $c; }
function foto_url(string $ean): string { return '/api/foto.php?e=' . $ean . '&v=' . substr((string)@filemtime(foto_dir() . "/$ean.jpg"), -6); }
function foto_meta(string $ean): ?array { $m = @json_decode((string)@file_get_contents(foto_dir() . "/$ean.json"), true); return is_array($m) ? $m : null; }

function foto_http(string $url, array $cab = [], int $max = 3000000): ?string {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_HTTPHEADER => array_merge(['User-Agent: InfinoskySuper/1.0 (https://infinosky.com)'], $cab),
        CURLOPT_NOPROGRESS => false, CURLOPT_PROGRESSFUNCTION => fn($r, $dt, $d) => $d > $max ? 1 : 0]);
    $r = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return ($r !== false && $code >= 200 && $code < 300) ? $r : null;
}

// Guarda una imagen (bytes) como JPEG de 800 px como máximo, fondo blanco si traía transparencia
function foto_guardar(string $ean, string $bin, string $fuente, string $licencia = '', string $origen = ''): bool {
    $info = @getimagesizefromstring($bin);
    if (!$info || !in_array($info['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true) || $info[0] < 80 || $info[1] < 80) return false;
    $ruta = foto_dir() . "/$ean.jpg";
    if (function_exists('imagecreatefromstring') && ($im = @imagecreatefromstring($bin))) {
        $w = imagesx($im); $h = imagesy($im); $k = min(1, 800 / max($w, $h));
        $nw = max(1, (int)round($w * $k)); $nh = max(1, (int)round($h * $k));
        $out = imagecreatetruecolor($nw, $nh); imagefill($out, 0, 0, imagecolorallocate($out, 255, 255, 255));
        imagecopyresampled($out, $im, 0, 0, 0, 0, $nw, $nh, $w, $h);
        $ok = imagejpeg($out, $ruta, 85); imagedestroy($im); imagedestroy($out);
        if (!$ok) return false;
    } elseif ($info['mime'] === 'image/jpeg') file_put_contents($ruta, $bin); else return false;
    file_put_contents(foto_dir() . "/$ean.json", json_encode(['fuente' => $fuente, 'licencia' => $licencia, 'origen' => $origen, 'fecha' => date('c')], JSON_UNESCAPED_UNICODE));
    return true;
}

// Busca la foto de un código. Devuelve ['url', 'fuente', 'licencia'] o null
function foto_buscar(string $ean): ?array {
    if (!preg_match('/^\d{8,14}$/', $ean)) return null;
    if (is_file(foto_dir() . "/$ean.jpg")) { $m = foto_meta($ean) ?: []; return ['url' => foto_url($ean), 'fuente' => $m['fuente'] ?? 'propia', 'licencia' => $m['licencia'] ?? '']; }
    // Ya se buscó hace poco y no había: no se vuelve a preguntar afuera por 7 días
    $neg = foto_dir() . "/$ean.no";
    if (is_file($neg) && filemtime($neg) > time() - 7 * 86400) return null;
    // Bases libres (alimentos, productos del hogar, perfumería)
    foreach (['openfoodfacts' => 'Open Food Facts', 'openproductsfacts' => 'Open Products Facts', 'openbeautyfacts' => 'Open Beauty Facts'] as $dom => $nom) {
        $prueba = (string)($GLOBALS['CFG']['foto_api_prueba'] ?? ''); // solo para las pruebas automáticas
        $j = json_decode((string)foto_http(($prueba ? "$prueba/$dom" : "https://world.$dom.org") . "/api/v2/product/$ean.json?fields=image_front_url,image_url", [], 200000), true);
        $img = (string)($j['product']['image_front_url'] ?? $j['product']['image_url'] ?? '');
        if ((int)($j['status'] ?? 0) === 1 && (preg_match('#^https://images\.open\w+facts\.org/#', $img) || ($prueba && str_starts_with($img, $prueba))) && ($bin = foto_http($img))) {
            if (foto_guardar($ean, $bin, $nom, 'CC BY-SA', $img)) return ['url' => foto_url($ean), 'fuente' => $nom, 'licencia' => 'CC BY-SA'];
        }
    }
    // Go-UPC (pago): solo si el dueño cargó la clave
    $clave = trim((string)ajuste_leer('goupc_clave'));
    if ($clave !== '') {
        $j = json_decode((string)foto_http('https://go-upc.com/api/v1/code/' . $ean, ['Authorization: Bearer ' . $clave], 200000), true);
        $img = (string)($j['product']['imageUrl'] ?? '');
        if (preg_match('#^https://#', $img) && ($bin = foto_http($img)) && foto_guardar($ean, $bin, 'Go-UPC', '', $img))
            return ['url' => foto_url($ean), 'fuente' => 'Go-UPC', 'licencia' => ''];
    }
    @touch($neg);
    return null;
}

function foto_poner_en_producto(string $id, array $f): void {
    $fila = obtener_fila('Repuesto', $id);
    if (!$fila) return;
    $d = json_decode($fila['datos'], true) ?: [];
    $d['foto'] = $f['url']; $d['foto_fuente'] = $f['fuente'];
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
}

function funcion_fotos(string $nombre, array $p, array $u): void {
    // Al escanear: busca la foto del código
    if ($nombre === 'fotoBuscar') {
        $f = foto_buscar(foto_ean((string)($p['ean'] ?? '')));
        responder(['foto' => $f]);
    }

    // Foto sacada con el celular (queda en la biblioteca para todos)
    if ($nombre === 'fotoSubir') {
        $ean = foto_ean((string)($p['ean'] ?? ''));
        $id = (string)($p['repuesto_id'] ?? '');
        if ($ean === '' && $id !== '') $ean = 'p' . preg_replace('/\W/', '', $id); // producto sin código de barras: foto propia por producto
        if ($ean === '' || !preg_match('/^(\d{8,14}|p\w+)$/', $ean)) error_api('Falta el código del producto');
        $img = (string)($p['imagen'] ?? '');
        if (str_contains($img, ',')) $img = substr($img, strpos($img, ',') + 1);
        $bin = base64_decode($img, true);
        if ($bin === false || strlen($bin) > 6 * 1024 * 1024) error_api('La foto no llegó bien');
        if (!foto_guardar($ean, $bin, 'propia', '', (string)($u['full_name'] ?? ''))) error_api('No se pudo guardar la foto');
        @unlink(foto_dir() . "/$ean.no");
        $f = ['url' => foto_url($ean), 'fuente' => 'propia'];
        if ($id !== '') foto_poner_en_producto($id, $f);
        responder(['foto' => $f]);
    }

    // Completar fotos de todos los productos que tienen código y no tienen foto (de a tandas)
    if ($nombre === 'fotoCompletar') {
        if (!es_admin($u)) error_api('Solo el dueño', 403);
        @set_time_limit(120);
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto'");
        $st->execute();
        $pend = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            $e = foto_ean((string)($d['codigo_barras'] ?? ''));
            $buscada = (string)($d['foto_buscada'] ?? '');
            if (empty($d['foto']) && preg_match('/^\d{8,14}$/', $e) && ($buscada === '' || $buscada < date('Y-m-d', strtotime('-7 days')))) $pend[] = [$f['id'], $e];
        }
        $total = count($pend); $hechos = 0; $encontradas = 0; $ini = time();
        foreach ($pend as [$id, $e]) {
            if (time() - $ini > 40) break; // tanda de ~40 s; la pantalla vuelve a llamar
            $hechos++;
            if ($r = foto_buscar($e)) { foto_poner_en_producto($id, $r); $encontradas++; }
            else { $fila = obtener_fila('Repuesto', $id); $d = json_decode($fila['datos'], true) ?: []; $d['foto'] = ''; $d['foto_buscada'] = date('Y-m-d');
                   db()->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $id]); }
        }
        responder(['pendientes' => $total, 'revisados' => $hechos, 'encontradas' => $encontradas, 'quedan' => $total - $hechos]);
    }

    if ($nombre === 'fotoConfig') {
        if (!es_admin($u)) error_api('Solo el dueño', 403);
        if (isset($p['goupc_clave'])) ajuste_guardar('goupc_clave', trim((string)$p['goupc_clave']));
        responder(['goupc' => trim((string)ajuste_leer('goupc_clave')) !== '']);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}
