(function () {
    'use strict';

    // ---------------------------------------------------------------------
    // Lo que uma-uhom.html dibuja con las dos series: las tarjetas del valor
    // vigente, las dos tablas, la franja de cifras y la frescura. Cada
    // funcion recibe los datos y DEVUELVE HTML; no toca el DOM.
    //
    // Por que vive aca y no adentro de la pagina (4/12/2026): para el SEO.
    // La pagina llega al navegador diciendo «Cargando las series...» y pinta
    // los valores despues, con fetch. Un buscador que lee el HTML sin correr
    // el JavaScript --o que lo corre tarde-- no ve el valor de la UMA, que es
    // justo lo que la gente busca. scripts/prerender-uma-uhom.mjs corre estas
    // MISMAS funciones en Node al publicar y deja el resultado escrito en
    // site/uma-uhom.html. Una copia del dibujo en el script se habria
    // desincronizado con la primera mejora de la pagina.
    //
    // Al cargar, la pagina vuelve a pintar todo con los JSON del momento: lo
    // escrito al publicar es el punto de partida, no la verdad.
    //
    // Las funciones se mudaron tal cual estaban en la pagina, con sus
    // comentarios. Lo unico nuevo es que `hoy` se puede pasar: el script lo
    // fija al publicar, y la pagina lo deja en el dia del navegador.
    // ---------------------------------------------------------------------

    var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
               'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

    // Las fechas se parten a mano y no con new Date('2026-07-01'): esa forma se
    // interpreta como UTC y en Buenos Aires devuelve el dia anterior. Un valor
    // que rige "desde el 1 de julio" mostrado como 30 de junio es un error de
    // los que despues cuesta encontrar.
    function partir(iso) {
        var p = String(iso).split('-').map(Number);
        return new Date(p[0], p[1] - 1, p[2]);
    }
    function dmy(iso) {
        var d = partir(iso);
        return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
    }
    function mesAnio(iso) {
        var d = partir(iso);
        return MES[d.getMonth()] + ' de ' + d.getFullYear();
    }
    function pesos(n) { return '$' + n.toLocaleString('es-AR'); }

    function hoyIso() { return new Date().toISOString().slice(0, 10); }

    /**
     * El indice del ultimo valor que YA rige, que no siempre es el ultimo del
     * archivo.
     *
     * Las series se cargan por adelantado: la tabla del Ministerio publica un
     * trimestre entero de UHOM de una vez, asi que en septiembre el archivo ya
     * trae octubre, noviembre y diciembre. Hasta el 1/9/2026 esta pagina tomaba
     * `valores[valores.length - 1]` y habria anunciado el de diciembre como el
     * valor de hoy, en la tarjeta y en la fila resaltada de la tabla.
     *
     * Es el mismo criterio que ya usaban `calculadoras/honorarios-mediacion.html`,
     * `calculadoras/tablero.html` y `scripts/armar-og-uma.mjs`.
     *
     * Si ninguno rige todavia -no puede pasar con estos archivos, pero un dia
     * alguien edita uno- cae en el primero y no en -1, que dejaria la tarjeta
     * sin valor y con un error en la consola.
     */
    function indiceVigente(valores, hoy) {
        hoy = hoy || hoyIso();
        var i = valores.length - 1;
        while (i > 0 && valores[i].vigencia > hoy) i--;
        return i;
    }

    function escapar(t) {
        return String(t).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    // ---- Tarjetas del valor vigente ----

    // `cita` va aparte y no sale de la fila: la serie de la UMA guarda el acto
    // en "norma" y la del UHOM guarda el archivo de la tabla en "fuente", que es
    // un nombre de PDF y no se muestra. Leer una u otra adentro de la funcion
    // seria hacerla adivinar de que serie viene.
    function tarjeta(unidad, quees, ultimo, comoRige, cita) {
        var enlace = ultimo.url
            ? '<a href="' + escapar(ultimo.url) + '">' + escapar(cita) + '</a>'
            : escapar(cita);
        return '<article class="unidad">' +
            '<span class="quien">' + unidad + '</span>' +
            '<span class="quees">' + quees + '</span>' +
            '<div class="cifra"><span class="signo">$</span>' +
            ultimo.valor.toLocaleString('es-AR') + '</div>' +
            '<p class="rige">' + comoRige + '</p>' +
            '<p class="norma">' + enlace + '</p>' +
            '</article>';
    }

    function tarjetas(uma, iUma, uhom, iUhom) {
        var u = uma[iUma], h = uhom[iUhom];
        return tarjeta('UMA',
                'Unidad de Medida Arancelaria. Ley 27.423, honorarios de abogados y auxiliares.',
                u, 'A partir del ' + dmy(u.vigencia) + '.', u.norma) +
            tarjeta('UHOM',
                'Unidad de honorarios de mediación. Ley 26.589 y decreto 2536/15.',
                h, 'Vigente para ' + mesAnio(h.vigencia) + '.', 'Tabla del Ministerio de Justicia');
    }

    // ---- Tablas ----

    // La fila resaltada es la del valor VIGENTE, y las que quedan por encima
    // -las que todavia no rigen- lo dicen con todas las letras en vez de
    // apoyarse en el resalte de otra fila. Resaltar la ultima del archivo era
    // el mismo bug que la tarjeta: en septiembre habria pintado diciembre.
    function clase(i, iVigente) {
        if (i === iVigente) return ' class="actual"';
        return i > iVigente ? ' class="futuro"' : '';
    }
    function aunNo(i, iVigente) {
        return i > iVigente ? ' <span class="aun">aún no rige</span>' : '';
    }

    function filasUma(valores, iVigente) {
        var html = '';
        for (var i = valores.length - 1; i >= 0; i--) {
            var f = valores[i];
            var desde = f.etiqueta || dmy(f.vigencia);
            var acto = f.acto ? dmy(f.acto) + (f.fecha_leida_a_mano ? '<span class="marca">&sect;</span>' : '') : '';
            // El enlace al PDF de la Corte lo guarda `npm run uma` desde el 24/9.
            // Los valores anteriores no lo tienen y van sin enlace: no se arma uno.
            var norma = f.url
                ? '<a href="' + escapar(f.url) + '" target="_blank" rel="noopener">' + escapar(f.norma) + '</a>'
                : escapar(f.norma);
            html += '<tr data-i="' + i + '"' + clase(i, iVigente) + '>' +
                '<td class="val">' + pesos(f.valor) + '</td>' +
                '<td class="fecha">' + escapar(desde) + aunNo(i, iVigente) + '</td>' +
                '<td class="norma-celda">' + norma + '</td>' +
                '<td class="fecha">' + acto + '</td>' +
                '<td class="usar"><button type="button" class="btn-usar" data-i="' + i + '">Usar</button></td></tr>';
        }
        return html;
    }

    function filasUhom(valores, iVigente) {
        var html = '';
        for (var i = valores.length - 1; i >= 0; i--) {
            var f = valores[i];
            var marca = (f.valor % 10 ? '<span class="marca">&dagger;</span>' : '') +
                        (f.superado ? '<span class="marca">&Dagger;</span>' : '');
            var tabla = f.fuente ? 'tabla ' + parseInt(f.fuente, 10) : '';
            html += '<tr' + clase(i, iVigente) + '>' +
                '<td class="val">' + pesos(f.valor) + marca + '</td>' +
                '<td class="fecha">' + mesAnio(f.vigencia) + aunNo(i, iVigente) + '</td>' +
                '<td>' + tabla + '</td></tr>';
        }
        return html;
    }

    // ---- La franja ----
    //
    // Las tres cifras dicen de donde sale la serie y no cuanto tardo en salir un
    // valor. Hasta el 31/8 median la distancia entre la vigencia y el acto que la
    // fija ---cuantos valores salieron tarde, la mediana y la peor---, y eso se
    // leia como un reproche a la Corte, que no es lo que la pagina quiere decir.
    function franja(uma, uhom) {
        var normas = new Set(uma.map(function (f) { return f.norma; })).size;
        var tablas = new Set(uhom.map(function (f) { return f.fuente; }).filter(Boolean)).size;
        return '<div><div class="n">' + uma.length + ' + ' + uhom.length + '</div>' +
            '<div class="q">valores cargados: la serie entera de la UMA desde ' +
            mesAnio(uma[0].vigencia) + ' y la del UHOM desde ' + mesAnio(uhom[0].vigencia) +
            '.</div></div>' +
            '<div><div class="n">' + normas + '</div>' +
            '<div class="q">acordadas y resoluciones distintas de la Corte que cita la ' +
            'serie de la UMA, cada una leída de su texto.</div></div>' +
            '<div><div class="n">' + tablas + '</div>' +
            '<div class="q">tablas oficiales distintas del Ministerio de Justicia de ' +
            'las que sale la del UHOM.</div></div>';
    }

    // ---- Frescura ----
    //
    // La pagina no sabe si salio un valor nuevo: sabe hasta cuando se reviso.
    // Decir "no hay uno posterior" seria afirmar algo sobre el mundo con un
    // archivo que puede haber quedado viejo. Se dice lo que si se sabe, y si
    // paso demasiado, se avisa.
    function frescura(serieUma, serieUhom, ahora) {
        var rev = serieUma.actualizado < serieUhom.actualizado ? serieUma.actualizado : serieUhom.actualizado;
        var atraso = Math.round(((ahora || Date.now()) - partir(rev)) / 86400000);
        var txt = 'Las series se revisaron contra las fuentes el ' + dmy(rev) + '.';
        if (atraso > 45) {
            txt += ' <strong>Pasaron ' + atraso + ' días desde entonces</strong>, así que ' +
                   'puede haber un valor posterior que no figure acá.';
        }
        return txt;
    }

    // Todo lo que la pagina pinta, por id. `hoy` es AAAA-MM-DD; si no viene,
    // el del reloj. La pagina y el script llaman a esto mismo.
    function pintura(serieUma, serieUhom, hoy) {
        var uma = serieUma.valores, uhom = serieUhom.valores;
        var iUma = indiceVigente(uma, hoy), iUhom = indiceVigente(uhom, hoy);
        return {
            iUma: iUma,
            iUhom: iUhom,
            html: {
                'tarjetas': tarjetas(uma, iUma, uhom, iUhom),
                'uma-filas': filasUma(uma, iUma),
                'uma-cuantos': uma.length + ' valores',
                'uhom-filas': filasUhom(uhom, iUhom),
                'uhom-cuantos': uhom.length + ' valores',
                'franja': franja(uma, uhom),
                // La frescura cuenta con el reloj y no con `hoy`: son dias
                // corridos, y con `hoy` a medianoche daba uno menos que la pagina.
                'frescura': frescura(serieUma, serieUhom)
            }
        };
    }

    var API = {
        MES: MES,
        partir: partir,
        dmy: dmy,
        mesAnio: mesAnio,
        pesos: pesos,
        escapar: escapar,
        indiceVigente: indiceVigente,
        pintura: pintura
    };
    if (typeof window !== 'undefined' && window) window.PintarUma = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
