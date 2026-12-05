<?php
// ============================================================
//  Infinosky Super — Inteligencia artificial (carga por voz,
//  escaneo de cheques y comprobantes, asistente de chat).
//  Usa la API de Claude (Anthropic). La clave se carga desde
//  Configuración → Inteligencia artificial.
// ============================================================

// ---------- Ajustes guardados en la base ----------
function ajustes_tabla(): void {
    static $hecho = false;
    if ($hecho) return;
    // Crear tablas en MySQL cierra la transacción abierta: solo si falta
    try { db()->query('SELECT clave FROM nf_ajustes LIMIT 1'); $hecho = true; return; } catch (Throwable $e) { /* falta */ }
    $mysql = db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    db()->exec('CREATE TABLE IF NOT EXISTS nf_ajustes (clave VARCHAR(60) PRIMARY KEY, valor ' . ($mysql ? 'LONGTEXT' : 'TEXT') . ')' . ($mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ''));
    $hecho = true;
}
// Rubro de esta instalación: los textos y la IA hablan de "supermercado" o de "bar o restaurante"
// Una instalación puede tener el rubro fijo en config.php (ej: la de un cliente de agroquímicos)
function rubro_actual(): string {
    $fijo = (string)($GLOBALS['CFG']['rubro'] ?? '');
    if (in_array($fijo, ['super', 'gastro', 'agro', 'campo', 'compras'], true)) return $fijo;
    return (string)ajuste_leer('rubro') === 'gastro' ? 'gastro' : 'super';
}
function rubro_fijo(): bool { return in_array((string)($GLOBALS['CFG']['rubro'] ?? ''), ['super', 'gastro', 'agro', 'campo', 'compras'], true); }
function rubro_lugar(): string { return ['gastro' => 'un bar o restaurante', 'agro' => 'un depósito de agroquímicos', 'campo' => 'un establecimiento agropecuario', 'compras' => 'una empresa', 'super' => 'un supermercado'][rubro_actual()]; }
function ajuste_leer(string $clave): ?string {
    ajustes_tabla();
    $st = db()->prepare('SELECT valor FROM nf_ajustes WHERE clave = ?');
    $st->execute([$clave]);
    $v = $st->fetchColumn();
    return $v === false ? null : (string)$v;
}
function ajuste_guardar(string $clave, ?string $valor): void {
    ajustes_tabla();
    db()->prepare('DELETE FROM nf_ajustes WHERE clave = ?')->execute([$clave]);
    if ($valor !== null && $valor !== '') db()->prepare('INSERT INTO nf_ajustes (clave, valor) VALUES (?, ?)')->execute([$clave, $valor]);
}

function ia_clave(): string {
    global $CFG;
    return trim((string)(ajuste_leer('ia_clave') ?: ($CFG['ia_clave'] ?? '')));
}
function ia_url(): string {
    global $CFG;
    return (string)($CFG['ia_url'] ?? 'https://api.anthropic.com/v1/messages');
}
function ia_modelo(): string {
    global $CFG;
    return (string)($CFG['ia_modelo'] ?? 'claude-opus-5-5');
}
// Para leer fotos, cajas, facturas y videos: el modelo más capaz (se puede cambiar en config con 'ia_modelo_potente')
function ia_modelo_potente(): string {
    global $CFG;
    return (string)($CFG['ia_modelo_potente'] ?? 'claude-opus-5-5');
}
// Si la cuenta no tiene habilitado un modelo, se prueba con el siguiente
const IA_MODELOS_RESPALDO = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'];

// ---------- Llamada a la API ----------
class IAError extends RuntimeException {}

function ia_pedir(string $sistema, array $mensajes, int $max = 1500, ?string $modelo = null, array $extra = []): string {
    $modelo = $modelo ?: ia_modelo();
    $cadena = array_values(array_unique(array_merge([$modelo], array_slice(IA_MODELOS_RESPALDO, (int)array_search($modelo, IA_MODELOS_RESPALDO, true) + (in_array($modelo, IA_MODELOS_RESPALDO, true) ? 1 : 0)))));
    foreach ($cadena as $i => $m) {
        try { return ia_pedir_reintentando($sistema, $mensajes, $max, $m, $extra); }
        catch (IAError $e) {
            // modelo no disponible en la cuenta → el siguiente; cualquier otro error se informa
            if (!str_starts_with($e->getMessage(), '__modelo__') || $i === count($cadena) - 1) throw ($e->getMessage() === '__modelo__' ? new IAError('El modelo de IA no está disponible en tu cuenta.', 502) : $e);
        }
    }
    throw new IAError('No se pudo usar la IA.', 502);
}
// Si el servicio está saturado o se cortó la conexión, se reintenta con EL MISMO modelo (nunca se baja a uno más débil por eso)
function ia_pedir_reintentando(string $sistema, array $mensajes, int $max, string $modelo, array $extra = []): string {
    $esperas = [3, 8, 15];
    for ($i = 0; ; $i++) {
        try { return ia_pedir_uno($sistema, $mensajes, $max, $modelo, $extra); }
        catch (IAError $e) {
            $temporal = str_starts_with($e->getMessage(), 'El servicio de IA está saturado') || str_starts_with($e->getMessage(), 'Demasiados pedidos') || str_starts_with($e->getMessage(), 'No se pudo conectar');
            if (!$temporal || $i >= count($esperas)) throw $e;
            if (function_exists('tarea_estado')) { try { tarea_estado('La IA está ocupada, reintentando con el mismo modelo…'); } catch (Throwable $x) {} }
            sleep(getenv('NF_PRUEBA') ? 0 : $esperas[$i]);
        }
    }
}
function ia_pedir_uno(string $sistema, array $mensajes, int $max, string $modelo, array $extra = []): string {
    $clave = ia_clave();
    if ($clave === '') throw new IAError('Falta activar la inteligencia artificial: el dueño tiene que cargar la clave en Configuración → Inteligencia artificial.', 501);
    // Los modelos nuevos (Opus 5.x, Sonnet 5.x, Fable) piensan siempre y rechazan "temperature":
    // no se manda, se controla la profundidad con "effort" y el límite tiene que dejar lugar para pensar.
    $nuevo = (bool)preg_match('/^claude-(opus-(4-[7-9]|5)|sonnet-5|fable|mythos|haiku-5)/', $modelo);
    $base = ['model' => $modelo, 'max_tokens' => $nuevo ? max($max * 3, 16000) : $max, 'system' => $sistema, 'messages' => $mensajes];
    if ($nuevo) $base['output_config'] = ['effort' => 'medium']; else $base['temperature'] = 0;
    $cuerpo = json_encode(array_merge($base, $extra), JSON_UNESCAPED_UNICODE);
    $cabeceras = ['content-type: application/json', 'x-api-key: ' . $clave, 'anthropic-version: 2023-06-01'];

    if (function_exists('curl_init')) {
        $ch = curl_init(ia_url());
        curl_setopt_array($ch, [
            CURLOPT_POST => true, CURLOPT_POSTFIELDS => $cuerpo, CURLOPT_HTTPHEADER => $cabeceras,
            CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 290, CURLOPT_CONNECTTIMEOUT => 15,
        ]);
        $resp = curl_exec($ch);
        $codigo = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $falla = curl_error($ch); $nerr = curl_errno($ch);
        curl_close($ch);
        if ($resp === false && $nerr === 28) throw new IAError('La IA tardó demasiado en responder. Probá de nuevo.', 504);
        if ($resp === false) throw new IAError('No se pudo conectar con el servicio de IA: ' . $falla, 502);
    } else {
        $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $cabeceras), 'content' => $cuerpo, 'timeout' => 290, 'ignore_errors' => true]]);
        $resp = @file_get_contents(ia_url(), false, $ctx);
        $codigo = 0;
        foreach ($http_response_header ?? [] as $h) if (preg_match('#^HTTP/\S+\s+(\d+)#', $h, $m)) $codigo = (int)$m[1];
        if ($resp === false) throw new IAError('No se pudo conectar con el servicio de IA.', 502);
    }

    $data = json_decode((string)$resp, true);
    if ($codigo !== 200) {
        $msg = (string)($data['error']['message'] ?? '');
        // solo se pasa a otro modelo si ESTE no existe en la cuenta (antes cualquier error que dijera "model" lo bajaba de categoría)
        $tipoErr = (string)($data['error']['type'] ?? '');
        if ($codigo === 404 || $tipoErr === 'not_found_error' || ($codigo === 400 && preg_match('/model[^.]*(not found|does not exist|invalid|unknown)|no such model/i', $msg))) throw new IAError('__modelo__', 502);
        if ($codigo === 401) throw new IAError('La clave de IA no es válida. Revisala en Configuración → Inteligencia artificial.', 502);
        if (stripos($msg, 'credit') !== false || stripos($msg, 'billing') !== false) throw new IAError('La cuenta de IA se quedó sin saldo. Cargá crédito en console.anthropic.com (Billing). Apenas cargues, vuelve a funcionar sola con Opus: no hay que tocar nada más.', 502);
        if ($codigo === 429) throw new IAError('Demasiados pedidos seguidos a la IA. Esperá unos segundos y probá de nuevo.', 502);
        if ($codigo === 529 || $codigo >= 500) throw new IAError('El servicio de IA está saturado en este momento. Probá de nuevo en un rato.', 502);
        throw new IAError('Error del servicio de IA: ' . ($msg ?: 'código ' . $codigo), 502);
    }
    $texto = '';
    foreach ($data['content'] ?? [] as $b) if (($b['type'] ?? '') === 'text') $texto .= $b['text'];
    // qué modelo respondió de verdad (se muestra en Configuración)
    static $anotado = null;
    if ($anotado !== $modelo) { $anotado = $modelo; try { ajuste_guardar('ia_modelo_en_uso', $modelo . '|' . date('Y-m-d H:i')); } catch (Throwable $e) {} }
    return trim($texto);
}
// Pedido a la IA con búsqueda en internet que devuelve JSON
function ia_json_web(string $sistema, string $prompt, int $max = 3000, int $busquedas = 5): array {
    $txt = ia_pedir($sistema . ' Respondés ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después y sin bloques de código.',
        [['role' => 'user', 'content' => $prompt]], $max, ia_modelo_potente(),
        ['tools' => [['type' => 'web_search_20250305', 'name' => 'web_search', 'max_uses' => $busquedas]]]);
    $a = strpos($txt, '{'); $b = strrpos($txt, '}');
    $j = ($a !== false && $b !== false) ? json_decode(substr($txt, $a, $b - $a + 1), true) : null;
    if (!is_array($j)) error_api('La IA no devolvió datos válidos. Probá de nuevo.', 502);
    return $j;
}
// Busca en internet qué es un repuesto (marca + código) y devuelve los datos para cargarlo
function ia_buscar_repuesto_web(string $codigo, string $marca, string $desc = ''): array {
    $txt = ia_pedir(
        'Sos un experto en repuestos de autos de Argentina. Buscás en internet y respondés ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después.',
        [['role' => 'user', 'content' => "Buscá en internet qué repuesto es este: marca \"$marca\", código \"$codigo\"" . ($desc !== '' ? " (dijeron: \"$desc\")" : '') . ".
Si el código parece mal escrito (por ejemplo B en lugar de V, una A de más adelante o números corridos), buscá también la variante más probable.
Devolvé JSON: {\"encontrado\":true,\"codigo\":\"código correcto\",\"marca\":\"\",\"nombre\":\"nombre corto del repuesto en español (qué es + marca + código)\",\"aplicaciones\":\"vehículos y motores para los que va, resumido\",\"rubro\":\"tipo de repuesto\",\"fuente\":\"sitio de donde lo sacaste\"}
Si no encontrás nada confiable: {\"encontrado\":false}. No inventes."]],
        1500, ia_modelo_potente(), ['tools' => [['type' => 'web_search_20250305', 'name' => 'web_search', 'max_uses' => 4]]]
    );
    $a = strpos($txt, '{'); $b = strrpos($txt, '}');
    $j = ($a !== false && $b !== false) ? json_decode(substr($txt, $a, $b - $a + 1), true) : null;
    return is_array($j) ? $j : ['encontrado' => false];
}

function ia_json(string $prompt, array $adjuntos = [], int $max = 1200, ?string $modelo = null): array {
    $contenido = array_merge($adjuntos, [['type' => 'text', 'text' => $prompt]]);
    $txt = ia_pedir(
        'Sos un asistente que extrae datos para el sistema de gestión de Infinosky, un sistema de stock, ventas y caja para comercios (supermercados, almacenes, bares, restaurantes, casas de repuestos) de Argentina. Respondés ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después y sin bloques de código. Hoy es ' . date('Y-m-d') . '.',
        [['role' => 'user', 'content' => $contenido]], $max, $modelo
    );
    $a = strpos($txt, '{'); $b = strrpos($txt, '}');
    $json = ($a !== false && $b !== false) ? json_decode(substr($txt, $a, $b - $a + 1), true) : null;
    if (!is_array($json)) error_api('La IA no devolvió datos válidos. Probá de nuevo.', 502);
    return $json;
}

function texto_dictado(array $p): string {
    $t = trim((string)($p['texto'] ?? ''));
    if ($t === '') error_api('No se escuchó nada. Tocá el micrófono y hablá de nuevo.');
    return mb_substr($t, 0, 3000);
}

// Lee una foto subida a /uploads y la prepara para la IA (achica si es muy grande)
// Un cuadro de video en dos mitades que se superponen un poco, cada una al máximo de detalle que acepta la IA
function ia_adjunto_mitades(string $url): array {
    $base = realpath(dirname(__DIR__) . '/uploads');
    $ruta = realpath(dirname(__DIR__) . '/' . ltrim(parse_url($url, PHP_URL_PATH) ?? '', '/'));
    if (!$base || !$ruta || strpos($ruta, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($ruta)) error_api('No se encontró la imagen subida.');
    $img = function_exists('imagecreatefromstring') ? @imagecreatefromstring((string)file_get_contents($ruta)) : false;
    if (!$img) return [ia_adjunto($url)];
    $w = imagesx($img); $h = imagesy($img);
    $partes = [];
    $horiz = $w >= $h; // apaisado: izquierda/derecha; vertical: arriba/abajo
    $largo = $horiz ? $w : $h; $tam = (int)round($largo * 0.58);
    foreach ([0, $largo - $tam] as $ini) {
        [$x, $y, $cw, $ch] = $horiz ? [$ini, 0, $tam, $h] : [0, $ini, $w, $tam];
        $f = min(1, 1568 / max($cw, $ch));
        $nueva = imagecreatetruecolor((int)round($cw * $f), (int)round($ch * $f));
        imagecopyresampled($nueva, $img, 0, 0, $x, $y, imagesx($nueva), imagesy($nueva), $cw, $ch);
        ob_start(); imagejpeg($nueva, null, 88); $datos = ob_get_clean();
        imagedestroy($nueva);
        $partes[] = ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => 'image/jpeg', 'data' => base64_encode($datos)]];
    }
    imagedestroy($img);
    return $partes;
}
// Foto completa (para ver y contar todas las cajas) + la misma foto en 4 partes ampliadas que se superponen (para leer las etiquetas)
function ia_adjunto_mosaico(string $url): array {
    $base = realpath(dirname(__DIR__) . '/uploads');
    $ruta = realpath(dirname(__DIR__) . '/' . ltrim(parse_url($url, PHP_URL_PATH) ?? '', '/'));
    if (!$base || !$ruta || strpos($ruta, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($ruta)) error_api('No se encontró la imagen subida.');
    $img = function_exists('imagecreatefromstring') ? @imagecreatefromstring((string)file_get_contents($ruta)) : false;
    if (!$img) return [ia_adjunto($url)];
    $w = imagesx($img); $h = imagesy($img);
    $recorte = function (int $x, int $y, int $cw, int $ch) use ($img) {
        $f = min(1, 1568 / max($cw, $ch));
        $n = imagecreatetruecolor(max(1, (int)round($cw * $f)), max(1, (int)round($ch * $f)));
        imagecopyresampled($n, $img, 0, 0, $x, $y, imagesx($n), imagesy($n), $cw, $ch);
        ob_start(); imagejpeg($n, null, 90); $d = ob_get_clean(); imagedestroy($n);
        return ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => 'image/jpeg', 'data' => base64_encode($d)]];
    };
    $partes = [$recorte(0, 0, $w, $h)];
    $tw = (int)round($w * 0.56); $th = (int)round($h * 0.56);
    foreach ([[0, 0], [$w - $tw, 0], [0, $h - $th], [$w - $tw, $h - $th]] as [$x, $y]) $partes[] = $recorte($x, $y, $tw, $th);
    imagedestroy($img);
    return $partes;
}
function ia_adjunto(string $url): array {
    $base = realpath(dirname(__DIR__) . '/uploads');
    $ruta = realpath(dirname(__DIR__) . '/' . ltrim(parse_url($url, PHP_URL_PATH) ?? '', '/'));
    if (!$base || !$ruta || strpos($ruta, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($ruta)) error_api('No se encontró la imagen subida.');
    $ext = strtolower(pathinfo($ruta, PATHINFO_EXTENSION));
    if ($ext === 'pdf') {
        if (filesize($ruta) > 20 * 1024 * 1024) error_api('El PDF es demasiado grande.');
        return ['type' => 'document', 'source' => ['type' => 'base64', 'media_type' => 'application/pdf', 'data' => base64_encode(file_get_contents($ruta))]];
    }
    $tipos = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];
    if (!isset($tipos[$ext])) error_api('Ese formato de imagen no se puede leer. Sacá la foto desde la cámara de la app.');
    $datos = file_get_contents($ruta);
    $tipo = $tipos[$ext];
    // Las fotos del celular suelen ser enormes: las achicamos a 1600 px para que la IA las acepte
    if (function_exists('imagecreatefromstring') && ($img = @imagecreatefromstring($datos))) {
        $w = imagesx($img); $h = imagesy($img); $max = 1568;
        if ($w > $max || $h > $max || strlen($datos) > 3500000) {
            $f = min(1, $max / max($w, $h));
            $nueva = imagecreatetruecolor((int)round($w * $f), (int)round($h * $f));
            imagecopyresampled($nueva, $img, 0, 0, 0, 0, imagesx($nueva), imagesy($nueva), $w, $h);
            ob_start(); imagejpeg($nueva, null, 85); $datos = ob_get_clean();
            $tipo = 'image/jpeg';
            imagedestroy($nueva);
        }
        imagedestroy($img);
    }
    if (strlen($datos) > 5000000) error_api('La foto es demasiado pesada. Probá sacarla de nuevo.');
    return ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $tipo, 'data' => base64_encode($datos)]];
}

function solo_texto($v): string { return $v === null ? '' : trim((string)$v); }
function solo_numero($v): float { return is_numeric($v) ? (float)$v : 0.0; }

// ---------- Funciones que llama la app ----------
function funcion_ia(string $nombre, array $p, array $u): void {

    if ($nombre === 'escanearVehiculoVoz') {
        $t = texto_dictado($p);
        $d = ia_json("Un operador de la agencia dictó por voz los datos de un vehículo que está cargando al stock.
Dictado: \"$t\"
Devolvé un JSON con estas claves (null si no se menciona un texto, 0 si no se menciona un número):
- tipo: \"auto\" o \"moto\" (por defecto \"auto\").
- marca: marca (ej: \"Toyota\", \"Volkswagen\").
- modelo: modelo y versión (ej: \"Corolla XEI\", \"Gol Trend\").
- anio: año como número entero.
- patente: dominio argentino sin espacios en MAYÚSCULAS (ej: \"AB123CD\" o \"ABC123\"). Si la dicta letra por letra, unila.
- color
- kilometros: número entero.
- precio_compra: precio de compra o toma, número entero sin separadores.
- precio_venta: precio de venta, número entero sin separadores.
Interpretá lenguaje coloquial: \"toma\", \"lo tomé en\", \"lo compré en\" = precio_compra; \"lo vendo en\", \"sale\", \"precio de venta\" = precio_venta; \"patente\", \"dominio\", \"chapa\" = patente; \"kilos\", \"kilometraje\" = kilometros; \"7 palos\" o \"7 millones\" = 7000000; \"6 millones 700\" = 6700000; \"85 mil\" = 85000.");
        foreach (['marca', 'modelo', 'patente', 'color'] as $k) $d[$k] = isset($d[$k]) && $d[$k] !== null ? trim((string)$d[$k]) : null;
        if (!empty($d['patente'])) $d['patente'] = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $d['patente']));
        foreach (['anio', 'kilometros', 'precio_compra', 'precio_venta'] as $k) $d[$k] = solo_numero($d[$k] ?? 0);
        if (!$d['anio']) $d['anio'] = null;
        responder(['data' => $d, 'transcript' => $t]);
    }

    if ($nombre === 'escanearCuotaVoz') {
        $t = texto_dictado($p);
        $d = ia_json("Un operador dictó por voz los datos de una cuota que quiere registrar.
Dictado: \"$t\"
Devolvé un JSON con:
- cliente_hint: nombre del cliente mencionado (\"\" si no hay).
- monto: monto como número sin separadores (\"ciento cincuenta mil\" = 150000). 0 si no se menciona.
- periodo: período en formato AAAA-MM. Si dice solo el mes, usá el año en curso (o el próximo si ese mes ya pasó hace más de 6 meses). \"\" si no se menciona.");
        $d = ['cliente_hint' => solo_texto($d['cliente_hint'] ?? ''), 'monto' => solo_numero($d['monto'] ?? 0), 'periodo' => preg_match('/^\d{4}-\d{2}$/', solo_texto($d['periodo'] ?? '')) ? solo_texto($d['periodo']) : ''];
        responder(['data' => $d, 'transcript' => $t]);
    }

    if ($nombre === 'escanearClienteVoz') {
        $t = texto_dictado($p);
        $d = ia_json("Un operador dictó por voz los datos de un cliente nuevo.
Dictado: \"$t\"
Devolvé un JSON con estas claves, todas strings (\"\" si no se menciona):
- nombre / apellido: si es persona, separalos. Si es empresa o razón social, todo en nombre y apellido vacío.
- dni_cuit: DNI solo números, o CUIT con formato XX-XXXXXXXX-X.
- telefono: para WhatsApp en formato internacional sin símbolos. Si es de Argentina: 549 + característica sin 0 + número sin 15 (ej: \"011 15 4567 8900\" = \"5491145678900\"). Si no se puede inferir, dejalo como lo dijo, solo dígitos.
- direccion
- email
- observaciones: cualquier otro dato útil.");
        foreach (['nombre', 'apellido', 'dni_cuit', 'telefono', 'direccion', 'email', 'observaciones'] as $k) $d[$k] = solo_texto($d[$k] ?? '');
        responder(['data' => $d, 'transcript' => $t]);
    }

    if ($nombre === 'escanearGastoVoz') {
        // Gasto del supermercado dictado por voz o escrito: monto, detalle, tipo de gasto y medio de pago
        $t = texto_dictado($p);
        $CATS = ['pago_proveedor', 'sueldos', 'alquiler', 'impuestos', 'fletes', 'mantenimiento', 'gastos_varios', 'comisiones', 'otros'];
        $d = ia_json("En " . rubro_lugar() . " de Argentina dictaron (o escribieron) un gasto que salió de la caja.
Dictado: \"$t\"

Devolvé un JSON con:
- monto: número entero sin separadores (\"50 mil\" = 50000, \"un palo\" = 1000000). 0 si no se menciona.
- concepto: detalle corto del gasto, en español (\"\" si no hay).
- categoria: una de [\"" . implode('\",\"', $CATS) . "\"].
  pago_proveedor = pago a un proveedor o distribuidor de mercadería; sueldos = sueldos, adelantos, aguinaldo;
  alquiler = alquiler del local; impuestos = impuestos y servicios (luz, gas, agua, internet, teléfono, municipal, ARCA, ARBA);
  fletes = fletes, envíos, cadetes, combustible para repartos; mantenimiento = arreglos del local, heladeras, balanza, equipos;
  gastos_varios = consumo del local (bolsas, artículos de limpieza, librería, yerba para el personal);
  comisiones = comisiones bancarias, de tarjetas o de Mercado Pago; si no encaja, \"otros\".
- medio_pago: una de [\"efectivo\",\"transferencia\",\"debito\",\"credito\",\"cheque\"]. Por defecto \"efectivo\".");
        $d = ['monto' => solo_numero($d['monto'] ?? 0), 'concepto' => solo_texto($d['concepto'] ?? ''),
              'categoria' => in_array($d['categoria'] ?? '', $CATS, true) ? $d['categoria'] : 'otros',
              'medio_pago' => in_array($d['medio_pago'] ?? '', ['efectivo', 'transferencia', 'debito', 'credito', 'cheque'], true) ? $d['medio_pago'] : 'efectivo',
              'negocio' => 'repuestos', 'es_costo_directo' => false, 'vehiculo_id' => null, 'cliente_id' => null, 'comisionista' => ''];
        responder(['data' => $d, 'transcript' => $t]);
    }

    if ($nombre === 'asistenteVoz') {
        $t = texto_dictado($p);
        $i = ia_json("Un operador de la agencia dio una orden por voz.
Dictado: \"$t\"
Devolvé un JSON con:
- accion: \"cobrar_cuota\" si habla de cobrar/pagar/abonar una cuota; si no, \"otro\".
- cliente_nombre: nombre y/o apellido del cliente (\"\" si no hay).
- mes: mes de la cuota como número de 1 a 12 en texto (\"\" si no se menciona).
- monto: monto mencionado o 0.
- medio_pago: \"efectivo\", \"transferencia\" o \"cheque\" (por defecto \"efectivo\").");
        if (($i['accion'] ?? '') !== 'cobrar_cuota') {
            responder(['transcript' => $t, 'intent' => $i, 'error' => 'No entendí un cobro de cuota. Decí por ejemplo: "Cobré la cuota de agosto de Juan Pérez en efectivo".']);
        }
        $q = mb_strtolower(trim((string)($i['cliente_nombre'] ?? '')));
        if ($q === '') responder(['transcript' => $t, 'intent' => $i, 'error' => 'No escuché el nombre del cliente.']);
        $sinAcento = fn($s) => strtr(mb_strtolower((string)$s), ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u']);
        $qq = $sinAcento($q);
        $partes = array_filter(preg_split('/\s+/', $qq));
        $venta = null;
        foreach (listar('Venta', $u, [], '-created_date', 500) as $v) {
            $cn = $sinAcento($v['cliente_nombre'] ?? '');
            if ($cn === '') continue;
            $todas = true; foreach ($partes as $pt) if (strpos($cn, $pt) === false) { $todas = false; break; }
            if ($todas || strpos($cn, $qq) !== false || strpos($qq, $cn) !== false) {
                $pend = listar('Cuota', $u, ['venta_id' => $v['id'], 'estado' => 'pendiente']);
                if ($pend) { $venta = $v; break; }
                if (!$venta) $venta = $v;
            }
        }
        if (!$venta) responder(['transcript' => $t, 'intent' => $i, 'error' => 'No encontré una venta a nombre de "' . $i['cliente_nombre'] . '".']);
        $cuotas = listar('Cuota', $u, ['venta_id' => $venta['id']], 'numero');
        $mes = (int)($i['mes'] ?? 0);
        $cuota = null;
        if ($mes >= 1 && $mes <= 12) {
            $mm = str_pad((string)$mes, 2, '0', STR_PAD_LEFT);
            foreach ($cuotas as $c) if (($c['estado'] ?? '') === 'pendiente' && substr((string)($c['periodo'] ?? ''), -3) === '-' . $mm) { $cuota = $c; break; }
        }
        if (!$cuota) foreach ($cuotas as $c) if (($c['estado'] ?? '') === 'pendiente') { $cuota = $c; break; }
        if (!$cuota) responder(['transcript' => $t, 'intent' => $i, 'error' => 'Ese cliente no tiene cuotas pendientes.']);
        $medio = in_array($i['medio_pago'] ?? '', ['efectivo', 'transferencia', 'cheque'], true) ? $i['medio_pago'] : 'efectivo';
        $hoy = date('Y-m-d');
        $pdo = db(); $pdo->beginTransaction();
        actualizar('Cuota', $cuota['id'], ['estado' => 'pagada', 'fecha_pago' => $hoy, 'medio_pago' => $medio], $u);
        actualizar('Venta', $venta['id'], ['monto_pagado' => (float)($venta['monto_pagado'] ?? 0) + (float)($cuota['monto'] ?? 0)], $u);
        crear('Movimiento', [
            'tipo' => 'ingreso', 'concepto' => 'Cobro por voz: cuota #' . $cuota['numero'] . ' — ' . ($venta['cliente_nombre'] ?? '') . ' (' . ($venta['vehiculo_descripcion'] ?? '') . ')',
            'monto' => (float)($cuota['monto'] ?? 0), 'fecha' => $hoy, 'categoria' => 'cobro_cuotas', 'medio_pago' => $medio, 'cuota_id' => $cuota['id'], 'negocio' => 'agencia',
        ], $u);
        if ($pdo->inTransaction()) $pdo->commit();
        $tel = '';
        if (!empty($venta['cliente_id']) && ($f = obtener_fila('Cliente', (string)$venta['cliente_id']))) $tel = (json_decode($f['datos'], true)['telefono'] ?? '');
        responder(['success' => true, 'transcript' => $t, 'intent' => $i, 'pago' => [
            'venta_id' => $venta['id'], 'cliente_nombre' => $venta['cliente_nombre'] ?? '', 'cliente_telefono' => $tel,
            'vehiculo_descripcion' => $venta['vehiculo_descripcion'] ?? '', 'cuota_numero' => $cuota['numero'] ?? '',
            'periodo' => $cuota['periodo'] ?? '', 'monto' => (float)($cuota['monto'] ?? 0), 'medio_pago' => $medio, 'fecha_pago' => $hoy,
        ]]);
    }

    if ($nombre === 'escanearCheque') {
        $adj = ia_adjunto((string)($p['file_url'] ?? ''));
        $d = ia_json("Esta es la foto de un cheque bancario argentino (físico o e-cheq). Extraé:
- banco: banco emisor (ej: \"Banco Nación\", \"Banco Galicia\") o null.
- numero: número de cheque o null.
- importe: monto en número sin separadores (si solo está en letras, convertilo). 0 si no se lee.
- fecha_emision: AAAA-MM-DD o null.
- fecha_vencimiento: fecha de pago/cobro AAAA-MM-DD o null.
- emisor: nombre del librador/firmante o null.
- cuit: CUIT del librador, 11 dígitos, o null.
Si la imagen es borrosa o no es un cheque, devolvé todo en null e importe 0.", [$adj], 1200, ia_modelo_potente());
        responder(['data' => $d]);
    }

    if ($nombre === 'escanearComprobante') {
        $adj = ia_adjunto((string)($p['file_url'] ?? ''));
        $d = ia_json("Esta es la foto de un comprobante argentino (factura, boleta, recibo o ticket). Extraé:
- tipo: uno de [\"factura_a\",\"factura_b\",\"factura_c\",\"recibo\",\"boleta\",\"otro\"].
- proveedor: razón social del emisor.
- cuit: CUIT del emisor solo números, o null.
- numero_factura: ej \"0001-00012345\", o null.
- neto: neto gravado (número). 0 si no se lee.
- iva_alicuota: 0, 10.5 o 21.
- iva_credito: IVA del comprobante cuando es una compra de la agencia (número). Si no está discriminado pero hay neto y alícuota, calculalo.
- iva_debito: solo si es una factura emitida POR la agencia; si no, 0.
- impuestos_internos: percepciones u otros impuestos (número), 0 si no hay.
- monto_total: total final (número).
- fecha: AAAA-MM-DD o null.
- categoria: una de [\"taller\",\"nafta\",\"alquiler\",\"impuestos\",\"cobro_cuotas\",\"sueldos\",\"otros\"].", [$adj], 1200, ia_modelo_potente());
        foreach (['neto', 'iva_alicuota', 'iva_credito', 'iva_debito', 'impuestos_internos', 'monto_total'] as $k) $d[$k] = solo_numero($d[$k] ?? 0);
        responder(['data' => $d]);
    }

    if ($nombre === 'chatSoporte') {
        $msgs = [];
        foreach (array_slice((array)($p['mensajes'] ?? []), -12) as $m) {
            $rol = ($m['role'] ?? '') === 'assistant' ? 'assistant' : 'user';
            $txt = mb_substr(trim((string)($m['content'] ?? '')), 0, 4000);
            if ($txt === '') continue;
            if ($msgs && end($msgs)['role'] === $rol) { $msgs[count($msgs) - 1]['content'] .= "\n" . $txt; continue; }
            $msgs[] = ['role' => $rol, 'content' => $txt];
        }
        while ($msgs && $msgs[0]['role'] !== 'user') array_shift($msgs);
        if (!$msgs || end($msgs)['role'] !== 'user') error_api('Escribí una pregunta.');
        $esDueno = es_admin($u);
        @set_time_limit(0);
        require_once __DIR__ . '/stock.php';
        // Artículos del catálogo relacionados con lo que preguntó (con stock y precio de venta)
        $ultima = (string)end($msgs)['content'];
        $rel = [];
        foreach (array_merge(rep_parece_codigo($ultima) ? rep_por_codigo_flexible($ultima) : [], rep_por_texto($ultima, 12)) as $x) $rel[$x['id']] = $x;
        $catalogo = array_map(fn($x) => array_intersect_key(rep_publico($x, $u), array_flip(['codigo', 'marca', 'nombre', 'cantidad', 'precio_venta'])), array_slice(array_values($rel), 0, 12));
        // Memoria de la casa: "recordá que…" / "anotá que…" guarda una nota; y lo que ya se sabe se le da como contexto
        $notaGuardada = false;
        if (preg_match('/^\s*(record[aá]|anot[aá]|guard[aá]|aprend[eé]|tené en cuenta|tene en cuenta)\b[\s:,]*(que\s+)?(.+)/isu', $ultima, $mn) && mb_strlen(trim($mn[3])) >= 8) {
            mem_nota(trim($mn[3]), $u); $notaGuardada = true;
        }
        $memCtx = mem_contexto(mem_buscar(implode(' ', array_map(fn($m) => $m['role'] === 'user' ? $m['content'] : '', array_slice($msgs, -3))), 5));
        $sistema = chat_instrucciones($esDueno)
            . $memCtx
            . ($notaGuardada ? "\n\nEl usuario pidió guardar una nota y YA QUEDÓ GUARDADA en la memoria de la casa: confirmáselo en una línea (y si la nota tiene un dato dudoso, decíselo con respeto)." : "\n\nSi el usuario te enseña algo de la casa (un proveedor, un horario, una costumbre del súper), sugerile que empiece el mensaje con \"Recordá que…\" para que quede guardado en la memoria.")
            . ($catalogo ? "\n\n=== PRODUCTOS DEL STOCK QUE PODRÍAN TENER QUE VER CON LA PREGUNTA (cantidad = stock) ===\n" . json_encode($catalogo, JSON_UNESCAPED_UNICODE) : '')
            . ($esDueno ? "\n\n=== DATOS ACTUALES DEL NEGOCIO (" . date('Y-m-d H:i') . ") ===\n" . json_encode(resumen_negocio($u), JSON_UNESCAPED_UNICODE) : '');
        try {
            $resp = ia_pedir($sistema, $msgs, 3000, ia_modelo_potente(), ['tools' => [['type' => 'web_search_20250305', 'name' => 'web_search', 'max_uses' => 8]]]);
        } catch (IAError $e) {
            // si la búsqueda en internet está desactivada en la cuenta, responde igual sin buscar
            if (stripos($e->getMessage(), 'web search') === false && stripos($e->getMessage(), 'web_search') === false) throw $e;
            $resp = ia_pedir($sistema . "\n(La búsqueda en internet está desactivada en la cuenta: avisale que la puede activar en platform.claude.com/settings/capabilities.)", $msgs, 2000, ia_modelo_potente());
        }
        // Los códigos que nombró en la respuesta: ¿están en el catálogo?
        $ya = [];
        if (preg_match_all('/\b(?=[A-Z0-9\-\/ .]*\d)(?=[A-Z0-9\-\/ .]*[A-Z])[A-Z0-9][A-Z0-9\-\/.]{2,}(?: [A-Z0-9]{1,6}){0,2}\b/', $resp, $mm)) {
            foreach (array_unique($mm[0]) as $cod) {
                if (count($ya) >= 8 || strlen(rep_cod($cod)) < 4) continue;
                foreach ([$cod, preg_replace('/^[A-Z]+ /', '', $cod)] as $c) {
                    $hall = strlen(rep_cod($c)) >= 4 ? rep_por_codigo_flexible($c) : [];
                    if ($hall) { if (!isset($ya[$hall[0]['id']])) $ya[$hall[0]['id']] = rep_publico($hall[0], $u); break; }
                }
            }
        }
        if ($ya) {
            $resp .= "\n\n**En tu stock:**";
            foreach ($ya as $x) $resp .= "\n• " . trim($x['codigo'] . ' ' . $x['marca']) . ' — ' . mb_substr((string)$x['nombre'], 0, 70) . ' — ' . ((float)$x['cantidad'] > 0 ? $x['cantidad'] . ' en stock' : 'sin stock') . ' — $ ' . number_format((float)$x['precio_venta'], 0, ',', '.');
        }
        responder(['respuesta' => $resp]);
    }

    error_api('Función desconocida: ' . $nombre, 404);
}

function chat_instrucciones(bool $esDueno): string {
    $base = (rubro_actual() === 'gastro' ? "Sos el Asistente de Infinosky, el sistema de mesas, cocina, caja y stock de un bar o restaurante en Argentina." : "Sos el Asistente de Infinosky Super, el sistema de caja, stock y autocobro de un supermercado en Argentina.") . " Hablás en español rioplatense, claro, breve y útil. Usá viñetas cuando listes pasos.

FUNCIONES DE LA APP (menú):
- Caja: escanear productos (lector o cámara), '6*código' para varias unidades, etiquetas de balanza, cobro con efectivo (calcula el vuelto), débito, crédito, QR, transferencia, fiado o mixto; cliente opcional para sumar o usar puntos; ticket.
- Autocobro: el cliente escanea y paga con QR de Mercado Pago; opcional reconocimiento facial de clientes habilitados y cámara de control. Modo prueba sin cobrar.
- Productos y stock: 'Cargar' (escanear el código: la ficha se arma sola con la base de productos o con una foto del envase; se pone cantidad, precio y vencimiento), 'Ingresar mercadería' (cuando llega el proveedor: lector, foto de la factura o voz; pide la fecha de vencimiento con la cámara), 'Baja' (vencido, roto, faltante), 'Etiquetas' de góndola, 'Fotos'.
- Vencimientos: lo que hay que retirar hoy y lo que vence pronto; poner en oferta (vuelve sola al precio anterior); días de aviso por categoría.
- Carnicería: media res, despostada, conteo de cámara, informe de faltantes; la balanza imprime la etiqueta con el peso.
- Ventas (con anulación), Fiado y puntos (cuenta de cada cliente con link para ver su cuenta en el celular, límite de fiado, puntos), Cierre de caja, Gastos, Cheques, Libro de compras, Comprobantes, Libro de IVA, Auditoría, Eliminados y Configuración (usuarios, invitaciones, PIN, copia de seguridad).
No inventes funciones que no existan. Si no sabés algo, decilo.

PRODUCTOS: si te preguntan por un producto, fijate en los artículos del stock que te paso abajo y respondé con su stock y precio de venta.";
    if ($esDueno) {
        return $base . "\n\nEl usuario es el DUEÑO. Además de dudas de uso, respondé consultas del negocio usando SOLO los datos actuales que figuran abajo, con cifras concretas en pesos argentinos (formato $ 1.234.567). Si los datos no alcanzan, decilo.";
    }
    return $base . "\n\nEl usuario es un EMPLEADO. Respondé dudas de uso de la app y consultas de productos (stock y precio de venta). Si pregunta por datos del negocio (ventas, ganancias, costos, cifras de caja, fiados), decile amablemente que esa información la maneja el dueño.";
}

// Datos del día y del mes para que el asistente le conteste al dueño
function resumen_negocio(array $u): array {
    $hoy = date('Y-m-d'); $mes = date('Y-m');
    $sal = listar('SalidaRepuesto', $u, [], '-fecha', 20000);
    $vend = array_values(array_filter($sal, fn($s) => ($s['tipo'] ?? '') === 'venta_mostrador'));
    $sum = fn($l) => round(array_sum(array_map(fn($x) => (float)($x['monto_total'] ?? 0), $l)), 2);
    $gan = fn($l) => round(array_sum(array_map(fn($x) => (float)($x['monto_total'] ?? 0) - (float)($x['costo_unitario'] ?? 0) * (float)($x['cantidad'] ?? 0), $l)), 2);
    $vHoy = array_filter($vend, fn($s) => ($s['fecha'] ?? '') === $hoy);
    $vMes = array_filter($vend, fn($s) => str_starts_with((string)($s['fecha'] ?? ''), $mes));
    $tickets = fn($l) => count(array_unique(array_map(fn($x) => $x['venta_id'] ?? $x['id'], $l)));
    $top = [];
    foreach ($vMes as $s) { $k = (string)($s['repuesto_nombre'] ?? ''); $top[$k] = ($top[$k] ?? 0) + (float)($s['monto_total'] ?? 0); }
    arsort($top);
    $movs = listar('Movimiento', $u, [], '-fecha', 5000);
    $caja = ['ingresos' => 0, 'egresos' => 0];
    foreach ($movs as $m) if (($m['fecha'] ?? '') === $hoy) $caja[($m['tipo'] ?? '') === 'ingreso' ? 'ingresos' : 'egresos'] += (float)($m['monto'] ?? 0);
    $gastosMes = round(array_sum(array_map(fn($m) => ($m['tipo'] ?? '') === 'egreso' && str_starts_with((string)($m['fecha'] ?? ''), $mes) ? (float)($m['monto'] ?? 0) : 0, $movs)), 2);
    $ccs = listar('CuentaCorriente', $u, [], '-created_date', 5000);
    $debe = array_values(array_filter($ccs, fn($c) => (float)($c['saldo'] ?? 0) > 0));
    usort($debe, fn($a, $b) => (float)$b['saldo'] <=> (float)$a['saldo']);
    $reps = listar('Repuesto', $u, ['stock_minimo' => ['$gt' => 0]], 'nombre', 5000);
    $bajos = array_values(array_filter($reps, fn($r) => (float)($r['cantidad'] ?? 0) <= (float)($r['stock_minimo'] ?? 0)));
    $venc = [];
    try { require_once __DIR__ . '/vencimientos.php'; $venc = array_slice(venc_lista(), 0, 15); } catch (Throwable $e) {}
    return [
        'ventas_hoy' => ['total' => $sum($vHoy), 'tickets' => $tickets($vHoy), 'ganancia' => $gan($vHoy)],
        'ventas_mes' => ['total' => $sum($vMes), 'tickets' => $tickets($vMes), 'ganancia' => $gan($vMes)],
        'lo_mas_vendido_del_mes' => array_slice($top, 0, 10, true),
        'caja_hoy' => $caja, 'gastos_del_mes' => $gastosMes,
        'fiado' => ['total' => round(array_sum(array_map(fn($c) => (float)$c['saldo'], $debe)), 2), 'clientes' => count($debe),
                    'los_que_mas_deben' => array_map(fn($c) => ['cliente' => $c['cliente_nombre'] ?? '', 'debe' => (float)$c['saldo']], array_slice($debe, 0, 10))],
        'poco_stock' => array_map(fn($r) => ['producto' => $r['nombre'] ?? '', 'hay' => $r['cantidad'] ?? 0, 'minimo' => $r['stock_minimo'] ?? 0], array_slice($bajos, 0, 20)),
        'vencimientos' => array_map(fn($l) => ['producto' => $l['nombre'], 'vence' => $l['fecha'], 'quedan' => $l['cantidad']], $venc),
    ];
}
