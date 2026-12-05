<?php
// ============================================================
//  Infinosky Super — Ficha de producto desde una foto
//  Para productos que no están en la base: se le saca una foto al envase y la IA
//  completa nombre, marca, contenido y categoría. Siempre se revisa antes de guardar.
// ============================================================
require_once __DIR__ . '/ia.php';

const FICHA_CATS = ['almacen', 'bebidas', 'lacteos', 'fiambreria', 'carniceria', 'verduleria', 'panaderia', 'congelados', 'golosinas', 'limpieza', 'perfumeria', 'bebes', 'mascotas', 'bazar', 'otros'];

function funcion_ficha(string $nombre, array $p, array $u): void {
    if ($nombre !== 'fichaLeerFoto') error_api('Función desconocida: ' . $nombre, 404);
    $img = (string)($p['imagen'] ?? '');
    if (preg_match('/^data:image\/(jpeg|png|webp);base64,/', $img, $m)) { $tipo = 'image/' . $m[1]; $img = substr($img, strpos($img, ',') + 1); } else $tipo = 'image/jpeg';
    $bin = base64_decode($img, true);
    if ($bin === false || strlen($bin) < 2000) error_api('La foto no llegó bien. Probá de nuevo.');
    if (strlen($bin) > 4 * 1024 * 1024) error_api('La foto es muy grande.');
    try {
        $txt = ia_pedir('Identificás productos de supermercado de Argentina a partir de la foto del envase. Respondés ÚNICAMENTE con un objeto JSON válido.', [['role' => 'user', 'content' => [
            ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $tipo, 'data' => base64_encode($bin)]],
            ['type' => 'text', 'text' => 'Mirá el envase y armá la ficha del producto como la vería un cliente en la góndola.
- nombre: tipo de producto + variedad + marca + presentación, en español y con mayúscula inicial (ej. "Yerba Mate Suave Playadito 1 kg", "Gaseosa Cola Coca-Cola 2,25 L"). Sin inventar: solo lo que se lee.
- marca: la marca tal cual.
- contenido: número del contenido neto (ej. 1000 para 1 kg, 2250 para 2,25 L, 6 para 6 unidades) y unidad "g", "ml" o "u".
- categoria: una sola de estas: ' . implode(', ', FICHA_CATS) . '.
  verduleria es SOLO fruta o verdura fresca; las conservas y latas (duraznos en almíbar, arvejas, choclo, tomate en lata, palmitos) van en almacen; papas fritas de paquete en golosinas; pastas frescas y tapas de empanada en fiambreria.
Respondé: {"nombre": "...", "marca": "...", "contenido": número o null, "unidad": "g" | "ml" | "u" | null, "categoria": "...", "confianza": "alta" | "media" | "baja"}']]]], 500, 'claude-sonnet-5-5', ['output_config' => ['effort' => 'low']]);
    } catch (IAError $e) { error_api($e->getMessage(), 502); }
    $ini = strpos($txt, '{'); $fin = strrpos($txt, '}');
    $r = ($ini !== false && $fin !== false) ? json_decode(substr($txt, $ini, $fin - $ini + 1), true) : null;
    if (!is_array($r) || trim((string)($r['nombre'] ?? '')) === '') error_api('No pude reconocer el producto. Sacá la foto de frente, con la marca a la vista.');
    // La foto del envase queda como foto del producto (si ese código todavía no tenía)
    $ean = preg_replace('/\D/', '', (string)($p['ean'] ?? ''));
    $foto = null;
    if (preg_match('/^\d{8,14}$/', $ean)) {
        require_once __DIR__ . '/fotos.php';
        $ean = foto_ean($ean);
        if (!is_file(foto_dir() . "/$ean.jpg") && foto_guardar($ean, $bin, 'propia', '', (string)($u['full_name'] ?? ''))) @unlink(foto_dir() . "/$ean.no");
        if (is_file(foto_dir() . "/$ean.jpg")) $foto = ['url' => foto_url($ean), 'fuente' => (foto_meta($ean)['fuente'] ?? 'propia')];
    }
    $cat = in_array($r['categoria'] ?? '', FICHA_CATS, true) ? $r['categoria'] : 'otros';
    $uni = in_array($r['unidad'] ?? '', ['g', 'ml', 'u'], true) ? $r['unidad'] : null;
    responder(['nombre' => mb_substr(trim((string)$r['nombre']), 0, 120), 'marca' => mb_substr(trim((string)($r['marca'] ?? '')), 0, 60),
        'contenido' => is_numeric($r['contenido'] ?? null) ? (float)$r['contenido'] : null, 'unidad' => $uni, 'categoria' => $cat,
        'confianza' => in_array($r['confianza'] ?? '', ['alta', 'media', 'baja'], true) ? $r['confianza'] : 'baja', 'foto' => $foto]);
}
