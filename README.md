# Herramientas para la práctica judicial

**L. Javier Cúneo Libarona** — abogado. Secretario de un juzgado civil.

Software para lo que hago todos los días: computar plazos, regular honorarios,
liquidar la tasa. Cada herramienta salió de un problema concreto de trabajo, no
de una idea de producto.

**[Ver las herramientas →](https://javiercuneo.com.ar/)**

---

## Honorio

Asistente para la regulación de honorarios de la **Ley 27.423**. Es el proyecto
principal, y desde agosto de 2026 **vive en su propio repositorio y dominio**:
[honorio.ar](https://honorio.ar) · [javiercuneo/honorio](https://github.com/javiercuneo/honorio).

Se fue con toda su historia. Acá quedó lo demás.

Hace una entrevista corta sobre el expediente y devuelve el honorario con cada
paso del cálculo a la vista: la base, las reducciones aplicadas, la escala del
art. 21, el ajuste por rol y la segunda instancia.

**No es una caja negra a propósito.** La ley es ambigua en varios puntos y la
jurisprudencia está dispersa. Donde la app adopta un criterio interpretativo lo
declara junto al número, detrás de un «por qué». Quien no quiere leerlo no lo
lee; quien tiene que fundar una regulación lo tiene ahí.

- Primera y segunda instancia, para patrocinante, apoderado, procurador y
  auxiliares, más el honorario básico del mediador en UHOM.
- Procesos de conocimiento, ejecución de sentencia, ejecutivo, sucesión, medida
  cautelar, homologación, exhorto e incidente.
- Reducciones de los arts. 22, 25, 34, 35, 37, 38, 40, 41 y 49, mostrando qué
  transformó cada una.
- Regulaciones provisorias del art. 12, reparto por etapas y mínimos
  arancelarios como tabla de referencia.
- La regulación redactada: el mismo cálculo sale también como un texto con
  forma de resolución, con la norma citada en cada paso.
- Cada criterio interpretativo con lo que lo sostiene —el fallo o la doctrina
  en que se funda, y la lectura contraria cuando existe—. Donde no hay fallo,
  la app lo declara en vez de afirmar igual.
- El cálculo se comparte por enlace, con las respuestas adentro y con la UMA
  del día en que se hizo: el mismo enlace da el mismo número dentro de dos
  años.

[Abrir Honorio](https://honorio.ar) ·
[Código y documentación](https://github.com/javiercuneo/honorio) ·
[Registro de versiones](https://github.com/javiercuneo/honorio/blob/main/CHANGELOG.md)

---

## El tablero de herramientas

**[Tablero de herramientas](https://javiercuneo.com.ar/calculadoras/tablero.html)** —
todas en una sola ventana, y desde el 31/8/2026 la puerta de entrada. Arriba las
seis que cuentan días; abajo los honorarios, la tasa, la ejecución contra el
Estado y lo que no calcula —Escribiente y la serie de la UMA— como enlace.
Arriba de todo, la fecha de hoy con si cuenta o no y el valor vigente de la UMA
y del UHOM: son datos del día y no de la herramienta, así que se dicen una vez.

Cada pestaña es la página publicada, embebida **sin una línea modificada**, y
hay pruebas automáticas que corren los mismos casos dos veces —contra la página
suelta y contra la embebida— y exigen que den lo mismo. Las herramientas se
siguen abriendo por separado y las direcciones no cambian.

---

## Calculadoras

Herramientas de un solo archivo, sin instalación y sin backend. Todo se calcula
en el navegador: nada de lo que escribís sale de tu máquina.

### Plazos

| Herramienta | Qué hace |
|---|---|
| [Calculadora de plazos judiciales](https://javiercuneo.com.ar/calculadoras/vencimientos.html) | Cuándo vence un plazo contado desde una fecha de inicio. Es la de todos los días. |
| [Caducidad de la instancia](https://javiercuneo.com.ar/calculadoras/caducidad.html) | Cómputo de los arts. 310 y ss. del CPCCN. |
| [Ampliación por distancia](https://javiercuneo.com.ar/calculadoras/distancia.html) | Art. 158 CPCCN, dentro del país o al exterior. |
| [Contador de días](https://javiercuneo.com.ar/calculadoras/entre-fechas.html) | Días hábiles o corridos entre dos fechas. |
| [Calculadora regresiva](https://javiercuneo.com.ar/calculadoras/regresiva.html) | Cuenta al revés: resta días hábiles a una fecha objetivo para saber desde cuándo hay que empezar. |
| [Inicio de la mora](https://javiercuneo.com.ar/calculadoras/mora.html) | Los días hábiles hasta que la sentencia queda firme y los corridos para pagar, con el plazo dibujado sobre el calendario. |
| [Ejecución de sentencias contra el Estado](https://javiercuneo.com.ar/calculadoras/ejecucion-estado.html) | Desde cuándo una sentencia contra el Estado Nacional es ejecutable y embargable (art. 170, Ley 11.672). |

Las que dependen de fechas usan un calendario judicial compartido, y **todo lo
que necesitan está en el repositorio**: los feriados nacionales en
[`data/feriados.json`](data/feriados.json) y los asuetos por Acordada en
[`data/dias-inhabiles.json`](data/dias-inhabiles.json). En tiempo de uso no se
le pide nada a nadie. Los feriados se actualizan con `npm run feriados`, que los
baja de una API, los controla y los escribe; si la API no contesta, el script
falla y deja el archivo como estaba.

### Honorarios y tributos

| Herramienta | Qué hace |
|---|---|
| [Honorarios del mediador](https://javiercuneo.com.ar/calculadoras/honorarios-mediacion.html) | Ley 26.589. |
| [Prorrateo (art. 730 CCyCN)](https://javiercuneo.com.ar/calculadoras/prorrateo.html) | Límite de responsabilidad del deudor por las costas. |
| [Tasa de justicia](https://javiercuneo.com.ar/calculadoras/tasa.html) | Ley 23.898. Se elige qué juicio es y de ahí salen el monto imponible del art. 4 y la alícuota de los arts. 2 y 3. En una sucesión se cargan todos los bienes, con su nombre y su titularidad, e imprime la liquidación detallada del art. 4 <em>in fine</em>. |

### Otras

| Herramienta | Qué hace |
|---|---|
| [Escribiente](https://javiercuneo.com.ar/escribiente/) | Pasa PDF judiciales a Markdown y anonimiza los datos personales para poder trabajar el texto sin exponer a nadie. También une, separa y rota. Todo en el navegador, sin subir nada. |
| [Confronte](https://javiercuneo.com.ar/confronte/) | Controla un testimonio, un oficio o un mandamiento contra los autos del expediente y propone el documento corregido, palmo a palmo con el original. Todo en el navegador, sin subir nada. |
| [Asistente de honorarios clásico](https://javiercuneo.com.ar/asistente-honorarios-clasico/) | La versión original de la que salió Honorio. Se conserva funcionando como referencia. |

---

## Sobre el uso de IA

El código de este repositorio está escrito con asistencia de modelos de
lenguaje. No hay razón para esconderlo y tampoco mucho mérito en negarlo: hoy
cualquiera genera una calculadora.

Lo que un modelo no genera es el criterio. Mis interpretaciones de esta ley
estaban resueltas antes de que existiera la aplicación: el asistente clásico,
que sigue publicado, ya distinguía por ejemplo los dos criterios alternativos
para la caducidad de instancia —art. 22 como demanda desestimada, o art. 25
como los demás modos anormales— y explicaba cuándo se reduce cada cosa.

Durante la reescritura del código, el paso de una versión HTML pura al sitio
actual, se produjo una regresión sobre ese punto ya decidido: el motor pasó a
acumular las dos quitas sobre el mismo hecho, una rama que el clásico nunca
tuvo. Ocurrió en un nivel que mi ojo de abogado no ve, el del lenguaje de
programación, y estuvo tres días en una versión publicada hasta que se corrigió
el 3 de agosto de 2026. Tener el criterio escrito de antemano es lo que permitió
detectarla.

Por eso el trabajo está en dos lugares que no son el código:

- **Decidir qué hace la herramienta donde la ley no es clara**, y dejar escrito
  por qué. Está en [`docs/domain/`](docs/domain/) —publicado en
  [la documentación de dominio](https://javiercuneo.com.ar/docs/)—
  y, para Honorio, en los «por qué» de la propia app.
- **Verificar que el número sea el correcto.** Ver abajo.

---

## Cómo se verifica

El motor de Honorio —hoy en [su repositorio](https://github.com/javiercuneo/honorio)—
tiene **17 suites de validación**, una por concern:

- **El cálculo:** escala del art. 21, reducciones sobre la base, sobre la escala
  y sobre el honorario ya calculado, segunda instancia y partidor, provisorios,
  y las funciones de apoderado, procurador y auxiliares contra la aritmética
  original de la que salieron.
- **Los procesos:** generales, especiales, exhorto e incidente, actuaciones
  posteriores a la ejecución, modificación de alimentos, mínimos de auxiliares y
  honorarios del mediador.
- **Los dos caminos de entrada:** que el cálculo directo dé exactamente lo mismo
  que la entrevista recorrida por un caso sin ninguna reducción. Si alguna vez
  difieren, uno de los dos está mal.
- **El texto de la regulación en prosa**, que es la única que no compara
  números: produce un documento con forma de resolución, y hasta que existió
  ninguna validación miraba prosa.
- **Un barrido exhaustivo de los 29.929 cruces** de la entrevista —cada uno de
  los 173 recorridos posibles contra cada uno de los otros—, que prueba que
  volver atrás y cambiar el tipo de proceso no deja pegada ninguna respuesta que
  ya no se preguntó.

Cada caso es una entrada con su resultado esperado, escrito a mano en el archivo
de validación: **no hay autoridad externa detrás**, ni jurisprudencia ni tabla
oficial. Lo que garantizan es consistencia, no corrección — que el número de hoy
sea el mismo que el de ayer salvo que alguien haya decidido cambiarlo y lo haya
escrito.

Con esa limitación, no son opcionales ni decorativas: son lo que impide que un
cambio de interfaz mueva un número. Corren solas en cada push y en cada pull
request, y el sitio **no se publica si alguna falla**. Desde el repositorio de
Honorio:

```bash
npm run check
```

Sobre eso hay tres reglas que sostienen al resto:

1. **Los resultados actuales se consideran correctos** y son la referencia a
   preservar. Un refactor que mejora el código y cambia un número no es un
   refactor: es un error.
2. **Un cambio de resultado se documenta siempre**, con el caso concreto y el
   artículo que lo funda, aunque el diff sea de una línea. Está en el
   [CHANGELOG](https://github.com/javiercuneo/honorio/blob/main/CHANGELOG.md), que por eso se versiona según qué le pasó
   al número y no según cuánto código se tocó.
3. **Las reglas jurídicas viven en una sola capa** (`lib/legal/`). La interfaz
   solo dibuja. Detalle en su [README](https://github.com/javiercuneo/honorio#cómo-está-armado).

La continuidad del trabajo —decisiones tomadas, lo que se sabe roto, las
trampas que ya costaron tiempo— está en [`docs/ESTADO.md`](docs/ESTADO.md), que
se actualiza en el mismo commit que el trabajo que describe. Lo que ya se cerró
—cómo se llegó hasta acá y por qué cada cosa quedó como quedó— está en
[`docs/HISTORIA.md`](docs/HISTORIA.md).

---

## Responsabilidad

Estas herramientas son de carácter **referencial y orientativo**. No sustituyen
el criterio del juez natural de la causa ni constituyen asesoramiento legal.
Quien las usa es responsable de verificar el resultado antes de darle efecto.

Honorio, en particular, **no aplica los mínimos arancelarios automáticamente**:
si el cálculo cae por debajo de un mínimo que corresponde, hay que desestimarlo.
Por eso la tabla de mínimos está a un clic dentro de la app.

---

## Licencia

**Copyright © 2026 Luis Javier Cúneo Libarona. Todos los derechos reservados.**

El código está publicado para que se pueda **auditar**: cualquiera puede
leerlo y verificar cómo se obtiene cada resultado. Una fecha de vencimiento o
un cálculo que puede fundar una resolución judicial no tiene que ser una caja
negra.

Publicarlo no es licenciarlo. Sin autorización previa y por escrito no se
permite usar, copiar, modificar, distribuir ni publicar este código ni obras
derivadas de él, tampoco en una red interna. El texto completo está en
[LICENSE](LICENSE). [Honorio](https://github.com/javiercuneo/honorio) está
bajo los mismos términos.

**Usar las herramientas en [javiercuneo.com.ar](https://javiercuneo.com.ar/)
es libre y gratuito.** La reserva alcanza al código, no al uso del sitio. Los
textos de leyes, normas y fallos que el repositorio transcribe o cita no son
materia de esta reserva.

**Las series de la UMA y del UHOM** —`data/serie-uma.json` y
`data/serie-uhom.json`— se publican bajo
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es): se pueden
reutilizar para cualquier fin citando la fuente. La licencia alcanza a la
compilación, no al código que la muestra.

Las librerías de terceros que Escribiente trae en `escribiente/vendor/`
—pdf.js, pdf-lib y qrcode-generator— conservan cada una su propia licencia,
indicada en la cabecera de su archivo.

Si querés usar el código para algo concreto, escribime a
javier@javiercuneo.com.ar contando para qué. Las autorizaciones se dan caso
por caso.

Si querés aportar, leé [CONTRIBUTING.md](CONTRIBUTING.md) primero.

---

## Contacto

[GitHub](https://github.com/javiercuneo) ·
[LinkedIn](https://www.linkedin.com/in/javiercuneolibarona) ·
[javier@javiercuneo.com.ar](mailto:javier@javiercuneo.com.ar)
