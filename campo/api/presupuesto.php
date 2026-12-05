<?php
// ============================================================
//  Presupuesto con membrete, para el cliente (se abre desde el link de WhatsApp).
//  No pide usuario: se entra solo con el código secreto del presupuesto.
//  Muestra únicamente lo que ve el cliente (nunca costos).
// ============================================================

declare(strict_types=1);
$CFG = array_merge(require __DIR__ . '/config.php', file_exists(__DIR__ . '/config.local.php') ? (require __DIR__ . '/config.local.php') : []);
date_default_timezone_set($CFG['zona_horaria'] ?? 'America/Argentina/Buenos_Aires');
header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function pesos($n): string { return '$ ' . number_format((float)$n, 2, ',', '.'); }
function fin(string $msg, int $codigo = 404): void {
    http_response_code($codigo);
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Presupuesto</title><body style="font-family:Arial,sans-serif;padding:40px;text-align:center;color:#334">' . h($msg) . '</body>';
    exit;
}

$t = preg_replace('/[^a-f0-9]/', '', (string)($_GET['t'] ?? ''));
if (strlen($t) < 16) fin('Presupuesto no encontrado.');
try {
    $pdo = !empty($CFG['dsn']) ? new PDO($CFG['dsn']) : new PDO("mysql:host={$CFG['db_host']};dbname={$CFG['db_nombre']};charset=utf8mb4", $CFG['db_usuario'], $CFG['db_clave']);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $st = $pdo->prepare("SELECT datos, created_date FROM nf_registros WHERE entidad = 'Presupuesto' AND datos LIKE ? LIMIT 1");
    $st->execute(['%"token":"' . $t . '"%']);
    $f = $st->fetch(PDO::FETCH_ASSOC);
    $cf = $pdo->query("SELECT datos FROM nf_registros WHERE entidad = 'Config' ORDER BY created_date DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
} catch (Throwable $e) { fin('No se pudo abrir el presupuesto en este momento. Probá de nuevo en un rato.', 500); }
if (!$f) fin('Presupuesto no encontrado.');
$p = json_decode($f['datos'], true) ?: [];
if (($p['token'] ?? '') !== $t) fin('Presupuesto no encontrado.');
$c = $cf ? (json_decode($cf['datos'], true) ?: []) : [];

$emp = trim((string)($c['empresa_nombre'] ?? '')) ?: 'Infinosky Super';
$rubro = trim((string)($c['empresa_rubro'] ?? '')) ?: 'Venta de autos · Casa de repuestos';
$logo = trim((string)($c['logo_url'] ?? '')) ?: '/logo.jpeg';
$respaldo = 'https://media.base44.com/images/public/6a7f71e32c22ca2e6e514b29/ee5d4aa66_524db2a3-7f22-4634-aac9-ee3398237fe6.jpeg';
$color = preg_match('/^#[0-9a-f]{6}$/i', (string)($c['color'] ?? '')) ? $c['color'] : '#0f2a4a';
$fecha = strtotime(substr((string)$f['created_date'], 0, 19)) ?: time();
$validez = max(1, (int)($p['validez'] ?? 3));
$numero = str_pad((string)(int)($p['numero'] ?? 0), 6, '0', STR_PAD_LEFT);
$items = array_values(array_filter((array)($p['items'] ?? []), 'is_array'));
$sub = 0; foreach ($items as $i) $sub += (float)($i['cantidad'] ?? 0) * (float)($i['precio_unitario'] ?? 0);
$desc = $sub * ((float)($p['descuento'] ?? 0) / 100);
$total = $sub - $desc;
$hayPedir = (bool)array_filter($items, fn($i) => ($i['disponible'] ?? true) === false);
$cond = trim((string)($c['presupuesto_condiciones'] ?? '')) ?: "Precios en pesos argentinos, IVA incluido.\nLos artículos marcados \"a pedir\" tienen una demora estimada de 24 a 72 hs hábiles.\nPrecios sujetos a disponibilidad de stock.";
$datosEmp = array_filter([
    trim((string)($c['direccion'] ?? '')),
    trim(implode(' · ', array_filter([trim((string)($c['telefono'] ?? '')) ? 'Tel. ' . trim((string)$c['telefono']) : '', trim((string)($c['whatsapp'] ?? '')) ? 'WhatsApp ' . trim((string)$c['whatsapp']) : '']))),
    trim(implode(' · ', array_filter([trim((string)($c['email'] ?? '')), trim((string)($c['web'] ?? '')) ?: 'super.infinosky.com']))),
    trim((string)($c['horario'] ?? '')),
]);
$fiscal = array_filter([
    trim((string)($c['cuit'] ?? '')) ? 'CUIT ' . trim((string)$c['cuit']) : '',
    trim((string)($c['iva_condicion'] ?? '')),
    trim((string)($c['iibb'] ?? '')) ? 'IIBB ' . trim((string)$c['iibb']) : '',
]);
$titulo = "Presupuesto N° $numero — $emp";
?><!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title><?= h($titulo) ?></title>
<meta property="og:title" content="<?= h($titulo) ?>">
<meta property="og:description" content="<?= h(($p['cliente'] ?? '') !== '' ? 'Para ' . $p['cliente'] . ' · ' : '') . 'Total ' . pesos($total) . ' · Válido por ' . $validez . ' días' ?>">
<meta property="og:image" content="<?= h(str_starts_with($logo, 'http') ? $logo : 'https://' . ($_SERVER['HTTP_HOST'] ?? 'super.infinosky.com') . $logo) ?>">
<style>
  :root { --c: <?= h($color) ?>; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9edf2; font-family: "Helvetica Neue", Arial, sans-serif; color: #1c2430; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .barra { max-width: 820px; margin: 16px auto 0; padding: 0 12px; display: flex; gap: 8px; justify-content: flex-end; }
  .barra button { background: var(--c); color: #fff; border: 0; border-radius: 8px; padding: 10px 16px; font-size: 14px; cursor: pointer; }
  .hoja { width: 100%; max-width: 820px; margin: 12px auto 32px; background: #fff; box-shadow: 0 4px 24px rgba(0,0,0,.12); padding: 36px 40px 28px; position: relative; overflow: hidden; }
  .franja { position: absolute; top: 0; left: 0; right: 0; height: 8px; background: var(--c); }
  .cab { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; border-bottom: 2px solid var(--c); padding-bottom: 18px; }
  .marca { display: flex; gap: 14px; align-items: center; min-width: 0; }
  .marca img { width: 78px; height: 78px; object-fit: contain; border-radius: 10px; }
  .marca h1 { margin: 0; font-size: 24px; letter-spacing: .3px; color: var(--c); }
  .marca .rubro { font-size: 12.5px; color: #5a6676; margin-top: 2px; }
  .marca .datos { font-size: 11.5px; color: #44505f; margin-top: 6px; line-height: 1.5; }
  .doc { text-align: right; flex-shrink: 0; }
  .doc .tipo { display: inline-block; border: 2px solid var(--c); color: var(--c); font-weight: 800; letter-spacing: 2px; padding: 6px 14px; border-radius: 6px; font-size: 16px; }
  .doc .num { font-size: 15px; font-weight: 700; margin-top: 8px; }
  .doc .f { font-size: 12px; color: #5a6676; margin-top: 3px; line-height: 1.5; }
  .fiscal { font-size: 10.5px; color: #5a6676; margin-top: 6px; }
  .cli { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px 24px; background: #f4f6f9; border-radius: 8px; padding: 12px 16px; margin: 18px 0; font-size: 13px; }
  .cli span { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .6px; color: #6b7685; margin-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  thead th { background: var(--c); color: #fff; font-weight: 600; text-align: left; padding: 9px 10px; font-size: 11.5px; text-transform: uppercase; letter-spacing: .5px; }
  thead th.n, td.n { text-align: right; white-space: nowrap; }
  td { padding: 9px 10px; border-bottom: 1px solid #e4e8ee; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #fafbfc; }
  .cod { font-size: 11px; color: #6b7685; margin-top: 2px; }
  .pedir { display: inline-block; font-size: 10px; font-weight: 700; color: #a15c00; background: #fff3dc; border-radius: 4px; padding: 1px 6px; margin-top: 3px; }
  .tot { display: flex; justify-content: flex-end; margin-top: 14px; }
  .tot table { width: 300px; font-size: 13.5px; }
  .tot td { border: 0; padding: 5px 10px; background: none !important; }
  .tot .g td { background: var(--c) !important; color: #fff; font-size: 17px; font-weight: 800; padding: 10px; }
  .tot .g td:first-child { border-radius: 5px 0 0 5px; } .tot .g td:last-child { border-radius: 0 5px 5px 0; }
  .nota { margin-top: 18px; font-size: 13px; background: #fffbea; border-left: 3px solid #e3b341; padding: 10px 14px; }
  .cond { margin-top: 18px; font-size: 11.5px; color: #4b5563; line-height: 1.6; }
  .cond b { color: #1c2430; }
  .pie { margin-top: 26px; padding-top: 12px; border-top: 1px solid #e4e8ee; display: flex; justify-content: space-between; gap: 16px; font-size: 11px; color: #6b7685; flex-wrap: wrap; }
  @media (max-width: 600px) {
    .hoja { padding: 26px 16px 20px; margin-top: 8px; }
    .cab { flex-direction: column; gap: 14px; }
    .doc { text-align: left; }
    .marca img { width: 60px; height: 60px; }
    .marca h1 { font-size: 20px; }
    table.it td, table.it th { padding: 8px 6px; font-size: 12px; }
    .tot table { width: 100%; }
  }
  @media print {
    body { background: #fff; }
    .barra { display: none; }
    .hoja { box-shadow: none; margin: 0; max-width: none; padding: 18px 8px; }
    @page { size: A4; margin: 12mm; }
  }
</style>
</head>
<body>
<div class="barra"><button onclick="print()">Descargar PDF / Imprimir</button></div>
<div class="hoja" id="hoja">
  <div class="franja"></div>
  <div class="cab">
    <div class="marca">
      <img src="<?= h($logo) ?>" alt="" crossorigin="anonymous" onerror="if(!this.dataset.r){this.dataset.r=1;this.src='<?= h($respaldo) ?>'}else{this.style.display='none'}">
      <div>
        <h1><?= h($emp) ?></h1>
        <div class="rubro"><?= h($rubro) ?></div>
        <?php if ($datosEmp): ?><div class="datos"><?= implode('<br>', array_map('h', $datosEmp)) ?></div><?php endif; ?>
      </div>
    </div>
    <div class="doc">
      <div class="tipo">PRESUPUESTO</div>
      <div class="num">N° <?= h($numero) ?></div>
      <div class="f">Fecha: <?= date('d/m/Y', $fecha) ?><br>Válido hasta: <?= date('d/m/Y', $fecha + $validez * 86400) ?></div>
      <?php if ($fiscal): ?><div class="fiscal"><?= h(implode(' · ', $fiscal)) ?></div><?php endif; ?>
    </div>
  </div>

  <div class="cli">
    <div><span>Cliente</span><?= h(($p['cliente'] ?? '') ?: 'Consumidor final') ?></div>
    <?php if (!empty($p['telefono'])): ?><div><span>Teléfono</span><?= h($p['telefono']) ?></div><?php endif; ?>
    <?php if (!empty($p['vehiculo'])): ?><div><span>Vehículo</span><?= h($p['vehiculo']) ?></div><?php endif; ?>
    <div><span>Atendió</span><?= h(($p['hecho_por'] ?? '') ?: $emp) ?></div>
  </div>

  <table class="it">
    <thead><tr><th class="n">Cant.</th><th>Descripción</th><th class="n">P. unitario</th><th class="n">Importe</th></tr></thead>
    <tbody>
    <?php foreach ($items as $i): $cant = (float)($i['cantidad'] ?? 0); $pu = (float)($i['precio_unitario'] ?? 0); $cm = trim(($i['marca'] ?? '') . ' ' . ($i['codigo'] ?? '')); ?>
      <tr>
        <td class="n"><?= h(rtrim(rtrim(number_format($cant, 2, ',', ''), '0'), ',')) ?></td>
        <td><?= h($i['descripcion'] ?? '') ?><?php if ($cm !== ''): ?><div class="cod"><?= h($cm) ?></div><?php endif; ?><?php if (($i['disponible'] ?? true) === false): ?><div class="pedir">A PEDIR</div><?php endif; ?></td>
        <td class="n"><?= pesos($pu) ?></td>
        <td class="n"><b><?= pesos($cant * $pu) ?></b></td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>

  <div class="tot"><table>
    <?php if ($desc > 0): ?>
      <tr><td>Subtotal</td><td class="n"><?= pesos($sub) ?></td></tr>
      <tr><td>Descuento <?= h(rtrim(rtrim(number_format((float)$p['descuento'], 2, ',', ''), '0'), ',')) ?>%</td><td class="n">− <?= pesos($desc) ?></td></tr>
    <?php endif; ?>
    <tr class="g"><td>TOTAL</td><td class="n"><?= pesos($total) ?></td></tr>
  </table></div>

  <?php if (!empty($p['nota'])): ?><div class="nota"><?= nl2br(h($p['nota'])) ?></div><?php endif; ?>

  <div class="cond"><b>Condiciones</b><br>
    Presupuesto válido por <?= $validez ?> día<?= $validez === 1 ? '' : 's' ?> desde su emisión.<br>
    <?= implode('<br>', array_map('h', array_filter(array_map('trim', explode("\n", $cond)), fn($l) => $l !== '' && ($hayPedir || stripos($l, 'a pedir') === false)))) ?>
  </div>

  <div class="pie">
    <span>Documento no válido como factura.</span>
    <span>¡Gracias por elegirnos! · <?= h($emp) ?></span>
  </div>
</div>
</body>
</html>
