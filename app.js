{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const TABS = { temporada: 'Temporada', sesiones: 'Sesiones', ejercicios: 'Ejercicios', equipo: 'Equipo' };
const NIVEL = ['', '4to', '5to', '6to', 'Sub-14', 'Sub-18'];
const MOM = ['Inicial', 'Intermedia', 'Final'];
const RPE = ['', '1, muy suave', '2, suave', '3, moderado', '4, algo duro', '5, duro', '6, duro', '7, muy duro', '8, muy duro', '9, casi máximo', '10, máximo'];
const ui = { cat: 'g4', tab: 'temporada', ses: {}, q: '', tipo: '', nivel: 'cat', jug: '', mom: 0, draft: null };
try { Object.assign(ui, JSON.parse(localStorage.getItem('hf_ui') || '{}'), { draft: null }); } catch {}
if (!CATS[ui.cat]) ui.cat = 'g4';

/* ---------- Datos: base privada en claude.ai, o este navegador fuera de ella ---------- */
let datos = new Map(), listo = false, col = null;
const espera = {}, enVuelo = {}, orden = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort((a, b) => a[0] < b[0] ? -1 : 1)) : x);
const estado = t => { $('#estado').textContent = t; };
const copia = x => JSON.parse(JSON.stringify(x));

function guardar(id, v) {
  if (!listo) { aviso('Tus datos aún se están cargando. Intenta de nuevo en un momento.'); return false; }
  v ? datos.set(id, v) : datos.delete(id);
  if (!col) {
    try { localStorage.setItem('hf_datos', JSON.stringify([...datos])); estado('Guardado en este navegador'); }
    catch { estado('No se pudo guardar en este navegador'); }
    return true;
  }
  estado('Guardando…');
  clearTimeout(espera[id]);
  espera[id] = setTimeout(() => enviar(id), 500);
  return true;
}
async function enviar(id, otra) {
  if (enVuelo[id]) { espera[id] = setTimeout(() => enviar(id), 300); return; }
  delete espera[id];
  enVuelo[id] = 1;
  try {
    const v = datos.get(id);
    await (v ? col.doc(id).set(copia(v)) : col.doc(id).delete());
    delete enVuelo[id];
    if (!Object.keys(espera).length && !Object.keys(enVuelo).length) estado('Guardado');
  } catch (e) {
    delete enVuelo[id];
    if (e?.code === 'unavailable' && !otra) espera[id] = setTimeout(() => enviar(id, 1), 1500);
    else estado('No se pudo guardar el último cambio. Revisa la conexión y vuelve a hacerlo.');
  }
}
function usarLocal(t) {
  try { datos = new Map(JSON.parse(localStorage.getItem('hf_datos') || '[]')); } catch {}
  listo = true; estado(t); pintar();
}
async function conectar() {
  if (!window.claude?.use) return usarLocal('Se guarda en este navegador');
  estado('Cargando tus datos…');
  const lento = setTimeout(() => estado('Tus datos tardan en llegar. Puedes consultar, pero aún no guardar.'), 10000);
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  const id = db && await user?.id();
  if (!id) { clearTimeout(lento); return usarLocal('Se guarda solo en este navegador'); }
  col = db.collection('data/users/' + id);
  col.onSnapshot(s => {
    const nuevo = new Map(s.docs.map(d => [d.id, d.data()]));
    for (const k of new Set([...Object.keys(espera), ...Object.keys(enVuelo)])) datos.has(k) ? nuevo.set(k, datos.get(k)) : nuevo.delete(k);
    const antes = orden([...datos].sort((a, b) => a[0] < b[0] ? -1 : 1)), des = orden([...nuevo].sort((a, b) => a[0] < b[0] ? -1 : 1));
    const primero = !listo && !s.metadata.fromCache;
    if (primero) { listo = true; clearTimeout(lento); estado('Guardado'); }
    if (antes !== des) { datos = nuevo; if (document.activeElement?.matches('textarea,input:not([type=checkbox])')) pendiente = true; else pintar(); }
  }, () => { clearTimeout(lento); listo = false; estado('Se perdió la conexión con tus datos. Recarga la página para seguir guardando.'); });
}
let pendiente = false;
document.addEventListener('focusout', () => setTimeout(() => { if (pendiente && !document.activeElement?.matches('textarea,input')) { pendiente = false; pintar(); } }, 300));

/* ---------- Consultas ---------- */
const plan = () => ({ ...planBase(ui.cat), ...datos.get('plan_' + ui.cat) });
const propios = () => [...datos].filter(([, v]) => v.tipo === 'ej').map(([id, v]) => ({ ...v, id, tipo: v.clase, propio: 1 }));
const todosEj = () => [...propios(), ...EJERCICIOS];
const verEj = b => todosEj().find(x => x.id === b.e) || { nombre: b.n || 'Ejercicio eliminado', tipo: b.t || 'tec', desc: '', claves: '', mat: '', dib: '' };
const jugadores = () => [...datos].filter(([, v]) => v.tipo === 'jug' && v.cat === ui.cat).map(([id, v]) => ({ ...v, id })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
function sesion(p, r) {
  const g = datos.get(r.clave), s = g ? copia(g) : { tipo: 'ses', cat: ui.cat, bloques: generar(p, r), notas: '', rpe: 0, hecha: false, asis: null };
  s.fecha = s.hecha && s.fecha ? s.fecha : r.fecha;
  return s;
}
const proxima = l => l.find(r => r.fecha >= aISO(new Date()) && !datos.get(r.clave)?.hecha) || l.find(r => !datos.get(r.clave)?.hecha) || l.at(-1);
function refActual() {
  const l = sesionesDe(plan());
  return { l, r: l.find(x => x.clave === ui.ses[ui.cat]) || proxima(l) };
}

/* ---------- Diagrama de media cancha ---------- */
function cancha(dib, alto = 20) {
  const [pos, mov = ''] = dib.split('|'), num = s => s.split(',').map(Number);
  let s = `<rect y="-1.5" width="20" height="${alto + 1.5}" fill="#16808e"/><path d="M2.5 0A6 6 0 0 0 8.5 6H11.5A6 6 0 0 0 17.5 0Z" fill="#d9603f"/>
  <g fill="none" stroke="#fff" stroke-width=".12"><path d="M0 0H20M2.5 0A6 6 0 0 0 8.5 6H11.5A6 6 0 0 0 17.5 0M9.5 7H10.5"/><path d="M0 2.96A9 9 0 0 0 8.5 9H11.5A9 9 0 0 0 20 2.96" stroke-dasharray=".5 .4"/></g>
  <rect x="8.5" y="-1" width="3" height="1" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width=".18"/>`;
  for (const m of mov.split(' ').filter(Boolean)) {
    const t = m[0], [a, b] = m.slice(1).split('>').map(num), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const i = L > 2 ? .75 : 0, f = t === 't' ? .1 : L > 2 ? .75 : 0, x1 = a[0] + ux * i, y1 = a[1] + uy * i, x2 = b[0] - ux * f, y2 = b[1] - uy * f;
    const c = t === 't' ? '#ffe08a' : '#fff', w = t === 't' ? .3 : .17, h = .6;
    s += `<path d="M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}" stroke="${c}" stroke-width="${w}" ${t === 'p' ? 'stroke-dasharray=".45 .3"' : t === 'b' ? 'stroke-dasharray=".05 .38" stroke-linecap="round" ' : ''}/>
    <path d="M${x2} ${y2}L${x2 - ux * h - uy * h * .5} ${y2 - uy * h + ux * h * .5}L${x2 - ux * h + uy * h * .5} ${y2 - uy * h - ux * h * .5}Z" fill="${c}"/>`;
  }
  for (const p of pos.split(' ')) {
    const [x, y] = num(p.slice(1));
    s += p[0] === 'A' ? `<circle cx="${x}" cy="${y}" r=".6" fill="#fff" stroke="#0b3a42" stroke-width=".12"/>`
      : p[0] === 'D' ? `<path d="M${x - .7} ${y - .55}H${x + .7}L${x} ${y + .7}Z" fill="#0b2a30" stroke="#fff" stroke-width=".12"/>`
      : `<path d="M${x} ${y - .5}L${x + .4} ${y + .35}H${x - .4}Z" fill="#ffd166"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1.5 20 ${alto + 1.5}" width="400" height="${(alto + 1.5) * 20}" role="img" aria-label="Diagrama del ejercicio en media cancha">${s}</svg>`;
}
const altoDib = d => Math.min(20, Math.max(11, ...[...d.matchAll(/,([\d.]+)/g)].map(m => +m[1] + 1.2)));

/* ---------- Vistas ---------- */
const semTxt = n => n === 1 ? '1 semana' : n + ' semanas';
function vTemporada() {
  const p = plan(), c = CATS[ui.cat], k = calendario(p), l = sesionesDe(p), hechas = l.filter(r => datos.get(r.clave)?.hecha).length;
  return `<section class="cancha"><div class="cab"><div><h2>Temporada de ${esc(c.nombre)}</h2><p>${esc(c.edad)}. ${semTxt(k.total)}, del ${fLarga(p.inicio)} al ${fLarga(k.fin)}. ${hechas} de ${l.length} sesiones hechas.</p></div><button class="pri" data-a="prox">Abrir próxima sesión</button></div><svg id="curva" role="group" aria-label="Volumen e intensidad previstos por etapa"></svg></section>
  <section class="ajustes"><div><label class="c">Semana de inicio<input type="date" id="inicio" value="${p.inicio}"></label>
  <div class="d"><b>Días de entrenamiento</b><div class="chips">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button id="dia${d}" data-a="dia" data-v="${d}" aria-pressed="${p.dias.includes(d)}">${DIAS[d]}</button>`).join('')}</div></div>
  <label class="c">Duración<select id="min">${[45, 60, 75, 90, 105, 120].map(m => `<option value="${m}" ${m === p.min ? 'selected' : ''}>${m} minutos</option>`).join('')}</select></label></div></section>
  <section><div>${k.et.map(e => {
    const x = e[c.sec], h = l.filter(r => r.etapa === e.i);
    return `<article class="etapa" id="et-${e.id}"><div><h3>${e.nombre}</h3><p class="sub">${e.n ? `${fCorta(e.desde)} al ${fCorta(e.hasta)}, ${h.length} sesiones, ${h.filter(r => datos.get(r.clave)?.hecha).length} hechas` : 'Sin semanas asignadas'}</p>
    <div class="paso"><button id="m${e.i}" data-a="sem" data-i="${e.i}" data-v="-1" aria-label="Quitar una semana a ${e.corto}" ${e.n && k.total > 1 ? '' : 'disabled'}>−</button><b>${semTxt(e.n)}</b><button id="s${e.i}" data-a="sem" data-i="${e.i}" data-v="1" aria-label="Añadir una semana a ${e.corto}" ${e.n < 30 ? '' : 'disabled'}>+</button></div>
    ${e.n ? `<div><button data-a="etapa" data-i="${e.i}">Ver sesiones</button></div>` : ''}</div>
    <div><p>${x.obj}</p><ul>${x.cont.map(t => `<li>${t}</li>`).join('')}</ul></div>
    <div><b>Reparto de la parte principal</b><div class="dist">${['Físico', 'Técnica', 'Táctica', 'Juego'].map((t, i) => `<div><span>${t}</span><i style="width:${x.dist[i] / .6}%"></i><span>${x.dist[i]}%</span></div>`).join('')}</div></div></article>`;
  }).join('')}</div></section>
  <section class="guia"><div><h3>Adaptaciones para ${esc(c.nombre)}</h3><ul>${c.guia.map(t => `<li>${t}</li>`).join('')}</ul></div></section>`;
}
function dibujarCurva() {
  const s = $('#curva'); if (!s) return;
  const W = s.clientWidth, H = s.clientHeight, k = calendario(plan()), estrecho = calendario(plan()).et.some(e => e.n && e.n * W / k.total <= e.corto.length * 8 + 12), pie = estrecho ? 104 : 34, top = 34, y = v => top + (10 - v) / 10 * (H - top - pie - 14);
  if (!W) return;
  const u = W / k.total, act = k.et.filter(e => e.n);
  const hoy = aISO(new Date()), pos = Math.round((deISO(hoy) - deISO(plan().inicio)) / 864e5) / 7;
  const serie = q => act.flatMap(e => [[(e.s0 + .12 * e.n) * u, y(e[q][0])], [(e.s0 + .88 * e.n) * u, y(e[q][1])]]);
  const linea = (pts, c, d) => `<path d="M${pts.map(a => a.map(n => n.toFixed(1)).join(' ')).join('L')}" fill="none" stroke="${c}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" ${d}/>`;
  const vol = serie('vol'), int = serie('int');
  s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  s.innerHTML = act.map((e, i) => {
    const x = e.s0 * u, w = e.n * u, ancho = w > e.corto.length * 8 + 12, on = pos >= e.s0 && pos < e.s0 + e.n;
    return `<g role="button" tabindex="0" data-a="etapa" data-i="${e.i}" aria-label="Ver sesiones de ${e.nombre}"><rect x="${x}" width="${w}" height="${H}" fill="${on ? '#0b5561' : i % 2 ? '#126f7c' : '#16808e'}"/>${ancho
      ? `<text x="${x + w / 2}" y="${H - 13}" text-anchor="middle">${e.corto}</text>` : `<text transform="translate(${x + w / 2 + 5} ${H - 10}) rotate(-90)" opacity=".95">${e.corto}</text>`}</g>`;
  }).join('') + `<g pointer-events="none">${linea(vol, '#fff', '')}${linea(int, '#ffe08a', 'stroke-dasharray="1 7"')}
    <path d="M8 16h26" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/><text x="42" y="21">Volumen</text><path d="M118 16h26" stroke="#ffe08a" stroke-width="3.5" stroke-dasharray="1 7" stroke-linecap="round"/><text x="152" y="21">Intensidad</text>
    ${pos >= 0 && pos < k.total ? `<path d="M${pos * u} 30V${H}" stroke="#ffb199" stroke-width="2"/><text x="${Math.min(W - 34, pos * u + 5)}" y="44">Hoy</text>` : ''}</g>`;
}
const ro = new ResizeObserver(dibujarCurva);

function vSesiones() {
  const p = plan(), c = CATS[ui.cat], { l, r } = refActual(), k = calendario(p), e = k.et[r.etapa], s = sesion(p, r), t = temasDe(p, r), enf = enfoque(p, r), jug = jugadores();
  const tot = s.bloques.reduce((a, b) => a + b.min, 0), i = l.indexOf(r);
  const semanas = Array.from({ length: e.n }, (_, w) => w), dd = l.filter(x => x.etapa === r.etapa && x.sem === r.sem);
  return `<section class="nav"><div class="chips" aria-label="Etapa">${k.et.filter(x => x.n).map(x => `<button id="ce${x.i}" data-a="etapa" data-i="${x.i}" aria-pressed="${x.i === r.etapa}">${x.corto}</button>`).join('')}</div>
  <div class="chips" aria-label="Semana">${semanas.map(w => { const q = l.filter(x => x.etapa === r.etapa && x.sem === w); return `<button id="cw${w}" data-a="ir" data-v="${q[0].clave}" aria-pressed="${w === r.sem}" aria-label="Semana ${w + 1}${q.every(x => datos.get(x.clave)?.hecha) ? ', completa' : ''}">${w ? '' : 'Semana '}${w + 1}${q.every(x => datos.get(x.clave)?.hecha) ? ' ✓' : ''}</button>`; }).join('')}</div>
  <div class="chips" aria-label="Día">${dd.map(x => `<button id="cd${x.dia}" data-a="ir" data-v="${x.clave}" aria-pressed="${x === r}">${DIAS[deISO(x.fecha).getDay()]}${datos.get(x.clave)?.hecha ? ' ✓' : ''}<small>${fCorta(x.fecha)}</small></button>`).join('')}</div></section>
  <section class="hoja"><div class="cab"><div><h2>${TEMAS[t.tec]} y ${TEMAS[t.tac].toLowerCase()}</h2><p class="sub">${esc(c.nombre)}, ${e.nombre.toLowerCase()}, semana ${r.sem + 1} de ${e.n}, ${fLarga(s.fecha)}. ${tot} minutos${tot !== p.min ? ` (previstos ${p.min})` : ''}.</p>${enf ? `<p><b>Enfoque del día: ${enf.toLowerCase()}.</b></p>` : ''}</div>
  <div class="acc"><button data-a="word">Sesión en Word</button><button data-a="wordsem">Semana en Word</button></div></div>
  <div><div class="reparto">${s.bloques.map(b => { const x = verEj(b); return `<div class="${x.tipo}" style="flex:${b.min} 1 0" title="${esc(TIPOS[x.tipo])}, ${b.min} minutos">${b.min}′</div>`; }).join('')}</div><p class="sub">En los diagramas: círculo, atacante; triángulo oscuro, defensor; línea cortada, pase; continua, carrera; de puntos, bote; amarilla, lanzamiento.</p></div>
  <div>${s.bloques.map((b, n) => { const x = verEj(b); return `<article class="bloque"><div class="t"><h3>${esc(x.nombre)}</h3><p class="sub">${TIPOS[x.tipo]}${x.mat ? '. Material: ' + esc(x.mat).toLowerCase() : ''}</p><p>${esc(x.desc)}</p>${x.claves ? `<p><b>Claves:</b> ${esc(x.claves)}</p>` : ''}
    <div class="pie"><div class="paso"><button id="bm${n}" data-a="mins" data-i="${n}" data-v="-5" aria-label="Quitar 5 minutos" ${b.min > 5 ? '' : 'disabled'}>−</button><b>${b.min} min</b><button id="bp${n}" data-a="mins" data-i="${n}" data-v="5" aria-label="Añadir 5 minutos">+</button></div>
    <button class="txt" data-a="cambiar" data-i="${n}">Cambiar</button><button class="txt" id="bu${n}" data-a="subir" data-i="${n}" ${n ? '' : 'disabled'}>Subir</button><button class="txt" id="bd${n}" data-a="bajar" data-i="${n}" ${n < s.bloques.length - 1 ? '' : 'disabled'}>Bajar</button><button class="txt" data-a="quitar" data-i="${n}">Quitar</button></div></div>
    ${x.dib ? cancha(x.dib, altoDib(x.dib)) : ''}</article>`; }).join('')}
  <div class="acc" style="margin-top:16px"><button data-a="anadir">Añadir ejercicio</button>${datos.has(r.clave) ? '<button class="txt" data-a="restaurar">Volver a los ejercicios propuestos</button>' : ''}</div></div>
  <div class="cierre"><div><h3>Asistencia</h3>${jug.length ? `<div class="acc"><button data-a="todos">Marcar a todos</button><span class="chk sub">${s.asis ? jug.filter(j => s.asis[j.id]).length + ' de ' + jug.length + ' presentes' : 'Sin registrar'}</span></div><div class="lista">${jug.map(j => `<label class="chk"><input type="checkbox" id="as-${j.id}" data-asis="${j.id}" ${s.asis?.[j.id] ? 'checked' : ''}>${esc(j.nombre)}</label>`).join('')}</div>` : '<p>Registra primero a tus jugadores.</p><div><button data-a="tab" data-v="equipo">Ir a Equipo</button></div>'}</div>
  <div><h3>Al terminar</h3><label class="c">Esfuerzo percibido por el grupo<select id="rpe">${RPE.map((t, n) => `<option value="${n}" ${n === s.rpe ? 'selected' : ''}>${n ? t : 'Sin registrar'}</option>`).join('')}</select></label>${s.rpe ? `<p>Carga de la sesión: <b>${s.rpe * tot}</b> (esfuerzo por minutos). Compárala con la de otras semanas para no subir de golpe.</p>` : ''}
  <label class="c">Observaciones<textarea id="notas">${esc(s.notas)}</textarea></label><label class="chk"><input type="checkbox" id="hecha" ${s.hecha ? 'checked' : ''}>Sesión realizada</label>
  <div class="acc"><button data-a="ir" data-v="${l[i - 1]?.clave || ''}" ${i ? '' : 'disabled'}>Anterior</button><button class="pri" data-a="ir" data-v="${l[i + 1]?.clave || ''}" ${i < l.length - 1 ? '' : 'disabled'}>Siguiente</button></div></div></div></section>`;
}

const sinT = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function listaEj() {
  const n = ui.nivel === 'cat' ? CATS[ui.cat].n : 0, q = sinT(ui.q);
  const l = todosEj().filter(x => (!ui.tipo || x.tipo === ui.tipo) && (!n || x.de <= n && x.a >= n) && (!q || sinT([x.nombre, x.desc, TEMAS[x.tema], x.mat].join(' ')).includes(q)));
  return l.length ? l.map(x => `<article>${x.dib ? `<div class="fig">${cancha(x.dib)}</div>` : ''}<h3>${esc(x.nombre)}</h3><p class="sub">${TIPOS[x.tipo]}. ${TEMAS[x.tema] || 'General'}. ${x.de === x.a ? NIVEL[x.de] : 'De ' + NIVEL[x.de] + ' a ' + NIVEL[x.a]}</p><p>${esc(x.desc)}</p>${x.claves ? `<p><b>Claves:</b> ${esc(x.claves)}</p>` : ''}${x.mat ? `<p class="sub">Material: ${esc(x.mat).toLowerCase()}</p>` : ''}${x.propio ? `<div class="acc"><button data-a="editej" data-v="${esc(x.id)}">Editar</button><button class="txt" data-a="borrarej" data-v="${esc(x.id)}">Eliminar</button></div>` : ''}</article>`).join('') : '<p>Ningún ejercicio coincide. Quita un filtro o crea uno propio.</p>';
}
const vEjercicios = () => `<section><div class="cab"><h2>Ejercicios</h2></div><div class="filtros" style="margin-top:16px"><label class="c">Buscar<input type="search" id="q" value="${esc(ui.q)}" placeholder="Pase, defensa, conos…"></label><label class="c">Tipo<select id="ftipo"><option value="">Todos</option>${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${k === ui.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="c">Edad<select id="fnivel"><option value="cat">Solo ${CATS[ui.cat].nombre}</option><option value="" ${ui.nivel ? '' : 'selected'}>Todas</option></select></label><button class="pri" data-a="nuevoej">Crear ejercicio</button></div><div class="ejs" id="ejs">${listaEj()}</div></section>`;

function vEquipo() {
  const jug = jugadores(), c = CATS[ui.cat], cr = EVAL[ui.cat], reg = [...datos.values()].filter(v => v.tipo === 'ses' && v.cat === ui.cat && v.asis), j = jug.find(x => x.id === ui.jug) || jug[0];
  const logr = (x, m) => { const v = x.ev?.[m]; return v ? cr.filter((_, i) => v[i] === 2).length : null; };
  return `<section><h2>Equipo de ${esc(c.nombre)}</h2><p class="sub">Puedes usar solo el nombre de pila, iniciales o número de camiseta.</p><form class="alta" id="falta"><input id="njug" aria-label="Nombre o número del jugador" placeholder="Nombre o número" autocomplete="off"><button class="pri">Añadir</button></form>
  ${jug.length ? jug.map(x => { const v = reg.filter(s => x.id in s.asis), a = v.filter(s => s.asis[x.id]).length; return `<div class="jug"><b>${esc(x.nombre)}</b><span class="sub">${v.length ? 'Asistencia ' + Math.round(a / v.length * 100) + '%' : 'Sin asistencia'}</span><button class="txt" data-a="borrarjug" data-v="${esc(x.id)}" aria-label="Eliminar a ${esc(x.nombre)}">Eliminar</button></div>`; }).join('') : '<div class="vacio"><p>Todavía no hay jugadores en esta categoría. Al añadirlos podrás pasar asistencia en cada sesión y evaluarlos aquí.</p></div>'}
  <h2 class="sep">Evaluación técnica</h2><p style="margin:8px 0 16px">Cada criterio se comprueba contando aciertos. Se aplica al empezar, a mitad y al final de la temporada.</p>
  ${j ? `<div class="dosc" style="grid-template-columns:repeat(2,minmax(0,254px))"><label class="c">Jugador<select id="sjug">${jug.map(x => `<option value="${esc(x.id)}" ${x.id === j.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label><label class="c">Momento<select id="smom">${MOM.map((m, i) => `<option value="${i}" ${i === ui.mom ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div><p style="margin-top:12px">Criterios logrados: ${MOM.map((m, i) => { const v = logr(j, i); return `${m.toLowerCase()} <b>${v === null ? 'sin aplicar' : v + ' de ' + cr.length}</b>`; }).join(', ')}.</p>` : ''}
  <div class="eval">${cr.map((t, i) => `<div class="fila"><span>${t}</span>${j ? `<div class="chips">${['No logrado', 'En proceso', 'Logrado'].map((o, v) => `<button id="ev${i}-${v}" data-a="ev" data-i="${i}" data-v="${v}" aria-pressed="${j.ev?.[ui.mom]?.[i] === v}">${o}</button>`).join('')}</div>` : ''}</div>`).join('')}</div></section>`;
}

function pintar() {
  const f = document.activeElement?.id, borr = $('#njug')?.value;
  $('#cats').innerHTML = SECCIONES.map(s => `<div><span>${s.nombre}</span>${s.cats.map(c => `<button id="cat-${c}" data-a="cat" data-v="${c}" aria-pressed="${c === ui.cat}">${CATS[c].nombre}</button>`).join('')}</div>`).join('');
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button id="tab-${k}" data-a="tab" data-v="${k}" ${k === ui.tab ? 'aria-current="page"' : ''}>${t}</button>`).join('');
  ro.disconnect();
  $('#main').innerHTML = { temporada: vTemporada, sesiones: vSesiones, ejercicios: vEjercicios, equipo: vEquipo }[ui.tab]();
  if (ui.tab === 'temporada') { dibujarCurva(); ro.observe($('#curva')); }
  if (borr && $('#njug')) $('#njug').value = borr;
  if (f && !$('#dlg').open) document.getElementById(f)?.focus({ preventScroll: true });
  try { localStorage.setItem('hf_ui', JSON.stringify({ ...ui, draft: null })); } catch {}
}
function irTab(t, arriba) { ui.tab = t; if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t); pintar(); if (arriba) scrollTo(0, 0); }

/* ---------- Avisos y diálogos ---------- */
let relojAviso;
function aviso(t, deshacer) {
  const d = $('#toast'); d.textContent = t; d.hidden = false;
  if (deshacer) { const b = document.createElement('button'); b.textContent = 'Deshacer'; b.onclick = () => { deshacer(); d.hidden = true; pintar(); }; d.append(b); }
  clearTimeout(relojAviso); relojAviso = setTimeout(() => { d.hidden = true; }, deshacer ? 8000 : 4500);
}
function elegirEj(i) {
  const { r } = refActual(), s = sesion(plan(), r), b = s.bloques[i], n = CATS[ui.cat].n, d = $('#dlg');
  let tipo = b ? verEj(b).tipo : 'tec';
  const lista = () => todosEj().filter(x => x.tipo === tipo && x.de <= n && x.a >= n && x.id !== b?.e).map(x => `<button class="op" data-e="${esc(x.id)}"><b>${esc(x.nombre)}</b>${esc(x.desc)}</button>`).join('') || '<p style="margin-top:12px">No hay más ejercicios de este tipo para la categoría.</p>';
  d.innerHTML = `<h3>${b ? 'Cambiar ejercicio' : 'Añadir ejercicio'}</h3><label class="c" style="margin-top:12px">Tipo<select id="dtipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${k === tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div id="dlista">${lista()}</div><div style="margin-top:16px"><button data-cerrar>Cerrar</button></div>`;
  d.onchange = ev => { if (ev.target.id === 'dtipo') { tipo = ev.target.value; $('#dlista').innerHTML = lista(); } };
  d.onclick = ev => {
    const o = ev.target.closest('[data-e]');
    if (o) { d.close(); editar(s => { const x = todosEj().find(y => y.id === o.dataset.e), nb = { e: x.id, n: x.nombre, t: x.tipo, min: b ? b.min : 10 }; b ? s.bloques[i] = nb : s.bloques.push(nb); }); }
    else if (ev.target.closest('[data-cerrar]')) d.close();
  };
  d.showModal();
}
function formEj(id, borrador) {
  const x = borrador || (id ? datos.get(id) : { nombre: '', clase: 'tec', tema: 'general', de: CATS[ui.cat].n, a: CATS[ui.cat].n, desc: '', claves: '', mat: '' }), d = $('#dlg');
  const op = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${t}</option>`).join(''), niv = Object.fromEntries(NIVEL.map((t, i) => [i, t]).slice(1));
  d.innerHTML = `<h3>${id ? 'Editar ejercicio' : 'Crear ejercicio'}</h3><form id="fej"><label class="c">Nombre<input id="e-nombre" name="nombre" required maxlength="80" value="${esc(x.nombre)}"></label>
  <div class="dosc"><label class="c">Tipo<select id="e-clase" name="clase">${op(TIPOS, x.clase)}</select></label><label class="c">Tema<select id="e-tema" name="tema">${op(TEMAS, x.tema)}</select></label><label class="c">Desde<select id="e-de" name="de">${op(niv, x.de)}</select></label><label class="c">Hasta<select id="e-a" name="a">${op(niv, x.a)}</select></label></div>
  <label class="c">Descripción<textarea id="e-desc" name="desc" required maxlength="1500">${esc(x.desc)}</textarea></label><label class="c">Claves para corregir<input id="e-claves" name="claves" maxlength="400" value="${esc(x.claves)}"></label><label class="c">Material<input id="e-mat" name="mat" maxlength="200" value="${esc(x.mat)}"></label>
  <div class="acc"><button class="pri">Guardar ejercicio</button><button type="button" data-cerrar>Cancelar</button></div></form>`;
  const leer = () => { const o = Object.fromEntries(new FormData($('#fej'))); o.de = +o.de; o.a = +o.a; return o; };
  d.onchange = null;
  d.oninput = () => { ui.draft = { id, x: leer() }; };
  d.onclick = ev => { if (ev.target.closest('[data-cerrar]')) d.close(); };
  $('#fej').onsubmit = ev => {
    ev.preventDefault();
    const o = leer(); if (o.de > o.a) [o.de, o.a] = [o.a, o.de];
    if (guardar(id || 'ej_' + Date.now().toString(36), { ...o, tipo: 'ej' })) { d.close(); pintar(); aviso('Ejercicio guardado'); }
  };
  d.showModal();
}
$('#dlg').addEventListener('close', () => { ui.draft = null; $('#dlg').oninput = null; });

/* ---------- Word ---------- */
const cargarDocx = () => window.docx ? Promise.resolve() : new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js'; s.onload = ok; s.onerror = () => { s.remove(); mal(); }; document.head.append(s); });
const png = svg => new Promise((ok, mal) => {
  const im = new Image(); im.onerror = mal;
  im.onload = () => { const c = document.createElement('canvas'); c.width = im.width * 2; c.height = im.height * 2; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); c.toBlob(async b => b ? ok({ data: await b.arrayBuffer(), w: im.width, h: im.height }) : mal(), 'image/png'); };
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
});
async function word(refs, nombre) {
  aviso('Preparando el Word…');
  try {
    await cargarDocx();
    const D = window.docx, p = plan(), c = CATS[ui.cat], hijos = [];
    const P = (runs, o = {}) => new D.Paragraph({ spacing: { after: 100 }, ...o, children: [].concat(runs).map(r => typeof r === 'string' ? new D.TextRun(r) : r) });
    const N = t => new D.TextRun({ text: t, bold: true });
    for (const [n, r] of refs.entries()) {
      const s = sesion(p, r), t = temasDe(p, r), e = ETAPAS[r.etapa], enf = enfoque(p, r);
      hijos.push(P(`${TEMAS[t.tec]} y ${TEMAS[t.tac].toLowerCase()}`, { heading: D.HeadingLevel.HEADING_1, pageBreakBefore: n > 0 }));
      hijos.push(P([N('Categoría: '), c.nombre, N('    Fecha: '), fLarga(s.fecha)]), P([N('Etapa: '), `${e.nombre}, semana ${r.sem + 1}`, N('    Duración: '), s.bloques.reduce((a, b) => a + b.min, 0) + ' minutos']), P([N('Objetivo de la etapa: '), e[c.sec].obj]));
      if (enf) hijos.push(P([N('Enfoque del día: '), enf]));
      for (const b of s.bloques) {
        const x = verEj(b);
        hijos.push(P(`${x.nombre} (${b.min} min)`, { heading: D.HeadingLevel.HEADING_2, keepNext: true }), P([N(TIPOS[x.tipo] + '. '), x.desc]));
        if (x.claves) hijos.push(P([N('Claves: '), x.claves]));
        if (x.mat) hijos.push(P([N('Material: '), x.mat]));
        if (x.dib) { const im = await png(cancha(x.dib, altoDib(x.dib))); hijos.push(P(new D.ImageRun({ data: im.data, transformation: { width: 200, height: Math.round(200 * im.h / im.w) } }))); }
      }
      hijos.push(P('Observaciones', { heading: D.HeadingLevel.HEADING_2 }), ...(s.notas ? s.notas.split('\n').map(x => P(x)) : [P('_'.repeat(70)), P('_'.repeat(70))]));
    }
    const doc = new D.Document({ styles: { default: { document: { run: { font: 'Calibri', size: 22 } }, heading1: { run: { size: 34, bold: true, color: '0B5561' }, paragraph: { spacing: { after: 140 } } }, heading2: { run: { size: 26, bold: true, color: '0B5561' }, paragraph: { spacing: { before: 200, after: 80 } } } } }, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children: hijos }] });
    const data = await D.Packer.toBlob(doc), dl = window.claude?.use && await claude.use('downloads');
    if (dl) await dl.save({ filename: nombre, data });
    else if (!window.claude?.use) { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    else return aviso('Esta vista no permite descargar archivos.');
    aviso('Word listo');
  } catch (e) { console.error(e); aviso('No se descargó el Word. Inténtalo de nuevo.'); }
}

/* ---------- Acciones ---------- */
function editar(f, sinPintar) {
  const { r } = refActual(), s = sesion(plan(), r);
  ui.ses[ui.cat] = r.clave;
  f(s, r);
  s.bloques = s.bloques.map(b => { const x = verEj(b); return { e: b.e, min: b.min, n: x.nombre, t: x.tipo }; });
  const ok = guardar(r.clave, s);
  if (!sinPintar) pintar();
  return ok;
}
function editarPlan(f) { const p = plan(); f(p); guardar('plan_' + ui.cat, p); pintar(); }
function conDeshacer(id, txt, hacer) { const antes = datos.has(id) ? copia(datos.get(id)) : null; if (hacer() !== false) aviso(txt, () => guardar(id, antes)); }
const A = {
  cat(v) { ui.cat = v; ui.jug = ''; pintar(); },
  tab(v) { irTab(v); },
  prox() { ui.ses[ui.cat] = proxima(sesionesDe(plan())).clave; irTab('sesiones', 1); },
  etapa(v, i) { const l = sesionesDe(plan()).filter(r => r.etapa === i); ui.ses[ui.cat] = (l.find(r => !datos.get(r.clave)?.hecha) || l[0]).clave; const de = ui.tab; irTab('sesiones', de !== 'sesiones'); },
  ir(v, i, b) { ui.ses[ui.cat] = v; pintar(); if (b.closest('.cierre')) scrollTo(0, 0); },
  sem(v, i) { editarPlan(p => { p.sem[i] = Math.max(0, p.sem[i] + +v); }); },
  dia(v) { editarPlan(p => { const d = +v, l = p.dias.includes(d) ? p.dias.filter(x => x !== d) : [...p.dias, d]; if (l.length) p.dias = l.sort((a, b) => (a + 6) % 7 - (b + 6) % 7); else aviso('Deja al menos un día de entrenamiento.'); }); },
  mins(v, i) { editar(s => { s.bloques[i].min = Math.max(5, s.bloques[i].min + +v); }); },
  subir(v, i) { editar(s => { s.bloques.splice(i - 1, 0, s.bloques.splice(i, 1)[0]); }); },
  bajar(v, i) { editar(s => { s.bloques.splice(i + 1, 0, s.bloques.splice(i, 1)[0]); }); },
  quitar(v, i) { conDeshacer(refActual().r.clave, 'Ejercicio quitado', () => editar(s => { s.bloques.splice(i, 1); })); },
  restaurar() { conDeshacer(refActual().r.clave, 'Ejercicios propuestos recuperados', () => editar((s, r) => { s.bloques = generar(plan(), r); })); },
  cambiar(v, i) { elegirEj(i); }, anadir() { elegirEj(-1); },
  todos() { editar(s => { s.asis = Object.fromEntries(jugadores().map(j => [j.id, true])); }); },
  nuevoej() { formEj(); }, editej(v) { formEj(v); },
  borrarej(v) { conDeshacer(v, 'Ejercicio eliminado', () => { const ok = guardar(v, null); pintar(); return ok; }); },
  borrarjug(v) { conDeshacer(v, 'Jugador eliminado', () => { const ok = guardar(v, null); pintar(); return ok; }); },
  ev(v, i) { const j = jugadores().find(x => x.id === ui.jug) || jugadores()[0], o = copia(datos.get(j.id)); o.ev ??= {}; const m = o.ev[ui.mom] ??= {}; m[i] === +v ? delete m[i] : m[i] = +v; if (!Object.keys(m).length) delete o.ev[ui.mom]; guardar(j.id, o); pintar(); },
  word() { const { r } = refActual(); word([r], `sesion-${ui.cat}-${sesion(plan(), r).fecha}.docx`); },
  wordsem() { const { l, r } = refActual(); word(l.filter(x => x.etapa === r.etapa && x.sem === r.sem), `semana-${ui.cat}-${r.fecha}.docx`); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b.dataset.v, +b.dataset.i, b); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('g[data-a]')) { e.preventDefault(); A.etapa('', +e.target.dataset.i); } });
document.addEventListener('change', e => {
  const t = e.target, v = t.value;
  if (t.dataset.asis) return editar(s => { s.asis = { ...Object.fromEntries(jugadores().map(j => [j.id, false])), ...s.asis, [t.dataset.asis]: t.checked }; });
  ({ inicio: () => v && editarPlan(p => { p.inicio = lunes(v); }), min: () => editarPlan(p => { p.min = +v; }), rpe: () => editar(s => { s.rpe = +v; }),
    hecha: () => editar(s => { s.hecha = t.checked; }), ftipo: () => { ui.tipo = v; $('#ejs').innerHTML = listaEj(); }, fnivel: () => { ui.nivel = v; $('#ejs').innerHTML = listaEj(); },
    sjug: () => { ui.jug = v; pintar(); }, smom: () => { ui.mom = +v; pintar(); } })[t.id]?.();
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.q = e.target.value; $('#ejs').innerHTML = listaEj(); }
  if (e.target.id === 'notas') editar(s => { s.notas = e.target.value; }, true);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'falta') return;
  e.preventDefault();
  const n = $('#njug').value.trim(); if (!n) return;
  if (guardar('jug_' + Date.now().toString(36), { tipo: 'jug', cat: ui.cat, nombre: n.slice(0, 60) })) { $('#njug').value = ''; pintar(); $('#njug').focus(); }
});
const deHash = () => { const h = location.hash.slice(1); if (TABS[h] && h !== ui.tab) { ui.tab = h; pintar(); } };
addEventListener('hashchange', deHash);

const hot = window.claude?.hot;
hot?.snapshot(() => ({ ui: copia(ui), alta: $('#njug')?.value || '' }));
const empezar = d => {
  if (d?.ui) Object.assign(ui, d.ui);
  const h = location.hash.slice(1); if (TABS[h]) ui.tab = h;
  pintar();
  if (d?.alta && $('#njug')) $('#njug').value = d.alta;
  if (d?.ui?.draft) { ui.draft = d.ui.draft; formEj(d.ui.draft.id, d.ui.draft.x); }
  conectar();
};
hot?.ready ? hot.ready(empezar) : empezar(hot?.data);
}
