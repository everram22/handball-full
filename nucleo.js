/* Lógica pura: calendario y generación de sesiones. */
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dos = n => String(n).padStart(2, '0');
const aISO = d => d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate());
const deISO = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const sumar = (s, n) => { const d = deISO(s); d.setDate(d.getDate() + n); return aISO(d); };
const lunes = s => sumar(s, -((deISO(s).getDay() + 6) % 7));
const fCorta = s => { const d = deISO(s); return d.getDate() + ' ' + MESES[d.getMonth()]; };
const fLarga = s => { const d = deISO(s); return DIAS_L[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()] + ' ' + d.getFullYear(); };

const planBase = cat => ({ tipo: 'plan', cat, inicio: '2027-01-11', dias: [...CATS[cat].dias], min: CATS[cat].min, sem: [...CATS[cat].sem] });

/* Etapas con su primera semana y fechas; las de 0 semanas quedan sin fechas. */
function calendario(plan) {
  let s = 0;
  const et = ETAPAS.map((e, i) => {
    const n = plan.sem[i], r = { ...e, i, n, s0: s, desde: sumar(plan.inicio, s * 7), hasta: sumar(plan.inicio, (s + n) * 7 - 1) };
    s += n;
    return r;
  });
  return { et, total: s, fin: sumar(plan.inicio, s * 7 - 1) };
}

const claveSesion = (cat, etapa, sem, dia) => ['ses', cat, etapa, sem, dia].join('_');

function sesionesDe(plan) {
  const out = [];
  for (const e of calendario(plan).et) for (let w = 0; w < e.n; w++) plan.dias.forEach((d, k) =>
    out.push({ clave: claveSesion(plan.cat, e.id, w, k), etapa: e.i, sem: w, dia: k, num: (e.s0 + w) * plan.dias.length + k, fecha: sumar(plan.inicio, (e.s0 + w) * 7 + (d + 6) % 7) }));
  return out;
}

function temasDe(plan, ref) {
  const c = CATS[plan.cat], w = calendario(plan).et[ref.etapa].s0 + ref.sem;
  return { tec: c.tec[w % c.tec.length], tac: c.tac[(w + ref.dia) % c.tac.length] };
}

function enfoque(plan, ref) {
  const id = ETAPAS[ref.etapa].id, ult = plan.dias.length - 1;
  if (id === 'com') return ref.dia === 0 ? 'Recuperar y corregir' : ref.dia === ult ? 'Activación y estrategia' : 'Ritmo de partido';
  const n = plan.sem[ref.etapa] - 1;
  if (id === 'pre' && ref.sem === 0 && ref.dia === ult) return 'Evaluación inicial';
  if (id === 'man' && ref.sem === n && ref.dia === ult) return 'Evaluación intermedia';
  if (id === 'cps' && ref.sem === n && ref.dia === ult) return 'Evaluación final';
  return '';
}

/* Reparte los minutos en bloques de 5 y elige ejercicios por edad, tema y rotación. Siempre da el mismo resultado. */
function generar(plan, ref) {
  const c = CATS[plan.cat], e = ETAPAS[ref.etapa], tema = temasDe(plan, ref), k = ref.num, usados = new Set();
  const r5 = x => Math.round(x / 5) * 5;
  const elegir = (tipo, t, giro) => {
    let l = EJERCICIOS.filter(x => x.tipo === tipo && x.de <= c.n && x.a >= c.n && !usados.has(x.id));
    if (tipo === 'jue') l = l.filter(x => e.id === 'cps' ? true : x.id !== 'j8');
    const m = t ? l.filter(x => x.tema === t) : [];
    if (m.length) l = m;
    if (!l.length) return null;
    const x = l[giro % l.length];
    usados.add(x.id);
    return x;
  };
  const cal = Math.max(10, r5(plan.min * .15)), cie = Math.max(5, r5(plan.min * .08)), pr = plan.min - cal - cie;
  let d = [...e[c.sec].dist];
  if (e.id === 'com') {
    if (ref.dia === 0) d = [15, 35, 25, 25];
    else if (ref.dia === plan.dias.length - 1) d = [5, 20, 50, 25];
  }
  const m = d.map(p => r5(pr * p / 100));
  m.forEach((x, i) => { if (i < 3 && x < 10) m[i] = 0; });
  m[3] = 0;
  while (pr - m[0] - m[1] - m[2] < 10) m[m.indexOf(Math.max(...m))] -= 5;
  m[3] = pr - m[0] - m[1] - m[2];
  const b = [];
  const poner = (tipo, min, t, giro) => { const x = min > 0 && elegir(tipo, t, giro); if (x) b.push({ e: x.id, min }); return !!x; };
  poner('cal', cal, '', k);
  poner('fis', m[0], '', k);
  if (m[1] >= 20) { const a = Math.ceil(m[1] / 10) * 5; poner('tec', a, tema.tec, ref.dia); poner('tec', m[1] - a, tema.tec, ref.dia); }
  else poner('tec', m[1], tema.tec, ref.dia);
  poner('tac', m[2], tema.tac, ref.sem);
  poner('jue', m[3], '', k);
  poner('cie', cie, '', k);
  return b;
}
if (typeof module !== 'undefined') module.exports = { planBase, calendario, sesionesDe, generar, temasDe, enfoque, aISO, deISO, lunes, sumar };
