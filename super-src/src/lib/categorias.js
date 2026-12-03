// Categoría automática de un producto del súper a partir de su nombre (y de la categoría de la fuente, si hay).
// Regla principal: el TIPO de producto es la primera palabra del nombre ("Durazno Sabio 820 g", "Galletitas Bagley…").
// Frutas y verduras: solo si es FRESCO (por kilo, por unidad, sin marca de envasado). Una lata de duraznos es Almacén.

const sinTildes = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/g, 'n');

// Frases que mandan aunque la primera palabra diga otra cosa
const FRASES = [
  [/^(dulce|dce\.?|dul\.?) de leche/, 'lacteos'], [/^leche (en polvo|chocolatada|chocolate)/, 'lacteos'], [/^bebida lactea/, 'lacteos'],
  [/^pan rallado|^rebozador/, 'almacen'], [/^mate cocido|^te (en saquitos|negro|verde|de )/, 'almacen'],
  [/^tapas? (de |para |p\/ ?|p )?(empanada|tarta|pascualina)|^discos? (de |para |p\/ ?)?empanada|^masa (de|para) (empanada|tarta|pizza|hojaldre)/, 'fiambreria'],
  [/^crema (de )?(avellana|mani|cacao|untable)/, 'almacen'], [/^lima (para|de|p\/) ?un/, 'perfumeria'], [/^protect(or)? solar|^bronceador/, 'perfumeria'],
  [/^queso de cerdo/, 'fiambreria'], [/^crema (dental|de enjuague|corporal|facial|de manos|para manos|para (las )?manos|para peinar|de peinar|antiage|hidratante|depilatoria|de afeitar|nivea|humectante)/, 'perfumeria'],
  [/^crema (de leche|chantilly|para batir|doble)/, 'lacteos'], [/^pasta dental/, 'perfumeria'],
  [/^papas? (fritas|pay|lays|acanaladas|clasicas|sabor|corte|tubo|en tubo|crem|barbacoa|queso|jamon|onduladas|kettle)/, 'golosinas'], [/^papas? (congeladas|noisette|bastones|prefritas|smile|carita)/, 'congelados'],
  [/^(alim(ento)?\.?|snacks?|galletitas?|piedras|arena|comedero|bebedero|collar|juguete) (p\/|para )?(perro|perros|gato|gatos|gatito|gatitos|cachorro|cachorros|mascota|felino|canino)/, 'mascotas'],
  [/^(jabon|jab\.?) (en polvo|liquido para ropa|liq\.? p\/? ?ropa|para ropa|diluible|matic|blanco en pan)/, 'limpieza'],
  [/^(toallas?|toall\.?|protectores?|protec\.?) (femenin|higien|diarios|nocturn|intimas?|anatomic)/, 'perfumeria'],
  [/^papel (higienico|hig\.?)|^panuelos/, 'perfumeria'], [/^(rollo|papel) (de )?cocina|^bolsas? (de )?(residuos|consorcio)/, 'limpieza'],
  [/^cepillo (dental|de dientes|dientes)/, 'perfumeria'], [/^agua (micelar|oxigenada|de colonia|de rosas)/, 'perfumeria'],
  [/^(helado|palito) de agua/, 'congelados'], [/^bebida vegetal/, 'bebidas'],
];

// Electrodomésticos y cosas que no son de góndola de súper (aunque arranquen con una palabra de comida)
const MARCAS_ELECTRO = /\b(drean|whirlpool|electrolux|patrick|gafa|philco|peabody|liliana|atma|no frost)\b/;
const NO_SUPER = /\b(no frost|freezer|heladera|whirlpool|electrolux|patrick|drean|gafa|philco|peabody|liliana|atma|\d+ ?lts?\b|\d+ ?w\b|\d+w\b)/;
const ELECTRO = new Set('tostadora licuadora batidora cafetera microondas heladera freezer aspiradora plancha secador planchita calefactor caloventor ventilador estufa horno anafe pava_electrica airfryer freidora procesadora picadora multiprocesadora exprimidor sandwichera waflera yogurtera lavarropas secarropas lavavajilla termotanque televisor smart cel celular notebook tablet auricular auriculares parlante mouse teclado monitor impresora'.split(' '));
// Prefijos que no dicen el tipo (marcas propias, siglas): se mira la palabra siguiente
const PREFIJOS = new Set('check db pl hg p t v m g la el los las cong prod'.split(' '));

// Primera palabra -> categoría (incluye abreviaturas comunes de los listados)
const PALABRAS = {
  almacen: 'rebozador sazon ed edulco pvo arroz fideos fideo fid pastas harina harinas premezcla polenta semola yerba azucar sal aceite aceites vinagre aceto mayonesa ketchup mostaza aderezo aderezos salsa salsas pure tomate tomates extracto arvejas choclo lentejas garbanzos porotos poroto legumbres atun caballa sardinas sardina jurel palmitos aceitunas aceituna pickles encurtidos mermelada merm dulce membrillo miel cafe te mate cacao caldo caldos sopa sopas condimento condimentos pimienta pimenton oregano provenzal chimichurri comino nuez canela adobo bizcochuelo gelatina flan cereal cereales copos avena granola edulcorante endulzante levadura esencia semillas capsulas polvo pate conserva conservas fecula maicena almidon coco pasas almendras nueces castanas frutos tostadas bizcochitos galletas_de_arroz salvado quinoa chia lino mani_pelado'.split(' '),
  golosinas: 'gallet minitostaditas galletitas galletita galletas galleta gall galle alfajor alfajores alf chocolate chocolates choc tableta bombon bombones caramelos caramelo caram chicle chicles chupetin chupetines gomitas turron turrones mani chips snack snacks nachos palitos palito pochoclo confites obleas oblea barra barras barrita barritas bocaditos bocadito vainillas pastillas mentitas huevo_de_pascua'.split(' '),
  bebidas: 'vino vinos agua aguas gaseosa gaseosas gaseo jugo jugos cerveza cervezas chopp espumante champagne sidra gin whisky whiskey vodka ron tequila licor aperitivo amargo fernet vermouth coctel soda energizante isotonica bebida bebidas'.split(' '),
  lacteos: 'queso quesos leche leches yogur yog yogurt crema manteca margarina huevo huevos ricota postre postres flancito'.split(' '),
  fiambreria: 'panceta panzerottis panzotias panzottis jamon salame salamin mortadela bondiola lomito salchicha salchichas salchichon fiambre ravioles raviol sorrentinos sorrentino noquis capelettis canelones lasagna tapas pascualina pate_fresco'.split(' '),
  carniceria: 'carne asado bife bifes milanesa milanesas pollo pechuga pata muslo cerdo chorizo chorizos morcilla nalga vacio matambre peceto osobuco costilla carre hamburguesas_frescas pescado filet merluza'.split(' '),
  congelados: 'helado helados hamburguesa crocantes rebozados waffles hamburguesas medallon medallones nuggets pizza pizzas empanada empanadas bastones patitas formitas croquetas'.split(' '),
  panaderia: 'fatay panini pan panes budin budines torta tortas pionono bizcochos madalenas magdalenas grisines prepizza prepizzas facturas medialunas medialuna masitas tortitas'.split(' '),
  limpieza: 'limpiador limpiadores limp lavandina detergente det suavizante quitamanchas esponja esponjas trapo trapos pano panos rejilla rejillas escoba escobillon escobilla mopa secador lustramuebles cera desinfectante aromatizante aromatizador arom aromatiz difusor insecticida espiral espirales mata guantes alcohol lavavajillas antihumedad limpia lava destapador bolsas bolsa'.split(' '),
  perfumeria: 'shampoo sh sha shamp champu acondicionador acond desodorante deo desod antitranspirante antitrans jabon jab jabón enjuague toallitas toalla toallas protector protectores hisopos algodon esmalte quitaesmalte coloracion tintura tint mascarilla serum perfume colonia gel espuma afeitadora maquinita prestobarba preservativos balsamo talco tampones apositos cepillo peine'.split(' '),
  bebes: 'panal panales pañal pañales pan_ mamadera chupete chupetes oleo'.split(' '),
  mascotas: 'whiskas pedigree dogui gati cat_chow dog_chow excellent'.split(' '),
  bazar: 'rollo budinera vaso vasos plato platos copa copas jarra jarro taza tazas bowl olla ollas sarten cacerola cuchara cucharas cuchillo cuchillos tenedor tenedores tabla fuente asadera tartera molde bandeja termo botella hermetico contenedor frasco tarro colador escurridor rallador espatula wok vela velas sahumerio sahumerios encendedor fosforos servilleta servilletas mantel individual repasador cesto canasto organizador pava mate_bazar bombilla tupper film aluminio broche broches percha perchas'.split(' '),
};
const MAPA = {};
for (const [cat, l] of Object.entries(PALABRAS)) for (const w of l) if (w && !w.includes('_')) MAPA[w] = MAPA[w] || cat;

// Frutas y verduras frescas (solo si no están envasadas)
const FRESCOS = new Set('ensalada manzana manzanas pera peras banana bananas naranja naranjas mandarina mandarinas limon limones pomelo pomelos durazno duraznos pelon pelones ciruela ciruelas uva uvas frutilla frutillas kiwi anana palta paltas mango melon sandia cereza cerezas damasco damascos higo higos arandano arandanos frambuesa frambuesas papa papas batata batatas cebolla cebollas ajo ajos zanahoria zanahorias lechuga lechugas tomate tomates zapallo zapallito zapallitos calabaza berenjena berenjenas morron morrones pimiento pimientos pepino pepinos choclo choclos acelga espinaca rucula repollo brocoli coliflor remolacha remolachas apio puerro verdeo perejil albahaca cilantro champinon champinones hongos radicheta radicha chaucha chauchas jengibre limas lima'.split(' '));
const ENVASADO = /\b(fco|frasco|condiment|condimient|lata|almibar|mitades|en jugo|conserva|triturad|pure|pulpa|cocid[oa]s?|al vacio|deshidratad|disecad|desecad|mermelada|dulce|salsa|congelad|en vinagre|encurtid|al natural|en rodajas|en cubos|en trozos|en polvo|polvo|crema|sopa|chips|snack|frit|jugo|nectar|helado|yogur|bebible|tetra|pouch|frasco|e\/v|light|organic[oa] ?\d|x ?\d+ ?(g|gr|ml|cc))\b/;
const A_GRANEL = /\b(kg|x ?kg|kilo|granel|por kilo|xkg|unidad|unid|atado|bandeja|malla|maple)\b/;

function porFuente(fuente, n) {
  const f = sinTildes(fuente);
  if (!f) return null;
  if (/frutas y verduras/.test(f)) return 'almacen'; // fresco ya se resolvió antes: lo que queda acá es envasado
  if (/lacteos|huevos/.test(f)) return 'lacteos';
  if (/panificados|galletitas/.test(f)) return /galletit|galleta|alfajor|oblea|vainilla/.test(n) ? 'golosinas' : 'panaderia';
  if (/pastas, arroz|cereales/.test(f)) return 'almacen';
  if (/infusiones/.test(f)) return 'almacen';
  if (/dulces|golosinas|snacks/.test(f)) return 'golosinas';
  if (/carnes|pescados|fiambres/.test(f)) return 'fiambreria';
  if (/^bebidas/.test(f)) return 'bebidas';
  return null;
}

// Devuelve una clave de CATEGORIAS_SUPER
export function categoriaDesde(texto = '', nombre = '') {
  const crudo = String(nombre || '').toLowerCase().trim();
  if (/^pa[ñn]al|^pañ(\s|\.|$)/.test(crudo)) return 'bebes';
  const n = sinTildes(nombre).replace(/([a-z])\.([a-z])/g, '$1 $2').replace(/[^a-z0-9/%. ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const t = sinTildes(`${nombre} ${texto}`);
  if (!n && !t.trim()) return 'otros';
  for (const [re, cat] of FRASES) if (re.test(n)) return cat;
  let pal = n.split(' ').map((w) => w.replace(/\.$/, ''));
  if (pal[0] === 'lb') return 'otros';
  if (PREFIJOS.has(pal[0]) && pal.length > 1) pal = pal.slice(1);
  if (MARCAS_ELECTRO.test(n)) return 'otros';
  if (ELECTRO.has(pal[0]) || (/^(hel|hela|helad)$/.test(pal[0]) && NO_SUPER.test(n))) return 'otros';
  // congelado o fresco envasado, en cualquier parte del nombre
  if (/\bcongelad|supercongelad|\bcong\b/.test(n)) return 'congelados';
  // frutas y verduras frescas: la primera palabra es la fruta o verdura y no está envasada
  if (FRESCOS.has(pal[0])) {
    if (!ENVASADO.test(n) && (pal[0] === 'ensalada' || A_GRANEL.test(n) || !/\d/.test(n))) return 'verduleria';
    if (/deco|halloween|artificial|planta|semilla/.test(n)) return 'otros';
    if (pal[0] === 'papas' || pal[0] === 'papa') return 'golosinas';
    return 'almacen';
  }
  // tipo de producto por la primera palabra (o la segunda, si la primera es una sigla o un prefijo raro)
  for (const w of pal.slice(0, 2)) {
    const c = MAPA[w];
    if (!c) continue;
    if (c === 'lacteos' && w === 'postre' && /polvo|para preparar|p\/ ?preparar/.test(n)) return 'almacen';
    if (c === 'perfumeria' && (w === 'jabon' || w === 'jab') && /ropa|polvo|lavarropas|liquido p/.test(n)) return 'limpieza';
    if (c === 'perfumeria' && w === 'cepillo' && !/dental|dient|cabello|pelo|colgate|sensodyne|oral|pasta/.test(n)) return 'limpieza';
    if (c === 'bebes' && w === 'oleo' && !/calcar|bebe|baby/.test(n)) return 'perfumeria';
    if (c === 'limpieza' && (w === 'bolsa' || w === 'bolsas') && !/residuo|consorcio|basura/.test(n)) return 'bazar';
    if (c === 'perfumeria' && (w === 'toalla' || w === 'toallas') && /humed|bebe|baby|huggies|pampers/.test(n)) return 'bebes';
    if (c === 'perfumeria' && (w === 'toalla' || w === 'toallas') && !/femenin|higien|nocturn|diari|intim|anatomic/.test(n)) return 'bazar';
    if (c === 'bebidas' && w === 'agua' && /pistola|juego|tobogan|bomba|micelar/.test(n)) return w === 'agua' && /micelar/.test(n) ? 'perfumeria' : 'otros';
    if (c === 'carniceria' && /alim|perro|gato/.test(n)) return 'mascotas';
    if (c === 'carniceria' && /al natural|en aceite|\blata\b|conserva/.test(n)) return 'almacen';
    if (c === 'carniceria' && /rebozad|soja|vegetal|\bveg|prefrit/.test(n)) return 'congelados';
    if (c === 'golosinas' && /de (pollo|mozzarella|muzzarella|merluza|pescado|carne)|rebozad/.test(n)) return 'congelados';
    return c;
  }
  // alimento para mascotas (la marca o el animal pueden venir después)
  if (/^(alim|alimento|balanceado)\b/.test(n)) return /perro|gato|cachorro|felin|canin|mascota|pedigree|whiskas|dog|cat\b/.test(n) ? 'mascotas' : 'almacen';
  const f = porFuente(texto, n);
  if (f) return f;
  // último recurso: palabras sueltas en cualquier parte
  const reglas = [
    ['bebes', /\bbebes?\b|panal/], ['mascotas', /\bmascota|para perros?\b|para gatos?\b/],
    ['lacteos', /\blacte|\byogur|\bqueso\b|\bmanteca\b/],
    ['bebidas', /\bgaseosa|\bcerveza|\bfernet|\baperitivo\b/],
    ['golosinas', /golosina|\bsnack|\bchicle|\bcaramelo|\balfajor|galletit/],
    ['fiambreria', /\bfiambre|\bjamon\b|\bsalame\b|\bmortadela\b/],
    ['limpieza', /limpieza|lavandina|detergente|suavizante|desinfect|insecticida|aromatiz/],
    ['perfumeria', /perfumer|shampoo|acondicionador|desodorante|dentifric|higiene personal|afeitar/],
    ['almacen', /\balmacen|\bconserva|\blegumbre/],
  ];
  for (const [k, re] of reglas) if (re.test(t)) return k;
  return 'otros';
}
