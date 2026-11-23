// La calculadora de uma-uhom.html: IVA, interes simple y fechas a la argentina.
//
//   npm run verificar-liquidacion-uma
//
// Por que existe (23/11/2026): la calculadora de la UMA dejo de solo convertir.
// Suma el 21 % de IVA si se pide y un interes simple entre dos fechas, a una
// tasa anual que por defecto es el 8 %. Las dos son cuentas con consecuencia:
// un dia de mas o el IVA aplicado en el orden equivocado dan un total
// plausible y falso. Los criterios son de Javier y estan escritos en
// calculadoras/js/liquidacion-uma.js.
//
// Corre en Node, sin navegador, contra cuentas hechas a mano: es lo unico que
// no es circular.

import { readFile } from 'node:fs/promises';

const ventana = {};
new Function('window', await readFile(new URL('../calculadoras/js/liquidacion-uma.js', import.meta.url), 'utf8'))(ventana);
const L = ventana.LiquidacionUma;

let fallas = 0;
let total = 0;
function igual(visto, esperado, que) {
    total++;
    const ok = typeof esperado === 'number' && typeof visto === 'number'
        ? Math.abs(visto - esperado) < 1e-9
        : JSON.stringify(visto) === JSON.stringify(esperado);
    if (!ok) {
        fallas++;
        console.log(`  FALLA  ${que}: da ${JSON.stringify(visto)} y tiene que dar ${JSON.stringify(esperado)}`);
    }
}

// ------------------------------------------------------------ las fechas
igual(L.leerFecha('14/10/2026'), '2026-10-14', 'dd/mm/aaaa');
igual(L.leerFecha('1/2/2026'), '2026-02-01', 'd/m/aaaa: el mes va en el medio');
igual(L.leerFecha('14-10-2026'), '2026-10-14', 'con guiones');
igual(L.leerFecha('14.10.2026'), '2026-10-14', 'con puntos');
igual(L.leerFecha('30/02/2026'), null, '30 de febrero no existe');
igual(L.leerFecha('29/02/2024'), '2024-02-29', '29 de febrero de un bisiesto');
igual(L.leerFecha('13/25/2026'), null, 'no hay mes 25: no se da vuelta a la norteamericana');
igual(L.leerFecha('14/10/26'), null, 'anio de dos cifras: no se adivina');
igual(L.leerFecha('2026-10-14'), null, 'AAAA-MM-DD no es como se escribe acá');
igual(L.leerFecha(''), null, 'vacia');

// ----------------------------------------------------------- los dias
igual(L.diasEntre('2026-01-01', '2026-01-31'), 30, 'del 1/1 al 31/1 son 30');
igual(L.diasEntre('2026-01-01', '2027-01-01'), 365, 'un anio comun');
igual(L.diasEntre('2024-01-01', '2025-01-01'), 366, 'un anio bisiesto');
igual(L.diasEntre('2026-03-28', '2026-03-30'), 2, 'sin que el cambio de hora mueva un dia');

// ------------------------------------------------------------ la cuenta
let r = L.liquidar({ capital: 100000, iva: false, interes: null });
igual([r.iva, r.base, r.interes, r.total], [0, 100000, 0, 100000], 'sin IVA ni interes: el capital');

r = L.liquidar({ capital: 100000, iva: true, interes: null });
igual([r.iva, r.base, r.total], [21000, 121000, 121000], 'con IVA: 100.000 × 1,21');

// El interes corre sobre el capital CON IVA, y al interes no se le aplica IVA.
r = L.liquidar({ capital: 100000, iva: true, interes: { tasaAnual: 8, desde: '2026-01-01', hasta: '2027-01-01' } });
igual([r.base, r.dias, r.interes, r.total], [121000, 365, 9680, 130680], 'IVA y un anio al 8 %: 121.000 × 8 % = 9.680');

// 100.000 × 0,08 × 30 / 365 = 657,534246...
r = L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '2026-01-01', hasta: '2026-01-31' } });
igual([r.dias, r.interes, r.total], [30, 657.53, 100657.53], '30 dias al 8 % anual');

// Bisiesto sobre 365: 100.000 × 0,08 × 366 / 365 = 8.021,917808...
r = L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '2024-01-01', hasta: '2025-01-01' } });
igual([r.dias, r.interes], [366, 8021.92], 'un bisiesto se cuenta sobre 365, no sobre 366');

// Sin capitalizacion: dos anios son el doble de uno, no 1,08².
r = L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '2026-01-01', hasta: '2028-01-01' } });
igual([r.dias, r.interes], [730, 16000], 'dos anios simples: 16.000 y no 16.640');

// Otra tasa: 10 UMA de $108.005 con IVA, al 6 % del 10/3/2025 al 23/11/2026.
// 1080050 + 226810,50 = 1306860,50; 623 dias;
// 1.306.860,50 × 0,06 × 623 / 365 = 133.836,8371...
r = L.liquidar({ capital: 1080050, iva: true, interes: { tasaAnual: 6, desde: '2025-03-10', hasta: '2026-11-23' } });
igual([r.iva, r.base, r.dias, r.interes, r.total], [226810.5, 1306860.5, 623, 133836.84, 1440697.34], 'diez UMA con IVA al 6 %');

r = L.liquidar({ capital: 0.05, iva: true, interes: null });
igual([r.iva, r.total], [0.01, 0.06], 'el IVA se redondea a dos decimales, la mitad para arriba');

r = L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '2026-05-05', hasta: '2026-05-05' } });
igual([r.dias, r.interes], [0, 0], 'misma fecha: cero dias, cero interes');

r = L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 0, desde: '2026-01-01', hasta: '2027-01-01' } });
igual(r.interes, 0, 'tasa cero');

// Sin medio resultado.
igual(Object.keys(L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '2026-02-01', hasta: '2026-01-01' } })), ['problema'], 'hasta antes que desde: problema y ningun numero');
igual(Object.keys(L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: 8, desde: '', hasta: '2026-01-01' } })), ['problema'], 'falta una fecha');
igual(Object.keys(L.liquidar({ capital: 100000, iva: false, interes: { tasaAnual: NaN, desde: '2026-01-01', hasta: '2026-02-01' } })), ['problema'], 'tasa ilegible');
igual(Object.keys(L.liquidar({ capital: NaN, iva: true, interes: null })), ['problema'], 'sin monto');

if (fallas) {
    console.log(`\n${fallas} de ${total} comprobaciones fallaron.`);
    process.exit(1);
}
console.log(`${total} comprobaciones de la calculadora de la UMA, contra cuentas a mano.`);
