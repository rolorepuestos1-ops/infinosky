<?php
// ============================================================
//  Memoria de la casa: lo que el asesor ya averiguó, lo que el
//  mostrador eligió y las notas que deja el equipo. Con eso las
//  consultas repetidas salen al instante y las nuevas arrancan
//  sabiendo lo que la casa ya sabe.
// ============================================================

const MEM_ENTIDAD = 'MemoriaAsesor';
const MEM_DIAS_VIGENTE = 120;   // una consulta igual dentro de este plazo se responde desde la memoria

function mem_raiz(string $w): string {
    if (strlen($w) > 4 && !preg_match('/\d/', $w)) $w = preg_replace('/(es|s)$/', '', $w);
    if (strlen($w) > 5 && !preg_match('/\d/', $w)) $w = preg_replace('/[oa]$/', '', $w);
    return $w;
}
function mem_tokens(string $texto): array {
    static $vacias = ['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'y', 'a', 'en', 'por', 'un', 'una', 'al', 'x', 'que', 'lleva',
                      'ano', 'anio', 'mod', 'modelo', 'auto', 'necesito', 'busco', 'tenes', 'hay', 'cliente', 'pide', 'recorda', 'anota', 'guarda', 'aprende'];
    $out = [];
    foreach (explode(' ', rep_txt($texto)) as $w) if (strlen($w) >= 2 && !in_array($w, $vacias, true)) $out[mem_raiz($w)] = 1;
    return array_keys($out);
}
function mem_clave(string $consulta, string $contexto): string {
    $q = mem_tokens($consulta . ' ' . $contexto); sort($q);
    return sha1(implode(' ', $q));
}
function mem_todas(int $max = 3000): array {
    $st = db()->prepare('SELECT id, datos, updated_date FROM nf_registros WHERE entidad = ? ORDER BY updated_date DESC LIMIT ' . (int)$max);
    $st->execute([MEM_ENTIDAD]);
    $out = [];
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $d['updated_date'] = $f['updated_date']; $out[] = $d; }
    return $out;
}
function mem_guardar(?string $id, array $d, array $u): string {
    $t = ahora();
    if ($id && obtener_fila(MEM_ENTIDAD, $id)) {
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ? AND entidad = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), $t, $id, MEM_ENTIDAD]);
        return $id;
    }
    $id = nuevo_id();
    db()->prepare('INSERT INTO nf_registros (id, entidad, datos, created_date, updated_date, created_by_id, created_by) VALUES (?,?,?,?,?,?,?)')
        ->execute([$id, MEM_ENTIDAD, json_encode($d, JSON_UNESCAPED_UNICODE), $t, $t, $u['id'] ?? '', $u['email'] ?? '']);
    return $id;
}
// Lo que la casa ya sabe sobre un pedido: consultas parecidas y notas del equipo (las más parecidas primero)
function mem_buscar(string $texto, int $max = 5): array {
    $q = mem_tokens($texto);
    if (count($q) < 2) return [];
    $res = [];
    foreach (mem_todas() as $m) {
        $e = array_flip(explode(' ', (string)($m['tokens'] ?? '')));
        $hits = 0;
        foreach ($q as $w) if (isset($e[$w])) $hits++;
        $pts = $hits / count($q);
        // una nota corta alcanza con que nombre el auto y el repuesto
        $min = ($m['tipo'] ?? '') === 'nota' ? 0.5 : 0.6;
        if ($hits >= 2 && $pts >= $min) $res[] = [$pts + min(0.2, 0.02 * array_sum((array)($m['elegidos'] ?? []))), $m];
    }
    usort($res, fn($a, $b) => $b[0] <=> $a[0]);
    return array_map(fn($x) => $x[1], array_slice($res, 0, $max));
}
// Texto para darle a la IA como punto de partida
function mem_contexto(array $mems): string {
    if (!$mems) return '';
    $l = [];
    foreach ($mems as $m) {
        if (($m['tipo'] ?? '') === 'nota') { $l[] = '- NOTA DEL EQUIPO (' . substr((string)($m['fecha'] ?? ''), 0, 10) . '): ' . $m['texto']; continue; }
        $r = (array)($m['resultado'] ?? []);
        $ops = array_map(fn($o) => trim(($o['marca'] ?? '') . ' ' . ($o['codigo'] ?? '')) . (!empty($o['confirmado']) ? ' (verificado)' : ' (sin confirmar)'), array_slice((array)($r['opciones'] ?? []), 0, 8));
        $eleg = [];
        foreach ((array)($m['elegidos'] ?? []) as $id => $n) { $x = rep_cargar([(string)$id])[0] ?? null; if ($x) $eleg[] = trim(($x['codigo'] ?? '') . ' ' . ($x['marca'] ?? '')) . " ($n " . ($n == 1 ? 'vez' : 'veces') . ')'; }
        $l[] = '- CONSULTA ANTERIOR (' . substr((string)($m['fecha'] ?? ''), 0, 10) . '): "' . ($m['consulta'] ?? '') . '" · auto: ' . ($m['auto'] ?? '') . ' · repuesto: ' . ($r['repuesto'] ?? '')
             . ($ops ? ' · referencias: ' . implode(', ', $ops) : '') . ($eleg ? ' · el mostrador eligió: ' . implode(', ', $eleg) : '');
    }
    return "\n\nMEMORIA DE LA CASA (lo que ya se averiguó antes y lo que anotó el equipo; usalo como punto de partida y volvé a verificar los códigos, pero si una nota del equipo corrige algo, respetala):\n" . implode("\n", $l);
}
// Artículos que el mostrador ya eligió para pedidos parecidos (los más elegidos primero)
function mem_elegidos(string $texto): array {
    $out = [];
    foreach (mem_buscar($texto, 5) as $m) foreach ((array)($m['elegidos'] ?? []) as $id => $n) {
        $out[$id] = ['veces' => ($out[$id]['veces'] ?? 0) + (int)$n, 'auto' => (string)($m['auto'] ?? '')];
    }
    uasort($out, fn($a, $b) => $b['veces'] <=> $a['veces']);
    return $out;
}
function mem_nota(string $texto, array $u): string {
    $texto = trim(mb_substr($texto, 0, 1000));
    return mem_guardar(null, ['tipo' => 'nota', 'texto' => $texto, 'tokens' => implode(' ', mem_tokens($texto)), 'fecha' => ahora(), 'por' => $u['full_name'] ?? $u['email'] ?? ''], $u);
}
