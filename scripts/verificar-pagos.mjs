// Los pagos a cuenta del prorrateo y la UMA publicada a una fecha.
//
//   npm run verificar-pagos
//
// Por que existe (20/11/2026): prorrateo.html suma dos cosas que no estaban.
// La fecha de la liquidacion sugiere la UMA que la Corte ya habia PUBLICADO
// ese dia ---sin retroactividad, js/serie-uma.js--- y una tabla de pagos dice
// cuanto le falta cobrar a cada regulacion ---Prorrateo.saldos(), en
// js/prorrateo.js---. Las dos son cuentas con consecuencia: una UMA de un mes
// equivocado o un pago pasado a UMA con el valor de otro dia dan un saldo
// plausible y falso.
//
// Corre en Node, sin navegador. Lo que mira la pantalla de prorrateo lo sigue
// mirando verificar-prorrateo; esto mira las dos piezas nuevas contra cuentas
// hechas a mano, que es lo unico que no es circular.

import { readFile } from 'node:fs/promises';
import { cargarMotor } from './barrido-pantalla.mjs';

// Como lo carga el navegador: el archivo se cuelga de `window`. Con
// "type": "module" en package.json, un require() lo leeria como ESM.
const ventana = {};
new Function('window', await readFile(new URL('../calculadoras/js/serie-uma.js', import.meta.url), 'utf8'))(ventana);
const S = ventana.SerieUma;
const P = await cargarMotor('prorrateo.js', 'Prorrateo');
const SERIE = JSON.parse(await readFile(new URL('../data/serie-uma.json', import.meta.url), 'utf8')).valores;

let fallas = 0;
let total = 0;
function igual(visto, esperado, que) {
    total++;
    const ok = typeof esperado === 'number' && typeof visto === 'number'
        ? Math.abs(visto - esperado) < 1e-6
        : JSON.stringify(visto) === JSON.stringify(esperado);
    if (!ok) {
        fallas++;
        console.log(`  FALLA  ${que}: da ${JSON.stringify(visto)} y tiene que dar ${JSON.stringify(esperado)}`);
    }
}

// ---------------------------------------------------------------- la serie
// Los valores de 2026 tienen acto DESPUES de la vigencia: la Res. SGA 1785/2026
// rige desde el 1/6 y se dicto el 3/8. Al 15/7 se conocia la 1718 (acto 13/7),
// y tomar la 1785 seria aplicar hacia atras un valor que ese dia no existia.
const valor = (f) => { const v = S.publicadoAl(SERIE, f); return v ? v.valor : null; };
igual(valor('2026-07-15'), 100173, 'publicada al 15/7/2026 (no la 1785, que rige desde el 1/6 pero salio el 3/8)');
igual(valor('2026-08-02'), 100173, 'publicada al 2/8/2026, la vispera del acto de la 1785');
igual(valor('2026-08-03'), 102076, 'publicada al 3/8/2026: el dia del acto cuenta');
igual(valor('2026-10-21'), 108005, 'publicada al 21/10/2026');
igual(valor('1990-01-01'), null, 'antes del primer acto no hay ninguna');
igual(S.indicePublicadoAl(SERIE, '1990-01-01'), -1, 'antes del primer acto el indice es -1');
// Un acto que fija dos valores: va el de vigencia mas reciente.
const dos = [
    { valor: 1, vigencia: '2030-01-01', acto: '2030-03-10' },
    { valor: 3, vigencia: '2030-03-01', acto: '2030-03-10' },
    { valor: 2, vigencia: '2030-02-01', acto: '2030-03-10' }
];
igual(S.publicadoAl(dos, '2030-03-10').valor, 3, 'un acto con varios valores: el de vigencia mas reciente');
igual(S.publicadoAl(dos, '2030-03-09'), null, 'la vispera del acto no se conoce ninguno');
igual(S.fechaValida('2026-02-30'), false, '30 de febrero no es una fecha');
igual(S.fechaValida('2028-02-29'), true, '29 de febrero bisiesto si');
igual(S.fechaValida('15/07/2026'), false, 'otra forma de fecha no se acepta');

// ---------------------------------------------------------------- los saldos
// Un caso inventado: $10.000.000, tasa del 3 % adentro, y tres regulaciones
// ---30 UMA, 20 UMA con IVA y $500.000---, con la UMA de la liquidacion en
// $100.173. Se prorratea.
const filas = [
    { monto: '30', uma: true, iva: false },
    { monto: '20', uma: true, iva: true },
    { monto: '500.000', uma: false, iva: false }
];
const k = P.cuenta({ monto: '10.000.000', uma: '100.173', regulaciones: filas });
const reparto = k.prorrateo.reparto.slice();
const antes = JSON.stringify(k);
igual(k.prorrateo.prorratea, true, 'el caso se prorratea');

const s = P.saldos({
    cuenta: k,
    regulaciones: filas,
    pagos: [
        { fila: 0, importe: '1.000.000', uma: '104.220' },  // el 25/8: 9,595... UMA
        { fila: 2, importe: '200.000', uma: '' },           // en pesos: la UMA no importa
        { fila: 1, importe: '121.000', uma: '100.000' }     // con IVA: cancela 1 UMA justa
    ],
    umaSaldo: '108.005'
});

igual(JSON.stringify(k), antes, 'saldos() no toca la cuenta que recibe');
const umaA = reparto[0] / 100173;
igual(s.filas[0].debidoUma, umaA, 'regulacion 1: le corresponde lo prorrateado, en UMA');
igual(s.pagosEnUma[0], 1000000 / 104220, 'pago 1: se pasa a UMA con la UMA de su fecha');
igual(s.filas[0].saldoUma, umaA - 1000000 / 104220, 'regulacion 1: falta, en UMA');
igual(s.filas[0].saldo, (umaA - 1000000 / 104220) * 108005, 'regulacion 1: falta, en pesos con la UMA del saldo');
const umaB = reparto[1] / 100173 / 1.21;
igual(s.pagosEnUma[2], 1, 'pago 3: $121.000 con IVA a una UMA de $100.000 cancelan 1 UMA');
igual(s.filas[1].saldoUma, umaB - 1, 'regulacion 2: falta, en UMA, sin el IVA');
igual(s.filas[1].saldo, (umaB - 1) * 108005 * 1.21, 'regulacion 2: falta, en pesos y con el IVA');
igual(s.pagosEnUma[1], null, 'pago 2: una regulacion en pesos no se pasa a UMA');
igual(s.filas[2].saldo, reparto[2] - 200000, 'regulacion 3: en pesos, se resta nominal');
igual(s.total, s.filas[0].saldo + s.filas[1].saldo + s.filas[2].saldo, 'el total es la suma de los tres');
igual(s.avisos.length, 0, 'un caso completo no avisa nada');

// Pagado de mas: el saldo queda negativo y se dice, no se recorta a cero.
const deMas = P.saldos({ cuenta: k, regulaciones: filas, pagos: [{ fila: 2, importe: '9.000.000' }], umaSaldo: '108.005' });
igual(deMas.filas[2].saldo, reparto[2] - 9000000, 'pagado de mas: el saldo es negativo');

// Lo que falta o no se lee: avisa, y no hay total.
const sinUma = P.saldos({ cuenta: k, regulaciones: filas, pagos: [{ fila: 0, importe: '100', uma: '' }], umaSaldo: '108.005' });
igual(sinUma.avisos.map((a) => a.campo), ['pagoUma'], 'un pago a una regulacion en UMA sin la UMA de su fecha avisa');
igual(sinUma.total, null, 'y sin ese dato no hay total');
const sinFila = P.saldos({ cuenta: k, regulaciones: filas, pagos: [{ fila: -1, importe: '100' }], umaSaldo: '108.005' });
igual(sinFila.avisos.map((a) => a.campo), ['pagoFila'], 'un pago sin regulacion avisa');
igual(sinFila.filas.map((f) => f.pagado), [0, 0, 0], 'y no se le resta a nadie');
const ilegible = P.saldos({ cuenta: k, regulaciones: filas, pagos: [{ fila: 2, importe: 'abc' }], umaSaldo: '108.005' });
igual(ilegible.avisos.map((a) => a.campo), ['pago'], 'un importe ilegible avisa');
igual(ilegible.filas[2].saldo, reparto[2], 'y no resta nada');
const sinSaldo = P.saldos({ cuenta: k, regulaciones: filas, pagos: [{ fila: 0, importe: '100', uma: '100.000' }], umaSaldo: '' });
igual(sinSaldo.avisos.map((a) => a.campo), ['umaSaldo'], 'sin la UMA del saldo avisa');
igual(sinSaldo.filas[0].saldo, null, 'y el saldo en pesos de una regulacion en UMA no se dice');
igual(sinSaldo.filas[0].saldoUma, umaA - 0.001, 'pero en UMA si');

console.log(`\n${total - fallas} de ${total} comprobaciones.`);
if (fallas) {
    console.log(`${fallas} fallan.`);
    process.exit(1);
}
console.log('La UMA publicada a cada fecha y lo que falta pagar dan lo que dan las cuentas a mano.');
