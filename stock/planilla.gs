/**
 * Stock Berlín → planilla de Google
 * ---------------------------------------------------------------
 * Recibe los totales de un conteo cerrado en la app y los escribe
 * en una columna nueva, a la derecha de la hoja, cada bebida en su fila.
 *
 * Instalación: en la planilla → Extensiones → Apps Script → pegar este
 * código → Implementar → Nueva implementación → Aplicación web
 * (Ejecutar como: Yo · Quién tiene acceso: Cualquier usuario).
 * La guía completa está en la app: Admin → Planilla.
 */
const TOKEN = '__TOKEN__';  // clave que comparte con la app (no la cambies a mano)
const HOJA = 'Hoja 1';      // nombre de la pestaña donde se agregan las columnas

// Nombre del producto en la app → [Grupo, Bebida] como figura en la planilla.
// Si un producto no está acá, se busca por nombre; si no aparece, se agrega una fila nueva al final.
const ALIAS = [
  ['Skyy Cosmic', 'Sky', 'Cosmic'], ['Skyy Raspberry', 'Sky', 'raspberry'], ['Skyy Común', 'Sky', 'comun'],
  ['Skyy Pineapple', 'Sky', 'pineapple'], ['Skyy Jungle', 'Sky', 'Jungle'], ['Skyy Apricot', 'Sky', 'apricot'],
  ['Smirnoff Común', 'Smirnoff', 'comun'], ['Smirnoff Raspberry', 'Smirnoff', 'raspberry'],
  ['Smirnoff Manzana Verde', 'Smirnoff', 'manzana verde'], ['Smirnoff Watermelon', 'Smirnoff', 'watermelon'],
  ['Absolut Mango', 'Absolut', 'mango'], ['Absolut Común', 'Absolut', 'comun'],
  ['Absolut Wild Berry', 'Absolut', 'wild berry'], ['Absolut Raspberry', 'Absolut', 'raspberry'],
  ["Jack Daniel's", 'Whisky', 'jack daniels'], ["Jack Daniel's 1 L", 'Whisky', 'jack daniels 1L'],
  ["Jack Daniel's Manzana 1 L", 'Whisky', 'Jack daniels manzana 1L'], ["Jack Daniel's Manzana 700 ml", 'Whisky', 'Jack daniels manzana 700'],
  ['Black Label', 'Whisky', 'black label'], ['Red Label 750 ml', 'Whisky', 'Red Label 750ml'], ['Red Label 1 L', 'Whisky', 'red label 1 L'],
  ['Chandon Délice', 'Espumantes', 'chandon delice'], ['Chandon Rosé', 'Espumantes', 'chandon rosé'],
  ['Chandon Extra Brut', 'Espumantes', 'Chandon extra brut'], ['Baron B', 'Espumantes', 'Baron B'],
  ['Espumante de Corte', 'Espumantes', 'espumante de corte'], ['Espumante Dilema Rosado', 'Espumantes', 'Espumante Dilema rosado'],
  ['DV Catena', 'Vinos', 'DV Catena'], ['Santa Julia Tinto Dulce', 'Vinos', 'Santa Julia tinto dulce'],
  ['Trumpeter Tinto', 'Vinos', 'trumpeter tinto'], ['Santa Julia Malbec', 'Vinos', 'santa julia malbec'],
  ['Santa Julia Blanco', 'Vinos', 'Santa Julia Blanco'],
  ['Heineken', 'Cerveza', 'heineken'], ['Heineken Sin Alcohol', 'Cerveza', 'heineken sin alcohol'],
  ['Corona', 'Cerveza', 'corona'], ['Corona Sin Alcohol', 'Cerveza', 'corona sin alcohol'],
  ['Miller Lata', 'Cerveza', 'Miller lata'], ['Imperial', 'Cerveza', 'Imperial'],
  ['Aperol', 'Aperitivos y bebidas Blancas', 'Aperol'], ['Cynar', 'Aperitivos y bebidas Blancas', 'cynar'],
  ['Cinzano', 'Aperitivos y bebidas Blancas', 'Cinzano'], ['Tequila José Cuervo', 'Aperitivos y bebidas Blancas', 'Tequila jose cuervo'],
  ['Tequila Conquistador de México', 'Aperitivos y bebidas Blancas', 'tequila conquistador de mexico'],
  ['Ron Bacardi', 'Aperitivos y bebidas Blancas', 'ron bacardi'], ['Ron Havana', 'Aperitivos y bebidas Blancas', 'Ron havana'],
  ['Campari', 'Aperitivos y bebidas Blancas', 'campari'], ['Malibu', 'Aperitivos y bebidas Blancas', 'malibu'],
  ['Fernet Branca', 'Aperitivos y bebidas Blancas', 'fernet branca'], ['Jägermeister', 'Aperitivos y bebidas Blancas', 'jagger'],
  ['Holdmoser', 'Aperitivos y bebidas Blancas', 'holdmoser'], ['Gancia', 'Aperitivos y bebidas Blancas', 'gancia'],
  ['Triple Sec', 'Licores', 'triple sec'], ['Piña Colada', 'Licores', 'piña colada'], ['Licor de Frutilla', 'Licores', 'licor de frutilla'],
  ['Licor de Durazno', 'Licores', 'Licor de Durazno'], ['Licor de Melón', 'Licores', 'licor de melon'],
  ['Licor de Menta', 'Licores', 'licor de menta'], ['Blue Curaçao', 'Licores', 'blue coracao'],
  ['Gin Sur', 'Gin', 'Gin Sur'], ['Gin Bombay', 'Gin', 'Gin bombay'], ['Gin Aconcagua Azul', 'Gin', 'Gin aconcagua azul'],
  ['Gin Aconcagua Rosa', 'Gin', 'Gin Aconcagua rosa'], ['Gin Aconcagua Verde', 'Gin', 'Gin Aconcagua Verde'],
  ["Gin Gordon's Común", 'Gin', 'Gin gordons comun'], ["Gin Gordon's Pink", 'Gin', 'Gin gordons pink'],
  ['Baileys', 'Otros', 'beylis'], ["Sheridan's", 'Otros', 'sheridan'], ['Gin Barril', 'Otros', 'Gin barril'],
  ['Granadina', 'Otros', 'granadina'], ['Cachaza', 'Otros', 'cachaza'],
  ['Soda Sifón', 'Bebida Sin Alcohol', 'Soda sifon'], ['Paso de los Toros Tónica', 'Bebida Sin Alcohol', 'paso de los toros tonica'],
  ['Speed', 'Bebida Sin Alcohol', 'speed'], ['Sprite Grande', 'Bebida Sin Alcohol', 'sprite grande'],
  ['Coca-Cola Grande', 'Bebida Sin Alcohol', 'coca grande'], ['Levité Naranja', 'Bebida Sin Alcohol', 'Levite naranja'],
  ['Levité Pomelo', 'Bebida Sin Alcohol', 'Levite pomelo'], ['Levité Manzana', 'Bebida Sin Alcohol', 'Levite manzana'],
  ['Agua con Gas', 'Bebida Sin Alcohol', 'agua con gas'], ['Agua sin Gas', 'Bebida Sin Alcohol', 'Agua sin gas'],
  ['Coca-Cola 600', 'Bebida Sin Alcohol', 'coca 600'], ['Fanta 600', 'Bebida Sin Alcohol', 'Fanta 600'],
  ['Coca-Cola Zero 600', 'Bebida Sin Alcohol', 'coca zero 600'], ['Sprite 600', 'Bebida Sin Alcohol', 'sprite 600'],
  ['Baggio 1 L', 'Bebida Sin Alcohol', 'baggio 1L'], ['Citric Naranja', 'Bebida Sin Alcohol', 'Citric Naranja'],
  ['Citric Pomelo', 'Bebida Sin Alcohol', 'Citric pomelo'], ['Citric Limón', 'Bebida Sin Alcohol', 'Citric limon'],
  ['Nuvo', 'Nuvo', 'Nuvo'],
];

function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return out_({ ok: true, msg: 'Script de Stock Berlín funcionando. La app envía los datos por POST.' });
}

function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Datos inválidos' }); }
  if (data.token !== TOKEN) return out_({ ok: false, error: 'Clave incorrecta: copiá de nuevo el script desde la app' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA);
    if (!sh) return out_({ ok: false, error: 'No existe la pestaña "' + HOJA + '"' });
    if (data.ping) return out_({ ok: true, ping: true, hoja: HOJA, filas: sh.getLastRow() - 1 });

    // Índice de filas: "grupo bebida" y "bebida" (el grupo se arrastra hacia abajo como en la planilla)
    let lastRow = sh.getLastRow();
    const ab = sh.getRange(1, 1, lastRow, 2).getValues();
    const byFull = {}, byName = {};
    let grupo = '';
    for (let r = 1; r < ab.length; r++) {
      if (String(ab[r][0]).trim()) grupo = ab[r][0];
      const beb = ab[r][1];
      if (!String(beb).trim()) continue;
      byFull[norm_(grupo + ' ' + beb)] = r + 1;
      const k = norm_(beb);
      byName[k] = byName[k] === undefined ? r + 1 : -1; // -1 = nombre repetido, no se usa
    }
    const alias = {};
    ALIAS.forEach(function (a) { alias[norm_(a[0])] = norm_(a[1] + ' ' + a[2]); });

    // Columna: si este conteo ya se envió (nota en el encabezado), se reescribe la misma
    const lastCol = Math.max(sh.getLastColumn(), 2);
    const notes = sh.getRange(1, 1, 1, lastCol).getNotes()[0];
    const tag = 'app:' + data.countId;
    let col = notes.indexOf(tag) + 1;
    const reused = col > 0;
    if (!col) col = lastCol + 1;

    const values = {}; // fila → total
    const nuevos = [];
    (data.items || []).forEach(function (it) {
      const k = norm_(it.name);
      let row = (alias[k] && byFull[alias[k]]) || byFull[k] || (byName[k] > 0 ? byName[k] : 0);
      if (!row) {
        lastRow += 1;
        row = lastRow;
        sh.getRange(row, 1, 1, 2).setValues([['Nuevo (app)', it.name]]);
        byFull[k] = row;
        nuevos.push(it.name);
      }
      values[row] = (values[row] || 0) + Number(it.total || 0);
    });

    const colValues = [];
    for (let r = 2; r <= lastRow; r++) colValues.push([values[r] === undefined ? '' : values[r]]);
    sh.getRange(1, col).setValue(data.header).setNote(tag).setFontWeight('bold');
    if (colValues.length) sh.getRange(2, col, colValues.length, 1).setValues(colValues);

    return out_({ ok: true, columna: col, reescrita: reused, filas: Object.keys(values).length, nuevos: nuevos });
  } finally {
    lock.releaseLock();
  }
}
