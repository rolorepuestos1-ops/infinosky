#!/usr/bin/env python3
"""
Arma la base de productos de Infinosky a partir de SEPA (Precios Claros).

Qué hace:
  1. Lee los espejos públicos de SEPA (Sepita y Superprecios Claros, CC BY 4.0).
  2. Opcional: un zip oficial de SEPA bajado a mano (--zip); recorre todos sus productos.csv.
  3. Se queda solo con códigos de barras reales (EAN-8, UPC-A, EAN-13) con dígito verificador válido.
  4. Junta los datos por código: nombre, marca y presentación (el más repetido entre sucursales).
  5. NO guarda precios: el precio lo pone cada comercio.
  6. Escribe:
       data/productos.csv      -> base completa
       data/ean/NN.json        -> 100 fragmentos (por los 2 últimos dígitos) para búsqueda rápida
       data/reporte.json       -> qué pasó en la corrida (siempre se escribe, aunque falle)

Uso:
  python scripts/construir_base.py                 # usa los espejos públicos
  python scripts/construir_base.py --zip archivo   # suma un zip oficial bajado a mano
"""
import argparse
import csv
import io
import json
import os
import re
import sys
import time
import urllib.request
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(RAIZ, "data")

UA = {"User-Agent": "Mozilla/5.0 (compatible; InfinoskyBase/1.0)"}

csv.field_size_limit(10_000_000)
reporte = {"inicio": datetime.now(timezone.utc).isoformat(), "pasos": [], "errores": []}


def paso(msg):
    print(msg, flush=True)
    reporte["pasos"].append(msg)


def guardar_reporte():
    os.makedirs(DATA, exist_ok=True)
    reporte["fin"] = datetime.now(timezone.utc).isoformat()
    with open(os.path.join(DATA, "reporte.json"), "w", encoding="utf-8") as f:
        json.dump(reporte, f, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------- códigos

def ean_valido(codigo):
    """Valida EAN-8, UPC-A (12), EAN-13 y GTIN-14 con el dígito verificador GS1."""
    if not codigo.isdigit() or len(codigo) not in (8, 12, 13, 14):
        return False
    if set(codigo) == {"0"}:
        return False
    cuerpo, dv = codigo[:-1], int(codigo[-1])
    total = 0
    for i, d in enumerate(reversed(cuerpo)):
        total += int(d) * (3 if i % 2 == 0 else 1)
    return (10 - total % 10) % 10 == dv


def normalizar_ean(codigo):
    """Forma única de guardar: 13 dígitos (GTIN-13). EAN-8 y UPC-A llevan ceros adelante."""
    codigo = codigo.strip().lstrip("'")
    if codigo.isdigit() and len(codigo) in (8, 12):
        codigo = codigo.zfill(13)
    return codigo


def es_codigo_interno(codigo):
    """Prefijos 20-29: códigos de uso interno de cada comercio (pesables, ofertas). No sirven entre comercios."""
    return len(codigo) == 13 and codigo[0] == "2"


# ---------------------------------------------------------------- textos

UNIDADES = {"KG": "kg", "KGS": "kg", "GR": "g", "GRS": "g", "G": "g", "LT": "l", "LTS": "l", "L": "l",
            "ML": "ml", "CC": "cc", "GRM": "g", "CMQ": "cc", "LTR": "l", "MLT": "ml", "CM3": "cc", "KGM": "kg", "UNID": "un", "EA": "un", "UN": "un", "UNI": "un", "U": "un", "MT": "m", "M": "m", "CM": "cm"}
SIGLAS = {"UHT", "SA", "SRL", "TV", "LED", "USB", "PET", "ABC", "XL", "XXL", "DDL"}
MINUSCULAS = {"de", "del", "la", "las", "el", "los", "y", "con", "sin", "en", "x", "a", "para"}


def lindo(texto):
    """Pasa 'YERBA MATE PLAYADITO 1 KG' a 'Yerba Mate Playadito 1 kg'."""
    texto = re.sub(r"\s+", " ", (texto or "").strip())
    if not texto:
        return ""
    if texto != texto.upper():  # ya viene escrito con mayúsculas y minúsculas
        return texto
    palabras = []
    for i, p in enumerate(texto.split(" ")):
        base = p.strip(".")
        if base in UNIDADES:
            palabras.append(UNIDADES[base])
        elif re.fullmatch(r"\d+([.,]\d+)?(KG|GR|GRM|G|LT|LTR|L|ML|CC|UN|CM)", base):
            num, uni = re.match(r"(\d+(?:[.,]\d+)?)(\D+)", base).groups()
            palabras.append(num + UNIDADES.get(uni, uni.lower()))
        elif i > 0 and p.lower() in MINUSCULAS:
            palabras.append(p.lower())
        elif base in SIGLAS or (len(p) <= 3 and not re.search(r"[AEIOU]", p)):  # siglas
            palabras.append(p)
        else:
            palabras.append(p.capitalize())
    return " ".join(palabras)


def presentacion(cantidad, unidad):
    cantidad = (cantidad or "").strip().replace(",", ".")
    unidad = UNIDADES.get((unidad or "").strip().upper().strip("."), (unidad or "").strip().lower())
    try:
        n = float(cantidad)
        if n <= 0:
            return ""
        cantidad = str(int(n)) if n == int(n) else str(n).rstrip("0")
    except ValueError:
        if not cantidad:
            return ""
    return f"{cantidad} {unidad}".strip()


# ---------------------------------------------------------------- descarga

def pedir(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    return urllib.request.urlopen(req, timeout=timeout)


# ---------------------------------------------------------------- lectura

def abrir_texto(contenido):
    for cod in ("utf-8-sig", "latin-1"):
        try:
            return contenido.decode(cod)
        except UnicodeDecodeError:
            continue
    return contenido.decode("utf-8", errors="replace")


def recorrer_zip(zf, acumulado, estad, nivel=0):
    for nombre in zf.namelist():
        bajo = nombre.lower()
        if bajo.endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(zf.read(nombre))) as interno:
                    recorrer_zip(interno, acumulado, estad, nivel + 1)
            except zipfile.BadZipFile:
                estad["zips_rotos"] += 1
        elif os.path.basename(bajo) == "productos.csv":
            leer_productos(abrir_texto(zf.read(nombre)), acumulado, estad)
            estad["archivos"] += 1


def leer_productos(texto, acumulado, estad):
    primera = texto.split("\n", 1)[0]
    sep = "|" if primera.count("|") >= primera.count(",") else ","
    lector = csv.DictReader(io.StringIO(texto), delimiter=sep)
    lector.fieldnames = [(c or "").strip().lower() for c in (lector.fieldnames or [])]
    for fila in lector:
        estad["filas"] += 1
        codigo = normalizar_ean(fila.get("id_producto") or "")
        marca_ean = (fila.get("productos_ean") or "").strip()
        if marca_ean == "0" or not ean_valido(codigo) or es_codigo_interno(codigo):
            estad["descartados"] += 1
            continue
        a = acumulado[codigo]
        a["nombre"][lindo(fila.get("productos_descripcion"))] += 1
        a["marca"][lindo(fila.get("productos_marca"))] += 1
        a["presentacion"][presentacion(fila.get("productos_cantidad_presentacion"),
                                       fila.get("productos_unidad_medida_presentacion"))] += 1
        a["veces"] += 1
        a["fuentes"].add("SEPA oficial")


def sumar(acumulado, codigo, nombre, marca="", pres="", categoria="", fuente="", peso=1):
    """Agrega un producto de cualquier fuente. 'peso' da prioridad a las fuentes más prolijas."""
    codigo = normalizar_ean(codigo)
    if not ean_valido(codigo) or es_codigo_interno(codigo) or not (nombre or "").strip():
        return False
    a = acumulado[codigo]
    a["nombre"][lindo(nombre)] += peso
    if marca:
        a["marca"][lindo(marca)] += peso
    if pres:
        a["presentacion"][pres] += peso
    if categoria:
        a["categoria"][categoria] += peso
    a["veces"] += 1
    a["fuentes"].add(fuente)
    return True


PRES_EN_NOMBRE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(KG|KGM|GR|GRM|G|LT|LTR|L|ML|MLT|CC|CMQ|CM3|UN|UNID)\.?$", re.I)


def pres_desde_nombre(nombre):
    m = PRES_EN_NOMBRE.search((nombre or "").strip())
    return presentacion(m.group(1), m.group(2)) if m else ""


# ------------------------------------------------- fuentes espejo (datos SEPA, CC BY 4.0)
SEPITA = "https://github.com/ignachor/sepita-comida_bebidas-dataset/releases/download/datos/productos.csv"
SUPERPRECIOS = "https://hysmarcos.github.io/superprecios-claros/v1"


def fuente_sepita(acumulado):
    """Comidas y bebidas, una fila por código, con categoría y presentación normalizadas."""
    with pedir(SEPITA, timeout=120) as r:
        texto = abrir_texto(r.read())
    n = 0
    for f in csv.DictReader(io.StringIO(texto)):
        nombre = f.get("nombre_normalizado") or f.get("nombre")
        pres = presentacion(f.get("cantidad"), f.get("unidad")) or presentacion(
            f.get("cantidad_presentacion"), f.get("unidad_presentacion"))
        cat = " > ".join(x for x in (f.get("categoria"), f.get("subcategoria")) if x)
        n += sumar(acumulado, f.get("ean") or "", nombre, f.get("marca") or f.get("marca_normalizada") or "",
                   pres, cat, "Sepita (SEPA)", peso=3)
    return n


def fuente_superprecios(acumulado):
    """Todas las categorías, en 100 fragmentos por los 2 últimos dígitos del código."""
    n = 0
    for i in range(100):
        url = f"{SUPERPRECIOS}/skus/NACIONAL/{i:02d}.json"
        try:
            with pedir(url, timeout=60) as r:
                datos = json.load(r)
        except Exception as e:
            reporte["errores"].append(f"Superprecios {i:02d}: {e}")
            continue
        for codigo, item in (datos.get("items") or {}).items():
            p = item.get("producto") or {}
            nombre = p.get("nombre") or ""
            n += sumar(acumulado, codigo, nombre, p.get("marca") or "", pres_desde_nombre(nombre),
                       "", "Superprecios (SEPA)", peso=2)
        time.sleep(0.2)  # sin apurar al servidor
    return n


def mas_comun(contador):
    for valor, _ in contador.most_common():
        if valor:
            return valor
    return ""


# ---------------------------------------------------------------- salida

def _norm(s):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", (s or "").lower()) if unicodedata.category(c) != "Mn").strip()


def corregir_marcas(filas):
    """Algunas fuentes cortan la marca a 5 letras ("Sprit" por "Sprite", "Hellm" por "Hellmanns").
    Se completa con la marca que usan los demás productos del mismo fabricante (mismo comienzo del código de barras),
    solo si la palabra cortada no existe en ningún nombre (así no se tocan marcas reales como Arcor o Milka)."""
    import re
    from collections import Counter
    palabras = Counter()
    for f in filas:
        palabras.update(set(re.findall(r"[a-z0-9ñ]+", _norm(f["nombre"]))))
    pref = defaultdict(Counter)
    for f in filas:
        for largo in (9, 8, 7):
            pref[f["ean"][:largo]][f["marca"]] += 1
    cambios = 0
    for f in filas:
        nb = _norm(f["marca"])
        if len(nb) != 5 or " " in nb or palabras[nb] > 0:
            continue
        for largo in (9, 8, 7):
            cands = [(m, c) for m, c in pref[f["ean"][:largo]].items() if _norm(m) != nb and _norm(m).startswith(nb)]
            if cands:
                f["marca"] = max(cands, key=lambda z: z[1])[0]
                cambios += 1
                break
    return cambios


def escribir(acumulado, fuente):
    os.makedirs(os.path.join(DATA, "ean"), exist_ok=True)
    filas = []
    for codigo, a in acumulado.items():
        nombre = mas_comun(a["nombre"])
        if not nombre:
            continue
        filas.append({"ean": codigo, "nombre": nombre, "marca": mas_comun(a["marca"]),
                      "presentacion": mas_comun(a["presentacion"]), "categoria": mas_comun(a["categoria"]),
                      "fuentes": " + ".join(sorted(a["fuentes"])), "apariciones": a["veces"]})
    filas.sort(key=lambda f: f["ean"])
    corregidas = corregir_marcas(filas)
    if corregidas:
        paso(f"Marcas cortadas completadas: {corregidas}")

    with open(os.path.join(DATA, "productos.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["ean", "nombre", "marca", "presentacion", "categoria", "fuentes", "apariciones"])
        w.writeheader()
        w.writerows(filas)

    fragmentos = defaultdict(dict)
    for f in filas:
        fragmentos[f["ean"][-2:]][f["ean"]] = [f["nombre"], f["marca"], f["presentacion"], f["categoria"]]
    for n in range(100):
        clave = f"{n:02d}"
        with open(os.path.join(DATA, "ean", f"{clave}.json"), "w", encoding="utf-8") as f:
            json.dump(fragmentos.get(clave, {}), f, ensure_ascii=False, separators=(",", ":"))

    with open(os.path.join(DATA, "info.json"), "w", encoding="utf-8") as f:
        json.dump({"productos": len(filas), "fuente": fuente,
                   "actualizado": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                   "atribucion": "Datos de productos: SEPA - Precios Claros, Secretaría de Comercio de la Nación (CC BY 4.0), obtenidos directamente o a través de los espejos públicos Sepita y Superprecios Claros."},
                  f, ensure_ascii=False, indent=2)
    return len(filas)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", help="usar un zip local en vez de descargar")
    args = ap.parse_args()

    estad = Counter()
    acumulado = defaultdict(lambda: {"nombre": Counter(), "marca": Counter(), "presentacion": Counter(),
                                     "categoria": Counter(), "fuentes": set(), "veces": 0})
    try:
        fuentes_ok = []
        # SEPA oficial: el portal no permite descargas automáticas desde servidores,
        # así que solo se usa si alguien baja el zip a mano y lo pasa con --zip.
        if args.zip:
            with zipfile.ZipFile(args.zip) as zf:
                recorrer_zip(zf, acumulado, estad)
            paso(f"SEPA oficial (zip local): {estad['archivos']} archivos, {estad['filas']} filas")
            fuentes_ok.append("SEPA oficial")

        if not args.zip:
            for nombre, funcion in (("Sepita", fuente_sepita), ("Superprecios", fuente_superprecios)):
                try:
                    n = funcion(acumulado)
                    paso(f"{nombre}: {n} productos leídos")
                    if n:
                        fuentes_ok.append(nombre)
                except Exception as e:
                    reporte["errores"].append(f"{nombre}: {e}")
                    paso(f"{nombre} no disponible: {e}")

        reporte["estadisticas"] = dict(estad)
        reporte["fuentes_ok"] = fuentes_ok
        paso(f"Códigos distintos en total: {len(acumulado)}")
        if len(acumulado) == 0:
            raise RuntimeError("Ninguna fuente devolvió productos.")
        total = escribir(acumulado, " + ".join(fuentes_ok))
        reporte["productos"] = total
        reporte["ok"] = True
        paso(f"Base lista: {total} productos")
    except Exception as e:
        reporte["ok"] = False
        reporte["errores"].append(str(e))
        paso(f"ERROR: {e}")
    finally:
        guardar_reporte()
    sys.exit(0 if reporte.get("ok") else 1)


if __name__ == "__main__":
    main()
