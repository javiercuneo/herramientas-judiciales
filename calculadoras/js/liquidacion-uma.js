(function () {
    'use strict';

    // ---------------------------------------------------------------------
    // La cuenta de la calculadora de uma-uhom.html: pesos de una regulacion
    // en UMA, con IVA si se pide y con interes simple entre dos fechas si se
    // pide.
    //
    // Vive aca y no adentro de la pagina por la regla de siempre: una cuenta
    // con consecuencia juridica escrita en una pantalla no se puede probar
    // sin abrir la pantalla, y la segunda pantalla que la necesite la copia.
    // Es codigo puro, no toca el DOM y corre en Node:
    // npm run verificar-liquidacion-uma la compara contra cuentas a mano.
    //
    // LOS CRITERIOS SON DE JAVIER (23/11/2026), no de este archivo:
    //
    //   - El IVA es el 21 % del capital, y EL INTERES CORRE SOBRE EL CAPITAL
    //     CON IVA. Al interes no se le vuelve a aplicar IVA.
    //   - El interes es SIMPLE, sin capitalizacion, a una tasa ANUAL que por
    //     defecto es el 8 % y que el usuario puede cambiar.
    //   - Los dias son la diferencia entre las dos fechas (del 1/1 al 31/1 son
    //     30), sobre un anio de 365, tambien en los bisiestos.
    //
    // Redondeo: cada renglon a dos decimales, la mitad para arriba, y el total
    // es la suma de los renglones ya redondeados. Asi el desglose que se ve
    // suma exactamente el total que se ve.
    // ---------------------------------------------------------------------

    var ALICUOTA_IVA = 21;
    var DIAS_DEL_ANIO = 365;

    // Por notacion exponencial y no multiplicando por 100: 1.005 * 100 da
    // 100.49999... y redondearia mal. Estaba en uma-uhom.html desde el 23/10.
    function redondear2(x) {
        return Number(Math.round(Number(x + 'e2')) + 'e-2');
    }

    // Una fecha escrita a la argentina: 14/10/2026, 14/1/2026, 14-10-2026,
    // 14.10.2026. El anio con cuatro cifras: con dos, 26 puede ser 1926 o
    // 2026, y eso no se adivina. Es el criterio de calculadoras/panel.html.
    // Devuelve AAAA-MM-DD, o null si no se entiende o no existe (30/2).
    function leerFecha(texto) {
        var m = /^\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})\s*$/.exec(texto || '');
        if (!m) return null;
        var d = +m[1], me = +m[2], a = +m[3];
        var f = new Date(Date.UTC(a, me - 1, d));
        if (f.getUTCFullYear() !== a || f.getUTCMonth() !== me - 1 || f.getUTCDate() !== d) return null;
        return a + '-' + (me < 10 ? '0' : '') + me + '-' + (d < 10 ? '0' : '') + d;
    }

    // Dias entre dos AAAA-MM-DD, en UTC para que no haya huso ni cambio de
    // hora de por medio.
    function diasEntre(desde, hasta) {
        var a = desde.split('-').map(Number), b = hasta.split('-').map(Number);
        return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
    }

    /**
     * entrada = {
     *   capital:  pesos, ya redondeados a dos decimales,
     *   iva:      true para sumar el 21 %,
     *   interes:  null, o { tasaAnual: 8, desde: 'AAAA-MM-DD', hasta: 'AAAA-MM-DD' }
     * }
     *
     * Devuelve { capital, iva, base, dias, tasaAnual, interes, total }, o
     * { problema } sin ningun numero: no hay medio resultado.
     */
    function liquidar(entrada) {
        var capital = entrada.capital;
        if (typeof capital !== 'number' || !isFinite(capital) || capital < 0) {
            return { problema: 'Falta el monto.' };
        }
        var iva = entrada.iva ? redondear2(capital * ALICUOTA_IVA / 100) : 0;
        var base = redondear2(capital + iva);
        var r = { capital: capital, iva: iva, base: base, dias: null, tasaAnual: null, interes: 0, total: base };

        var i = entrada.interes;
        if (!i) return r;
        if (typeof i.tasaAnual !== 'number' || !isFinite(i.tasaAnual) || i.tasaAnual < 0) {
            return { problema: 'La tasa tiene que ser un número, como 8 o 8,5.' };
        }
        if (!i.desde || !i.hasta) return { problema: 'Para el interés hacen falta las dos fechas, desde y hasta.' };
        var dias = diasEntre(i.desde, i.hasta);
        if (dias < 0) return { problema: 'La fecha «hasta» es anterior a la fecha «desde».' };

        r.dias = dias;
        r.tasaAnual = i.tasaAnual;
        r.interes = redondear2(base * i.tasaAnual / 100 * dias / DIAS_DEL_ANIO);
        r.total = redondear2(base + r.interes);
        return r;
    }

    var API = {
        ALICUOTA_IVA: ALICUOTA_IVA,
        DIAS_DEL_ANIO: DIAS_DEL_ANIO,
        redondear2: redondear2,
        leerFecha: leerFecha,
        diasEntre: diasEntre,
        liquidar: liquidar
    };
    if (typeof window !== 'undefined' && window) window.LiquidacionUma = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
