// Partagé par la page hébergée et le widget, sans dépendance React.
const labels = ['Murs', 'Sol', 'Plafond', 'Murs et plafond'];

export function calculateSurface(kind, length, width, height, openings) {
  const values = [length, width, height, openings].map(v => {
    const s = String(v).trim();
    return /^\d{1,5}([.,]\d{1,2})?$/.test(s) ? Math.round(Number(s.replace(',', '.')) * 100) : NaN;
  });
  const [l, w, h, area] = values;
  if (!(l > 0 && w > 0)) return null;
  const floor = l * w;
  let result = floor;
  if (kind === 0 || kind === 3) {
    if (!(h > 0 && area >= 0)) return null;
    const walls = 2 * (l + w) * h - area * 100;
    if (walls <= 0) return null;
    result = walls + (kind === 3 ? floor : 0);
  }
  return Math.round(result / 100) / 100 || null;
}

export function openSurface(anchor, onInsert) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Calculer une surface');
  dialog.innerHTML = `
    <style>
      dialog.qt-area { width:min(360px,92vw); margin:auto; padding:20px; box-sizing:border-box; border:none; border-radius:18px; color:#0f172a; background:white; font:14px/1.5 system-ui; }
      .qt-area::backdrop { background:#0f172a66 }
      .qt-area form { display:grid; gap:14px }
      .qt-area section { display:grid; grid-template-columns:1fr 1fr; gap:10px }
      .qt-area label { font-size:12px; font-weight:500; color:#334155; min-width:0 }
      .qt-area :is(select,input,button) { box-sizing:border-box; display:block; width:100%; min-height:44px; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:10px; font-size:16px; background:white; color:#0f172a }
      .qt-area output { background:#eff4fb; padding:12px; border-radius:10px; color:#28548f }
      .qt-area button { cursor:pointer; font-size:14px; font-weight:600 }
      .qt-area button[type=submit] { background:var(--chat-accent,var(--da-accent,#28548f)); color:white; border:none }
      .qt-area button:disabled { opacity:.5; cursor:default }
    </style>
    <form>
      <strong style="font-size:18px">Surface d’une pièce rectangulaire</strong>
      <label>À mesurer<select>${labels.map(label => '<option>' + label + '</option>').join('')}</select></label>
      <section>
        <label>Longueur (m)<input inputmode="decimal" placeholder="5" autofocus></label>
        <label>Largeur (m)<input inputmode="decimal" placeholder="4"></label>
        <label>Hauteur (m)<input inputmode="decimal" placeholder="2,50"></label>
        <label>Portes et fenêtres (m²)<input inputmode="decimal" placeholder="0"></label>
      </section>
      <output></output>
      <section><button type="button">Annuler</button><button type="submit">Insérer</button></section>
    </form>`;
  dialog.className = 'qt-area';
  const form = dialog.querySelector('form');
  const select = form.querySelector('select');
  const [length, width, height, openings] = form.querySelectorAll('input');
  const output = form.querySelector('output');
  const submit = form.querySelector('[type=submit]');
  function update() {
    const kind = select.selectedIndex;
    const hide = kind === 1 || kind === 2;
    height.parentElement.hidden = openings.parentElement.hidden = hide;
    const total = calculateSurface(kind, length.value, width.value, height.value, openings.value || '0');
    submit.disabled = total === null;
    if (!length.value || !width.value || (!hide && !height.value)) {
      output.textContent = hide ? 'Indiquez les dimensions en mètres.' : 'Les portes et fenêtres seront déduites des murs.';
      return;
    }
    output.textContent = total === null
      ? 'Vérifiez les dimensions et les surfaces à déduire (2 décimales maximum).'
      : labels[kind] + ' : ' + total.toLocaleString('fr-FR', { useGrouping: false }) + ' m²';
  }
  form.addEventListener('input', update);
  form.addEventListener('submit', event => {
    event.preventDefault();
    update();
    if (submit.disabled) return;
    onInsert(output.textContent);
    dialog.close();
  });
  form.querySelector('[type=button]').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  anchor.parentElement.appendChild(dialog);
  update();
  dialog.showModal();
}
