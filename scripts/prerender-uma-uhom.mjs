#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Deja escrita la pagina de la UMA y del UHOM con los valores adentro.
//
//   node scripts/prerender-uma-uhom.mjs site/uma-uhom.html
//
// POR QUE (4/12/2026, para el SEO). uma-uhom.html llega al navegador diciendo
// «Cargando las series...» y pinta los valores despues, con fetch. Un buscador
// que lee el HTML sin correr el JavaScript ---o que lo corre tarde--- no ve el
// valor de la UMA, que es lo que la gente busca. Este script corre en el
// deploy, sobre la COPIA de site/: el archivo del repositorio no cambia, y por
// eso no hay un HTML commiteado que envejezca con cada valor nuevo.
//
// NO DIBUJA NADA PROPIO. Las tarjetas, las tablas, la franja y la frescura
// salen de assets/uma-uhom-pintar.js, el mismo archivo que usa la pagina. Al
// cargar, la pagina vuelve a pintar todo con los JSON del momento.
//
// Ademas escribe, con el valor vigente: el <title>, la meta description y los
// datos estructurados (schema.org/Dataset) de las dos series.
//
// Si algo no se encuentra donde se espera, FALLA y no publica: una pagina a
// medio escribir es peor que la de antes.
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync } from 'node:fs';

const raiz = new URL('..', import.meta.url);
// Como lo carga el navegador: el archivo se cuelga de `window`. Con
// "type": "module" en package.json, un require() lo leeria como ESM.
const ventana = {};
new Function('window', readFileSync(new URL('assets/uma-uhom-pintar.js', raiz), 'utf8'))(ventana);
const P = ventana.PintarUma;

const SITIO = 'https://javiercuneo.com.ar';
const URL_PAGINA = SITIO + '/uma-uhom.html';

const destino = process.argv[2];
if (!destino) {
    console.error('Falta el archivo: node scripts/prerender-uma-uhom.mjs site/uma-uhom.html');
    process.exit(1);
}

const leer = (rel) => JSON.parse(readFileSync(new URL(rel, raiz), 'utf8'));
const uma = leer('data/serie-uma.json');
const uhom = leer('data/serie-uhom.json');

// El dia de Buenos Aires, que es el que importa para saber que valor rige.
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const p = P.pintura(uma, uhom, hoy);
const u = uma.valores[p.iUma];
const h = uhom.valores[p.iUhom];

let html = readFileSync(destino, 'utf8');

function una(re, reemplazo, que) {
    const n = (html.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
    if (n !== 1) {
        console.error(`prerender-uma-uhom: ${que} aparece ${n} veces y tiene que aparecer una. No se publica.`);
        process.exit(1);
    }
    html = html.replace(re, reemplazo);
}

// ---- Lo que pinta la pagina, en el contenedor vacio de cada id ----
for (const [id, adentro] of Object.entries(p.html)) {
    una(new RegExp(`(<(\\w+)[^>]*\\bid="${id}"[^>]*>)(</\\2>)`), (_m, abre, _t, cierra) => abre + adentro + cierra, `el contenedor #${id} vacio`);
}
una(/<p id="estado">/, '<p id="estado" hidden>', 'el aviso de carga');
una(/<div id="contenido" hidden>/, '<div id="contenido">', 'el contenido escondido');

// ---- Titulo y descripcion, con el numero ----
const valorUma = P.pesos(u.valor);
const valorUhom = P.pesos(h.valor);
const titulo = `Valor de la UMA hoy: ${valorUma} · UHOM ${valorUhom} · Serie histórica`;
const descripcion = `La UMA vale ${valorUma} a partir del ${P.dmy(u.vigencia)} (${u.norma}, CSJN) ` +
    `y el UHOM ${valorUhom} para ${P.mesAnio(h.vigencia)}. Serie histórica completa leída de cada ` +
    `acordada, y calculadora de UMA a pesos con IVA e interés.`;
una(/<title>[^<]*<\/title>/, `<title>${P.escapar(titulo)}</title>`, 'el <title>');
una(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${P.escapar(descripcion)}">`, 'la meta description');

// ---- Datos estructurados: las dos series como Dataset ----
// La licencia es CC BY 4.0 desde el 8/12/2026 (Javier), y alcanza a las dos
// series y a nada mas: el resto del repositorio sigue con todos los derechos
// reservados. Esta escrita tambien en LICENSE, README.md e index.html.
const LICENCIA = 'https://creativecommons.org/licenses/by/4.0/';
const autor = { '@type': 'Person', name: 'L. Javier Cúneo Libarona', url: SITIO + '/quien-soy.html' };
function dataset(serie, nombre, descripcionSerie, archivo, extra) {
    const v = serie.valores;
    return {
        '@type': 'Dataset',
        name: nombre,
        description: descripcionSerie,
        url: URL_PAGINA,
        inLanguage: 'es-AR',
        isAccessibleForFree: true,
        license: LICENCIA,
        creator: autor,
        dateModified: serie.actualizado,
        temporalCoverage: `${v[0].vigencia}/${v[v.length - 1].vigencia}`,
        spatialCoverage: 'Argentina',
        variableMeasured: 'Valor en pesos argentinos',
        distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: SITIO + '/data/' + archivo }],
        ...extra
    };
}
const ld = {
    '@context': 'https://schema.org',
    '@graph': [
        dataset(uma, 'Valor histórico de la UMA (Ley 27.423)',
            `Serie completa del valor de la Unidad de Medida Arancelaria de la ley 27.423, con la que se regulan honorarios de abogados y auxiliares en la Justicia Nacional y Federal. Cada valor se leyó del punto resolutivo de la acordada o resolución de la Corte Suprema que lo fija, con su vigencia y la fecha del acto. Valor vigente: ${valorUma} a partir del ${P.dmy(u.vigencia)} (${u.norma}).`,
            'serie-uma.json', { keywords: ['UMA', 'Unidad de Medida Arancelaria', 'Ley 27.423', 'honorarios', 'CSJN', 'PJN'] }),
        dataset(uhom, 'Valor histórico del UHOM (mediación, decreto 2536/15)',
            `Serie completa del valor de la Unidad de Honorarios de Mediación (UHOM) de la ley 26.589 y el decreto 2536/15, leída de las tablas que publica el Ministerio de Justicia de la Nación. Valor vigente para ${P.mesAnio(h.vigencia)}: ${valorUhom}.`,
            'serie-uhom.json', { keywords: ['UHOM', 'mediación', 'Ley 26.589', 'decreto 2536/15', 'honorarios'] })
    ]
};
// Que ningun texto pueda cerrar el <script>: el < va escapado como en JSON.
const barra = String.fromCharCode(92);
const json = JSON.stringify(ld).replace(/</g, barra + 'u003c');
una(/<\/head>/, `<script type="application/ld+json">${json}</script>\n</head>`, 'el </head>');

writeFileSync(destino, html);
console.log(`${destino}: UMA ${valorUma} (${u.norma}) y UHOM ${valorUhom} (${P.mesAnio(h.vigencia)}) escritos; vigentes al ${hoy}.`);
