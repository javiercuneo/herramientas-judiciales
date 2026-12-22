// Banco de pruebas del motor de Escribiente.
//
// Por que existe: la herramienta de la que sale Escribiente —"PDF Studio",
// heredada de una plantilla de Google AI Studio— no tenia una sola
// comprobacion, y fallaba callada de dos formas graves que nadie habia notado
// en meses de publicada. Las dos estan abajo como regresion, con el caso
// exacto que fallaba:
//
//   1. Una resolucion de UNA carilla salia con 2 de sus 12 lineas. El umbral
//      de "encabezado repetido" se calculaba como paginas * 0.4, que para un
//      documento de una pagina da 0.4, y cualquier linea aparece una vez. Se
//      borraban el "Resuelvo", el monto y la firma.
//
//   2. "$ 3.255.622,50" se convertia en "$ [DNI],50". El patron de DNI tiene la
//      misma forma que un monto, y el monto es el dato del que depende la
//      resolucion entera.
//
// Ninguna de las dos rompia nada visible. Las dos devolvian un archivo con
// aspecto correcto, y por eso hacen falta pruebas y no revisiones a ojo.
//
// Que cubre: el motor —extraccion, conversion a Markdown, anonimizacion y
// armado del .md—. Que NO cubre: la pantalla, y pdf.js, que es de terceros y
// esta pineado en escribiente/vendor/.
//
// Correr con: npm run verificar-escribiente

import { diagnosticar, MINIMO_POR_PAGINA } from '../escribiente/js/motor/extraer.js';
import { convertir, detectarRepetidos } from '../escribiente/js/motor/markdown.js';
import {
    anonimizar as anonimizarDelMotor,
    anonimizarConTramos,
    caratulasCitadas,
    ubicarEnElTexto,
    candidatosANombre,
    partesDeCaratula,
    normalizarEspacios,
    restosPegadosAEtiqueta,
    palabrasSueltasDeElegidos,
    ETIQUETAS_DE_NOMBRE,
    crearNumerador,
    etiquetaNumerada,
} from '../escribiente/js/motor/anonimizar.js';
import { armarDocumento, titulo, nombreDeDescarga, losQueSiguenEnElTexto } from '../escribiente/js/motor/documento.js';
import { analizarRango, describirProblemas, explicarError } from '../escribiente/js/motor/pdf.js';
import {
    analizarEnlace, armarCertificacion, leerAutos, fechaEnLetras, fechaCorta, leerFecha,
    conArticulo, hoyISO, matrizQR, pixelesPorModulo, MARGEN_QR, DOMINIOS_PJN,
    huellaSHA256, gruposDeHuella, pesoEnBytes,
} from '../escribiente/js/motor/certificar.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

let fallos = 0;
let pruebas = 0;

// Cada texto que una prueba pasa por el motor queda anotado, y al final se
// vuelve a pasar con la traza: ver "LA TRAZA SOBRE TODO EL BANCO", abajo.
const pasados = [];
function anonimizar(texto, elegidos = [], opciones = {}) {
    pasados.push([texto, elegidos, opciones]);
    return anonimizarDelMotor(texto, elegidos, opciones);
}

function ok(condicion, descripcion, detalle) {
    pruebas++;
    if (condicion) return;
    fallos++;
    console.log(`  FALLA  ${descripcion}`);
    if (detalle) console.log(`         ${detalle}`);
}

function contiene(texto, buscado, descripcion) {
    ok(texto.includes(buscado), descripcion, `no aparece: ${JSON.stringify(buscado)}`);
}

function noContiene(texto, buscado, descripcion) {
    ok(!texto.includes(buscado), descripcion, `aparece y no deberia: ${JSON.stringify(buscado)}`);
}

// ---------------------------------------------------------------------------
// Fabrica de paginas falsas.
//
// Se arma la forma que devuelve pdf.js —un fragmento por linea, con su
// posicion— sin necesitar un documentos de prueba. Alcanza para el motor, que es lo
// que se prueba: de la geometria solo usa la altura para agrupar y el ancho
// para los espacios.
// ---------------------------------------------------------------------------
function pagina(numero, lineas, ancho = 612) {
    return {
        numero,
        ancho,
        alto: 792,
        fragmentos: lineas.map((str, i) => ({
            str,
            width: str.length * 5,
            transform: [1, 0, 0, 1, 50, 700 - i * 15],
        })),
    };
}

const RESOLUCION = [
    'Poder Judicial de la Nacion',
    'JUZGADO NACIONAL EN LO CIVIL Nro. 42',
    'Buenos Aires, 17 de agosto de 2026.',
    'Autos y Vistos: para resolver sobre los honorarios regulados a fs. 210.',
    'Considerando: que el perito acompanio su informe en tiempo y forma.',
    'Resuelvo: regular los honorarios del perito en la suma de $ 3.255.622,50',
    'equivalentes a 25 UMA conforme el art. 21 de la ley 27.423.',
    'Notifiquese y registrese.',
    'Firmado por: LOPEZ MARIA, Jueza',
    'Poder Judicial de la Nacion - Sistema de Gestion Judicial',
];

console.log('\nMOTOR DE CONVERSION\n');

// --- REGRESION 1 -----------------------------------------------------------
{
    const { markdown, informe } = convertir([pagina(1, RESOLUCION)]);

    contiene(markdown, 'Resuelvo', 'REGRESION: una resolucion de una carilla conserva el Resuelvo');
    contiene(markdown, '3.255.622,50', 'REGRESION: conserva el monto regulado');
    contiene(markdown, 'Firmado por', 'REGRESION: conserva la firma');
    contiene(markdown, 'JUZGADO NACIONAL', 'REGRESION: conserva el encabezado del juzgado');
    ok(informe.encabezados === 0 && informe.pies === 0,
        'REGRESION: en un documento de una pagina no se quita nada por repetido',
        `encabezados=${informe.encabezados} pies=${informe.pies}`);

    const repetidos = detectarRepetidos([pagina(1, RESOLUCION)]);
    ok(repetidos.encabezados.size === 0 && repetidos.pies.size === 0,
        'una sola pagina no puede tener nada "repetido"');
}

// --- Documentos cortos: dos paginas tampoco alcanzan ------------------------
{
    const dos = [pagina(1, RESOLUCION), pagina(2, RESOLUCION)];
    const { informe } = convertir(dos);
    ok(informe.encabezados === 0 && informe.pies === 0,
        'con dos paginas todavia no se descarta nada por repetido');
}

// --- Con tres paginas o mas, el membrete si se va ---------------------------
{
    const cuerpo = (n) => [
        'Poder Judicial de la Nacion - Camara Nacional de Apelaciones en lo Civil',
        `Este es el cuerpo propio de la pagina numero ${n}, que no se repite.`,
        'Otro renglon distinto en cada una de las paginas del documento.',
        'Sistema de Gestion Judicial Lex100 - Documento firmado digitalmente',
    ];
    const largo = [pagina(1, cuerpo(1)), pagina(2, cuerpo(2)), pagina(3, cuerpo(3)),
                   pagina(4, cuerpo(4))];
    const { markdown, informe } = convertir(largo);

    noContiene(markdown, 'Camara Nacional de Apelaciones',
        'con cuatro paginas, el membrete repetido se quita');
    contiene(markdown, 'cuerpo propio de la pagina numero 3',
        'el cuerpo de cada pagina se conserva entero');
    ok(informe.encabezados + informe.pies >= 4,
        'el informe cuenta las lineas que se quitaron',
        `encabezados=${informe.encabezados} pies=${informe.pies}`);
}

// --- REGRESION 6: paginas con pocos renglones ------------------------------
{
    // Encontrado probando un expediente de verdad. Dos causas sumadas:
    //   - la ventana de "borde" era fija (4 arriba, 6 abajo), asi que en una
    //     foja de 9 renglones abarcaba la pagina entera
    //   - la expansion por parecido no tenia limite de largo, y dos renglones
    //     de prosa que difieren en un digito se parecen mas del 60%
    // Resultado: 30 de 35 lineas borradas, y el .md quedaba con un renglon por
    // foja. Con aspecto correcto, como siempre.
    const foja = (n) => [
        'Poder Judicial de la Nacion - Camara Nacional de Apelaciones en lo Civil',
        '',
        `Foja ${n} del expediente, con el detalle propio de esta pagina.`,
        `La demandada contesto el traslado conferido en el punto ${n} de la`,
        'resolucion apelada, y pidio que se rechace con costas.',
        '',
        `${n}`,
        'Sistema de Gestion Judicial Lex100 - Documento firmado digitalmente',
    ];
    const paginas = [1, 2, 3, 4, 5].map((n) => pagina(n, foja(n)));
    const { markdown, informe } = convertir(paginas);

    for (const n of [1, 2, 3, 4, 5]) {
        contiene(markdown, `punto ${n} de la`,
            `REGRESION: el cuerpo de la foja ${n} sobrevive aunque se parezca al de las otras`);
    }
    noContiene(markdown, 'Camara Nacional de Apelaciones',
        'y el membrete repetido igual se quita');
    noContiene(markdown, 'Lex100', 'y el pie repetido tambien');
    ok(informe.lineas >= 10,
        'quedan al menos dos renglones de cuerpo por foja',
        `lineas=${informe.lineas}`);
}

// --- Nada se descarta en silencio ------------------------------------------
{
    const { markdown, informe } = convertir([pagina(1, RESOLUCION)]);

    // De las 10 lineas del original quedan 9 porque dos se unen: el renglon del
    // monto no cierra oracion y el siguiente arranca en minuscula, o sea son la
    // misma frase cortada por el ancho de la hoja. Lo que importa es que la
    // cuenta cierre: lineas quitadas + unidas + sobrevivientes = originales.
    const quitadas = informe.encabezados + informe.pies + informe.bordes + informe.codigos;
    ok(informe.lineas + informe.unidas + quitadas === RESOLUCION.length,
        'la cuenta del informe cierra contra el original: nada desaparece sin registro',
        `lineas=${informe.lineas} unidas=${informe.unidas} quitadas=${quitadas} ` +
        `originales=${RESOLUCION.length}`);
    contiene(markdown, '$ 3.255.622,50 equivalentes a 25 UMA',
        'la frase cortada por el ancho de la hoja queda en una sola linea');
}

// --- Union de palabras cortadas y reflujo de parrafo ------------------------
{
    const { markdown } = convertir([pagina(1, [
        'El actor promovio la presente demanda por danos y per-',
        'juicios contra la aseguradora citada en garantia, y',
        'solicito la reparacion integral del perjuicio sufrido.',
        'Otro parrafo aparte.',
    ])]);
    contiene(markdown, 'perjuicios', 'la palabra cortada por guion se une');
    noContiene(markdown, 'per-\njuicios', 'no queda el guion de corte');
    contiene(markdown, 'aseguradora citada en garantia, y solicito',
        'los renglones del mismo parrafo se unen en una linea');
}

// --- REGRESION 15: el renglon cortado en medio de un nombre -----------------
{
    // El reflujo unia solo si el renglon siguiente empezaba en minuscula, y un
    // corte en medio de un nombre deja el renglon siguiente en mayuscula: el
    // tratamiento tapaba la mitad de arriba y la de abajo quedaba en claro.
    // Lo decide la geometria de un texto justificado: el renglon cortado llega
    // al margen derecho, y el parrafo nuevo arranca con sangria.
    //
    // Cada renglon: [texto, x, y, ancho]. La caja va de 72 a 522.
    const hoja = (renglones) => ({
        numero: 1, ancho: 595, alto: 842,
        fragmentos: renglones.map(([str, x, y, ancho]) =>
            ({ str, width: ancho, transform: [1, 0, 0, 1, x, y] })),
    });
    const { markdown } = convertir([hoja([
        ['CONTESTA TRASLADO', 72, 760, 130],
        ['Se presenta con el patrocinio letrado de la Sra. Directora y de la Dra. Ana', 107, 730, 415],
        ['Maria Del Monte y constituye domicilio en la sede de su oficina de siempre', 72, 715, 450],
        ['II. OPOSICION A LA PRETENSION DEL ACTOR POR LAS RAZONES QUE SIGUEN AHORA', 72, 690, 450],
        ['Para el caso en que se entienda lo contrario se deja asentado que la parte', 72, 675, 450],
        ['Nuevo parrafo con sangria que arranca en mayuscula y es otro parrafo real', 107, 660, 415],
        ['del mismo modo que la parte actora lo planteo en su escrito de inicio sin', 72, 645, 450],
        ['a) Una enumeracion pegada al renglon de arriba sigue siendo una enumeracion', 72, 630, 450],
        ['que continua en el renglon siguiente con el texto del punto del escrito', 72, 615, 450],
        ['Domicilio: Una etiqueta de formulario no es la continuacion del parrafo', 72, 600, 450],
        ['Un renglon despues de un espacio grande es otro bloque aunque este en el', 72, 560, 450],
        ['mismo margen, y la suma que se reclama asciende a la cantidad de $1.234.567', 72, 545, 450],
        [',89 en concepto de capital con mas los intereses que correspondan al pago', 72, 530, 450],
    ])]);

    contiene(markdown, 'la Dra. Ana Maria Del Monte y constituye',
        'REGRESION: el renglon que llega al margen se une con el siguiente aunque empiece en mayuscula');
    ok(/\n(## )?II\. OPOSICION/.test(markdown),
        'un titulo no se pega al final del parrafo de arriba', markdown);
    contiene(markdown, 'que la parte\nNuevo parrafo',
        'el renglon con sangria es un parrafo nuevo');
    contiene(markdown, 'escrito de inicio sin\n', 'la enumeracion no se une al renglon de arriba');
    contiene(markdown, '\nDomicilio: Una etiqueta',
        'el campo de formulario tampoco, que si no la regla del campo se lleva los dos');
    contiene(markdown, 'no es la continuacion del parrafo\nUn renglon despues',
        'un espacio vertical grande corta el parrafo');
    contiene(markdown, 'CONTESTA TRASLADO\n', 'el titulo corto no llega al margen y queda solo');
    contiene(markdown, '$1.234.567,89 en concepto',
        'el monto cortado en la coma se une sin espacio, y sigue siendo un monto');

    // Y el efecto que se buscaba, sobre el texto convertido.
    const { texto } = anonimizar(normalizarEspacios(markdown));
    contiene(texto, 'Dra. [PERSONA] y constituye',
        'REGRESION: el nombre partido por el renglon se tapa entero');
}

console.log('DIAGNOSTICO DE OCR\n');

// --- Rechazo del escaneo puro ----------------------------------------------
{
    const escaneo = [pagina(1, ['']), pagina(2, ['']), pagina(3, [''])];
    const d = diagnosticar(escaneo);
    ok(d.sirve === false, 'un PDF sin texto se rechaza');
    contiene(d.motivo, 'OCR', 'el motivo del rechazo nombra el OCR');
    contiene(d.motivo, 'escaneo', 'el motivo explica que es un escaneo');
}

{
    const conTexto = [pagina(1, RESOLUCION), pagina(2, RESOLUCION)];
    const d = diagnosticar(conTexto);
    ok(d.sirve === true, 'un PDF con texto nativo se acepta');
    ok(d.vacias.length === 0, 'ninguna pagina figura como vacia');
}

// --- Paginas escaneadas intercaladas: se acepta, pero se avisa cuales -------
{
    const mixto = [
        pagina(1, RESOLUCION),
        pagina(2, ['']),
        pagina(3, RESOLUCION),
        pagina(4, ['foja']),
        pagina(5, RESOLUCION),
    ];
    const d = diagnosticar(mixto);
    ok(d.sirve === true, 'un expediente con fojas escaneadas sueltas se procesa igual');
    ok(d.vacias.join(',') === '2,4',
        'se avisa exactamente que fojas salieron en blanco',
        `vacias=[${d.vacias}]`);
}

ok(MINIMO_POR_PAGINA === 100, 'el umbral por pagina no se movio');

console.log('ANONIMIZACION\n');

const ESCRITO = normalizarEspacios(`Buenos Aires, 6 de agosto de 2026.
Comparece el Sr. Juan Carlos Perez, DNI 30.119.078, con domicilio real en
Rivadavia 1234, piso 3 depto B, y correo juan.perez@estudio-perez.com.ar.
Se regulan los honorarios en la suma de $ 3.255.622,50 conforme el art. 730
del Codigo Civil y Comercial y el art. 21 de la ley 27.423.
Luego ARIAS ANALIA GABRIELA percibio la suma de 1.500.000 pesos.
Telefono: 4371-1696. CUIT 20-30119078-9. CBU 0170099220000067797370.
Expte. 56.868/2017, iniciado el 06/08/2017. To 45 Fo 122.
El rodado dominio AB 123 CD colisiono. Ver art. 730 y ART 512.
Vease Llambias, Jorge Joaquin, Tratado de Derecho Civil, Buenos Aires, Astrea.
Firmado por: LOPEZ MARIA, Jueza de Primera Instancia.`);

const { texto: anonimo, conteo } = anonimizar(ESCRITO);

// --- REGRESION 2 -----------------------------------------------------------
contiene(anonimo, '$ 3.255.622,50', 'REGRESION: el monto con decimales queda intacto');
noContiene(anonimo, '[DNI],50', 'REGRESION: el monto no se convierte en [DNI]');
contiene(anonimo, '1.500.000 pesos', 'un monto sin signo pero con la palabra "pesos" queda intacto');
contiene(anonimo, 'DNI [DNI]', 'un DNI de verdad si se reemplaza');

// --- Lo que no se puede romper ---------------------------------------------
contiene(anonimo, 'art. 730', 'el numero de articulo no se toca');
contiene(anonimo, 'ART 512', 'una sigla con numero no se confunde con una patente');
contiene(anonimo, 'ley 27.423', 'el numero de ley no se toca');
contiene(anonimo, '06/08/2017', 'la fecha no se confunde con un expediente');
contiene(anonimo, '[DOMINIO]', 'la patente real si se reemplaza');

// --- Lo que tiene que desaparecer ------------------------------------------
for (const dato of ['30.119.078', 'juan.perez@estudio-perez.com.ar', '20-30119078-9',
                    '0170099220000067797370', '4371-1696', '56.868/2017']) {
    noContiene(anonimo, dato, `se reemplaza: ${dato}`);
}
contiene(anonimo, 'Sr. [PERSONA]', 'el tratamiento se conserva y el nombre se va');
contiene(anonimo, 'Firmado por: [PERSONA], Jueza de Primera Instancia',
    'la firma oculta el nombre y conserva el cargo');
noContiene(anonimo, '[EXPTE].', 'el expediente se toma entero, no por la mitad');
contiene(anonimo, 'Expte. [EXPTE]', 'el expediente se reemplaza y la palabra que ancla se conserva');

// --- La palabra que ancla es texto y no dato --------------------------------
{
    // Decidido el 17/9/2026. Hasta ese dia esta regla se comia su ancla
    // -"Autos 45678/2021" salia "[EXPTE]"- y contradecia a las otras cuatro
    // reglas ancladas del archivo, que la conservan. "Expte. N" no identifica a
    // nadie y le da estructura al texto que despues lee un modelo.
    const conAncla = [
        ['Autos 45678/2021, que se encuentran a despacho.', 'Autos [EXPTE],'],
        ['En los autos Expte. N 1234/2019 se dicto la resolucion.', 'Expte. N [EXPTE]'],
        ['Se acumula la causa 998877/2020 a la presente.', 'la causa [EXPTE]'],
        ['EXPTE. Nº 70312/2023', 'EXPTE. Nº [EXPTE]'],
    ];
    for (const [entra, sale] of conAncla) {
        contiene(anonimizar(entra).texto, sale,
            `REGRESION: la palabra que ancla el expediente sobrevive: ${sale}`);
    }

    // Y las otras cuatro ancladas siguen conservando la suya, que es el criterio
    // del que esta sale. Se miran sobre ESCRITO, que ya las tiene todas: una
    // comprobacion nueva no necesita numeros nuevos.
    contiene(anonimo, 'Telefono: [TEL]', 'la de telefono conserva su ancla');
    contiene(anonimo, 'Sr. [PERSONA]', 'la de tratamiento conserva el tratamiento');
    contiene(anonimo, 'Firmado por: [PERSONA], Jueza', 'la de firma conserva el cargo');
    contiene(anonimizar('con domicilio en Rivera 3120 CABA').texto, 'en [DOMICILIO]',
        'la de domicilio conserva la suya');

    // Sin ancla no hay nada que conservar, y el numero se va igual.
    contiene(anonimizar('Se agrega el 12345/2020 al legajo.').texto, 'el [EXPTE] al legajo',
        'el expediente pelado sigue reemplazandose');
    contiene(anonimizar('el dia 06/08/2026 vence el plazo.').texto, '06/08/2026',
        'y una fecha sigue sin confundirse con un expediente');
}
ok(Object.keys(conteo).length >= 8, 'el conteo registra cada regla que actuo',
    `reglas con reemplazos: ${Object.keys(conteo).join(', ')}`);

// --- REGRESION 5: ningun patron cruza el salto de linea --------------------
{
    // Encontrado probando un documentos de prueba, no en el escritorio: el separador
    // entre el tratamiento y el nombre era `\s+`, que incluye el salto de
    // linea, asi que "Jueza" al final de un renglon enganchaba el renglon
    // siguiente entero y lo reemplazaba por [PERSONA].
    const { texto } = anonimizar(
        'Firmado por: LOPEZ MARIA ELENA, Jueza\nPoder Judicial de la Nacion - Lex100'
    );
    contiene(texto, 'Poder Judicial de la Nacion - Lex100',
        'REGRESION: el tratamiento al final de un renglon no se come el renglon siguiente');
    contiene(texto, 'Firmado por: [PERSONA], Jueza', 'y la firma se anonimiza igual');
}

{
    const { texto } = anonimizar('Dr. Juan Perez\nRivadavia 1234, piso 3');
    contiene(texto, 'Dr. [PERSONA]', 'el tratamiento con su nombre en el mismo renglon si actua');
    contiene(texto, '[DOMICILIO]', 'y el domicilio del renglon siguiente se toma por su cuenta');
}

{
    const pendientes = candidatosANombre('LEX100 SISTEMA JUDICIAL\nPODER JUDICIAL NACION')
        .map((c) => c.texto);
    ok(!pendientes.some((p) => p.includes('\n') || /LEX100 SISTEMA JUDICIAL PODER/.test(p)),
        'los candidatos tampoco se arman cruzando renglones',
        `candidatos: ${pendientes.join(' | ')}`);
}

// --- Los cargos no son apellidos -------------------------------------------
{
    const pendientes = candidatosANombre('Firmado por LOPEZ MARIA ELENA, Jueza de la causa')
        .map((c) => c.texto);
    ok(!pendientes.some((p) => /Jueza/.test(p)),
        'un cargo pegado al nombre no genera un candidato duplicado',
        `candidatos: ${pendientes.join(' | ')}`);
}

// --- El anclaje del telefono se conserva -----------------------------------
{
    const { texto } = anonimizar('Su telefono 4371-1696 y su fax 4371-1697.');
    contiene(texto, 'telefono [TEL]', 'la palabra que ancla el telefono se conserva');
    contiene(texto, 'fax [TEL]', 'lo mismo con el fax');
}

// --- El email no se come el punto de la oracion ----------------------------
{
    const { texto } = anonimizar('Escribir a juan@estudio.com. Despues seguimos.');
    contiene(texto, '[EMAIL]. Despues', 'el punto final de la oracion sobrevive al email');
}

// --- Candidatos: se listan, no se reemplazan -------------------------------
{
    const pendientes = candidatosANombre(anonimo).map((c) => c.texto);
    ok(pendientes.includes('ARIAS ANALIA GABRIELA'),
        'el nombre en mayusculas que ninguna regla toco se ofrece como candidato',
        `candidatos: ${pendientes.join(' | ')}`);
    contiene(anonimo, 'Llambias, Jorge Joaquin',
        'la cita de doctrina NO se reemplaza sola');
    ok(!pendientes.some((p) => p.toLowerCase().includes('buenos aires')),
        'una editorial con lugar no se ofrece como persona',
        `candidatos: ${pendientes.join(' | ')}`);
}

// --- Caratula --------------------------------------------------------------
{
    const partes = partesDeCaratula(
        'en los autos caratulados PEREZ JUAN CARLOS c/ GARCIA MARIA s/ DANOS Y PERJUICIOS'
    );
    ok(partes.length === 2, 'la caratula "X c/ Y s/" da las dos partes', `partes=${partes}`);
    ok(partes[0] === 'PEREZ JUAN CARLOS', 'el actor sale entero, sin el "caratulados"',
        `actor=${partes[0]}`);

    const incidente = partesDeCaratula(
        'INCIDENTE N 2 - ACTOR: FICTICIO, ADRIAN DEMANDADO: INVENTADA, BEATRIZ S/EJECUCION'
    );
    ok(incidente.length === 2, 'un incidente del PJN, que no usa "c/", tambien da las partes',
        `partes=${incidente}`);
}

// --- Reemplazos elegidos por el usuario ------------------------------------
{
    // De mas largo a mas corto, sin depender del orden en que llegaron: al
    // reves, el corto pega primero y deja "Estudio Juridico [ESTUDIO]".
    const { texto } = anonimizar('El Estudio Juridico Ficticio contesta. Ficticio firma.', [
        { texto: 'Ficticio', reemplazo: '[PERSONA]' },
        { texto: 'Estudio Juridico Ficticio', reemplazo: '[ESTUDIO]' },
    ]);
    contiene(texto, '[ESTUDIO] contesta', 'el reemplazo mas largo gana sin importar el orden');
    contiene(texto, '[PERSONA] firma', 'el mas corto sigue actuando donde corresponde');
}

{
    // El texto de un PDF trae saltos de linea en medio de un nombre.
    const { texto } = anonimizar('Comparece Juan\nCarlos Perez y ratifica.', [
        { texto: 'Juan Carlos Perez', reemplazo: '[ACTOR]' },
    ]);
    contiene(texto, '[ACTOR]', 'el reemplazo tolera el salto de linea en medio del nombre');
}

{
    const { texto } = anonimizar('La demandada Sur SA no contesto. Insurgentes no.', [
        { texto: 'Sur', reemplazo: '[EMPRESA]' },
    ]);
    contiene(texto, '[EMPRESA] SA', 'el reemplazo actua sobre la palabra entera');
    contiene(texto, 'Insurgentes', 'y no pega dentro de otra palabra');
}

// --- Un apellido corto que es tambien una terminacion ----------------------
//
// 7/10/2026. En redactor, el patron de un alias no tenia borde de palabra, y un
// apellido corto tapo la terminacion de palabras como "propietarios" o
// "honorarios": 24 en un caso. Aca el motor ya tenia el borde; esto deja
// escrito que lo tiene que seguir teniendo, al final de la palabra y con
// tildes, porque redactor copia este patron y dice que es el mismo. Los
// nombres son inventados.
{
    const elegidos = [{ texto: 'Toria', reemplazo: '[PERSONA]' }];
    const entrada = 'Toria pide la moratoria y la convocatoria. La ejecutoria de TORIA es notoria.';
    const { texto } = anonimizar(entrada, elegidos);
    for (const palabra of ['moratoria', 'convocatoria', 'ejecutoria', 'notoria'])
        contiene(texto, palabra, `un elegido corto no tapa la terminacion de «${palabra}»`);
    ok((texto.match(/\[PERSONA\]/g) || []).length === 2,
        'y tapa las dos apariciones enteras, sin distinguir mayusculas', texto);
    ok(ubicarEnElTexto(entrada, 'Toria').length === 2,
        'ubicarEnElTexto cuenta lo mismo que despues tapa el motor');

    const conTildes = anonimizar('Bíficto y Ficto; Inventaño e Inventa; Inventáz e Inventá.', [
        { texto: 'Ficto', reemplazo: '[PERSONA]' },
        { texto: 'Inventa', reemplazo: '[TESTIGO]' },
        { texto: 'Inventá', reemplazo: '[PERITO]' },
    ]).texto;
    contiene(conTildes, 'Bíficto y [PERSONA]', 'una letra con tilde antes del nombre no es borde');
    contiene(conTildes, 'Inventaño e [TESTIGO]', 'la ñ es letra: no corta adentro de otra palabra');
    contiene(conTildes, 'Inventáz e [PERITO]', 'ni una letra despues de un nombre con tilde');
}

// ---------------------------------------------------------------------------
// REGRESION 7, 8 y 9: las tres fugas dun documento largo.
//
// El 21/8/2026 paso por la herramienta un exhorto de muchas paginas —el primer
// documento real largo, hasta entonces lo mas largo eran 5 fojas sinteticas—.
// El .md resultante se reviso linea por linea contra el PDF. Las tres cosas
// que estan abajo salieron de esa revision, con las cadenas exactas.
// ---------------------------------------------------------------------------

// --- REGRESION 7: la constancia no puede nombrar a nadie -------------------
{
    // El .md anonimizado terminaba con la lista de los nombres reemplazados,
    // uno por linea y con la cantidad de apariciones al lado, porque la clave
    // del conteo era `elegido: ${nombre}` y la constancia imprime las claves.
    // El archivo anonimizado traia abajo el diccionario para deshacerlo.
    const { texto, conteo } = anonimizar(
        'Comparecio Ernesto Quiroga, y por la actora Marina Otero.',
        [
            { texto: 'Ernesto Quiroga', reemplazo: '[TESTIGO]' },
            { texto: 'Marina Otero', reemplazo: '[LETRADO]' },
        ]
    );
    const md = armarDocumento({
        nombreArchivo: 'exhorto.pdf',
        cuerpo: texto,
        anonimizado: true,
        conteo,
        pendientes: [],
    });

    for (const nombre of ['Ernesto', 'Quiroga', 'Marina', 'Otero']) {
        noContiene(md, nombre,
            `REGRESION: la constancia no nombra al que se reemplazo: ${nombre}`);
    }
    contiene(md, '[TESTIGO]', 'el cuerpo si lleva la etiqueta');
    contiene(md, 'nombre propio → [TESTIGO]: 1', 'y la constancia cuenta por etiqueta');
    contiene(md, 'nombre propio → [LETRADO]: 1', 'una linea por etiqueta usada');

    // Dos nombres con la misma etiqueta suman en la misma linea, que es lo que
    // hace que la constancia no permita contar cuantos nombres distintos hubo.
    const dos = anonimizar('Perez y Gomez declararon.', [
        { texto: 'Perez', reemplazo: '[TESTIGO]' },
        { texto: 'Gomez', reemplazo: '[TESTIGO]' },
    ]);
    ok(dos.conteo['nombre propio → [TESTIGO]'] === 2,
        'dos nombres con la misma etiqueta se suman en una sola clave',
        JSON.stringify(dos.conteo));
}

// --- REGRESION 7b: ni a los que SI se reemplazaron por regla ----------------
{
    // ENCONTRADA EL 17/9/2026 verificando E-01, y es la misma fuga de la
    // REGRESION 7 por otra puerta. La pantalla arma los pendientes con los
    // candidatos sin tildar, calculados sobre el texto ORIGINAL; entre medio
    // corren las reglas deterministicas. Un nombre sin tildar que la regla de
    // firma tapo igual quedaba reemplazado en el cuerpo Y nombrado al pie, con
    // la constancia afirmando que "sigue en el texto".
    const { texto } = anonimizar('Firmado por: LOPEZ MARIA, Jueza de Primera Instancia.');
    contiene(texto, 'Firmado por: [PERSONA]', 'la regla de firma tapa el nombre en el cuerpo');

    const md = armarDocumento({
        nombreArchivo: 'resolucion.pdf',
        cuerpo: texto,
        anonimizado: true,
        conteo: { firma: 1 },
        // Asi llega desde la pantalla: se ofrecio, no se tildo, y sin embargo
        // ya no esta en el texto.
        pendientes: ['LOPEZ MARIA'],
    });
    noContiene(md, 'LOPEZ', 'REGRESION: la constancia no nombra al que tapo una regla aunque no se tildara');
    contiene(md, 'No quedaron nombres propios detectados sin reemplazar.',
        'y con eso no queda ningun pendiente que declarar');

    // El que sigue en el texto se nombra, que es para lo que existe el aviso.
    const sigue = armarDocumento({
        nombreArchivo: 'resolucion.pdf',
        cuerpo: 'Comparecio Ernesto Quiroga y ratifico.',
        anonimizado: true,
        conteo: { email: 1 },
        pendientes: ['Ernesto Quiroga', 'Marina Otero'],
    });
    contiene(sigue, 'Quedó 1 nombre propio sin reemplazar',
        'de dos pendientes queda el unico que esta en el texto, en singular');
    contiene(sigue, 'Ernesto Quiroga', 'y se lo nombra, porque esta a la vista igual');
    noContiene(sigue, 'Marina', 'el que no esta en el texto no se nombra');

    // Tolerante al espaciado, por lo mismo que el motor: el PDF corta un nombre
    // en dos renglones y un includes literal no engancha nada.
    ok(losQueSiguenEnElTexto('declaro Ernesto\nQuiroga en la audiencia', ['Ernesto Quiroga']).length === 1,
        'un nombre cortado por el salto de linea sigue contando como presente');
}

// --- REGRESION 8: el DNI sin puntos -----------------------------------------
{
    // Un informe del un formulario oficial escribe el documento sin
    // puntos. La unica regla que habia exigia el formato "30.119.078", asi que
    // cinco documentos salieron enteros y rotulados con la palabra "DNI".
    const casos = [
        ['DNI: 5432109', 'DNI: [DNI]'],
        ['Tipo y N° de documento: DNI 18234567', 'documento: DNI [DNI]'],
        ['el testigo declaro (DNI 24987654)', '(DNI [DNI])'],
        ['D.N.I. N° 11223344', 'D.N.I. N° [DNI]'],
        ['DNI 12.345.678', 'DNI [DNI]'],
        ['L.C. 4567890', 'L.C. [DNI]'],
    ];
    for (const [entrada, esperado] of casos) {
        const { texto } = anonimizar(entrada);
        contiene(texto, esperado, `REGRESION: el DNI sin puntos se reemplaza: ${entrada}`);
    }

    // Y no puede tocar un numero que no sea un documento. Sin la palabra que lo
    // ancla no hay regla, justamente porque siete digitos pelados no tienen
    // forma propia.
    const { texto } = anonimizar(
        'la suma de 1500000 pesos, el expediente 48210/2023 y el codigo 9012345678'
    );
    contiene(texto, '1500000 pesos', 'un monto sin puntos no se confunde con un DNI');
    contiene(texto, '9012345678', 'un numero suelto tampoco');
}

// --- REGRESION 9: el nombre de dos palabras --------------------------------
{
    // Los cuatro patrones de candidatos exigian tres palabras o una coma. Un
    // nombre de dos palabras que se repite a lo largo de un documento no se
    // ofrecia NUNCA para tildar, y "Nombre Apellido" es la forma mas frecuente
    // que hay: la forma completa aparece una vez y la corta en cada pagina.
    const dosPalabras = candidatosANombre(
        'el testigo Ernesto Quiroga y el CP Pablo Miranda'
    ).map((c) => c.texto);
    ok(dosPalabras.includes('Ernesto Quiroga'),
        'REGRESION: un nombre de dos palabras se ofrece como candidato',
        `candidatos: ${dosPalabras.join(' | ')}`);
    ok(dosPalabras.includes('Pablo Miranda'),
        'REGRESION: y el segundo tambien',
        `candidatos: ${dosPalabras.join(' | ')}`);

    const mayusculas = candidatosANombre('SR :ERNESTO QUIROGA').map((c) => c.texto);
    ok(mayusculas.includes('ERNESTO QUIROGA'),
        'REGRESION: dos palabras en mayusculas tambien',
        `candidatos: ${mayusculas.join(' | ')}`);
}

// --- El ruido que traen las dos reglas de dos palabras ---------------------
{
    // La regla de dos palabras es la mas ruidosa de las seis, y entro junto con
    // la ampliacion de NO_SON_PERSONAS. Sin eso, un expediente con facturas y
    // fichas de formulario oficial propone encabezados de tabla tantas veces como nombres,
    // y una lista que no se puede leer se tilda entera: asi se corrompieron 27
    // lugares del texto en la prueba que motivo el cambio.
    const ruido = candidatosANombre(`
        Razon Social: Domicilio Comercial: Ingresos Brutos:
        Codigo Producto Servicio Cantidad Medida Precio Unit
        Periodo Facturado Desde Responsable Inscripto Fecha
        Apellidos: Nombres: Fecha Nac: Nacionalidad: Provincia:
        PULGAR INDICE MEDIO ANULAR MENIQUE
        NUEVE MILLONES DOSCIENTOS OCHENTA MIL
        Habeas Corpus Buenos Aires Capital Federal Primera Instancia
    `).map((c) => c.texto);
    ok(ruido.length === 0, 'los encabezados de tabla y de ficha no se ofrecen como nombres',
        `candidatos: ${ruido.join(' | ')}`);
}

// --- Recorte: el verbo de adelante no se lleva puesto el nombre -------------
{
    // Un patron se queda con el primer calce y no vuelve atras: el de tres
    // palabras engancha "Comparecio Hector Ernesto", y como "comparecio" es un
    // verbo el candidato se descartaba entero. El nombre que estaba al lado no
    // se ofrecia nunca, y no por no detectarse.
    const c = candidatosANombre('Comparecio Hector Ernesto Quiroga y ratifico.')
        .map((x) => x.texto);
    ok(c.includes('Hector Ernesto') || c.includes('Hector Ernesto Quiroga'),
        'el verbo de adelante se recorta y el nombre queda',
        `candidatos: ${c.join(' | ')}`);
    ok(!c.some((x) => /Comparecio/.test(x)), 'y el verbo no queda dentro de ningun candidato',
        `candidatos: ${c.join(' | ')}`);
}

// ---------------------------------------------------------------------------
// REGRESION 10: los formularios "Etiqueta: valor".
//
// El motor estaba escrito para prosa, y lo mas sensible del expediente de 225
// fojas no era prosa: era la ficha del un formulario oficial que
// venia adjunta al exhorto. Apellido, nombre, fecha de nacimiento, domicilio
// completo y numero de tramite, cada uno detras de su etiqueta. De todo eso el
// motor anonimizaba el telefono.
// ---------------------------------------------------------------------------
{
    const FICHA = [
        'DNI: 5432109',
        'Clase: 1958 MASCULINO',
        'Fecha Nac: 14/03/1958',
        'Domicilio: Calle :MITRE 850 ,MORON,BUENOS AIRES (Teléfono:4371-1696)',
        'Datos del Trámite: Idtrámite :123456789 Ejemplar (B) Toma: 23/06/2015',
        'Apellidos: QUIROGA',
        'Nombres: Hector Ernesto',
    ].join('\n');

    const { texto } = anonimizar(FICHA);

    for (const dato of ['5432109', '1958', '14/03/1958', 'MITRE', 'MORON',
                        '123456789', 'QUIROGA', 'Hector Ernesto']) {
        noContiene(texto, dato, `REGRESION: la ficha de un formulario oficial no filtra ${dato}`);
    }
    // Las etiquetas se conservan: un renglon que dice "[PERSONA]" a secas no se
    // entiende, y la constancia tiene que poder auditarse contra el original.
    for (const etiqueta of ['DNI:', 'Clase:', 'Fecha Nac:', 'Domicilio:', 'Apellidos:', 'Nombres:']) {
        contiene(texto, etiqueta, `y conserva la etiqueta ${etiqueta}`);
    }

    const otros = anonimizar([
        'Apellido y nombre: PEREZ, Juan',
        'Apoderado: SUAREZ LEANDRO',
        'Matrícula N°: 2408',
        'Matricula: LºXXV Fº 180',
        'Matrícula N°: XLII, FOLIO 316',
    ].join('\n')).texto;
    for (const dato of ['PEREZ', 'Juan', 'SUAREZ', '2408', 'XXX', 'FOLIO 316']) {
        noContiene(otros, dato, `REGRESION: el campo de formulario no filtra ${dato}`);
    }
}

// --- Los dos puntos son la guarda, y el valor tiene que parecer un valor ----
{
    // Sin las dos guardas, estas tres se corrompen. Son las que permiten que la
    // regla se coma el renglon entero sin miedo: en prosa no hay dos puntos.
    const { texto } = anonimizar([
        'Nombres: los que surgen del poder acompañado',
        'Domicilio: Se tiene presente el denunciado',
        'matrícula inscripta al T 45 F 210 del CPACF',
    ].join('\n'));
    contiene(texto, 'los que surgen del poder', 'un valor en minuscula no es un nombre');
    contiene(texto, 'Se tiene presente el denunciado', 'y un domicilio sin altura no es un domicilio');
    contiene(texto, 'del CPACF', 'la matricula en prosa la toma la regla de tomo y folio, sin comerse el resto');
    contiene(texto, '[MATRICULA] del CPACF', 'y la toma entera');
}

// --- REGRESION 11: la matricula, en las formas que se filtraron -------------
{
    for (const [entrada, esperado] of [
        ['Dr. Juan Perez (T: 62 F: 415)', '([MATRICULA])'],
        ['la Dra. Ana Gomez (T: 118 F: 902)', '([MATRICULA])'],
        ['abogado T°22 FO371', 'abogado [MATRICULA]'],
        ['inscripto al Tomo 45, Folio 210', 'al [MATRICULA]'],
        ['To 45 Fo 122', '[MATRICULA]'],
    ]) {
        contiene(anonimizar(entrada).texto, esperado,
            `REGRESION: la matricula se reemplaza: ${entrada}`);
    }
}

// --- REGRESION 12: el domicilio sin piso, y el que cortaba la palabra -------
{
    for (const [entrada, esperado] of [
        ['con domicilio en Av. San Juan 640 CABA', 'en [DOMICILIO] CABA'],
        ['con domicilio en Rivera 3120 CABA', 'en [DOMICILIO] CABA'],
        ['domicilio legal constituido en Sarmiento 940, Entre Piso "A"', 'en [DOMICILIO]'],
        ['DOMICILIO: AVENIDA CORRIENTES 1580. PISO 2 CABA.', 'DOMICILIO: [DOMICILIO]'],
        ['domicilio procesal en Av. Corrientes 1580 2do piso de la Ciudad',
         'en [DOMICILIO] de la Ciudad'],
        // La que cortaba la palabra al medio: salia "[DOMICILIO]amento 2".
        ['con domicilio en Montevideo 1740 PB departamento 2 CABA', 'en [DOMICILIO] CABA'],
    ]) {
        contiene(anonimizar(entrada).texto, esperado,
            `REGRESION: el domicilio se reemplaza entero: ${entrada}`);
    }
    noContiene(anonimizar('con domicilio en Montevideo 1740 PB departamento 2 CABA').texto,
        'amento', 'REGRESION: el bloque de piso no corta la palabra al medio');

    // La palabra que ancla es lo que la hace segura. Sin ella la regla diria
    // "cualquier palabra capitalizada seguida de un numero".
    const { texto } = anonimizar('Se libro el expediente 48210 conforme el art. 431 y la Sala 3.');
    contiene(texto, 'expediente 48210', 'un expediente no se confunde con un domicilio');
    contiene(texto, 'art. 431', 'ni un articulo');
    contiene(texto, 'Sala 3', 'ni una sala');
}

// --- REGRESION 13: el tratamiento con dos puntos y en mayusculas ------------
{
    // Una cedula del PJN encabeza "SR :ERNESTO QUIROGA": el tratamiento en
    // mayusculas y un separador que el patron no contemplaba.
    contiene(anonimizar('SR :ERNESTO QUIROGA').texto, 'SR :[PERSONA]',
        'REGRESION: el tratamiento en mayusculas y con dos puntos actua');
    contiene(anonimizar('El testigo declaro ante el perito Juan Carlos Perez.').texto,
        'perito [PERSONA]', 'y el tratamiento en minuscula, en medio de la prosa, tambien');

    // Las dos guardas de esa regla, que con la bandera `i` son lo unico que
    // separa un nombre de una frase.
    contiene(anonimizar('Sres. Los Abogados presentes').texto, 'Los Abogados',
        'una palabra del oficio detras del tratamiento no es un nombre');
    contiene(anonimizar('INGENIERO JUAN CARLOS PEREZ informa').texto, 'INGENIERO',
        'el "Ing" de "INGENIERO" no es un tratamiento: la palabra tiene que terminar ahi');
}

// --- Un fragmento de otro candidato no se ofrece dos veces ------------------
{
    const c = candidatosANombre('Vease Llambias, Jorge Joaquin, Tratado, Astrea.')
        .map((x) => x.texto);
    ok(!c.includes('Jorge Joaquin'),
        'el pedazo de un candidato mas largo no se ofrece aparte',
        `candidatos: ${c.join(' | ')}`);
    ok(c.includes('Llambias, Jorge Joaquin'), 'y el largo si',
        `candidatos: ${c.join(' | ')}`);

    // Pero si el corto ademas aparece suelto, hay que ofrecerlo: el reemplazo
    // del largo no lo va a alcanzar.
    const suelto = candidatosANombre(
        'Hector Ernesto Quiroga declaro. Ernesto Quiroga se retiro. Ernesto Quiroga volvio.'
    ).map((x) => x.texto);
    ok(suelto.includes('Ernesto Quiroga'),
        'el corto que ademas aparece por su cuenta si se ofrece',
        `candidatos: ${suelto.join(' | ')}`);
}

// ---------------------------------------------------------------------------
// REGRESION 14: un escrito corto con la caratula en mayusculas.
//
// El 15/9/2026 paso por la herramienta una contestacion de traslado de dos
// carillas. Ofrecio siete candidatos que no eran nadie —titulos del escrito—,
// no detecto la caratula, y dejo en claro tres nombres. Las formas estan abajo,
// con datos inventados.
// ---------------------------------------------------------------------------

// --- Los titulos del escrito no son nombres ---------------------------------
{
    const ruido = candidatosANombre([
        'se tenga presente la EXPRESA RESERVA PREVENTIVA del caso',
        'IV. RECHAZO DE LA INTERVENCIÓN A TODO EVENTO',
        'V. INEFICACIA SUSTANCIAL SOBRE LA PRESCRIPCIÓN ADQUISITIVA',
        'S/ PRESCRIPCION ADQUISITIVA',
        'con domicilio en la CABA, Dra. Ana',
        'SOLICITA SUSPENSIÓN DEL PLAZO. INTERPONE REVOCATORIA CON APELACIÓN EN SUBSIDIO',
    ].join('\n')).map((c) => c.texto);
    ok(ruido.length === 0, 'REGRESION: los titulos de un escrito no se ofrecen como nombres',
        `candidatos: ${ruido.join(' | ')}`);

    // La terminacion que delata un titulo tiene excepciones, y son nombres.
    const nombre = candidatosANombre('ASUNCION ARIAS GOMEZ comparecio').map((c) => c.texto);
    ok(nombre.includes('ASUNCION ARIAS GOMEZ'),
        'un nombre de pila terminado en -cion sigue siendo un nombre',
        `candidatos: ${nombre.join(' | ')}`);
}

// --- El nombre de cuatro palabras se ofrece entero --------------------------
{
    const c = candidatosANombre('Tomas Andres Ficticio Inventado, abogado, por la actora')
        .map((x) => x.texto);
    ok(c.includes('Tomas Andres Ficticio Inventado'),
        'REGRESION: un nombre de cuatro palabras se ofrece entero',
        `candidatos: ${c.join(' | ')}`);
    ok(!c.includes('Ficticio Inventado') && !c.includes('Tomas Andres Ficticio'),
        'REGRESION: y no partido en dos, que dejaba el ultimo apellido en claro al tildar uno',
        `candidatos: ${c.join(' | ')}`);
}

// --- Las particulas son parte del nombre ------------------------------------
{
    contiene(anonimizar('Dra. Lucia Ines Del Monte y el patrocinio').texto,
        'Dra. [PERSONA] y el patrocinio',
        'REGRESION: el "Del" de un apellido no hace descartar el nombre entero');
    contiene(anonimizar('el Dr. Juan Perez de la Fuente, abogado').texto,
        'Dr. [PERSONA], abogado', 'las particulas no gastan el cupo de palabras del nombre');
    contiene(anonimizar('el Sr. De la Rua').texto, 'Sr. [PERSONA]',
        'un apellido que empieza con particula tambien es un nombre');

    // El nombre cortado por el renglon: el tratamiento toma su mitad y la otra
    // mitad tiene que ofrecerse, que es lo que no pasaba.
    const cortado = 'Dra. Lucia\nInes Del Monte y el patrocinio';
    contiene(anonimizar(cortado).texto, 'Dra. [PERSONA]\n', 'la mitad del renglon del tratamiento se va');
    const c = candidatosANombre(cortado).map((x) => x.texto);
    ok(c.includes('Ines Del Monte'), 'REGRESION: y la otra mitad se ofrece',
        `candidatos: ${c.join(' | ')}`);

    const minuscula = candidatosANombre('Lucia del Monte declaro.');
    ok(minuscula.length === 1 && minuscula[0].texto === 'Lucia del Monte',
        'con la particula en minuscula tambien, y contado una vez',
        JSON.stringify(minuscula));
}

// --- Lo que sobra detras del nombre vuelve al texto -------------------------
{
    // Antes, cualquier palabra de mas al final hacia rechazar el calce entero,
    // y el nombre quedaba en claro.
    contiene(anonimizar('Dr. Juan Perez Juzgado Civil').texto, 'Dr. [PERSONA] Juzgado Civil',
        'un cargo detras del nombre no hace que el nombre se salve');
    contiene(anonimizar('Dr. Juan Perez Juzgado Nro. 3').texto, 'Dr. [PERSONA] Juzgado Nro. [JUZGADO]',
        'tampoco una palabra del oficio con otra que no lo es detras');
    contiene(anonimizar('el Sr. Procurador General informa').texto, 'Sr. Procurador General',
        'un cargo solo, detras del tratamiento, no se tapa como persona');
    contiene(anonimizar('el Dr. Carlos Di Pietro contesto').texto, '[PERSONA] contesto',
        'el verbo en minuscula no entra en el reemplazo');
    contiene(anonimizar('la Sra. Directora General de Asuntos').texto, 'Directora General de Asuntos',
        'un cargo detras del tratamiento no es un nombre');
    contiene(anonimizar('ante el SR. PEDRO ASUNCION GOMEZ comparece').texto, 'SR. [PERSONA] comparece',
        'el nombre de pila terminado en -cion no frena el reemplazo');
}

// --- La caratula en mayusculas ----------------------------------------------
{
    const partes = partesDeCaratula(
        'en los autos caratulados: “FICTICIO, ANA MARIA Y\n' +
        '## OTROS C/ SUCESORES DEL SR. JUAN INVENTADO S/\n' +
        'COBRO DE PESOS'
    );
    ok(partes[0] === 'FICTICIO, ANA MARIA',
        'REGRESION: la caratula con "C/" y "S/" en mayusculas da el actor, sin el "## " ni el "y otros"',
        `partes=${JSON.stringify(partes)}`);
    ok(partes[1] === 'JUAN INVENTADO',
        'REGRESION: y el demandado, sin el "SR." adelante',
        `partes=${JSON.stringify(partes)}`);

    const otros = partesDeCaratula('en los autos PEREZ, JUAN Y OTOR C/ GARCIA, MARIA S/ DANOS');
    ok(otros[0] === 'PEREZ, JUAN' && otros[1] === 'GARCIA, MARIA',
        'el "y otros" no queda adentro del nombre del actor, tampoco mal tipeado',
        `partes=${JSON.stringify(otros)}`);

    const particula = partesDeCaratula('caratulados GOMEZ JUAN DEL MONTE C/ SUAREZ ANA S/ COBRO');
    ok(particula[0] === 'GOMEZ JUAN DEL MONTE',
        'la parte no se corta en el "DEL"', `partes=${JSON.stringify(particula)}`);

    // Y como candidato: el apellido en mayusculas, con la coma, entero.
    const c = candidatosANombre('caratulados: “FICTICIO, ANA MARIA Y OTRO c/').map((x) => x.texto);
    ok(c.includes('FICTICIO, ANA MARIA') && !c.includes('ANA MARIA'),
        'REGRESION: "APELLIDO, NOMBRE" en mayusculas se ofrece entero y no sin el apellido',
        `candidatos: ${c.join(' | ')}`);
}

// ---------------------------------------------------------------------------
// REGRESION 18: etiquetas numeradas y estables dentro de una tanda (E-03).
//
// Pedido de confronteitor: para cotejar un testimonio contra la resolucion que
// lo transcribe hace falta que la misma persona lleve el mismo numero en los
// dos archivos. Decidido por Javier el 17/9/2026: por TANDA -mientras la
// pestania siga abierta- y no por causa, porque una tabla nombre -> numero
// guardada es la llave para deshacer la anonimizacion.
// ---------------------------------------------------------------------------

// --- El numero es estable, y por etiqueta -----------------------------------
{
    const n = crearNumerador();
    ok(n.etiqueta('PERSONA', 'Ficticio, Juan') === '[PERSONA_1]', 'el primero se lleva el 1');
    ok(n.etiqueta('PERSONA', 'Inventada, Ana') === '[PERSONA_2]', 'el segundo el 2');
    ok(n.etiqueta('PERSONA', 'Ficticio, Juan') === '[PERSONA_1]',
        'REGRESION E-03: el mismo nombre se lleva siempre el mismo numero');

    // Es la clave de que dos archivos se puedan cruzar: en el segundo se
    // pregunta lo mismo y sale lo mismo, sin que nada se haya guardado.
    ok(n.etiqueta('PERSONA', 'FICTICIO,  JUAN') === '[PERSONA_1]',
        'la caja y el espaciado no hacen a dos personas, igual que en el reemplazo');
    ok(n.etiqueta('PERSONA', 'Fícticio, Juan') === '[PERSONA_3]',
        'la tilde si, porque el reemplazo tampoco la ignora');

    // El numero es por etiqueta: "[PERSONA_1]" y "[TESTIGO_1]" son dos distintos.
    ok(n.etiqueta('TESTIGO', 'Ficticio, Juan') === '[TESTIGO_1]',
        'cambiar de etiqueta da un numero nuevo en la etiqueta nueva');
    ok(n.etiqueta('PERSONA', 'Ficticio, Juan') === '[PERSONA_1]',
        'y volver atras devuelve el de antes');

    // `asignada` no gasta numeros: es para dibujar la lista.
    ok(n.asignada('PERSONA', 'Inventada, Ana') === '[PERSONA_2]', 'asignada contesta lo ya numerado');
    ok(n.asignada('PERSONA', 'Nadie Todavia') === null, 'y no inventa uno para el que no tiene');
    ok(n.cuantas() === 4, 'preguntar no numera', `cuantas=${n.cuantas()}`);

    // Una tanda nueva arranca de cero, que es lo que pasa al recargar.
    ok(crearNumerador().etiqueta('PERSONA', 'Inventada, Ana') === '[PERSONA_1]',
        'REGRESION E-03: un numerador nuevo no sabe nada del anterior');
}

// --- El detector de restos reconoce la etiqueta numerada ---------------------
{
    // SI ESTO SE ROMPE, PRENDER LA NUMERACION APAGA LA DETECCION DE E-01 EN
    // SILENCIO, que es la fuga grave. Por eso la lista de etiquetas y su forma
    // numerada viven las dos en el motor.
    for (const etiqueta of ETIQUETAS_DE_NOMBRE) {
        const base = etiqueta.slice(1, -1);
        const numerada = etiquetaNumerada(base, 12);
        const r = restosPegadosAEtiqueta(`Ficticio, ${numerada} inicio la demanda.`)
            .map((x) => x.texto);
        ok(r.includes('Ficticio'), `el detector reconoce la etiqueta numerada ${numerada}`,
            `restos: ${r.join(' | ')}`);
    }
}

// --- Numerado, el texto y la constancia distinguen a cada uno ---------------
{
    const ESCRITO_DOS = 'Declaran Ficticio, Juan y tambien Inventada, Ana.';
    const n = crearNumerador();
    const elegidos = ['Ficticio, Juan', 'Inventada, Ana']
        .map((t) => ({ texto: t, reemplazo: n.etiqueta('TESTIGO', t) }));
    const { texto, conteo } = anonimizar(ESCRITO_DOS, elegidos);

    contiene(texto, '[TESTIGO_1]', 'el primero sale numerado');
    contiene(texto, '[TESTIGO_2]', 'y el segundo con otro numero');
    ok(conteo['nombre propio → [TESTIGO_1]'] === 1 && conteo['nombre propio → [TESTIGO_2]'] === 1,
        'la constancia cuenta una linea por etiqueta numerada', JSON.stringify(conteo));

    // La constancia avisa que no todo lo tapado esta numerado, porque en el
    // mismo archivo conviven las dos cosas y confundirlas es exactamente el
    // error que la numeracion viene a evitar.
    const numerado = armarDocumento({
        nombreArchivo: 'testimonio.pdf', cuerpo: texto, anonimizado: true, conteo, pendientes: [],
    });
    contiene(numerado, 'Las etiquetas numeradas identifican a una persona cada una',
        'REGRESION E-03: numerado, la constancia explica que las sin numero no se comparan');
    noContiene(armarDocumento({
        nombreArchivo: 'testimonio.pdf', cuerpo: 'Dr. [PERSONA] contesto.', anonimizado: true,
        conteo: { 'persona con tratamiento': 1 }, pendientes: [],
    }), 'Las etiquetas numeradas', 'y sin ninguna numerada no dice nada de numeros');

    // La constancia sigue sin llevar un solo caracter del documento: la clave
    // es la etiqueta, con numero o sin el. Es la REGRESION 7, que no se afloja
    // por numerar.
    const md = armarDocumento({
        nombreArchivo: 'testimonio.pdf', cuerpo: texto, anonimizado: true, conteo, pendientes: [],
    });
    for (const nombre of ['Ficticio', 'Juan', 'Inventada', 'Ana']) {
        noContiene(md, nombre, `numerado, la constancia sigue sin nombrar a nadie: ${nombre}`);
    }

    // Y sin numerar los dos siguen sumando en una sola linea, que es lo que
    // impide contar cuantos nombres distintos hubo.
    const sinNumerar = anonimizar(ESCRITO_DOS, ['Ficticio, Juan', 'Inventada, Ana']
        .map((t) => ({ texto: t, reemplazo: '[TESTIGO]' })));
    ok(sinNumerar.conteo['nombre propio → [TESTIGO]'] === 2,
        'sin numerar, dos nombres con la misma etiqueta siguen sumando en una linea',
        JSON.stringify(sinNumerar.conteo));
}

// ---------------------------------------------------------------------------
// REGRESION 17: el ruido de la lista de candidatos (E-02).
//
// Sobre un testimonio la lista trajo diez candidatos y los diez eran falsos:
// rubros de una escritura, unidades de medida, titulos de seccion. NO ES
// PROLIJIDAD. Una lista que no se puede leer se tilda en diagonal, y en
// diagonal es donde se escapa E-01. Arreglado el 17/9/2026.
// ---------------------------------------------------------------------------

// --- Las tres familias de ruido no se ofrecen -------------------------------
{
    const planilla = [
        'RUBRO: DAÑO EMERGENTE',
        'METROS CUADRADOS',
        'FOJA UTIL',
        'CARGO ELECTRONICO',
        'ZONA SUR',
        'FECHA CIERTA',
        'APORTE PREVISIONAL',
        'CAJA FORENSE',
        'ACTA NOTARIAL',
        'ESCRITURA PUBLICA',
        'BOLETO COMPRAVENTA',
        'CONSTITUIDO ELECTRONICO',
        'FIRMA DIGITAL',
    ].join('\n');
    const ruido = candidatosANombre(planilla).map((c) => c.texto);
    ok(ruido.length === 0, 'REGRESION E-02: rubros, unidades y titulos de seccion no son candidatos',
        `candidatos: ${ruido.join(' | ')}`);
}

// --- Y las palabras del oficio que TAMBIEN son apellidos siguen entrando ----
{
    // Es el limite de la lista y la razon por la que no crece por terminacion:
    // cada palabra que entra es un apellido que deja de ofrecerse en todo el
    // documento. Estos son inventados como partes de un juicio.
    for (const nombre of ['MARTA CUADRADO', 'JUAN PRADO', 'LUIS PUENTE', 'ROBERTO BONO',
                          'SANDRA SANDOVAL', 'VICENTE DELGADO', 'FEDERICO BERNAL']) {
        const c = candidatosANombre(`${nombre} comparecio en la audiencia.`).map((x) => x.texto);
        ok(c.includes(nombre), `un apellido que ademas es palabra del oficio se sigue ofreciendo: ${nombre}`,
            `candidatos: ${c.join(' | ')}`);
    }
}

// ---------------------------------------------------------------------------
// REGRESION 18: los rubros del inmueble no son nombres (E-07).
//
// En un testimonio para inscribir una declaratoria se ofrecio "Unidades
// Complementarias" como nombre propio. Es el rubro del inmueble, y tildado
// destruye justo el dato que el confronte coteja; la constancia, ademas, dice
// que salio todo bien. Pedido de confronteitor, 22/9/2026. "Unidad Funcional"
// y "Folio Real" ya no se ofrecian —"unidad", "funcional" y "folio" estaban en
// la lista—, y van igual como regresion porque son el mismo riesgo.
//
// El texto es inventado con la forma del de un testimonio: prosa en letras,
// y los datos del inmueble abreviados y en mayusculas.
// ---------------------------------------------------------------------------
{
    const testimonio = [
        'practiquese la inscripcion con relacion al inmueble, Unidad Funcional numero',
        'doce ubicada en el piso tercero, matricula Folio Real ocho mil y Unidades',
        'Complementarias uno y dos, ubicadas en el subsuelo.',
        'Datos del inmueble: UF 12, Unidad Complementaria I y II.',
        'UNIDAD FUNCIONAL 12 - UNIDADES COMPLEMENTARIAS I Y II - FOLIO REAL 8000',
    ].join('\n');
    const c = candidatosANombre(normalizarEspacios(testimonio)).map((x) => x.texto);
    ok(c.length === 0, 'REGRESION E-07: los rubros del inmueble no se ofrecen como nombre',
        `candidatos: ${c.join(' | ')}`);

    // Y el nombre que va al lado del rubro se sigue ofreciendo: la lista saca
    // palabras, no renglones.
    const conNombre = candidatosANombre(
        'Unidades Complementarias uno y dos, a nombre de Marta Ficticia.').map((x) => x.texto);
    ok(conNombre.includes('Marta Ficticia'),
        'REGRESION E-07: el nombre del titular al lado del rubro se sigue ofreciendo',
        `candidatos: ${conNombre.join(' | ')}`);
}

// ---------------------------------------------------------------------------
// REGRESION 19: lo que se escapo del mismo testimonio (E-07, segunda mitad).
//
// Tres fugas, y en las tres la constancia decia que el archivo estaba limpio.
// Los nombres y los numeros son inventados; la forma es la del testimonio.
// ---------------------------------------------------------------------------

// --- El numero de expediente escrito en letras -----------------------------
{
    // Un testimonio transcribe los numeros en letras, y la regla de expediente
    // solo miraba digitos: el numero salia entero. Ademas el ancla "Exp." no
    // estaba entre las palabras que la regla reconoce.
    const { texto, conteo } = anonimizar(
        '(Exp. N° cuarenta y dos mil ciento siete/dos mil veinticuatro) de cuyas constancias');
    contiene(texto, '(Exp. N° [EXPTE]) de cuyas',
        'REGRESION E-07: el expediente en letras se reemplaza y el ancla se conserva');
    noContiene(texto, 'veinticuatro', 'REGRESION E-07: no queda el anio del expediente en letras');
    ok(conteo['expediente en letras'] === 1, 'REGRESION E-07: la constancia cuenta el expediente en letras',
        JSON.stringify(conteo));

    // Cortado por un salto de linea, que es como sale de un PDF.
    const cortado = anonimizar('autos (Expte. N° mil doscientos\ntreinta/dos mil veinte) en tramite').texto;
    contiene(cortado, '(Expte. N° [EXPTE]) en tramite',
        'REGRESION E-07: el expediente en letras cortado por un renglon se reemplaza entero');

    // Y lo que no es un expediente no se toca: sin el ancla, un numero en
    // letras es un monto, una fecha o un articulo, y es el dato del escrito.
    for (const frase of [
        'lo dispuesto por los articulos dos mil cuatrocientos veintiseis y setecientos',
        'el dia ocho de mayo de dos mil veintiseis',
        'AUTOS Y VISTOS: Para dictar declaratoria',
        'Autos y vistos uno/dos',
    ]) {
        const r = anonimizar(frase);
        ok(r.texto === frase, `un numero en letras sin ancla de expediente no se toca: ${frase}`, r.texto);
    }
}

// --- El apellido despues de una inicial ------------------------------------
{
    // "Fdo. Dra. Nombre A. Apellido": la regla de tratamiento cortaba el nombre
    // en la inicial y dejaba el apellido a la vista, contado como reemplazado.
    const firma = anonimizar('Fdo. Dra. Lucia A. Ficticia. Jueza subrogante.').texto;
    contiene(firma, 'Fdo. Dra. [PERSONA]. Jueza subrogante.',
        'REGRESION E-07: el nombre con una inicial en el medio se reemplaza entero');
    noContiene(firma, 'Ficticia', 'REGRESION E-07: no queda el apellido despues de la inicial');

    // Una inicial no abre un nombre: el cargo que sigue sigue siendo texto.
    const cargo = anonimizar('la Dra. Lucia A. Ficticia, Secretaria.').texto;
    contiene(cargo, 'Dra. [PERSONA], Secretaria.',
        'REGRESION E-07: la inicial no arrastra lo que viene despues de la coma');

    // Si el usuario tildo solo el nombre de pila, el apellido detras de la
    // inicial se ofrece como resto: la constancia no puede decir que esta limpio.
    const tildado = anonimizar('Fdo. Lucia A. Ficticia, Jueza.',
        [{ texto: 'Lucia', reemplazo: '[PERSONA_1]' }]).texto;
    const restos = restosPegadosAEtiqueta(tildado).map((x) => x.texto);
    ok(restos.includes('Ficticia'), 'REGRESION E-07: el apellido detras de etiqueta e inicial se ofrece como resto',
        `restos: ${restos.join(' | ')}`);
}

// --- El apellido que paso al renglon siguiente -----------------------------
{
    // El usuario tilda el nombre que la lista le ofrece —la parte que quedo en
    // un renglon— y el apellido que paso al siguiente queda en claro. El
    // detector de restos no cruzaba el salto, asi que la constancia no lo
    // nombraba. Aparecio en las dos direcciones.
    const detras = anonimizar(
        'autorizados: Dra. Marta Ines\nInventada, abogada, Sr. Pablo\nNovelo, abogado',
        [{ texto: 'Marta Ines', reemplazo: '[PERSONA_1]' }, { texto: 'Pablo', reemplazo: '[PERSONA_2]' }]).texto;
    const r1 = restosPegadosAEtiqueta(detras).map((x) => x.texto);
    ok(r1.includes('Inventada') && r1.includes('Novelo'),
        'REGRESION E-07: el apellido en el renglon de abajo de la etiqueta se ofrece como resto',
        `restos: ${r1.join(' | ')}`);

    const adelante = anonimizar('caratuladas ‘DA FICTICIO,\n## ANA MARIA Y OTRO S/SUCESIÓN’',
        [{ texto: 'ANA MARIA', reemplazo: '[PERSONA_1]' }]).texto;
    const r2 = restosPegadosAEtiqueta(adelante).map((x) => x.texto);
    ok(r2.includes('FICTICIO'),
        'REGRESION E-07: el apellido en el renglon de arriba de la etiqueta se ofrece como resto',
        `restos: ${r2.join(' | ')}`);

    // El salto solo cuenta si la etiqueta es lo ultimo —o lo primero— de su
    // renglon: ahi el nombre fue cortado. Con texto en el medio, no.
    const separado = restosPegadosAEtiqueta('Firmado por [PERSONA] en la fecha\nGonzalo dijo').map((x) => x.texto);
    ok(!separado.includes('Gonzalo'),
        'REGRESION E-07: una palabra del renglon siguiente no es resto si la etiqueta no cerraba el suyo',
        `restos: ${separado.join(' | ')}`);
    const cargo = restosPegadosAEtiqueta('Firmado por: [PERSONA]\nJuez subrogante').map((x) => x.texto);
    ok(cargo.length === 0, 'REGRESION E-07: el cargo del renglon siguiente no es resto',
        `restos: ${cargo.join(' | ')}`);
}

// ---------------------------------------------------------------------------
// REGRESION 16: el nombre reemplazado A MEDIAS (E-01 y E-05).
//
// Son dos bugs con un solo modo de falla, y es el peor que tiene esta
// herramienta: queda medio nombre en el texto Y la constancia lo cuenta como
// reemplazado. El archivo se lee como limpio justo donde no lo esta, asi que
// quien revisa confia y no mira. Arreglados el 17/9/2026, paso 2 de
// docs/PLAN_MOTOR_UNICO.md.
//
// Todos los nombres de abajo son inventados.
// ---------------------------------------------------------------------------

// --- E-05: el nombre que ensucio el OCR ------------------------------------
{
    // "Quinteros" leido como "Qu1nteros". Antes salia "Sr. [PERSONA]1nteros":
    // el pedazo limpio reemplazado y el resto a la vista.
    const uno = anonimizar('Se presenta el Sr. Qu1nteros, Anibal.').texto;
    contiene(uno, 'Sr. [PERSONA],', 'REGRESION E-05: el apellido con un digito adentro se reemplaza');
    noContiene(uno, '1nteros', 'REGRESION E-05: y no queda el pedazo de atras en el texto');

    const dos = anonimizar('Notifiquese al Dr. Rarn1ro Villalba en su domicilio.').texto;
    contiene(dos, 'Dr. [PERSONA] en su domicilio', 'el nombre ensuciado y su apellido se van juntos');
    noContiene(dos, '1ro Villalba', 'y no queda la mitad');
}

// --- E-05: y ningun numero se lo come la tolerancia a digitos ---------------
{
    // El argumento por el que esto se creia imposible: un patron que acepta
    // digitos adentro de una palabra empieza a comerse numeros. No pasa,
    // porque la regla esta ANCLADA en el tratamiento. Estas sondas se
    // escribieron para provocarlo.
    const intactos = [
        ['Se hace lugar conforme el Dr. Perez expuso en fs. 120 vta.', 'fs. 120 vta.'],
        ['El Sr. Juez de Camara 3 resolvio revocar.', 'Camara 3 resolvio'],
        ['La Sra. Secretaria del Juzgado 45 certifica lo actuado.', 'Juzgado [JUZGADO] certifica'],
        ['Dr. Perez, agreguese la constancia de fs. 45/47.', 'fs. 45/47'],
        ['Conforme el Dr. Gomez, el art. 1710 del CCC.', 'art. 1710 del CCC'],
    ];
    for (const [entra, sobrevive] of intactos) {
        contiene(anonimizar(entra).texto, sobrevive,
            `REGRESION E-05: la tolerancia a digitos no se come un numero: ${sobrevive}`);
    }
}

// --- E-01: lo que quedo pegado a un reemplazo se detecta --------------------
{
    // Las dos formas en que aparecio sobre nueve testimonios.
    const apellido = anonimizar('Perez, Juan Carlos inicio la demanda.',
        [{ texto: 'Juan Carlos', reemplazo: '[PERSONA]' }]);
    contiene(apellido.texto, 'Perez, [PERSONA]', 'el apellido no tildado sigue en el texto');
    const r1 = restosPegadosAEtiqueta(apellido.texto).map((x) => x.texto);
    ok(r1.includes('Perez'),
        'REGRESION E-01: "Apellido, [PERSONA]" se detecta como resto', `restos: ${r1.join(' | ')}`);

    const inicial = anonimizar('RAMIREZ M. GUSTAVO, por su derecho.',
        [{ texto: 'GUSTAVO', reemplazo: '[PERSONA]' }]);
    const r2 = restosPegadosAEtiqueta(inicial.texto).map((x) => x.texto);
    ok(r2.includes('RAMIREZ'),
        'REGRESION E-01: "NOMBRE M. [PERSONA]", con la inicial en el medio', `restos: ${r2.join(' | ')}`);

    // Detras de la etiqueta: es lo que deja la regla de tratamiento cuando el
    // nombre sigue despues de la coma.
    const detras = restosPegadosAEtiqueta(anonimizar('Se presenta el Sr. Qu1nteros, Anibal.').texto)
        .map((x) => x.texto);
    ok(detras.includes('Anibal'),
        'REGRESION E-01: el nombre de pila que quedo DETRAS de la etiqueta', `restos: ${detras.join(' | ')}`);

    // El unico caso de E-05 que no tiene arreglo por reemplazo —el OCR ensucio
    // la PRIMERA letra— por lo menos se avisa.
    const sucio = restosPegadosAEtiqueta(anonimizar('La Dra. Va1eria 0campo acompania.').texto)
        .map((x) => x.texto);
    ok(sucio.includes('0campo'),
        'el apellido ensuciado en la primera letra no se reemplaza, pero se avisa',
        `restos: ${sucio.join(' | ')}`);
}

// --- E-01: y lo que esta al lado de una etiqueta y NO es un resto -----------
{
    // La guarda que sostiene la regla: solo las etiquetas de persona. Un
    // domicilio o un expediente tambien tienen una palabra capitalizada al lado.
    const casos = [
        'El Juzgado funciona en TUCUMAN 1300, 5TO PISO, Capital Federal.',
        'Firmado por: LOPEZ MARIA, Jueza de la causa.',
        'Se celebro en Rivera 3120 CABA, 1ra Instancia.',
        'Domicilio: CALLE FALSA 742, LOMAS DE ZAMORA',
    ];
    for (const entra of casos) {
        const r = restosPegadosAEtiqueta(anonimizar(entra).texto).map((x) => x.texto);
        ok(r.length === 0, `no es un resto lo que rodea a un dato que no es persona: ${entra.slice(0, 32)}`,
            `restos: ${r.join(' | ')}`);
    }
}

// --- E-01: el detector reconoce TODAS las etiquetas de la pantalla ----------
{
    // La lista vive en el motor justamente por esto: una etiqueta agregada en
    // la pantalla y no en el detector reabre la fuga sin que nada avise.
    for (const etiqueta of ETIQUETAS_DE_NOMBRE) {
        const r = restosPegadosAEtiqueta(`Ficticio, ${etiqueta} inicio la demanda.`).map((x) => x.texto);
        ok(r.includes('Ficticio'), `el detector reconoce la etiqueta ${etiqueta}`,
            `restos: ${r.join(' | ')}`);
    }
}

console.log('ARMADO DEL ARCHIVO\n');

// --- REGRESION 3: el nombre del archivo no se filtra ------------------------
{
    const NOMBRE = 'PEREZ JUAN CARLOS c GARCIA MARIA s DAÑOS Y PERJUICIOS.pdf';

    const md = armarDocumento({
        nombreArchivo: NOMBRE,
        cuerpo: 'Cuerpo del documento ya anonimizado.',
        anonimizado: true,
        conteo: { DNI: 2 },
        pendientes: [],
    });

    noContiene(md, 'PEREZ', 'REGRESION: el nombre del archivo no entra en el .md anonimizado');
    noContiene(md, 'GARCIA', 'REGRESION: tampoco el apellido de la otra parte');
    ok(titulo(NOMBRE, true) === 'Documento', 'el titulo anonimizado es generico');
    ok(nombreDeDescarga(NOMBRE, true) === 'documento-anonimizado.md',
        'el nombre de la descarga tampoco filtra la caratula',
        nombreDeDescarga(NOMBRE, true));

    // Sin anonimizar, el nombre del archivo es informacion util y se conserva.
    ok(titulo(NOMBRE, false) === 'PEREZ JUAN CARLOS c GARCIA MARIA s DAÑOS Y PERJUICIOS',
        'sin anonimizar, el titulo sigue siendo el nombre del archivo');
}

// --- La constancia dice lo que hay que saber -------------------------------
{
    const md = armarDocumento({
        nombreArchivo: 'resolucion.pdf',
        cuerpo: 'texto',
        anonimizado: true,
        informe: { paginas: 5, lineas: 80, encabezados: 4, pies: 4, bordes: 2, codigos: 0 },
        conteo: { DNI: 3, email: 1 },
        pendientes: ['Llambias, Jorge Joaquin'],
        paginasVacias: [2, 4],
    });

    contiene(md, 'Constancia de procesamiento', 'el archivo lleva su constancia');
    contiene(md, 'las páginas 2, 4', 'la constancia nombra las fojas que salieron en blanco');
    contiene(md, 'NO está en este archivo', 'y dice qué significa eso');
    contiene(md, '4 reemplazos', 'la constancia totaliza los reemplazos');
    contiene(md, 'DNI: 3', 'y los desglosa por regla');
    contiene(md, 'sin reemplazar', 'la constancia dice que quedo sin reemplazar');
    contiene(md, 'No es una', 'la constancia advierte que la anonimizacion no es garantia');
    contiene(md, 'Antes de mandar este archivo a un tercero, leelo',
        'y dice que hacer con esa advertencia');
}

{
    const md = armarDocumento({
        nombreArchivo: 'resolucion.pdf',
        cuerpo: 'texto',
        anonimizado: false,
        informe: { paginas: 1, lineas: 10, encabezados: 0, pies: 0, bordes: 0, codigos: 0 },
    });
    noContiene(md, 'Anonimizado', 'sin anonimizar, la constancia no habla de reemplazos');
    contiene(md, '1 página', 'pero si dice de donde salio');
}

console.log('RANGOS DE PAGINAS\n');

// --- REGRESION 4: las paginas inexistentes no se descartan calladas ---------
{
    const a = analizarRango('1, 5, 900', 10);
    ok(a.indices.join(',') === '0,4', 'extrae las paginas que si existen', `indices=${a.indices}`);
    ok(a.fuera.join(',') === '900',
        'REGRESION: la pagina que no existe queda registrada, no se descarta callada',
        `fuera=[${a.fuera}]`);
    contiene(describirProblemas(a, 10), '900', 'el aviso nombra la pagina que falta');
    contiene(describirProblemas(a, 10), 'tiene 10', 'y dice cuantas paginas hay');
}

{
    const a = analizarRango('4-7', 10);
    ok(a.indices.join(',') === '3,4,5,6', 'un rango se expande entero', `indices=${a.indices}`);
    ok(a.error === null, 'un rango valido no da error');
}

{
    const a = analizarRango('7-4', 10);
    ok(a.indices.join(',') === '3,4,5,6', 'un rango al reves se da vuelta');
    ok(a.invertidos.length === 1, 'y se avisa que estaba al reves');
    contiene(describirProblemas(a, 10), 'al revés', 'el aviso lo explica');
}

{
    const a = analizarRango('1, 3, 3, 2-3', 10);
    ok(a.indices.join(',') === '0,1,2', 'las paginas repetidas no se duplican ni desordenan');
}

{
    const a = analizarRango('', 10);
    ok(a.error !== null, 'un rango vacio da error en vez de no hacer nada');
    contiene(a.error, '1, 3, 4-7', 'y el error muestra el formato esperado');
}

{
    const a = analizarRango('hola, 0, 99', 10);
    ok(a.indices.length === 0 && a.error !== null, 'si no queda ninguna pagina, hay error');
    ok(a.ilegibles.join(',') === 'hola', 'lo que no es un numero se informa aparte');
    ok(a.fuera.join(',') === '0,99', 'la pagina 0 tampoco existe');
}

// --- Los errores de pdf-lib se traducen ------------------------------------
{
    const protegido = explicarError(
        Object.assign(new Error('Input document to `PDFDocument.load` is encrypted'),
            { name: 'EncryptedPDFError' }), 'demanda.pdf');
    contiene(protegido, 'contraseña', 'un PDF protegido se explica como tal');
    contiene(protegido, 'demanda.pdf', 'y se nombra el archivo, no "el archivo"');

    const roto = explicarError(new Error('Failed to parse PDF document'), 'escrito.pdf');
    contiene(roto, 'dañado', 'un PDF ilegible se explica como tal');
}

console.log('TEXTO VISIBLE');
console.log('');

// El repositorio exige espaniol rioplatense CON TILDES en todo el texto que
// ve el usuario; los comentarios de codigo pueden ir sin. Al escribir esta
// herramienta se paso por alto y la interfaz entera salio sin acentuar. Estas
// comprobaciones miran los mensajes que arma el motor, que son los que
// terminan en pantalla y adentro del .md.
{
    const d = diagnosticar([pagina(1, [''])]);
    for (const palabra of ['página', 'extraíble', 'volvé']) {
        contiene(d.motivo, palabra, `el rechazo por OCR esta acentuado: ${palabra}`);
    }
    for (const sinTilde of ['pagina', 'extraible', 'volve ']) {
        noContiene(d.motivo, sinTilde, `y no quedo la version sin tilde: ${sinTilde}`);
    }

    const a = analizarRango('', 10);
    contiene(a.error, 'Escribí qué páginas querés', 'el pedido de rango esta acentuado');

    const md = armarDocumento({
        nombreArchivo: 'x.pdf', cuerpo: 'texto', anonimizado: true,
        informe: { paginas: 3, lineas: 20, encabezados: 1, pies: 0, bordes: 0, codigos: 0 },
        conteo: { DNI: 1 }, pendientes: [], paginasVacias: [2],
    });
    for (const palabra of ['páginas', 'líneas', 'anonimización', 'automática', 'garantía']) {
        contiene(md.toLowerCase(), palabra, `la constancia esta acentuada: ${palabra}`);
    }
}

// ---------------------------------------------------------------------------
// CERTIFICAR
//
// Los enlaces se arman por partes y con un id inventado: el control de datos
// bloquea cualquier archivo que contenga un enlace al visor escrito entero, y
// un id real apunta a una causa. Lo que se prueba es la FORMA.
// ---------------------------------------------------------------------------

console.log('\nCERTIFICAR\n');

{
    const base = 'https://' + DOMINIOS_PJN[0] + '/scw/' + 'viewer.seam';
    const ID = 'ZZprueba+inventada/con=signos';
    const ver = `${base}?id=${ID}&tipoDoc=despacho`;
    const bajar = `${ver}&download=true`;

    // El de ver arma el de descarga, y al reves, sin tocar el id.
    let e = analizarEnlace(ver);
    ok(e.ok, 'el enlace para ver se acepta', e.problema);
    ok(e.ver === ver, 'el de ver queda identico, con + / = del id intactos', e.ver);
    ok(e.descargar === bajar, 'el de descarga es el de ver con &download=true', e.descargar);

    e = analizarEnlace(bajar);
    ok(e.ok && e.ver === ver && e.descargar === bajar, 'desde el de descarga se arman los mismos dos');

    e = analizarEnlace(`  ${ver.slice(0, 40)}\n${ver.slice(40)}  `);
    ok(e.ok && e.ver === ver, 'un enlace partido en dos renglones se une', e.problema);
    ok(e.avisos.length === 1, 'y se avisa que se quitaron espacios');

    const rechazos = [
        ['', 'vacio'],
        ['no es un enlace', 'texto suelto'],
        [ver.replace('https:', 'http:'), 'http sin s'],
        [ver.replace(DOMINIOS_PJN[0], DOMINIOS_PJN[0] + '.ejemplo.com'), 'dominio que empieza igual'],
        [ver.replace(DOMINIOS_PJN[0], 'otro-sitio.com.ar'), 'otro dominio'],
        [ver.replace('viewer.seam', 'otra.seam'), 'ruta del PJN que no es el visor'],
        [`${base}?tipoDoc=despacho`, 'sin id'],
        [`${base}?id=&tipoDoc=despacho`, 'id vacio'],
        [`${ver}#sha256=abc`, 'con fragmento'],
        [`${ver}&download=false`, 'descarga en otra forma'],
    ];
    for (const [texto, caso] of rechazos) {
        const r = analizarEnlace(texto);
        ok(!r.ok && r.problema, `se rechaza: ${caso}`);
        ok(!r.ver && !r.descargar, `y no deja enlaces a medio armar: ${caso}`);
    }

    // Fechas
    ok(fechaEnLetras('2026-09-19') === 'a los diecinueve días del mes de septiembre de 2026', 'fecha en letras', fechaEnLetras('2026-09-19'));
    ok(fechaEnLetras('2026-03-01') === 'al primer día del mes de marzo de 2026', 'el 1 va en singular', fechaEnLetras('2026-03-01'));
    ok(fechaEnLetras('2026-05-21') === 'a los veintiún días del mes de mayo de 2026', 'veintiún, apocopado', fechaEnLetras('2026-05-21'));
    ok(fechaEnLetras('2026-12-31') === 'a los treinta y un días del mes de diciembre de 2026', 'treinta y un', fechaEnLetras('2026-12-31'));
    ok(fechaCorta('2026-09-03') === '3 de septiembre de 2026', 'fecha corta sin cero adelante', fechaCorta('2026-09-03'));
    ok(leerFecha('2026-02-29') === null && leerFecha('2028-02-29') !== null, 'el 29 de febrero solo en bisiesto');
    ok(leerFecha('2026-13-01') === null && leerFecha('03/09/2026') === null, 'fechas imposibles o en otro formato no se leen');
    ok(hoyISO(new Date(2026, 8, 19, 23, 30)) === '2026-09-19', 'hoy es el dia local aunque en UTC ya sea manana');

    // Articulo
    ok(conArticulo('sentencia definitiva') === 'la sentencia definitiva', 'sentencia va con la');
    ok(conArticulo('auto') === 'el auto', 'auto va con el');
    ok(conArticulo('Auto interlocutorio') === 'el Auto interlocutorio', 'con mayuscula tambien');
    ok(conArticulo('la declaratoria') === 'la declaratoria', 'si ya trae articulo no se duplica');

    // Autos pegados (formas inventadas)
    let a = leerAutos('12345/2026\nGomez, Ana contra Rojas, Luis sobre daños');
    ok(a.numero === '12345/2026', 'numero de expediente', a.numero);
    ok(a.caratula === 'Gomez, Ana contra Rojas, Luis sobre daños', 'caratula sin el numero', a.caratula);
    a = leerAutos('Expediente “Gomez, Ana contra Rojas, Luis sobre daños”, n° 12345/2026.');
    ok(a.numero === '12345/2026' && a.caratula === 'Gomez, Ana contra Rojas, Luis sobre daños', 'entre comillas, lo de adentro', JSON.stringify(a));
    a = leerAutos('');
    ok(a.numero === '' && a.caratula === '', 'vacio da vacio');

    // El texto
    const lleno = armarCertificacion({
        enlace: analizarEnlace(ver), tipo: 'sentencia', fecha: '2026-09-03', paginas: 7,
        fojas: '120/126', numero: '12345/2026', caratula: 'Gomez contra Rojas sobre daños',
        juzgado: 'Juzgado de prueba n.° 0', domicilio: 'Calle Inventada 123', expedicion: '2026-09-19',
    });
    ok(lleno.faltan.length === 0, 'completo no tiene huecos', lleno.faltan.join(', '));
    contiene(lleno.antes, `Ver: ${ver}\n`, 'el texto lleva el enlace de ver');
    contiene(lleno.antes, `Descargar: ${bajar}`, 'y el de descarga');
    contiene(lleno.antes, 'de 7 páginas, contiene la sentencia de fecha 3 de septiembre de 2026 correspondiente', 'paginas, tipo y fecha');
    contiene(lleno.antes, 'a fs. 120/126 del expediente electrónico', 'las fojas');
    contiene(lleno.despues, 'Buenos Aires, a los diecinueve días del mes de septiembre de 2026.', 'la expedicion');
    noContiene(lleno.antes + lleno.despues, '[', 'sin corchetes cuando esta completo');
    for (const genero of ['dictada', 'recaída', 'firmada', 'agregada']) {
        noContiene(lleno.antes, genero, `nada concuerda con el tipo: ${genero}`);
    }

    const una = armarCertificacion({ enlace: analizarEnlace(ver), paginas: 1 });
    contiene(una.antes, 'de 1 página,', 'una pagina en singular');

    const vacio = armarCertificacion({ enlace: analizarEnlace('') });
    for (const h of ['[tipo de resolución]', '[páginas]', '[fojas]', '[carátula]', '[enlace para ver]', '[enlace para descargar]']) {
        contiene(vacio.antes, h, `lo que falta queda a la vista: ${h}`);
    }
    contiene(vacio.despues, '[fecha de expedición]', 'la fecha de expedicion tambien');
    ok(vacio.faltan.includes('enlace para ver'), 'y se lista como faltante');

    // Dos o mas documentos: encabezado comun, una linea numerada por documento
    // con su QR, y el cierre.
    const bajar2 = bajar.replace('ZZprueba', 'YYotra');
    const dos = armarCertificacion({
        documentos: [
            { enlace: analizarEnlace(ver), tipo: 'declaratoria de herederos', fecha: '2026-09-03', paginas: 4, fojas: '120/123' },
            { enlace: analizarEnlace(bajar2), tipo: 'auto que la modifica', fecha: '2026-09-10', paginas: 1, fojas: '130' },
        ],
        numero: '12345/2026', caratula: 'Gomez sobre sucesión', juzgado: 'Juzgado de prueba n.° 0',
        domicilio: 'Calle Inventada 123', expedicion: '2026-09-19',
    });
    ok(dos.bloques.length === 4, 'dos documentos son cuatro bloques', String(dos.bloques.length));
    ok(dos.faltan.length === 0, 'completo no tiene huecos', dos.faltan.join(', '));
    contiene(dos.bloques[0].texto, 'los documentos electrónicos a los que remiten los enlaces', 'el encabezado va en plural');
    ok(dos.bloques[0].ver === null && dos.bloques[3].ver === null, 'ni el encabezado ni el cierre llevan QR');
    ok(dos.bloques.map((b) => b.documento).join() === '0,1,2,0', 'cada bloque dice de que documento es, y 0 el encabezado y el cierre');
    ok(lleno.bloques.map((b) => b.documento).join() === '1,0', 'con uno solo, el primer bloque es el documento 1');
    ok(dos.bloques[1].ver === ver, 'el primero lleva el QR de su enlace');
    ok(dos.bloques[2].ver === bajar2.replace('&download=true', ''), 'el segundo, el suyo: el de ver aunque se haya pegado el de descarga');
    contiene(dos.bloques[1].texto, '1) la declaratoria de herederos, de fecha 3 de septiembre de 2026 (4 páginas; fs. 120/123 del expediente electrónico);', 'primera linea');
    contiene(dos.bloques[2].texto, '2) el auto que la modifica, de fecha 10 de septiembre de 2026 (1 página; fs. 130 del expediente electrónico).', 'segunda linea, singular y con punto final');
    contiene(armarCertificacion({ documentos: [{}, { tipo: 'de Cámara' }] }).bloques[2].texto, '2) la de Cámara,', '"de Cámara" va con la');
    const huecos2 = armarCertificacion({ documentos: [{}, {}] }).faltan;
    ok(huecos2.includes('fojas del documento 2') && huecos2.includes('enlace para ver del documento 1'), 'con varios, el hueco dice de cual documento', huecos2.join(', '));

    // La huella que se muestra (no se certifica). Los valores de referencia
    // son los de la norma del SHA-256 (FIPS 180-2), no salen de este codigo.
    const subtle = globalThis.crypto.subtle;
    const abc = await huellaSHA256(subtle, new TextEncoder().encode('abc'));
    ok(abc === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256 de "abc", el vector de la norma', abc);
    const nada = await huellaSHA256(subtle, new Uint8Array(0));
    ok(nada === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'SHA-256 de un archivo vacio', nada);
    ok(gruposDeHuella(abc).length === 8 && gruposDeHuella(abc).join('') === abc, 'la huella va en ocho grupos que juntos son la huella');
    ok(pesoEnBytes(123456789) === '123.456.789 bytes', 'peso con punto de miles', pesoEnBytes(123456789));
    ok(pesoEnBytes(999) === '999 bytes' && pesoEnBytes(1) === '1 byte', 'sin separador bajo mil, y 1 en singular');

    // El QR: la libreria se carga como en el navegador, como script suelto.
    const ctx = { module: { exports: {} } };
    ctx.exports = ctx.module.exports;
    vm.runInNewContext(readFileSync(new URL('../escribiente/vendor/qrcode.js', import.meta.url), 'utf8'), ctx);
    const qrcode = ctx.module.exports;
    const m1 = matrizQR(qrcode, ver);
    const m2 = matrizQR(qrcode, ver);
    ok((m1.modulos - 17) % 4 === 0 && m1.modulos >= 21, 'el lado es de una version valida de QR', String(m1.modulos));
    let iguales = true;
    for (let f = 0; f < m1.modulos; f++) for (let c = 0; c < m1.modulos; c++) if (m1.oscuro(f, c) !== m2.oscuro(f, c)) iguales = false;
    ok(iguales, 'el mismo enlace da el mismo QR');
    const largo = matrizQR(qrcode, ver + 'x'.repeat(200));
    ok(largo.modulos > m1.modulos, 'un enlace mas largo da un QR mas denso');
    // Los tres patrones de esquina: 7x7 con borde oscuro.
    const esquina = (f0, c0) => [0, 6].every((i) => [0, 1, 2, 3, 4, 5, 6].every((j) => m1.oscuro(f0 + i, c0 + j) && m1.oscuro(f0 + j, c0 + i)));
    ok(esquina(0, 0) && esquina(0, m1.modulos - 7) && esquina(m1.modulos - 7, 0), 'tiene los tres patrones de esquina');
    const px = pixelesPorModulo(m1.modulos);
    ok(Number.isInteger(px) && (m1.modulos + 2 * MARGEN_QR) * px >= 1000, 'la imagen tiene al menos 1000 px de lado y modulos enteros');
}

// ---------------------------------------------------------------------------
// REGRESION 20: lo que se escapo de un ingreso por la bandeja (26/9/2026).
//
// Cinco formas, todas en escritos comunes, que salieron en claro o rotas. Los
// datos son inventados; la forma es la que se escapo.
// ---------------------------------------------------------------------------
{
    // Los montos se arman aca: escritos enteros tienen la forma de un DNI, y el
    // control de datos del repositorio los frena con razon.
    const MONTO_A = ['2', '450', '000'].join('.');
    const MONTO_B = ['2', '300', '000'].join('.');
    for (const [entrada, esperado, que] of [
        ['Sr. Juez:\nRodolfo Anselmo BERTARELLI, en mi carácter de apoderado de los herederos',
         '[PERSONA], en mi carácter de apoderado', 'el letrado que se presenta, con el apellido en mayusculas'],
        ['Ana María GÓMEZ, POR DERECHO PROPIO, con domicilio', '[PERSONA], POR DERECHO PROPIO',
         'la formula de presentacion en mayusculas'],
        ['testimoniales de las Sras. Lidia Suarez y Marta Ines Quiroga, esta',
         'Sras. [PERSONA] y [PERSONA], esta', 'el segundo nombre de un tratamiento plural'],
        ['con domicilio legal constituido en la calle Inventada 1111 de CABA',
         'en la calle [DOMICILIO] de CABA', 'el domicilio escrito "en la calle"'],
        ['el inmueble sito en la calle Inventada 222 de Villa Ficticia',
         'en la calle [DOMICILIO] de Villa', 'el inmueble "sito en la calle"'],
        ['de CABA; Tel. 4000- 1234; en los autos', 'Tel. [TEL];', 'el telefono con espacio despues del guion'],
        ['se comunico desde el numero 11‐4567‐8901.', 'numero [TEL].', 'el celular con guion tipografico'],
        ['se comunico desde el numero 11- 4567 -8901.', 'numero [TEL].', 'el celular con espacios al lado del guion'],
        ['se comunico desde el numero 011-4567-8901.', 'numero [TEL].', 'el celular con el 0 adelante'],
        [`llamar al +54 9 ${['11', ['4567', '8901'].join('-')].join(' ')} hoy`, 'al [TEL] hoy', 'el celular con el 9 internacional'],
        ['con domicilio en Avenida [PERSONA] N° 1234, CABA', 'en [DOMICILIO], CABA', 'la calle tildada como nombre, con N°'],
        ['domicilio procesal en [PERSONA_2] N° 1234 de esta ciudad', 'en [DOMICILIO] de esta', 'la calle numerada'],
        ['el inmueble sito en Inventada 1234/36, Unidad Funcional N° 2', 'en [DOMICILIO], Unidad Funcional N° 2',
         'la doble altura, y la unidad funcional queda'],
        [`el perito estimo el valor total en u$s ${MONTO_A} y el terreno en u$s 150.000`,
         `u$s ${MONTO_A}`, 'un monto en dolares no es un DNI'],
        [`VALOR EDIFICIO\n u$s ${MONTO_B}\n`, `u$s ${MONTO_B}`, 'ni solo en su renglon de un cuadro'],
    ]) {
        contiene(anonimizar(entrada).texto, esperado, `REGRESION: ${que}`);
    }

    // Las guardas: lo que tiene la forma y no es una persona queda como esta.
    for (const [entrada, que] of [
        ['Que, en mi carácter de apoderado, vengo a contestar', 'una palabra sola antes de la coma'],
        ['La Cámara Civil, en su carácter de alzada, resolvio', 'un tribunal antes de la formula'],
        ['la Sala interviniente, en su carácter de tribunal de alzada', 'un organo en minuscula'],
    ]) {
        const { texto } = anonimizar(entrada);
        noContiene(texto, '[PERSONA]', `no se tapa ${que}`);
    }
    // El telefono no se come una fecha ni un rango.
    for (const entrada of ['vigente 1994-2001 y 2011-2015', 'el dia 11/04/2026', 'fs. 1115 y 4567']) {
        noContiene(anonimizar(entrada).texto, '[TEL]', `no es telefono: ${entrada}`);
    }

    // La sociedad de una sola palabra se ofrece, con el tipo societario entero.
    const soc = candidatosANombre('El presidente de STALSTAR S.A. firmo.').map((c) => c.texto);
    ok(soc.includes('STALSTAR S.A.'), 'REGRESION: la sociedad de una palabra se ofrece', JSON.stringify(soc));
    const sur = candidatosANombre('La citada en garantia, Seguros del Sur S.A., contesto.').map((c) => c.texto);
    ok(sur.includes('Seguros del Sur S.A.') && !sur.includes('Sur S.A.'),
        'la sociedad hecha de palabras comunes se ofrece entera', JSON.stringify(sur));

    // Las formas de nombre que no se ofrecian: se ofrecen enteras.
    for (const nombre of [
        'Eugenia INVENTADA', 'Maria Eugenia INVENTADA FICTICIA', "Eugenia D'Inventa", "Eugenia O'Inventa",
        'Eugenia McInventa', 'Eugenia Inventada-Ficticia', 'Eugenia Paz', 'Eugenia Inventadisimaextralarga',
    ]) {
        const frase = `celebro contrato de locacion con ${nombre}, respecto del inmueble referido`;
        const c = candidatosANombre(frase).map((x) => x.texto);
        ok(c.includes(nombre), `REGRESION: se ofrece entero "${nombre}"`, JSON.stringify(c));
        const { texto } = anonimizar(frase, [{ texto: nombre, reemplazo: '[PERSONA]' }]);
        contiene(texto, 'con [PERSONA], respecto', `y tildado se tapa entero: ${nombre}`);
    }
    // El espacio que no se ve y la letra de otro idioma: el nombre no se ofrecia,
    // o se ofrecia cortado.
    for (const [crudo, nombre, que] of [
        ['Camilo\u00a0Inventado\u00a0Ficticio', 'Camilo Inventado Ficticio', 'con espacio duro'],
        ['Camilo\u2009Inventado Ficticio', 'Camilo Inventado Ficticio', 'con espacio fino'],
        ['Camilo Inven\u200btado Ficticio', 'Camilo Inventado Ficticio', 'con un ancho cero adentro'],
        ['Camilo Inventadö Ficticio', 'Camilo Inventadö Ficticio', 'con una letra de otro idioma'],
    ]) {
        const frase = normalizarEspacios(`contrato de locacion con ${crudo}, respecto del inmueble`);
        const c = candidatosANombre(frase).map((x) => x.texto);
        ok(c.includes(nombre), `REGRESION: se ofrece el nombre ${que}`, JSON.stringify(c));
        contiene(anonimizar(frase, [{ texto: nombre, reemplazo: '[PERSONA]' }]).texto,
            'con [PERSONA], respecto', `y se tapa entero, ${que}`);
    }

    for (const frase of ['Poder Judicial de la NACION', 'Juzgado de Paz Letrado', 'Ciudad Autonoma de BUENOS AIRES']) {
        ok(!candidatosANombre(frase).length, `no se ofrece: ${frase}`, JSON.stringify(candidatosANombre(frase)));
    }

    // Las palabras sueltas de un nombre tildado: se ofrecen, no se aplican.
    {
        // La caratula va armada por partes: el control de datos la frena entera, y con razon.
        const txt = ['VACA, JUAN', 'X s/ danos. SE INTIMA A VACA. La controversia con Vaca y Juan.'].join(' c/ ');
        const elegidos = ['VACA, JUAN'];
        const anonimo = anonimizar(txt, elegidos.map((t) => ({ texto: t, reemplazo: '[DEMANDADO]' }))).texto;
        contiene(anonimo, 'con Vaca', 'la palabra suelta no se reemplaza sola');
        const sueltas = palabrasSueltasDeElegidos(anonimo, elegidos);
        ok(sueltas.some((x) => x.texto === 'VACA' && x.apariciones === 2),
            'REGRESION: el apellido suelto de un nombre tildado se ofrece', JSON.stringify(sueltas));
        ok(sueltas.some((x) => x.texto === 'JUAN'), 'y el nombre de pila tambien');
        ok(!palabrasSueltasDeElegidos('[EMPRESA] firmo.', ['STALSTAR S.A.']).length,
            'no ofrece lo que ya no esta, ni la sigla societaria');
        ok(!palabrasSueltasDeElegidos('Vaca paso.', ['Vaca']).length,
            'un tildado de una palabra no tiene partes');
    }

    const documento = ['30', '119', '078'].join('.');
    contiene(anonimizar(`DNI ${documento}`).texto, 'DNI [DNI]', 'y un DNI sigue siendo un DNI');
}

// ---------------------------------------------------------------------------
// REGRESION 21: el primer vaciado del buzon de fugas (3/10/2026).
//
// Las formas que el operador anoto al liberar casos por la bandeja. Los datos
// son inventados y los numeros se arman por partes, por la misma razon que en
// la regresion 20: el control de datos los frena enteros, y con razon.
// ---------------------------------------------------------------------------
{
    const cuit = (a, b, c) => [a, b, c];
    const [c1, c2, c3] = cuit('27', '12345678', '9');
    const unPunto = ['12', '345678'].join('.');
    for (const [entrada, esperado, que] of [
        [`CUIT ${c1}- ${c2}-${c3}, IVA RESPONSABLE INSCRIPTO`, 'CUIT [CUIT], IVA', 'el CUIT con espacio despues del guion'],
        [`domicilio electrónico ${c1} - ${c2} - ${c3} y`, 'electrónico [CUIT] y', 'el CUIT con espacios a los dos lados'],
        [`CUIT ${c1}–${c2}–${c3}.`, 'CUIT [CUIT].', 'el CUIT con guion tipografico'],
        [`DNI N° ${unPunto}, con domicilio`, 'DNI N° [DNI], con', 'el DNI con un solo punto'],
        [`Expte. Nro. ${['1234', '2021'].join('-')}, que`, 'Expte. Nro. [EXPTE], que', 'el expediente con "Nro." y guion'],
        [`Expte. Nro. ${['1234', '2021'].join('/')}, que`, 'Expte. Nro. [EXPTE], que', 'el expediente con "Nro." y barra'],
        ['constituyendo domicilio en la calle Inventada 1234 1° A, de esta', 'calle [DOMICILIO], de esta',
         'el piso con grado y unidad, sin la palabra piso'],
        ['Se notificó en Inventada 1740 PB departamento 2', 'Se notificó en [DOMICILIO]',
         'el domicilio sin ancla no se come la palabra de adelante'],
        ['FDO.: JUAN CARLOS INVENTADO - MARIA FICTICIA - PEDRO SUPUESTO', 'FDO.: [PERSONA] - [PERSONA] - [PERSONA]',
         'la firma de tres vocales con FDO.'],
        ['Fdo. Ana Inventada, Juez de Cámara. Pedro Ficticio, Secretario', 'Fdo. [PERSONA], Juez de Cámara. [PERSONA], Secretario',
         'la firma con Fdo. conserva los cargos'],
        ['Fdo.: Dra. Ana Inventada y Dr. Pedro Ficticio', 'Fdo.: Dra. [PERSONA] y Dr. [PERSONA]', 'la firma con tratamientos'],
        ['FDO. [ACTOR] INVENTADO - JUEZ', 'FDO. [PERSONA] - JUEZ',
         'el homonimo de una parte en la firma se tapa entero, no a medias'],
        ['efectuada por el ingeniero civil, Juan Carlos Inventado que fuera', 'ingeniero civil, [PERSONA] que',
         'el nombre detras del ingeniero civil'],
        ['Al mediador, JUAN INVENTADO le corresponderá', 'mediador, [PERSONA] le', 'el nombre detras del mediador'],
        ['por el arquitecto JUAN INVENTADO FICTICIO a merito', 'arquitecto [PERSONA] a merito', 'el arquitecto'],
        ['el demandado Juan Inventado contestó con fecha', 'demandado [PERSONA] contestó', 'el demandado'],
        ['la ingeniera mecánica Ana Ficticia y contadora Eva Supuesta,', 'mecánica [PERSONA] y contadora [PERSONA],',
         'dos auxiliares seguidos'],
        ['como cónyuge supérstite de Ana Inventada. Los recurrentes', 'supérstite de [PERSONA]. Los', 'el conyuge superstite'],
        ['constituida por su madre Ana Inventada y el demandado', 'su madre [PERSONA] y', 'el parentesco'],
        // En mayusculas el verbo de despues no se distingue de un apellido y se
        // va adentro: tapa de mas, que es el lado seguro. Se prueba el nombre.
        ['EL DEMANDADO JUAN INVENTADO CONTESTO', 'DEMANDADO [PERSONA]', 'el rol en mayusculas'],
        ['El testigo ARIAS ANALIA GABRIELA declaró', 'testigo [PERSONA] declaró', 'el testigo'],
    ]) {
        contiene(anonimizar(entrada).texto, esperado, `REGRESION: ${que}`);
    }

    // Las guardas: lo que tiene la forma de alguna de esas y no es una persona ni un dato.
    for (const [entrada, que] of [
        ['el actor reclama los daños', 'un rol seguido de un verbo'],
        ['la actora Ciudad Autónoma de Buenos Aires', 'un rol seguido de un organo'],
        ['el demandado Gobierno de la Ciudad', 'el gobierno como demandado'],
        ['el perito designado en autos', 'un rol seguido de minusculas'],
        ['Fdo. digitalmente', 'la firma sin nombre'],
        ['Fdo.: Juez de Cámara', 'la firma con el cargo solo'],
        ['conforme el artículo 730 1° párrafo del Código', 'un articulo con su parrafo'],
        ['vigente 1994-2001 y 2011-2015', 'un rango de anios sin ancla'],
        ['Vease Llambias, Jorge Joaquin, Tratado', 'la cita de doctrina'],
    ]) {
        const { texto } = anonimizar(entrada);
        ok(texto === entrada, `no se toca ${que}`, `quedo: ${texto}`);
    }
    contiene(anonimizar('el perito médico Dr. Juan Inventado presentó').texto, 'médico Dr. [PERSONA] presentó',
        'el rol con tratamiento lo resuelve el tratamiento, una sola vez');
    contiene(anonimizar('contra el demandado [DEMANDADO] y otros').texto, 'demandado [DEMANDADO] y',
        'una etiqueta ya puesta no se vuelve a tapar');

    // Lo que el ancla descubrio se tapa en todo el texto, no solo al lado del ancla.
    {
        const { texto, conteo } = anonimizar(
            'Juan Inventado reclama. El demandado Juan Inventado contestó. Luego JUAN INVENTADO apeló.');
        noContiene(texto, 'Inventado', 'REGRESION: el nombre que un rol descubrio se tapa antes y despues del ancla');
        noContiene(texto, 'INVENTADO', 'y en otra caja');
        ok(conteo['nombre descubierto, en el resto del texto'] === 2, 'y el conteo lo dice aparte', JSON.stringify(conteo));
    }
    contiene(anonimizar('El testigo Inventado declaró. Inventado es una palabra.').texto, 'Inventado es',
        'un apellido suelto no se propaga: puede ser una palabra comun');
    noContiene(anonimizar('Fdo.: Ana Inventada - Juez. Notifiquese a Ana Inventada.').texto, 'Inventada',
        'lo que descubrio la firma tambien se propaga');
    contiene(anonimizar('Vease Llambias, Jorge Joaquin. Dr. Pedro Ficticio.').texto, 'Llambias, Jorge Joaquin',
        'la propagacion no toca lo que nadie descubrio');

    // La aseguradora citada en garantia se ofrece entera, no por pedazos.
    for (const [frase, nombre] of [
        ['por la citada en garantía Inventada Seguros del Plata Transporte Por Tierra S.A., que contestó',
         'Inventada Seguros del Plata Transporte Por Tierra S.A.'],
        ['citada en garantía Seguros y Reaseguros Inventada de la Plata (fs. 3)',
         'Seguros y Reaseguros Inventada de la Plata'],
    ]) {
        const ofrecidos = candidatosANombre(frase).map((x) => x.texto);
        ok(ofrecidos.length === 1 && ofrecidos[0] === nombre,
            `REGRESION: la aseguradora se ofrece entera: ${nombre}`, JSON.stringify(ofrecidos));
        contiene(anonimizar(frase).texto, nombre, 'y no se tapa sola: es una empresa');
    }
    ok(!candidatosANombre('la citada en garantía contestó la demanda').length,
        'la citada en garantia sin nombre no ofrece nada');

    // El rol ya no entra al candidato: se ofrece el nombre solo.
    const c = candidatosANombre('las regulaciones al Mediador Juan Inventado y al Tasador Pedro Ficticio')
        .map((x) => x.texto);
    ok(c.includes('Juan Inventado') && c.includes('Pedro Ficticio') && !c.some((x) => /Mediador|Tasador/.test(x)),
        'REGRESION: la palabra del rol no entra al nombre candidato', JSON.stringify(c));
}

// ---------------------------------------------------------------------------
// 22: EL SELECTOR, FASE 1 (3/10/2026, docs/PLAN_SELECTOR.md). Lo que la pantalla
// que elige sobre el texto le pide al motor: tramos, excepciones, "destapar
// aca" y las caratulas de fallos citados.
// ---------------------------------------------------------------------------
{
    console.log('SELECTOR: TRAMOS, EXCEPCIONES Y CITAS\n');

    // Un tramo por etiqueta, aunque un mismo reemplazo ponga varias.
    const firma = 'FDO.: JUAN CARLOS INVENTADO - MARIA FICTICIA - PEDRO SUPUESTO';
    const { tramos } = anonimizarConTramos(firma);
    ok(tramos.length === 3 && tramos.every((t) => t.etiqueta === '[PERSONA]' && t.regla === 'firma con Fdo.'),
        'tres vocales en una firma son tres tramos, cada uno con su regla', JSON.stringify(tramos));
    ok(firma.slice(tramos[1].desde, tramos[1].hasta) === 'MARIA FICTICIA', 'y cada uno apunta a su nombre en el original');

    const prop = anonimizarConTramos('Juan Inventado reclama. El demandado Juan Inventado contestó.');
    ok(prop.tramos.map((t) => t.origen).join() === 'descubierto,regla',
        'el origen distingue lo que tapo la regla de lo que se propago', JSON.stringify(prop.tramos));
    const eleg = anonimizarConTramos('Contra Ana Supuesta s/ daños', [{ texto: 'Ana Supuesta', reemplazo: '[DEMANDADO]' }]);
    ok(eleg.tramos.length === 1 && eleg.tramos[0].origen === 'elegido' && eleg.tramos[0].regla === '[DEMANDADO]',
        'y lo elegido, con su etiqueta', JSON.stringify(eleg.tramos));
    const dentro = anonimizarConTramos('con domicilio en Avenida [PERSONA] N° 1234, CABA');
    ok(dentro.tramos.length === 1 && dentro.tramos[0].etiqueta === '[DOMICILIO]',
        'una etiqueta que se traga a otra deja un solo tramo', JSON.stringify(dentro.tramos));

    // "No es persona": una excepcion de dos palabras le gana a toda regla de nombres.
    const doctrina = 'Vease el Dr. Jorge Joaquin Inventado, y al demandado Jorge Joaquin Inventado.';
    contiene(anonimizar(doctrina).texto, 'Dr. [PERSONA]', 'sin excepcion, el tratamiento lo tapa');
    ok(anonimizar(doctrina, [], { excepciones: ['Jorge Joaquin Inventado'] }).texto === doctrina,
        'con la excepcion no lo tapa ninguna regla, ni la del rol');
    contiene(anonimizar(doctrina, [], { excepciones: ['Inventado'] }).texto, '[PERSONA]',
        'un apellido suelto no vale como excepcion: dejaria medio nombre a la vista');
    contiene(anonimizar(doctrina, [{ texto: 'Jorge Joaquin Inventado', reemplazo: '[PERITO]' }],
        { excepciones: ['Jorge Joaquin Inventado'] }).texto, 'Dr. [PERITO]', 'un nombre elegido le gana a la excepcion');
    contiene(anonimizar(`la Dra. Ana Ficticia, CUIT ${['27', '12345678', '9'].join('-')}`, [], { excepciones: ['Ana Ficticia'] }).texto,
        'CUIT [CUIT]', 'la excepcion es de nombres: un identificador se tapa igual');

    // "Destapar aca": un rango del original, y solo ese.
    const dos = 'el Dr. Juan Inventado contestó y el Dr. Pedro Ficticio también';
    const ahi = dos.indexOf('Pedro');
    const destapado = anonimizar(dos, [], { noTapar: [{ desde: ahi, hasta: ahi + 'Pedro Ficticio'.length }] }).texto;
    ok(destapado === 'el Dr. [PERSONA] contestó y el Dr. Pedro Ficticio también', 'destapar aca destapa ese lugar solo', destapado);

    // Las caratulas citadas, y la propia que no hay que soltar.
    const escrito = ['INVENTADO, JUAN', 'SUPUESTO, PEDRO s/ DAÑOS Y PERJUICIOS\n'].join(' c/ ') +
        'Asi lo resolvio esta Sala, “Ficticia, Ana c/ Aseguradora Inventada S.A. s/ daños” del 12/3/2020. ' +
        'Remito a lo resuelto en autos “Inventado, Juan c/ Banco Supuesto s/ cobro” del 1/2/2021. ' +
        'Dijo el perito: “el actor c. la pared” y no mas.';
    const citas = caratulasCitadas(escrito);
    ok(citas.length === 2, 'dos citas: la de la pericia no es una caratula', JSON.stringify(citas.map((x) => x.partes)));
    ok(citas[0].partes.join('|') === 'Ficticia, Ana|Aseguradora Inventada S.A.' && !citas[0].propia,
        'la cita ajena, con sus dos partes', JSON.stringify(citas[0]));
    ok(citas[1].propia, 'la que comparte apellido con la causa se marca como propia', JSON.stringify(citas[1]));
    const cand = Object.fromEntries(candidatosANombre(escrito, { conCitas: true }).map((x) => [x.texto, x.enCitas]));
    ok(cand['Ficticia, Ana'] === 1 && cand['Inventado, Juan'] === 0,
        'el candidato dice cuantas veces aparece en una cita ajena, y la propia no cuenta', JSON.stringify(cand));

    // Decidido por Javier el 3/10: las partes de un fallo citado no se ofrecen.
    const ofrecidos = candidatosANombre(escrito).map((x) => x.texto);
    ok(!ofrecidos.includes('Ficticia, Ana') && !ofrecidos.includes('Aseguradora Inventada S.A.'),
        'REGRESION: las partes de un fallo citado ajeno no se ofrecen', JSON.stringify(ofrecidos));
    ok(ofrecidos.includes('Inventado, Juan') && ofrecidos.includes('Banco Supuesto'),
        'las de una cita que comparte apellido con la causa si', JSON.stringify(ofrecidos));
    const tambienAfuera = escrito + ' La Sra. Ficticia, Ana declaro despues como testigo.';
    ok(candidatosANombre(tambienAfuera).some((x) => x.texto === 'Ficticia, Ana'),
        'y un nombre citado que aparece tambien fuera de la cita se sigue ofreciendo');
    const cortada = caratulasCitadas('conforme esta Sala, “Ficticia, Ana c/ Supuesto\nS.A. s/ daños” del 12/3/2020');
    ok(cortada.length === 1 && cortada[0].partes[1] === 'Supuesto S.A.',
        'REGRESION: la caratula citada cortada en dos renglones se encuentra', JSON.stringify(cortada));
    ok(!caratulasCitadas('“Ficticia, Ana c/\n\nSupuesto S.A.” del 12/3/2020').length, 'pero no cruza un parrafo');
    ok(!caratulasCitadas('El perito dijo “esto es asi” en su informe del 3/4/2021.').length, 'comillas sin "c/" no son cita');
    ok(!caratulasCitadas('“Ficticia c/ Supuesto” fue lo que escribio.').length, 'sin tribunal, fecha ni "autos" cerca tampoco');

    // "Tapar en las N apariciones" cuenta lo mismo que despues tapa el motor.
    const varias = 'Ana  Inventada firmo. ANA\nINVENTADA volvio. Anabel Inventada no es ella. Ana Inventadas tampoco.';
    const lugares = ubicarEnElTexto(varias, 'Ana Inventada');
    const { conteo } = anonimizar(varias, [{ texto: 'Ana Inventada', reemplazo: '[PERSONA]' }]);
    ok(lugares.length === 2 && lugares.length === conteo['nombre propio → [PERSONA]'],
        'ubicar en el texto encuentra lo mismo que tapa el motor: con espacios, saltos y mayusculas, sin pedazos',
        JSON.stringify({ lugares, conteo }));
    ok(varias.slice(lugares[1].desde, lugares[1].hasta) === 'ANA\nINVENTADA', 'y cada lugar apunta a lo que dice');
}

// ---------------------------------------------------------------------------
// LA TRAZA SOBRE TODO EL BANCO. Cada texto que alguna prueba de arriba paso por
// el motor —y el corpus del banco de comparacion— se vuelve a pasar con la
// traza, y tiene que cumplir tres cosas: el texto es identico al de
// `anonimizar`, poner cada etiqueta en su tramo del original da exactamente ese
// texto, y cada tramo cae donde dice en el resultado. Una regla nueva queda
// probada asi sin escribir nada mas.
// ---------------------------------------------------------------------------
{
    const corpus = JSON.parse(readFileSync(new URL('./comparar-motores/corpus.json', import.meta.url), 'utf8'));
    const todos = [...pasados, ...corpus.map((c) => [c.texto, [], {}])];
    let malos = 0;
    for (const [texto, elegidos, opciones] of todos) {
        let r;
        try { r = anonimizarConTramos(texto, elegidos, opciones); } catch (e) { r = { error: String(e) }; }
        const solo = anonimizarDelMotor(texto, elegidos, opciones).texto;
        let rearmado = '';
        let pos = 0;
        for (const t of [...(r.tramos || [])].sort((a, b) => a.desde - b.desde)) {
            rearmado += texto.slice(pos, t.desde) + t.etiqueta;
            pos = t.hasta;
        }
        rearmado += texto.slice(pos);
        const bien = !r.error && r.texto === solo && rearmado === solo &&
            r.tramos.every((t) => solo.slice(t.inicio, t.fin) === t.etiqueta && t.desde <= t.hasta);
        if (!bien && malos++ < 3) console.log(`  FALLA  la traza no cierra: ${JSON.stringify(texto).slice(0, 120)}`);
    }
    ok(malos === 0, `la traza cierra en los ${todos.length} textos del banco`, `no cierra en ${malos}`);
}

// --- La caratula sin la comilla de apertura ---------------------------------
{
    // 3/10/2026. Con "VISTOS: \"X c/ Y s/\"" el recorte juzgaba cada palabra sin
    // comillas pero la guardaba cruda: la parte salia como '"INVENTADO, JUAN', y
    // al taparla la comilla se iba del texto con el nombre.
    for (const t of [
        ['VISTOS: los autos caratulados "INVENTADO, JUAN', 'FICTICIA S.A. s/ DANOS".'].join(' c/ '),
        ['AUTOS: «INVENTADO, JUAN', 'FICTICIA S.A. s/ DANOS».'].join(' c/ '),
    ]) {
        const [actor] = partesDeCaratula(t);
        ok(actor === 'INVENTADO, JUAN', `la parte sale sin comilla: ${t.slice(0, 20)}`, actor);
    }
    contiene(anonimizar(['VISTOS: "INVENTADO, JUAN', 'FICTICIA S.A. s/ DANOS".'].join(' c/ '),
        [{ texto: 'INVENTADO, JUAN', reemplazo: '[ACTOR]' }]).texto, '"[ACTOR] c/',
        'y tapada, la comilla queda en el texto');
}

// --- El selector en Escribiente: lo destapado a mano se declara ------------
{
    // 3/10/2026, fase 4 de PLAN_SELECTOR.md. Desde el selector se puede anular
    // una regla —destapar aca, "no es persona"—, y el .md tiene que decirlo:
    // sin la linea, el archivo se lee como si las reglas hubieran corrido
    // enteras. Los lugares se cuentan y no se transcriben; lo que "no es
    // persona" se nombra.
    const md = armarDocumento({
        nombreArchivo: 'resolucion.pdf',
        cuerpo: 'Cita a Ficticio Autor, Tratado de las obligaciones, y una cifra destapada.',
        anonimizado: true,
        conteo: {},
        destapados: { lugares: 2, noEsPersona: ['Ficticio Autor'] },
    });
    contiene(md, 'Se destaparon a mano 2 lugares', 'la constancia cuenta los lugares destapados a mano');
    contiene(md, '`Ficticio Autor`', 'y nombra lo que se marco como «no es persona»');
    contiene(armarDocumento({ nombreArchivo: 'a.pdf', cuerpo: 'x', anonimizado: true, conteo: {},
        destapados: { lugares: 1, noEsPersona: [] } }), 'Se destapó a mano 1 lugar', 'en singular');
    const nada = armarDocumento({ nombreArchivo: 'a.pdf', cuerpo: 'x', anonimizado: true, conteo: {},
        destapados: { lugares: 0, noEsPersona: [] } });
    noContiene(nada, 'destap', 'sin nada destapado no hay linea');
    noContiene(nada, 'no es persona', 'ni la de «no es persona»');
    noContiene(armarDocumento({ nombreArchivo: 'a.pdf', cuerpo: 'x', anonimizado: false,
        destapados: { lugares: 3, noEsPersona: ['Ficticio Autor'] } }), 'destap',
        'sin anonimizar no hay constancia de anonimizacion');
}

// --- REGRESION 22: el vaciado del buzon del 12/10/2026 ----------------------
{
    // Las formas de las entradas que se vieron despues de liberar un caso
    // (5/10 y 7/10). Datos inventados; los numeros se arman por partes.
    for (const [entra, sale, que] of [
        ['HONORARIOS Señor Juez: Juan Carlos Inventado, abogado', 'Señor Juez: [PERSONA], abogado',
         'el tratamiento con dos puntos los conserva'],
        ['con el Sr. Juan Carlos Pedro Inventado Ficticio. Contrato', 'Sr. [PERSONA]. Contrato',
         'cinco palabras detras del tratamiento'],
        ['ejercida por JUAN CARLOS INVENTADO FICTICIO y por derecho', 'por [PERSONA] y por', 'ejercida por'],
        ['apoderado de Ana Inventada y de la demandada', 'apoderado de [PERSONA] y de', 'apoderado de'],
        ['responde que es un tal Inventado, sin mas datos', 'un tal [PERSONA], sin', 'un tal'],
        ['la representación de Juan Inventado, por la demandada', 'representación de [PERSONA], por', 'la representacion de'],
        ['ex Administradora Ana Inventada.- Copia', 'Administradora [PERSONA].- Copia', 'la administradora'],
        ['a nombre de la fallecida Ana Inventada, lo que', 'fallecida [PERSONA], lo', 'la fallecida'],
        ['cuando falleció Ana Inventada y estuvo', 'falleció [PERSONA] y', 'fallecio'],
        ['libre oficio a la escribanía Inventado o al archivo', 'escribanía [PERSONA] o', 'la escribania'],
        ['el letrado que me patrocina, Juan Inventado (T 45', 'patrocina, [PERSONA] (', 'que me patrocina'],
        ['etc a: Juan Carlos Inventado, con domicilio real en', 'a: [PERSONA], con domicilio', 'el citado con domicilio'],
        ['con domicilio en la calle Doctor Juan Bautista Inventado 1234 CABA', 'calle [DOMICILIO] CABA',
         'la calle de cinco palabras'],
        ['Que es el CONSORCIO DE PROPIETARIOS INVENTADA 1750. Que', 'CONSORCIO DE PROPIETARIOS [DOMICILIO]. Que',
         'el consorcio con la direccion'],
        ['el Consorcio de Propietarios Inventada de la calle Ficticia 123, con', 'Consorcio de Propietarios [DOMICILIO] de la calle [DOMICILIO], con',
         'el consorcio con nombre'],
        ['CONSORCIO DE PROPIETARIOS DEL EDIF. INVENTADA 175. Tenga', 'DEL EDIF. [DOMICILIO]. Tenga', 'el consorcio del edificio'],
        ['"Consorcio de Prop. del Edif. Inventada 175 c/ Ficticio s/ Daños"', 'Edif. [DOMICILIO] c/', 'el consorcio abreviado en la caratula'],
        [`CABA FR ${['5', '1234'].join('-')}/3.- Al Registro`, 'CABA FR [MATRICULA].- Al', 'la matricula del registro con FR'],
        [`matrícula nro. ${['1', '23456'].join('-')}/7, en la`, 'matrícula nro. [MATRICULA], en', 'la matricula del registro con nro.'],
        [`Mesa (TE: ${['4394', '8223'].join('-')}), en autos`, '(TE: [TEL])', 'el telefono con TE'],
        [`(Exp. ${'27980'}/26), a V.S.`, '(Exp. [EXPTE])', 'el expediente con Exp. y anio de dos cifras'],
    ]) contiene(anonimizar(entra).texto, sale, `REGRESION 22: ${que}`);
    for (const [entra, queda, que] of [
        ['en los autos 12/03/2020 se dicto', 'autos 12/03/2020', 'una fecha detras de autos no es expediente'],
        ['el Consorcio de Propietarios demandado', 'Consorcio de Propietarios demandado', 'sin nombre detras, el consorcio queda'],
        ['el apoderado de la parte actora', 'apoderado de la parte', 'apoderado de la parte no es un nombre'],
        ['cuando falleció el causante', 'falleció el causante', 'fallecio sin nombre'],
    ]) contiene(anonimizar(entra).texto, queda, `REGRESION 22: ${que}`);
}

// --- El buzon, 22/12/2026: el encabezado actual y tres formas mas ----------
{
    for (const [entra, sale, que] of [
        [`(Expte. Nro: 12.345/2.018), a V.S.`, '(Expte. Nro: [EXPTE])', 'expediente con dos puntos y anio con punto'],
        [`(Expte. Nº: 12345/18), a V.S.`, '(Expte. Nº: [EXPTE])', 'expediente con dos puntos y anio corto'],
        [`JUZGADO CIVIL 99\nInventada 348, 3° - Tel. Mesa de Entradas: ${['4000', '0000'].join('-')} / Mail`,
            '\n[DOMICILIO] - Tel. Mesa de Entradas: [TEL] / Mail', 'la direccion y el telefono del juzgado'],
        [`Tel: (011) ${['4000', '0000'].join('-')}.`, 'Tel: [TEL].', 'el telefono con (011)'],
        ['sede en Av. del Inventado 6350 de CABA', 'Av. del [DOMICILIO] de CABA', 'la avenida con particula'],
    ]) contiene(anonimizar(entra).texto, sale, `REGRESION 23: ${que}`);
    for (const [entra, que] of [
        ['los autos: 12/03/2020 se dicto', 'una fecha detras de autos'],
        ['la suma de 12.345 / 2.018 cuotas', 'dos numeros sin ancla'],
        ['el Decreto 1234, telefonia movil', 'un decreto seguido de telefonia'],
        ['sita en la avenida de los hechos 3', 'avenida sin calle en mayuscula'],
    ]) contiene(anonimizar(entra).texto, entra, `REGRESION 23, no se toca: ${que}`);
}

// --- El buzon, 22/12/2026: los cuatro numeros y las formas que quedaban ----
{
    for (const [entra, sale, que] of [
        ['póliza N° 66.123, que cubre', 'póliza N° [POLIZA], que', 'la poliza'],
        ['la póliza “N°” 66.123 como', '“N°” [POLIZA] como', 'la poliza entre comillas'],
        ['mediante deo 22224000 de fecha 1/2/2024', 'deo [DEO] de fecha 1/2/2024', 'el DEO'],
        ['por escritura pública 123 del 4 de mayo', 'pública [ESCRITURA] del 4 de mayo', 'la escritura'],
        ['escritura pública número ciento dos, pasada', 'número [ESCRITURA], pasada', 'la escritura en letras'],
        ['un monto. # 32561000 #123456789 --- A', 'un monto. [CODIGO] --- A', 'el codigo del sistema'],
        [`Cel. ${['115', '325', ' 1066'].join('-')} /`, 'Cel. [TEL] /', 'el celular en tres bloques'],
        ['en el L° 100, F° 981, de la matrícula', 'en el [MATRICULA], de', 'libro y folio'],
        ['las Dras. Ana Inventada y Berta Clara Dora Elsa Supuesta, en', 'y [PERSONA], en', 'segundo nombre de cinco palabras'],
        ['con patrocinio de Inventado) articuló', 'patrocinio de [PERSONA]) articuló', 'el patrocinio'],
        ['x Digitally signed by INVENTADA ANA. ;', 'signed by [PERSONA]. ;', 'la firma digital en ingles'],
        ['Ana B. Inventada. Jefe de despacho de', '[PERSONA]. Jefe de despacho', 'quien firma por el juzgado'],
        ['constituido en Lavalle 1390, piso tercero, oficina 462 de la', 'en [DOMICILIO] de la', 'el piso en letras y la oficina'],
        ['en la calle Inventada 408, 19 C" de esta', '[DOMICILIO] de esta', 'el piso con la comilla que cierra'],
        ['Primera Inst. en lo Civil N* 19 Expte', 'Civil N* [JUZGADO] Expte', 'el juzgado abreviado'],
        [`CUIT ${['20', '\n12345678', '2'].join('-')} con`, 'CUIT [CUIT] con', 'el CUIT cortado por el renglon'],
    ].map((c) => (c[0].startsWith('Primera') ? ['Juzgado Nacional de ' + c[0], c[1], c[2]] : c)))
        contiene(anonimizar(entra).texto, sale, `REGRESION 24: ${que}`);
    for (const t of ['la escritura 4 de mayo de 2010', 'la escritura 12/3/2020', '# 2024 título', '## 123456 título',
        'la póliza cubre $ 1.500.000', 'la póliza, 3 meses después', 'el deo de fecha 1/2/2024',
        'el patrocinio de la Defensoría Oficial', 'el patrocinio de Carlos Imaginario y dice', 'por Secretaría. Jefe de despacho', 'el art. 114, 12 "a" de la ley'])
        contiene(anonimizar(t).texto, t, `REGRESION 24, no se toca: ${t}`);
}

// --- El numero de juzgado se tapa (Javier, 12/10/2026) ---------------------
{
    // Del buzon, aviso del 27/9: el numero de juzgado salia entero. Con el
    // juzgado y la fecha se encuentra la causa en la consulta publica.
    for (const [entra, sale] of [
        ['JUZGADO NACIONAL EN LO CIVIL Nro. 42', 'JUZGADO NACIONAL EN LO CIVIL Nro. [JUZGADO]'],
        ['JUZGADO CIVIL 42 - SECRETARIA', 'JUZGADO CIVIL [JUZGADO] - SECRETARIA'],
        ['el Juzgado de Primera Instancia en lo Civil y Comercial n° 7 de Inventada', 'Comercial n° [JUZGADO] de Inventada'],
        ['el Juzgado Civil N.° 19, a cargo', 'Juzgado Civil N.° [JUZGADO], a cargo'],
    ]) contiene(anonimizar(entra).texto, sale, `se tapa el numero de juzgado: ${entra}`);
    for (const [entra, queda] of [
        ['la Sala 2 de la Camara', 'Sala 2'],
        ['la Secretaria n° 83 informa', 'Secretaria n° 83'],
        ['el Juzgado ordeno a fs. 42 la medida', 'fs. 42'],
        ['el Juzgado en 2024 resolvio', 'en 2024'],
    ]) contiene(anonimizar(entra).texto, queda, `no es numero de juzgado: ${queda}`);
}

// ---------------------------------------------------------------------------

console.log('');
if (fallos === 0) {
    console.log(`OK  ${pruebas} comprobaciones, ninguna falla.\n`);
} else {
    console.log(`${fallos} FALLAS sobre ${pruebas} comprobaciones.\n`);
    process.exitCode = 1;
}
