#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Arma sitemap.xml y robots.txt dentro del sitio ya ensamblado.
//
//   node scripts/armar-sitemap.mjs site
//
// Por que (4/12/2026, para el SEO): el sitio no tenia ninguno de los dos, y
// un buscador encontraba las paginas solo siguiendo enlaces.
//
// SE ARMA AL PUBLICAR Y DESDE site/, NO SE ESCRIBE A MANO. La lista de lo que
// se publica ya existe ---es el ensamblado de .github/workflows/pages.yml, una
// allowlist---, y una segunda lista a mano en un sitemap.xml se habria
// desincronizado con la primera pagina nueva. Entra toda pagina .html de site/
// salvo las que piden no ser indexadas: `noindex` o una redireccion
// (`http-equiv="refresh"`) ---las charlas, los avisos de lo retirado, el
// panel---, y el 404.
// ---------------------------------------------------------------------------

import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SITIO = 'https://javiercuneo.com.ar';

const raiz = process.argv[2];
if (!raiz) {
    console.error('Falta la carpeta: node scripts/armar-sitemap.mjs site');
    process.exit(1);
}

function paginas(dir) {
    const out = [];
    for (const nombre of readdirSync(dir)) {
        const ruta = join(dir, nombre);
        if (statSync(ruta).isDirectory()) out.push(...paginas(ruta));
        else if (nombre.endsWith('.html')) out.push(ruta);
    }
    return out;
}

const fuera = [];
const urls = [];
for (const ruta of paginas(raiz)) {
    const rel = relative(raiz, ruta).split(sep).join('/');
    const html = readFileSync(ruta, 'utf8');
    if (rel === '404.html' || /<meta[^>]+noindex/i.test(html) || /http-equiv="refresh"/i.test(html)) {
        fuera.push(rel);
        continue;
    }
    urls.push(SITIO + '/' + rel.replace(/(^|\/)index\.html$/, '$1'));
}
urls.sort();

const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n') +
    '\n</urlset>\n';
writeFileSync(join(raiz, 'sitemap.xml'), xml);
writeFileSync(join(raiz, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITIO}/sitemap.xml\n`);

console.log(`sitemap.xml: ${urls.length} paginas. Fuera, por noindex, redireccion o 404: ${fuera.length} (${fuera.join(', ')}).`);
