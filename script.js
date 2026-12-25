
const $ = id => document.getElementById(id);

let angleMode = "DEG";
let scientificMode = true;
let memory = 0;
let lastAnswer = 0;
let currentResult = 0;
let installPrompt = null;

const store = {
  get(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* Storage may be unavailable */ }
  }
};

let history = store.get("calculate-history", []);
let settings = store.get("calculate-settings", {
  sound: false, precision: 8, light: false
});

function format(value) {
  if (!Number.isFinite(value)) throw Error("Invalid result");
  const precision = Number(settings.precision) || 8;
  return Number(value.toPrecision(precision)).toString();
}

/* Safe mathematical expression parser: no eval() or Function(). */
function calculateExpression(source) {
  const text = source.replace(/\s+/g, "").replace(/π/g, "pi");
  if (!text || text.length > 250) throw Error("Enter a valid expression");

  const tokens = text.match(
    /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z]+|[+\-*/^()%!]/gi
  );
  if (!tokens || tokens.join("") !== text) throw Error("Invalid character");

  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function factorial(n) {
    if (n < 0 || !Number.isInteger(n) || n > 170)
      throw Error("Factorial requires an integer from 0 to 170");
    let result = 1;
    for (let i = 2; i <= n; i++) result *= i;
    return result;
  }

  function primary() {
    const token = take();
    if (token === undefined) throw Error("Incomplete expression");

    if (token === "+") return primary();
    if (token === "-") return -primary();

    if (token === "(") {
      const value = expression(0);
      if (take() !== ")") throw Error("Missing closing bracket");
      return value;
    }

    if (/^(?:\d|\.)/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw Error("Invalid number");
      return value;
    }

    if (/^[a-z]+$/i.test(token)) {
      const name = token.toLowerCase();
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;

      if (take() !== "(") throw Error("Function needs brackets");
      const value = expression(0);
      if (take() !== ")") throw Error("Missing closing bracket");

      const angle = angleMode === "DEG" ? Math.PI / 180 : 1;
      const functions = {
        sin: x => Math.sin(x * angle),
        cos: x => Math.cos(x * angle),
        tan: x => {
          if (Math.abs(Math.cos(x * angle)) < 1e-12)
            throw Error("Undefined tangent");
          return Math.tan(x * angle);
        },
        log: x => {
          if (x <= 0) throw Error("Log requires a positive number");
          return Math.log10(x);
        },
        ln: x => {
          if (x <= 0) throw Error("Ln requires a positive number");
          return Math.log(x);
        },
        sqrt: x => {
          if (x < 0) throw Error("Invalid square root");
          return Math.sqrt(x);
        },
        abs: x => Math.abs(x)
      };

      if (!functions[name]) throw Error("Unknown function");
      return functions[name](value);
    }

    throw Error("Invalid expression");
  }

  function expression(minPrecedence) {
    let left = primary();

    while (true) {
      const op = peek();

      if (op === "!" || op === "%") {
        if (5 < minPrecedence) break;
        take();
        left = op === "!" ? factorial(left) : left / 100;
        continue;
      }

      const precedence = { "+":1, "-":1, "*":2, "/":2, "^":3 }[op];
      if (precedence === undefined || precedence < minPrecedence) break;

      take();
      const right = expression(precedence + (op === "^" ? 0 : 1));

      if (op === "+") left += right;
      if (op === "-") left -= right;
      if (op === "*") left *= right;
      if (op === "/") {
        if (right === 0) throw Error("Cannot divide by zero");
        left /= right;
      }
      if (op === "^") left = Math.pow(left, right);

      if (!Number.isFinite(left)) throw Error("Result is out of range");
    }
    return left;
  }

  const result = expression(0);
  if (pos !== tokens.length) throw Error("Check your expression");
  if (!Number.isFinite(result)) throw Error("Invalid result");
  return result;
}

function setStatus(message) {
  $("status").textContent = message;
}

function preview() {
  const source = $("expression").value;
  if (!source.trim()) {
    $("preview").textContent = "0";
    return;
  }
  try {
    $("preview").textContent = format(calculateExpression(source));
  } catch {
    $("preview").textContent = "—";
  }
}

function showResult(value) {
  currentResult = value;
  $("result").textContent = format(value);
}

function renderHistory() {
  const list = $("historyList");
  list.innerHTML = "";

  if (!history.length) {
    list.innerHTML = '<p class="empty">No calculations yet.</p>';
    return;
  }

  history.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "history-item";

    const info = document.createElement("div");
    info.style.minWidth = "0";

    const expression = document.createElement("div");
    expression.className = "history-expression";
    expression.textContent = item.expression;

    const answer = document.createElement("div");
    answer.className = "history-answer";
    answer.textContent = "= " + item.result;

    info.append(expression, answer);

    const actions = document.createElement("div");
    actions.className = "history-actions";

    const use = document.createElement("button");
    use.textContent = "Use";
    use.addEventListener("click", () => {
      $("expression").value = item.expression;
      preview();
      $("expression").focus();
    });

    const remove = document.createElement("button");
    remove.textContent = "✕";
    remove.setAttribute("aria-label", "Delete history item");
    remove.addEventListener("click", () => {
      history.splice(index, 1);
      saveHistory();
    });

    actions.append(use, remove);
    row.append(info, actions);
    list.append(row);
  });
}

function saveHistory() {
  store.set("calculate-history", history);
  renderHistory();
}

function doCalculate() {
  const source = $("expression").value.trim();
  if (!source) return setStatus("Enter a calculation first.");

  try {
    const value = calculateExpression(source);
    showResult(value);
    lastAnswer = value;

    history.unshift({
      expression: source,
      result: format(value),
      date: Date.now()
    });
    history = history.slice(0, 100);
    saveHistory();
    setStatus("Calculation completed.");
  } catch (error) {
    setStatus(error.message);
  }
}

function insertText(value) {
  const input = $("expression");
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;

  input.value =
    input.value.slice(0, start) + value + input.value.slice(end);

  const cursor = start + value.length;
  input.focus();
  input.setSelectionRange(cursor, cursor);
  preview();
}

function deleteCharacter() {
  const input = $("expression");
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;

  if (start !== end) {
    input.value = input.value.slice(0, start) + input.value.slice(end);
    input.setSelectionRange(start, start);
  } else if (start > 0) {
    input.value = input.value.slice(0, start - 1) + input.value.slice(start);
    input.setSelectionRange(start - 1, start - 1);
  }
  preview();
}

function playSound() {
  if (!settings.sound) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 550;
    gain.gain.value = 0.025;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.035);
    oscillator.onended = () => context.close();
  } catch {}
}

/* Calculator button actions */
document.querySelectorAll("[data-insert]").forEach(button => {
  button.addEventListener("click", () => {
    playSound();
    insertText(button.dataset.insert);
  });
});

document.querySelectorAll("[data-action]").forEach(button => {
  button.addEventListener("click", () => {
    playSound();
    switch (button.dataset.action) {
      case "clear":
        $("expression").value = "";
        $("result").textContent = "0";
        $("preview").textContent = "0";
        setStatus("Cleared.");
        break;
      case "delete":
        deleteCharacter();
        break;
      case "calculate":
        doCalculate();
        break;
      case "sign":
        insertText("-");
        break;
      case "mc":
        memory = 0;
        setStatus("Memory cleared.");
        break;
      case "mr":
        insertText(String(memory));
        break;
      case "mplus":
        memory += currentResult;
        setStatus("Added to memory.");
        break;
      case "mminus":
        memory -= currentResult;
        setStatus("Subtracted from memory.");
        break;
      case "ans":
        insertText(String(lastAnswer));
        break;
    }
  });
});

$("expression").addEventListener("input", preview);
$("expression").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    doCalculate();
  }
  if (event.key === "Escape") {
    $("expression").value = "";
    preview();
  }
});

$("modeBtn").addEventListener("click", () => {
  scientificMode = !scientificMode;
  $("scientificKeys").hidden = !scientificMode;
  $("modeBtn").textContent = scientificMode ? "SCIENTIFIC" : "STANDARD";
});

$("angleBtn").addEventListener("click", () => {
  angleMode = angleMode === "DEG" ? "RAD" : "DEG";
  $("angleBtn").textContent = angleMode;
  preview();
});

$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("result").textContent);
    setStatus("Result copied.");
  } catch {
    setStatus("Copy is not available in this browser.");
  }
});

function clearHistory() {
  history = [];
  saveHistory();
  setStatus("History cleared.");
}
$("historyClearBtn").addEventListener("click", clearHistory);
$("historyClearBtn2").addEventListener("click", clearHistory);

/* Themes and light appearance */
function applyTheme(theme) {
  document.body.dataset.theme = theme;
  store.set("calculate-theme", theme);
  document.querySelectorAll(".theme").forEach(button => {
    button.classList.toggle("active", button.dataset.theme === theme);
  });
}
document.querySelectorAll(".theme").forEach(button => {
  button.addEventListener("click", () => applyTheme(button.dataset.theme));
});

function applyLightMode() {
  document.body.classList.toggle("light", !!settings.light);
  $("themeToggle").textContent = settings.light ? "☾ Dark" : "☼ Light";
}
$("themeToggle").addEventListener("click", () => {
  settings.light = !settings.light;
  store.set("calculate-settings", settings);
  applyLightMode();
});

/* Settings */
$("settingsBtn").addEventListener("click", () => {
  $("settingsPanel").hidden = false;
  $("settingsPanel").scrollIntoView({ behavior:"smooth" });
});
$("closeSettings").addEventListener("click", () => {
  $("settingsPanel").hidden = true;
});
$("soundSetting").checked = !!settings.sound;
$("precisionSetting").value = String(settings.precision);

$("soundSetting").addEventListener("change", event => {
  settings.sound = event.target.checked;
  store.set("calculate-settings", settings);
});
$("precisionSetting").addEventListener("change", event => {
  settings.precision = Number(event.target.value);
  store.set("calculate-settings", settings);
  preview();
});

/* Unit converter */
const units = {
  length: {
    Meter:1, Kilometer:1000, Centimeter:0.01,
    Millimeter:0.001, Mile:1609.344, Foot:0.3048, Inch:0.0254
  },
  weight: {
    Kilogram:1, Gram:0.001, Milligram:0.000001,
    Pound:0.45359237, Ounce:0.028349523125
  },
  temperature: {
    Celsius:"C", Fahrenheit:"F", Kelvin:"K"
  }
};

function fillUnits() {
  const type = $("unitType").value;
  const names = Object.keys(units[type]);
  $("unitFrom").innerHTML = "";
  $("unitTo").innerHTML = "";
  names.forEach(name => {
    $("unitFrom").add(new Option(name, name));
    $("unitTo").add(new Option(name, name));
  });
  if (names.length > 1) $("unitTo").selectedIndex = 1;
}
$("unitType").addEventListener("change", fillUnits);

function convertTemperature(value, from, to) {
  let celsius = value;
  if (from === "Fahrenheit") celsius = (value - 32) * 5 / 9;
  if (from === "Kelvin") celsius = value - 273.15;
  if (to === "Fahrenheit") return celsius * 9 / 5 + 32;
  if (to === "Kelvin") return celsius + 273.15;
  return celsius;
}

$("convertBtn").addEventListener("click", () => {
  const type = $("unitType").value;
  const value = Number($("unitValue").value);
  const from = $("unitFrom").value;
  const to = $("unitTo").value;

  if (!Number.isFinite(value)) {
    $("unitResult").textContent = "Enter a valid value.";
    return;
  }

  let result;
  if (type === "temperature") {
    result = convertTemperature(value, from, to);
  } else {
    result = value * units[type][from] / units[type][to];
  }
  $("unitResult").textContent = `${format(result)} ${to}`;
});

/* Fraction calculator */
function gcd(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}
$("fractionBtn").addEventListener("click", () => {
  const a = Number($("aNum").value);
  const b = Number($("aDen").value);
  const c = Number($("bNum").value);
  const d = Number($("bDen").value);
  const op = $("fractionOp").value;

  if (![a,b,c,d].every(Number.isFinite) || ![a,b,c,d].every(Number.isInteger)) {
    $("fractionResult").textContent = "Enter whole numbers in all fields.";
    return;
  }
  if (b === 0 || d === 0) {
    $("fractionResult").textContent = "Denominator cannot be zero.";
    return;
  }

  let n, den;
  if (op === "+") { n = a*d + c*b; den = b*d; }
  if (op === "-") { n = a*d - c*b; den = b*d; }
  if (op === "*") { n = a*c; den = b*d; }
  if (op === "/") {
    if (c === 0) {
      $("fractionResult").textContent = "Cannot divide by zero.";
      return;
    }
    n = a*d; den = b*c;
  }

  if (den < 0) { n = -n; den = -den; }
  const divisor = gcd(n, den);
  n /= divisor; den /= divisor;

  $("fractionResult").textContent =
    `${n}/${den}  (${format(n / den)})`;
});

/* PWA install */
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("installBtn").hidden = false;
});

$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) {
    setStatus("Use your browser menu and choose Install app or Add to Home screen.");
    return;
  }
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});

window.addEventListener("appinstalled", () => {
  $("installBtn").hidden = true;
  setStatus("Calculate installed successfully.");
});

/* Start-up */
$("year").textContent = new Date().getFullYear();
applyTheme(store.get("calculate-theme", "midnight"));
applyLightMode();
renderHistory();
fillUnits();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js")
      .then(() => setStatus("Offline support is ready after this page is cached."))
      .catch(() => setStatus("Offline support could not be enabled."));
  });
}
