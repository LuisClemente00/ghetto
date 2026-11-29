const CATEGORIES = [
  { id: "recientes", label: "Recientes", icon: "◷", emojis: [] },
  { id: "caras", label: "Caras", icon: "☺", emojis: [
    ["😀","Sonrisa"],["😃","Sonrisa grande"],["😄","Risa"],["😁","Sonrisa"],["😆","Carcajada"],["😅","Sudor"],["🤣","Partirse de risa"],["😂","Lágrimas de risa"],["🙂","Sonrisa leve"],["🙃","Del revés"],["😉","Guiño"],["😊","Contento"],["😇","Angel"],["🥰","Enamorado"],["😍","Ojos de corazón"],["🤩","Estrellas"],["😘","Beso"],["😗","Beso"],["😚","Beso"],["😋","Rico"],["😛","Lengua"],["😜","Guiño y lengua"],["🤪","Loco"],["😎","Gafas de sol"],["🤓","Empollón"],["🧐","Curioso"],["🤔","Pensando"],["🤫","Silencio"],["🤭","Sorpresa"],["🥳","Fiesta"],["😭","Llorando"],["🥹"," emocionado"],["😢","Triste"],["😤","Resoplar"],["😡","Enfadado"],["🤯","Cabeza explotando"],["🥶","Frío"],["🥵","Calor"],["😴","Dormido"],["🤮","Vomitar"],["🤧","Estornudo"],["🤒","Malito"],["😈","Diablillo"],["👻","Fantasma"],["💀","Calavera"],["🤡","Payaso"],["💩","Caca"]
  ]},
  { id: "gestos", label: "Gestos", icon: "👋", emojis: [
    ["👋","Hola"],["🤚","Mano levantada"],["🖐️","Mano abierta"],["✋","Stop"],["👌","OK"],["🤌","Gesto italiano"],["🤏","Poquito"],["✌️","Victoria"],["🤞","Suerte"],["🫰","Corazón dedos"],["🤟","Te quiero"],["🤘","Rock"],["🤙","Llámame"],["👈","Izquierda"],["👉","Derecha"],["👆","Arriba"],["👇","Abajo"],["☝️","Señalar"],["👍","Pulgar arriba"],["👎","Pulgar abajo"],["✊","Puño"],["👊","Choque de puños"],["👏","Aplausos"],["🙌","Celebrar"],["👐","Manos abiertas"],["🤲","Manos juntas"],["🤝","Acuerdo"],["🙏","Gracias"],["💪","Fuerza"],["🫶","Corazón con manos"],["🖕","Dedo corazón"]
  ]},
  { id: "corazones", label: "Corazones", icon: "♥", emojis: [
    ["❤️","Corazón rojo"],["🧡","Corazón naranja"],["💛","Corazón amarillo"],["💚","Corazón verde"],["💙","Corazón azul"],["💜","Corazón morado"],["🖤","Corazón negro"],["🤍","Corazón blanco"],["🤎","Corazón marrón"],["💔","Corazón roto"],["❣️","Exclamación corazón"],["💕","Dos corazones"],["💞","Corazones girando"],["💓","Latido"],["💗","Corazón creciendo"],["💖","Brillante"],["💘","Flechazo"],["💝","Regalo"],["💟","Decoración"],["❤️‍🔥","Corazón en llamas"],["❤️‍🩹","Curar corazón"]
  ]},
  { id: "animales", label: "Animales", icon: "🐻", emojis: [
    ["🐶","Perro"],["🐱","Gato"],["🐭","Ratón"],["🐹","Hámster"],["🐰","Conejo"],["🦊","Zorro"],["🐻","Oso"],["🐼","Panda"],["🐨","Koala"],["🐯","Tigre"],["🦁","León"],["🐮","Vaca"],["🐷","Cerdo"],["🐸","Rana"],["🐵","Mono"],["🙈","No veo"],["🙉","No oigo"],["🙊","No hablo"],["🐔","Gallina"],["🐧","Pingüino"],["🐦","Pájaro"],["🦆","Pato"],["🦅","Águila"],["🦉","Búho"],["🦇","Murciélago"],["🐺","Lobo"],["🐗","Jabalí"],["🐴","Caballo"],["🦄","Unicornio"],["🐝","Abeja"],["🦋","Mariposa"],["🐢","Tortuga"],["🐍","Serpiente"],["🐙","Pulpo"],["🦈","Tiburón"],["🐬","Delfín"]
  ]},
  { id: "comida", label: "Comida", icon: "🍕", emojis: [
    ["🍏","Manzana verde"],["🍎","Manzana"],["🍐","Pera"],["🍊","Naranja"],["🍋","Limón"],["🍌","Plátano"],["🍉","Sandía"],["🍇","Uvas"],["🍓","Fresa"],["🫐","Arándanos"],["🍒","Cerezas"],["🍑","Melocotón"],["🥭","Mango"],["🍍","Piña"],["🥥","Coco"],["🥑","Aguacate"],["🍆","Berenjena"],["🥕","Zanahoria"],["🌽","Maíz"],["🥦","Brócoli"],["🥒","Pepino"],["🍅","Tomate"],["🍕","Pizza"],["🍔","Hamburguesa"],["🍟","Patatas"],["🌮","Taco"],["🌯","Burrito"],["🥗","Ensalada"],["🍝","Pasta"],["🍣","Sushi"],["🍦","Helado"],["🍩","Donut"],["🍪","Galleta"],["🎂","Tarta"],["🍫","Chocolate"],["☕","Café"],["🍺","Cerveza"],["🥂","Brindis"],["🍷","Vino"]
  ]},
  { id: "actividades", label: "Actividades", icon: "⚽", emojis: [
    ["⚽","Fútbol"],["🏀","Baloncesto"],["🏈","Fútbol americano"],["⚾","Béisbol"],["🎾","Tenis"],["🏐","Voleibol"],["🏉","Rugby"],["🥊","Boxeo"],["🥋","Artes marciales"],["🎯","Diana"],["🎮","Videojuegos"],["🕹️","Joystick"],["🎲","Dados"],["🎳","Bolos"],["🎸","Guitarra"],["🎧","Auriculares"],["🎤","Micrófono"],["🎬","Cine"],["🎨","Arte"],["📸","Cámara"],["🏆","Trofeo"],["🥇","Medalla"],["🎉","Fiesta"],["🎊","Confeti"],["🎁","Regalo"],["🎈","Globo"],["🎵","Música"],["🎶","Notas"]
  ]},
  { id: "viajes", label: "Viajes", icon: "🚗", emojis: [
    ["🚗","Coche"],["🚕","Taxi"],["🚌","Autobús"],["🚎","Trolebús"],["🏎️","Carreras"],["🚓","Policía"],["🚑","Ambulancia"],["🚒","Bomberos"],["🚲","Bicicleta"],["🛵","Moto"],["✈️","Avión"],["🛫","Despegue"],["🛬","Aterrizaje"],["🚀","Cohete"],["🚁","Helicóptero"],["🚂","Tren"],["🚆","Tren rápido"],["🚢","Barco"],["⛵","Velero"],["🏝️","Isla"],["🏖️","Playa"],["🏕️","Camping"],["⛰️","Montaña"],["🌋","Volcán"],["🌍","Tierra"],["🌅","Amanecer"],["🌃","Noche"],["🌈","Arcoíris"],["☀️","Sol"],["🌙","Luna"],["⭐","Estrella"],["🔥","Fuego"],["💧","Gota"]
  ]},
  { id: "simbolos", label: "Símbolos", icon: "💯", emojis: [
    ["💯","Cien"],["💢","Enfado"],["💥","Explosión"],["💫","Mareo"],["💦","Gotas"],["💨","Viento"],["🕳️","Agujero"],["💬","Bocadillo"],["👁️‍🗨️","Ojo"],["🗯️","Enfado"],["💤","Dormir"],["🔔","Campana"],["🔕","Silencio"],["🎵","Música"],["♻️","Reciclar"],["⚠️","Aviso"],["🚫","Prohibido"],["✅","Correcto"],["❌","Error"],["❓","Pregunta"],["❗","Exclamación"],["‼️","Doble exclamación"],["💸","Dinero volando"],["💰","Dinero"],["💎","Diamante"],["🔑","Llave"],["🔒","Candado"],["❤️‍🔥","En llamas"]
  ]}
];

const RECENTS_KEY = "ghetto-emoji-recents";
const readRecents = () => { try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]"); } catch { return []; } };

export function attachEmojiPicker(button, input) {
  const panel = document.createElement("section");
  panel.className = "emoji-picker";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Selector de emojis");
  panel.innerHTML = `
    <div class="emoji-picker-top">
      <label class="emoji-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="Buscar emoji" aria-label="Buscar emoji" autocomplete="off"></label>
      <button type="button" class="emoji-close" aria-label="Cerrar selector">×</button>
    </div>
    <div class="emoji-tabs" role="tablist" aria-label="Categorías de emojis"></div>
    <div class="emoji-category-title"></div>
    <div class="emoji-grid" role="listbox" aria-label="Emojis"></div>
    <div class="emoji-picker-footer">Los emojis recientes aparecerán aquí</div>`;
  button.closest(".composer").append(panel);

  const search = panel.querySelector(".emoji-search input");
  const tabs = panel.querySelector(".emoji-tabs");
  const grid = panel.querySelector(".emoji-grid");
  const title = panel.querySelector(".emoji-category-title");
  const footer = panel.querySelector(".emoji-picker-footer");
  let activeCategory = "caras";
  let query = "";
  let recents = readRecents();

  const recentCategory = () => ({ id: "recientes", label: "Recientes", icon: "◷", emojis: recents.map(value => {
    for (const category of CATEGORIES) { const found = category.emojis.find(item => item[0] === value); if (found) return found; }
    return [value, "Emoji reciente"];
  }) });

  function renderTabs() {
    tabs.innerHTML = CATEGORIES.map(category => `<button type="button" class="emoji-tab ${activeCategory === category.id ? "active" : ""}" data-category="${category.id}" title="${category.label}" aria-label="${category.label}" aria-selected="${activeCategory === category.id}">${category.icon}</button>`).join("");
    tabs.querySelectorAll("button").forEach(tab => tab.addEventListener("click", () => { activeCategory = tab.dataset.category; query = ""; search.value = ""; render(); }));
  }
  function insert(emoji) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(emoji, start, end, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
    recents = [emoji, ...recents.filter(value => value !== emoji)].slice(0, 24);
    try { localStorage.setItem(RECENTS_KEY, JSON.stringify(recents)); } catch {}
    if (activeCategory === "recientes") render();
  }
  function render() {
    renderTabs();
    let items;
    if (query.trim()) {
      const term = query.trim().toLocaleLowerCase("es");
      items = CATEGORIES.flatMap(category => category.emojis).filter(([emoji, name]) => `${emoji} ${name}`.toLocaleLowerCase("es").includes(term));
      title.textContent = `Resultados · ${items.length}`;
    } else {
      const category = activeCategory === "recientes" ? recentCategory() : CATEGORIES.find(item => item.id === activeCategory) || CATEGORIES[1];
      items = category.emojis;
      title.textContent = category.label;
    }
    grid.innerHTML = items.map(([emoji, name]) => `<button type="button" class="emoji-cell" role="option" aria-label="${name}" title="${name}" data-emoji="${emoji}">${emoji}</button>`).join("") || '<p class="emoji-empty">No se encontraron emojis</p>';
    grid.querySelectorAll("button").forEach(cell => {
      cell.addEventListener("pointerdown", event => event.preventDefault());
      cell.addEventListener("click", () => insert(cell.dataset.emoji));
    });
    footer.textContent = recents.length ? "Tus emojis usados recientemente" : "Los emojis que uses aparecerán aquí";
  }
  function open() {
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    render();
    search.focus({ preventScroll: true });
  }
  function close() {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.focus({ preventScroll: true });
  }
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => panel.hidden ? open() : close());
  panel.querySelector(".emoji-close").addEventListener("click", close);
  search.addEventListener("input", () => { query = search.value; render(); });
  document.addEventListener("pointerdown", event => {
    if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target)) {
      panel.hidden = true;
      button.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", event => {
    if (panel.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); close(); }
  });
  return { open, close };
}
