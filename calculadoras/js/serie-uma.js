(function () {
    'use strict';

    // ---------------------------------------------------------------------
    // Que valor de la UMA estaba PUBLICADO un dia dado.
    //
    // LA FECHA ES LA DEL ACTO, NO LA VIGENCIA (Javier, 23/10/2026). Sirve para
    // saber que valor se conocia ese dia ---al ordenar una transferencia, al
    // practicar una liquidacion--- y no que valor termino rigiendo despues
    // para ese dia: eso es retroactivo y ese dia no se podia saber. Se toma el
    // acto mas reciente publicado hasta esa fecha inclusive, y si ese acto
    // fija varios valores, el de vigencia mas reciente.
    //
    // Vivia adentro de uma-uhom.html, en el conversor. Salio de ahi el
    // 20/11/2026 porque prorrateo.html lo necesita para sugerir la UMA de la
    // fecha de la liquidacion y la de cada pago, y una segunda copia de la
    // misma regla es la que se olvida el dia que se corrige la primera. Lo
    // cargan las dos pantallas.
    //
    // `valores` es el arreglo de data/serie-uma.json, en su orden. Devuelve el
    // INDICE, o -1 si a esa fecha la Corte no habia publicado ninguno.
    // `fecha` va como AAAA-MM-DD: se compara como texto, igual que en el
    // archivo, y asi no hay huso horario de por medio.
    // ---------------------------------------------------------------------
    function indicePublicadoAl(valores, fecha) {
        var mejor = -1;
        for (var i = 0; i < valores.length; i++) {
            var v = valores[i];
            if (!v.acto || v.acto > fecha) continue;
            if (mejor < 0) { mejor = i; continue; }
            var m = valores[mejor];
            if (v.acto > m.acto || (v.acto === m.acto && v.vigencia > m.vigencia)) mejor = i;
        }
        return mejor;
    }

    function publicadoAl(valores, fecha) {
        var i = indicePublicadoAl(valores, fecha);
        return i < 0 ? null : valores[i];
    }

    // Una fecha AAAA-MM-DD que existe. `new Date('2026-02-30')` no se queja.
    function fechaValida(iso) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return false;
        var p = iso.split('-').map(Number);
        var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
        return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
    }

    var API = {
        indicePublicadoAl: indicePublicadoAl,
        publicadoAl: publicadoAl,
        fechaValida: fechaValida
    };
    if (typeof window !== 'undefined' && window) window.SerieUma = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
