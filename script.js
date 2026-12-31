/* ==========================================================================
   Calculate v2.1 — Smart Scientific Calculator
   Zero eval() / zero Function() — pure recursive-descent expression engine
   Event delegation + non-blocking startup for instant responsiveness
   ========================================================================== */

(() => {
  "use strict";

  const APP_VERSION = "2.1.0";
  const LIVE_URL = "https://ajeetnova.github.io/Calculator-/";
  const $ = id => document.getElementById(id);

  /* ------------------------------------------------------------------------
     Storage Keys & Defaults
     ------------------------------------------------------------------------ */
  const KEYS = {
    history: "calculate-history",
    settings: "calculate-settings",
    theme: "calculate-theme",
    memory: "calculate-memory",
    lastAnswer: "calculate-last-answer",
    lastExpr: "calculate-last-expr"
  };

  const VALID_THEMES = ["midnight", "ocean", "gold", "emerald", "rose"];
  const VALID_SIZES = ["compact", "normal", "large"];

  const THEME_META_COLORS = {
    midnight: { dark: "#09090f", light: "#f3f1fa" },
    ocean:    { dark: "#07111e", light: "#edf4fb" },
    gold:     { dark: "#0b0a07", light: "#f8f5ec" },
    emerald:  { dark: "#07120d", light: "#edf7f2" },
    rose:     { dark: "#12090e", light: "#fcf1f6" }
  };

  const DEFAULT_SETTINGS = {
    sound: false,
    vibrate: false,
    precision: 8,
    light: false,
    angleMode: "DEG",
    scientific: true,
    separator: false,
    numFormat: "std",
    keypadSize: "normal",
    autoCopy: false,
    saveHistory: true,
    restoreExpr: false,
    wakeLock: false
  };

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* Storage may be unavailable or full */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* Ignore */
      }
    }
  };

  /* ------------------------------------------------------------------------
     State Initialization
     ------------------------------------------------------------------------ */
  const saved = store.get(KEYS.settings, {});
  let settings = {
    sound: Boolean(saved.sound),
    vibrate: Boolean(saved.vibrate),
    precision: [4, 6, 8, 10, 12].includes(Number(saved.precision))
      ? Number(saved.precision)
      : DEFAULT_SETTINGS.precision,
    light: Boolean(saved.light),
    angleMode: saved.angleMode === "RAD" ? "RAD" : "DEG",
    scientific: saved.scientific !== false,
    separator: Boolean(saved.separator),
    numFormat: saved.numFormat === "sci" ? "sci" : "std",
    keypadSize: VALID_SIZES.includes(saved.keypadSize) ? saved.keypadSize : "normal",
    autoCopy: Boolean(saved.autoCopy),
    saveHistory: saved.saveHistory !== false,
    restoreExpr: Boolean(saved.restoreExpr),
    wakeLock: Boolean(saved.wakeLock)
  };

  let currentTheme = VALID_THEMES.includes(store.get(KEYS.theme, "midnight"))
    ? store.get(KEYS.theme, "midnight")
    : "midnight";

  let history = (() => {
    const raw = store.get(KEYS.history, []);
    return Array.isArray(raw) ? raw.filter(item => item && typeof item.expression === "string") : [];
  })();

  let memory = (() => {
    const n = Number(store.get(KEYS.memory, 0));
    return Number.isFinite(n) ? n : 0;
  })();

  let lastAnswer = (() => {
    const n = Number(store.get(KEYS.lastAnswer, 0));
    return Number.isFinite(n) ? n : 0;
  })();

  let currentResult = lastAnswer;
  let lastUnitValue = null;
  let lastFractionDecimal = null;
  let lastPctValue = null;
  let pctMode = "of";
  let secondMode = false;
  let historyQuery = "";
  let installPrompt = null;
  let swRegistration = null;
  let wakeLockSentinel = null;
  let audioCtx = null;
  let toastTimer = null;
  let justCalculated = false;

  /* ------------------------------------------------------------------------
     Number Formatting (Precision, Scientific Notation, Thousands Separator)
     ------------------------------------------------------------------------ */
  function addThousandsCommas(str) {
    if (!settings.separator) return str;
    const match = str.match(/^(-?\d+)(\.\d+)?(e[+-]?\d+)?$/i);
    if (!match) return str;
    const intPart = match[1].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return intPart + (match[2] || "") + (match[3] || "");
  }

  function formatNumber(value, precision = settings.precision, options = {}) {
    if (!Number.isFinite(value)) {
      throw new Error("Result is out of range");
    }
    if (Object.is(value, -0) || Math.abs(value) === 0) {
      return "0";
    }

    const useFormat = options.forceStd ? "std" : settings.numFormat;
    const abs = Math.abs(value);
    const digits = Math.max(0, Math.min(12, Number(precision) || 8));

    let out;
    if (useFormat === "sci" || abs >= 1e15 || abs < 1e-6) {
      const expDigits = Math.min(digits, 8);
      out = value
        .toExponential(expDigits)
        .replace(/(\.\d*?[1-9])0+e/, "$1e")
        .replace(/\.0+e/, "e");
    } else {
      const cleaned = Number(value.toPrecision(12));
      out = cleaned.toFixed(digits).replace(/\.?0+$/, "") || "0";
    }

    return options.noCommas ? out : addThousandsCommas(out);
  }

  function sanitizeForInsert(num) {
    if (!Number.isFinite(num)) return "0";
    const formatted = formatNumber(num, Math.max(settings.precision, 10), { noCommas: true, forceStd: true });
    return num < 0 ? `(${formatted})` : formatted;
  }

  function formatExpressionForDisplay(raw) {
    return raw.replace(/\*/g, "×").replace(/\//g, "÷");
  }

  function formatRelativeTime(timestamp) {
    if (!timestamp) return "";
    const diffSec = Math.floor((Date.now() - timestamp) / 1000);
    if (diffSec < 10) return "Just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    try {
      return new Date(timestamp).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return "";
    }
  }

  /* ------------------------------------------------------------------------
     Safe Recursive-Descent Expression Parser (Zero eval / Zero Function)
     Supports: sin, cos, tan, asin, acos, atan, log, ln, exp, sqrt, cbrt,
     abs, floor, ceil, pi, e, ans, !, %, ^, implicit mult, DEG/RAD
     ------------------------------------------------------------------------ */
  const CONSTANTS = new Set(["pi", "e", "ans"]);
  const FUNCTION_NAMES = new Set([
    "sin", "cos", "tan",
    "asin", "acos", "atan",
    "log", "ln", "exp",
    "sqrt", "cbrt", "abs",
    "floor", "ceil"
  ]);

  function normalizeExpression(source) {
    return source
      .replace(/\s+/g, "")
      .replace(/,/g, "")
      .replace(/[×·]/g, "*")
      .replace(/÷/g, "/")
      .replace(/[−–—]/g, "-")
      .replace(/π/g, "pi")
      .replace(/√/g, "sqrt")
      .replace(/∛/g, "cbrt")
      .replace(/²/g, "^2")
      .replace(/³/g, "^3");
  }

  function tokenizeExpression(text) {
    const raw = text.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z]+|[+\-*/^()%!]/g);
    if (!raw || raw.join("") !== text) {
      throw new Error("Invalid character in expression");
    }

    const isValueToken = t => {
      if (!t) return false;
      const lower = t.toLowerCase();
      return /^(?:\d|\.)/.test(t) || t === ")" || t === "!" || t === "%" || CONSTANTS.has(lower);
    };

    const isStartToken = t => {
      if (!t) return false;
      const lower = t.toLowerCase();
      return t === "(" || /^(?:\d|\.)/.test(t) || CONSTANTS.has(lower) || FUNCTION_NAMES.has(lower);
    };

    const tokens = [];
    for (let i = 0; i < raw.length; i++) {
      const tok = raw[i];
      if (/^[a-zA-Z]+$/.test(tok)) {
        const lower = tok.toLowerCase();
        if (!CONSTANTS.has(lower) && !FUNCTION_NAMES.has(lower)) {
          throw new Error(`Unknown function "${tok}"`);
        }
      }

      if (tokens.length > 0) {
        const prev = tokens[tokens.length - 1];
        const prevLower = prev.toLowerCase();
        const bothNumbers = /^(?:\d|\.)/.test(prev) && /^(?:\d|\.)/.test(tok);
        const fnParen = FUNCTION_NAMES.has(prevLower) && tok === "(";

        if (bothNumbers) {
          throw new Error("Invalid number format");
        }
        if (!fnParen && isValueToken(prev) && isStartToken(tok)) {
          tokens.push("*");
        }
      }
      tokens.push(tok);
    }

    return tokens;
  }

  function factorial(n) {
    if (n < 0 || !Number.isInteger(n)) {
      throw new Error("Factorial requires a non-negative whole number");
    }
    if (n > 170) {
      throw new Error("Factorial overflow (max 170!)");
    }
    let result = 1;
    for (let i = 2; i <= n; i++) result *= i;
    return result;
  }

  function snapZero(value) {
    return Math.abs(value) < 1e-12 ? 0 : value;
  }

  function evaluateExpression(source, angleMode = settings.angleMode) {
    if (typeof source !== "string") throw new Error("Enter a valid expression");
    const text = normalizeExpression(source);
    if (!text) throw new Error("Enter an expression");
    if (text.length > 260) throw new Error("Expression is too long");

    const tokens = tokenizeExpression(text);
    let pos = 0;
    const peek = () => tokens[pos];
    const take = () => tokens[pos++];

    const toRad = angleMode === "DEG" ? Math.PI / 180 : 1;
    const fromRad = angleMode === "DEG" ? 180 / Math.PI : 1;

    const FUNCTIONS = {
      sin: x => snapZero(Math.sin(x * toRad)),
      cos: x => snapZero(Math.cos(x * toRad)),
      tan: x => {
        if (Math.abs(Math.cos(x * toRad)) < 1e-12) throw new Error("Undefined tangent");
        return snapZero(Math.tan(x * toRad));
      },
      asin: x => {
        if (x < -1 || x > 1) throw new Error("asin requires input from −1 to 1");
        return snapZero(Math.asin(x) * fromRad);
      },
      acos: x => {
        if (x < -1 || x > 1) throw new Error("acos requires input from −1 to 1");
        return snapZero(Math.acos(x) * fromRad);
      },
      atan: x => snapZero(Math.atan(x) * fromRad),
      log: x => {
        if (x <= 0) throw new Error("Log requires a positive number");
        return Math.log10(x);
      },
      ln: x => {
        if (x <= 0) throw new Error("Ln requires a positive number");
        return Math.log(x);
      },
      exp: x => {
        const res = Math.exp(x);
        if (!Number.isFinite(res)) throw new Error("Result is out of range");
        return res;
      },
      sqrt: x => {
        if (x < 0) throw new Error("Cannot take √ of a negative number");
        return Math.sqrt(x);
      },
      cbrt: x => snapZero(Math.cbrt(x)),
      abs: x => Math.abs(x),
      floor: x => Math.floor(x),
      ceil: x => Math.ceil(x)
    };

    function parsePrimary() {
      const token = take();
      if (token === undefined) throw new Error("Incomplete expression");

      if (token === "(") {
        if (peek() === ")") throw new Error("Empty brackets");
        const value = parseBinary(1);
        if (take() !== ")") throw new Error("Missing closing bracket");
        return value;
      }

      if (token === ")") throw new Error("Unexpected closing bracket");

      if (/^(?:\d|\.)/.test(token)) {
        const value = Number(token);
        if (!Number.isFinite(value)) throw new Error("Invalid number");
        return value;
      }

      if (/^[a-zA-Z]+$/.test(token)) {
        const name = token.toLowerCase();
        if (name === "pi") return Math.PI;
        if (name === "e") return Math.E;
        if (name === "ans") return lastAnswer;

        const fn = FUNCTIONS[name];
        if (!fn) throw new Error(`Unknown function "${token}"`);
        if (take() !== "(") throw new Error(`Add brackets after ${name}`);
        if (peek() === ")") throw new Error(`Enter a value for ${name}()`);
        const arg = parseBinary(1);
        if (take() !== ")") throw new Error("Missing closing bracket");
        return fn(arg);
      }

      throw new Error("Incomplete expression");
    }

    function parsePostfix() {
      let value = parsePrimary();
      while (peek() === "!" || peek() === "%") {
        const op = take();
        value = op === "!" ? factorial(value) : value / 100;
        if (!Number.isFinite(value)) throw new Error("Result is out of range");
      }
      return value;
    }

    function parsePower() {
      const base = parsePostfix();
      if (peek() === "^") {
        take();
        const exp = parseUnary();
        const out = Math.pow(base, exp);
        if (Number.isNaN(out)) throw new Error("Invalid power operation");
        if (!Number.isFinite(out)) throw new Error("Result is out of range");
        return out;
      }
      return base;
    }

    function parseUnary() {
      if (peek() === "+") {
        take();
        return parseUnary();
      }
      if (peek() === "-") {
        take();
        return -parseUnary();
      }
      return parsePower();
    }

    function parseBinary(minPrec) {
      let left = parseUnary();
      const PRECEDENCE = { "+": 1, "-": 1, "*": 2, "/": 2 };

      while (true) {
        const op = peek();
        const prec = PRECEDENCE[op];
        if (!prec || prec < minPrec) break;
        take();
        const right = parseBinary(prec + 1);

        if (op === "+") left += right;
        else if (op === "-") left -= right;
        else if (op === "*") left *= right;
        else if (op === "/") {
          if (right === 0) throw new Error("Cannot divide by zero");
          left /= right;
        }
        if (!Number.isFinite(left)) throw new Error("Result is out of range");
      }
      return left;
    }

    const result = parseBinary(1);
    if (pos !== tokens.length) {
      throw new Error(tokens[pos] === ")" ? "Unexpected closing bracket" : "Check your expression syntax");
    }
    if (!Number.isFinite(result)) throw new Error("Result is out of range");
    return snapZero(result);
  }

  /* ------------------------------------------------------------------------
     Feedback: Status, Toast, Sound & Haptics
     ------------------------------------------------------------------------ */
  function setStatus(message, isError = false) {
    const el = $("status");
    el.textContent = message;
    el.classList.toggle("is-error", isError);
  }

  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2200);
  }

  function triggerHaptic(ms = 10) {
    if (!settings.vibrate || typeof navigator.vibrate !== "function") return;
    try {
      navigator.vibrate(ms);
    } catch {
      /* Ignore */
    }
  }

  function playTone(kind = "key") {
    triggerHaptic(kind === "equals" ? 18 : 10);
    if (!settings.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const presets = {
        key:    { freq: 540, dur: 0.028, vol: 0.03, type: "sine" },
        op:     { freq: 660, dur: 0.032, vol: 0.03, type: "triangle" },
        equals: { freq: 780, dur: 0.055, vol: 0.04, type: "sine" },
        clear:  { freq: 340, dur: 0.045, vol: 0.035, type: "triangle" },
        error:  { freq: 210, dur: 0.08,  vol: 0.045, type: "sawtooth" }
      };
      const p = presets[kind] || presets.key;

      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, now);
      gain.gain.setValueAtTime(p.vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + p.dur + 0.005);
    } catch {
      /* Audio optional */
    }
  }

  async function copyText(text, label = "Copied") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label}: ${text}`);
      return true;
    } catch {
      const temp = document.createElement("textarea");
      temp.value = text;
      temp.style.position = "fixed";
      temp.style.opacity = "0";
      document.body.append(temp);
      temp.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      temp.remove();
      showToast(ok ? `${label}: ${text}` : "Copy unavailable in this browser");
      return ok;
    }
  }

  /* ------------------------------------------------------------------------
     2nd Mode Toggle (Inverse Scientific Functions)
     ------------------------------------------------------------------------ */
  function applySecondMode() {
    $("secondBtn").classList.toggle("active", secondMode);
    $("secondBtn").setAttribute("aria-pressed", String(secondMode));
    $("secondIndicator").hidden = !secondMode;

    document.querySelectorAll("#scientificKeys [data-alt-insert]").forEach(btn => {
      if (secondMode) {
        btn.textContent = btn.dataset.altLabel;
        btn.dataset.insert = btn.dataset.altInsert;
      } else {
        btn.textContent = btn.dataset.primaryLabel;
        btn.dataset.insert = btn.dataset.primaryInsert;
      }
    });
  }

  /* ------------------------------------------------------------------------
     Display, Preview, Memory & Indicators
     ------------------------------------------------------------------------ */
  function updateIndicators() {
    $("angleBtn").textContent = settings.angleMode;
    $("angleBtn").setAttribute(
      "aria-label",
      `Angle unit: ${settings.angleMode === "DEG" ? "Degrees" : "Radians"}`
    );
    $("angleIndicator").textContent = settings.angleMode;
    $("formatIndicator").hidden = settings.numFormat !== "sci";

    $("degSettingBtn").classList.toggle("active", settings.angleMode === "DEG");
    $("degSettingBtn").setAttribute("aria-pressed", String(settings.angleMode === "DEG"));
    $("radSettingBtn").classList.toggle("active", settings.angleMode === "RAD");
    $("radSettingBtn").setAttribute("aria-pressed", String(settings.angleMode === "RAD"));

    $("fmtStdBtn").classList.toggle("active", settings.numFormat === "std");
    $("fmtStdBtn").setAttribute("aria-pressed", String(settings.numFormat === "std"));
    $("fmtSciBtn").classList.toggle("active", settings.numFormat === "sci");
    $("fmtSciBtn").setAttribute("aria-pressed", String(settings.numFormat === "sci"));

    const memEl = $("memoryIndicator");
    if (memory !== 0) {
      memEl.textContent = `M: ${formatNumber(memory)}`;
      memEl.hidden = false;
    } else {
      memEl.hidden = true;
    }

    document.querySelectorAll('[data-action="mr"], [data-action="mc"]').forEach(btn => {
      btn.classList.toggle("has-memory", memory !== 0);
    });

    const ansEl = $("ansIndicator");
    if (lastAnswer !== 0) {
      ansEl.textContent = `Ans = ${formatNumber(lastAnswer)}`;
      ansEl.hidden = false;
    } else {
      ansEl.hidden = true;
    }
  }

  function persistLastExpr() {
    if (settings.restoreExpr) {
      store.set(KEYS.lastExpr, $("expression").value);
    }
  }

  function updatePreview() {
    const source = $("expression").value;
    persistLastExpr();
    const previewEl = $("preview");
    const labelEl = $("previewLabel");
    $("result").classList.remove("is-error");

    if (!source.trim()) {
      previewEl.textContent = "";
      previewEl.classList.remove("is-error");
      labelEl.textContent = "READY";
      return;
    }

    try {
      const val = evaluateExpression(source);
      previewEl.textContent = `= ${formatNumber(val)}`;
      previewEl.classList.remove("is-error");
      labelEl.textContent = "PREVIEW";
      currentResult = val;
    } catch (err) {
      previewEl.textContent = err.message;
      previewEl.classList.add("is-error");
      labelEl.textContent = "CHECK";
    }
  }

  function showFinalResult(value, animate = true) {
    const resultEl = $("result");
    resultEl.classList.remove("is-error");
    resultEl.textContent = formatNumber(value);
    if (animate) {
      resultEl.classList.remove("pop");
      void resultEl.offsetWidth;
      resultEl.classList.add("pop");
    }
  }

  function performCalculation() {
    const source = $("expression").value.trim();
    if (!source) {
      setStatus("Enter a calculation first.");
      return;
    }

    try {
      const value = evaluateExpression(source);
      currentResult = value;
      lastAnswer = value;
      store.set(KEYS.lastAnswer, lastAnswer);

      const formatted = formatNumber(value);
      showFinalResult(value, true);
      $("previewLabel").textContent = "RESULT";
      $("preview").textContent = formatExpressionForDisplay(source);
      $("preview").classList.remove("is-error");

      if (settings.saveHistory) {
        const top = history[0];
        if (!top || top.expression !== source || top.numericResult !== value || top.angleMode !== settings.angleMode) {
          history.unshift({
            expression: source,
            result: formatted,
            numericResult: value,
            angleMode: settings.angleMode,
            timestamp: Date.now()
          });
          history = history.slice(0, 150);
          saveHistory();
        }
      }

      justCalculated = true;
      updateIndicators();
      updateStorageSummary();
      setStatus("");
      playTone("equals");

      if (settings.autoCopy) {
        copyText(formatted, "Auto-copied");
      }
    } catch (err) {
      const resultEl = $("result");
      resultEl.classList.add("is-error");
      resultEl.textContent = err.message;
      setStatus(err.message, true);
      playTone("error");
    }
  }

  /* ------------------------------------------------------------------------
     Expression Editing & Smart Sign Toggle
     ------------------------------------------------------------------------ */
  function insertAtCursor(text, replaceIfJustCalculated = false) {
    const input = $("expression");
    const isOperator = /^[+\-*/^×÷−!%]$/.test(text) || /^\^[23]$/.test(text) || text === "^(-1)";

    if (justCalculated && !isOperator && replaceIfJustCalculated) {
      input.value = "";
    } else if (justCalculated && isOperator && !input.value.trim()) {
      input.value = sanitizeForInsert(lastAnswer);
    }
    justCalculated = false;

    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);

    const caret = start + text.length;
    if (document.activeElement === input || !window.matchMedia("(pointer: coarse)").matches) {
      input.focus({ preventScroll: true });
    }
    try { input.setSelectionRange(caret, caret); } catch {}
    updatePreview();
  }

  function deleteLastChar() {
    const input = $("expression");
    justCalculated = false;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;

    if (start !== end) {
      input.value = input.value.slice(0, start) + input.value.slice(end);
      try { input.setSelectionRange(start, start); } catch {}
    } else if (start > 0) {
      input.value = input.value.slice(0, start - 1) + input.value.slice(start);
      try { input.setSelectionRange(start - 1, start - 1); } catch {}
    }
    updatePreview();
  }

  function toggleSign() {
    const input = $("expression");
    const value = input.value;

    if (!value.trim()) {
      input.value = justCalculated && lastAnswer !== 0
        ? formatNumber(-lastAnswer, Math.max(settings.precision, 10), { noCommas: true, forceStd: true })
        : "−";
      justCalculated = false;
      updatePreview();
      return;
    }

    justCalculated = false;
    let updated = value.replace(/\([−-](\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)\)$/i, "$1");
    if (updated !== value) {
      input.value = updated;
      updatePreview();
      return;
    }

    if (/^[−-](\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i.test(value.trim())) {
      input.value = value.trim().slice(1);
      updatePreview();
      return;
    }
    if (/^(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i.test(value.trim())) {
      input.value = "−" + value.trim();
      updatePreview();
      return;
    }

    const opMatch = value.match(/^(.*?)([+−-])(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i);
    if (opMatch && opMatch[1].length > 0 && !/[(*÷×^+-−]$/.test(opMatch[1])) {
      input.value = opMatch[1] + (opMatch[2] === "+" ? "−" : "+") + opMatch[3];
      updatePreview();
      return;
    }

    const tailMatch = value.match(/^(.*?)(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i);
    if (tailMatch) {
      input.value = tailMatch[1] + "(−" + tailMatch[2] + ")";
      updatePreview();
      return;
    }

    if (/^[−-]\((.+)\)$/.test(value)) {
      input.value = value.slice(2, -1);
      updatePreview();
      return;
    }

    input.value = `−(${value})`;
    updatePreview();
  }

  function clearAll() {
    $("expression").value = "";
    store.remove(KEYS.lastExpr);
    $("result").textContent = "0";
    $("result").classList.remove("is-error");
    $("preview").textContent = "";
    $("preview").classList.remove("is-error");
    $("previewLabel").textContent = "READY";
    currentResult = 0;
    justCalculated = false;
    setStatus("Cleared.");
    playTone("clear");
  }

  /* ------------------------------------------------------------------------
     Memory Functions
     ------------------------------------------------------------------------ */
  function handleMemory(action) {
    if (action === "mc") {
      memory = 0;
      store.set(KEYS.memory, memory);
      updateIndicators();
      setStatus("Memory cleared.");
      showToast("Memory cleared");
      playTone("clear");
      return;
    }
    if (action === "mr") {
      insertAtCursor(sanitizeForInsert(memory), true);
      setStatus(`Recalled ${formatNumber(memory)} from memory.`);
      playTone("key");
      return;
    }
    if (action === "ans") {
      insertAtCursor(sanitizeForInsert(lastAnswer), true);
      setStatus(`Inserted Ans (${formatNumber(lastAnswer)}).`);
      playTone("key");
      return;
    }

    const expr = $("expression").value.trim();
    let operand = Number.isFinite(currentResult) ? currentResult : 0;
    if (expr) {
      try {
        operand = evaluateExpression(expr);
      } catch {
        setStatus("Fix the expression before updating memory.", true);
        playTone("error");
        return;
      }
    }

    memory = action === "mplus" ? memory + operand : memory - operand;
    if (Math.abs(memory) < 1e-15) memory = 0;
    store.set(KEYS.memory, memory);
    updateIndicators();
    showToast(`M = ${formatNumber(memory)}`);
    setStatus(`${action === "mplus" ? "Added to" : "Subtracted from"} memory (M = ${formatNumber(memory)}).`);
    playTone("op");
  }

  /* ------------------------------------------------------------------------
     History (Search, Export .txt, Reuse, Delete, Clear)
     ------------------------------------------------------------------------ */
  function saveHistory() {
    store.set(KEYS.history, history);
    renderHistory();
    updateStorageSummary();
  }

  function updateHistoryBadges() {
    const count = history.length;
    const badge = $("historyBadge");
    const mobBadge = $("mobileHistoryBadge");
    if (count > 0) {
      const label = count > 99 ? "99+" : String(count);
      badge.textContent = label;
      mobBadge.textContent = label;
      badge.hidden = false;
      mobBadge.hidden = false;
    } else {
      badge.hidden = true;
      mobBadge.hidden = true;
    }
    $("historyClearBtn").disabled = count === 0;
    $("historyExportBtn").disabled = count === 0;
    $("historyClearBtn").style.opacity = count === 0 ? "0.45" : "1";
    $("historyExportBtn").style.opacity = count === 0 ? "0.45" : "1";
  }

  function renderHistory() {
    const list = $("historyList");
    list.textContent = "";
    updateHistoryBadges();

    const q = historyQuery.trim().toLowerCase();
    const filtered = q
      ? history
          .map((item, idx) => ({ item, idx }))
          .filter(({ item }) =>
            item.expression.toLowerCase().includes(q) ||
            String(item.result).toLowerCase().includes(q)
          )
      : history.map((item, idx) => ({ item, idx }));

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      const title = document.createElement("strong");
      title.textContent = q ? "No matching entries" : "No calculations yet";
      const desc = document.createElement("p");
      desc.textContent = q
        ? "Try a different number or function name."
        : "Your completed expressions are saved here automatically.";
      empty.append(title, desc);
      list.append(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(({ item, idx }) => {
      const row = document.createElement("div");
      row.className = "history-item";

      const body = document.createElement("button");
      body.type = "button";
      body.className = "history-body";
      body.title = "Reuse this expression";

      const expr = document.createElement("span");
      expr.className = "history-expr";
      expr.textContent = formatExpressionForDisplay(item.expression);

      const res = document.createElement("span");
      res.className = "history-res";
      res.textContent = `= ${Number.isFinite(item.numericResult) ? formatNumber(item.numericResult) : item.result}`;

      const time = document.createElement("span");
      time.className = "history-time";
      time.textContent = `${item.angleMode ? `${item.angleMode} · ` : ""}${formatRelativeTime(item.timestamp)}`;

      body.append(expr, res, time);
      body.addEventListener("click", () => {
        $("expression").value = item.expression;
        justCalculated = false;
        switchView("calculator");
        updatePreview();
        $("expression").focus({ preventScroll: true });
        showToast("Expression loaded");
      });

      const actions = document.createElement("div");
      actions.className = "history-actions";

      const useAns = document.createElement("button");
      useAns.type = "button";
      useAns.className = "hist-btn";
      useAns.title = "Insert result into calculator";
      useAns.textContent = "Ans";
      useAns.addEventListener("click", () => {
        const val = Number.isFinite(item.numericResult) ? item.numericResult : Number(item.result);
        switchView("calculator");
        insertAtCursor(Number.isFinite(val) ? sanitizeForInsert(val) : String(item.result), true);
        showToast("Result inserted");
      });

      const del = document.createElement("button");
      del.type = "button";
      del.className = "hist-btn delete";
      del.title = "Delete entry";
      del.setAttribute("aria-label", "Delete history entry");
      del.textContent = "✕";
      del.addEventListener("click", () => {
        history.splice(idx, 1);
        saveHistory();
      });

      actions.append(useAns, del);
      row.append(body, actions);
      frag.append(row);
    });
    list.append(frag);
  }

  function exportHistory() {
    if (!history.length) {
      showToast("No history to export");
      return;
    }
    const lines = [
      `Calculate v${APP_VERSION} — Calculation History`,
      `Exported: ${new Date().toLocaleString()}`,
      "----------------------------------------",
      ...history.map(item => {
        const ts = item.timestamp ? new Date(item.timestamp).toLocaleString() : "";
        const ans = Number.isFinite(item.numericResult) ? formatNumber(item.numericResult) : item.result;
        return `[${ts}] (${item.angleMode || "DEG"}) ${item.expression} = ${ans}`;
      })
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "calculate-history.txt";
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("History exported (.txt)");
  }

  /* ------------------------------------------------------------------------
     Unit Converter (7 Offline-Accurate Categories)
     ------------------------------------------------------------------------ */
  const UNIT_DEFS = {
    length: {
      Meter:      { factor: 1,        symbol: "m" },
      Kilometer:  { factor: 1000,     symbol: "km" },
      Centimeter: { factor: 0.01,     symbol: "cm" },
      Millimeter: { factor: 0.001,    symbol: "mm" },
      Mile:       { factor: 1609.344, symbol: "mi" },
      Foot:       { factor: 0.3048,   symbol: "ft" },
      Inch:       { factor: 0.0254,   symbol: "in" }
    },
    weight: {
      Kilogram:  { factor: 1,              symbol: "kg" },
      Gram:      { factor: 0.001,          symbol: "g" },
      Milligram: { factor: 0.000001,       symbol: "mg" },
      Pound:     { factor: 0.45359237,     symbol: "lb" },
      Ounce:     { factor: 0.028349523125, symbol: "oz" }
    },
    temperature: {
      Celsius:    { symbol: "°C" },
      Fahrenheit: { symbol: "°F" },
      Kelvin:     { symbol: "K" }
    },
    area: {
      "Square Meter":      { factor: 1,           symbol: "m²" },
      "Square Kilometer":  { factor: 1e6,         symbol: "km²" },
      "Square Centimeter": { factor: 0.0001,      symbol: "cm²" },
      "Square Foot":       { factor: 0.09290304,  symbol: "ft²" },
      "Square Inch":       { factor: 0.00064516,  symbol: "in²" },
      Acre:                { factor: 4046.8564224, symbol: "ac" },
      Hectare:             { factor: 10000,       symbol: "ha" }
    },
    data: {
      Byte:     { factor: 1,         symbol: "B" },
      Kilobyte: { factor: 1024,      symbol: "KB" },
      Megabyte: { factor: 1048576,   symbol: "MB" },
      Gigabyte: { factor: 1073741824, symbol: "GB" },
      Terabyte: { factor: 1099511627776, symbol: "TB" }
    },
    speed: {
      "Meters/sec": { factor: 1,          symbol: "m/s" },
      "Km/hour":    { factor: 1 / 3.6,    symbol: "km/h" },
      "Miles/hour": { factor: 0.44704,    symbol: "mph" },
      Knot:         { factor: 0.514444,   symbol: "kn" }
    },
    time: {
      Second: { factor: 1,      symbol: "s" },
      Minute: { factor: 60,     symbol: "min" },
      Hour:   { factor: 3600,   symbol: "h" },
      Day:    { factor: 86400,  symbol: "d" },
      Week:   { factor: 604800, symbol: "wk" }
    }
  };

  const DEFAULT_PAIRS = {
    length: ["Kilometer", "Meter"],
    weight: ["Kilogram", "Pound"],
    temperature: ["Celsius", "Fahrenheit"],
    area: ["Square Meter", "Square Foot"],
    data: ["Gigabyte", "Megabyte"],
    speed: ["Km/hour", "Miles/hour"],
    time: ["Hour", "Minute"]
  };

  function fillUnitOptions(category) {
    const names = Object.keys(UNIT_DEFS[category]);
    const fromSel = $("unitFrom");
    const toSel = $("unitTo");
    fromSel.textContent = "";
    toSel.textContent = "";

    names.forEach(name => {
      const sym = UNIT_DEFS[category][name].symbol;
      fromSel.add(new Option(`${name} (${sym})`, name));
      toSel.add(new Option(`${name} (${sym})`, name));
    });

    const pair = DEFAULT_PAIRS[category] || [names[0], names[1] || names[0]];
    fromSel.value = pair[0];
    toSel.value = pair[1];
  }

  function convertTemperature(value, from, to) {
    let c = value;
    if (from === "Fahrenheit") c = (value - 32) * (5 / 9);
    else if (from === "Kelvin") c = value - 273.15;

    if (c < -273.15 - 1e-9) {
      throw new Error("Temperature cannot be below absolute zero (−273.15 °C / 0 K)");
    }
    if (to === "Celsius") return c;
    if (to === "Fahrenheit") return c * (9 / 5) + 32;
    return c + 273.15;
  }

  function runUnitConversion() {
    const type = $("unitType").value;
    const raw = $("unitValue").value.trim();
    const from = $("unitFrom").value;
    const to = $("unitTo").value;
    const resultEl = $("unitResult");
    const formulaEl = $("unitFormula");
    const sendBtn = $("sendUnitToCalcBtn");

    if (raw === "") {
      resultEl.textContent = "Enter a value to convert.";
      resultEl.classList.add("is-error");
      formulaEl.textContent = "";
      sendBtn.hidden = true;
      lastUnitValue = null;
      return;
    }

    const value = Number(raw);
    if (!Number.isFinite(value)) {
      resultEl.textContent = "Please enter a valid number.";
      resultEl.classList.add("is-error");
      formulaEl.textContent = "";
      sendBtn.hidden = true;
      lastUnitValue = null;
      return;
    }

    try {
      let converted;
      if (type === "temperature") {
        converted = convertTemperature(value, from, to);
        formulaEl.textContent = `${formatNumber(value)} ${UNIT_DEFS.temperature[from].symbol} = ${formatNumber(converted)} ${UNIT_DEFS.temperature[to].symbol}`;
      } else {
        const fDef = UNIT_DEFS[type][from];
        const tDef = UNIT_DEFS[type][to];
        converted = (value * fDef.factor) / tDef.factor;
        formulaEl.textContent = `1 ${fDef.symbol} = ${formatNumber(fDef.factor / tDef.factor)} ${tDef.symbol}`;
      }
      lastUnitValue = converted;
      resultEl.classList.remove("is-error");
      resultEl.textContent = `${formatNumber(converted)} ${UNIT_DEFS[type][to].symbol}`;
      sendBtn.hidden = false;
    } catch (err) {
      lastUnitValue = null;
      resultEl.classList.add("is-error");
      resultEl.textContent = err.message;
      formulaEl.textContent = "";
      sendBtn.hidden = true;
    }
  }

  /* ------------------------------------------------------------------------
     Fraction Calculator
     ------------------------------------------------------------------------ */
  function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b !== 0) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a || 1;
  }

  function renderFractionVisual(num, den) {
    const container = $("fractionVisual");
    container.textContent = "";

    if (den === 1) {
      const whole = document.createElement("span");
      whole.className = "frac-whole";
      whole.textContent = String(num);
      container.append(whole);
      return;
    }

    const makeStack = (n, d) => {
      const wrap = document.createElement("span");
      wrap.className = "frac-display";
      const top = document.createElement("span");
      top.textContent = String(n);
      const line = document.createElement("span");
      line.className = "frac-line";
      const bot = document.createElement("span");
      bot.textContent = String(d);
      wrap.append(top, line, bot);
      return wrap;
    };

    const absN = Math.abs(num);
    if (absN > den) {
      const whole = document.createElement("span");
      whole.className = "frac-whole";
      whole.textContent = `${num < 0 ? "−" : ""}${Math.floor(absN / den)}`;
      const eq = document.createElement("span");
      eq.style.color = "var(--muted)";
      eq.textContent = "=";
      container.append(whole, makeStack(absN % den, den), eq, makeStack(num, den));
    } else {
      container.append(makeStack(num, den));
    }
  }

  function runFractionCalculation() {
    const rawValues = [$("aNum"), $("aDen"), $("bNum"), $("bDen")].map(el => el.value.trim());
    const resultEl = $("fractionResult");
    const metaEl = $("fractionMeta");
    const visualEl = $("fractionVisual");
    const sendBtn = $("sendFractionToCalcBtn");

    if (rawValues.some(v => v === "")) {
      visualEl.textContent = "";
      resultEl.classList.add("is-error");
      resultEl.textContent = "Enter values in all four fields.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastFractionDecimal = null;
      return;
    }

    const [a, b, c, d] = rawValues.map(Number);
    const op = $("fractionOp").value;

    if (![a, b, c, d].every(n => Number.isFinite(n) && Number.isInteger(n))) {
      visualEl.textContent = "";
      resultEl.classList.add("is-error");
      resultEl.textContent = "Use whole numbers (integers) only.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastFractionDecimal = null;
      return;
    }
    if (b === 0 || d === 0) {
      visualEl.textContent = "";
      resultEl.classList.add("is-error");
      resultEl.textContent = "Denominator cannot be zero.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastFractionDecimal = null;
      return;
    }

    let n = 0;
    let den = 1;
    if (op === "+") { n = a * d + c * b; den = b * d; }
    else if (op === "-") { n = a * d - c * b; den = b * d; }
    else if (op === "*") { n = a * c; den = b * d; }
    else if (op === "/") {
      if (c === 0) {
        visualEl.textContent = "";
        resultEl.classList.add("is-error");
        resultEl.textContent = "Cannot divide by zero.";
        metaEl.textContent = "";
        sendBtn.hidden = true;
        lastFractionDecimal = null;
        return;
      }
      n = a * d;
      den = b * c;
    }

    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(den)) {
      visualEl.textContent = "";
      resultEl.classList.add("is-error");
      resultEl.textContent = "Numbers are too large to simplify accurately.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastFractionDecimal = null;
      return;
    }

    if (den < 0) { n = -n; den = -den; }
    const divisor = gcd(n, den);
    n /= divisor;
    den /= divisor;

    lastFractionDecimal = n / den;
    resultEl.classList.remove("is-error");
    renderFractionVisual(n, den);
    resultEl.textContent = den === 1 ? `${n}` : `${n} / ${den}`;
    const dec = `Decimal: ${formatNumber(lastFractionDecimal)}`;
    metaEl.textContent = Math.abs(n) > den && den !== 1
      ? `Mixed: ${n < 0 ? "−" : ""}${Math.floor(Math.abs(n) / den)} ${Math.abs(n) % den}/${den}  ·  ${dec}`
      : dec;
    sendBtn.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Percent & Discount Tool
     ------------------------------------------------------------------------ */
  function updatePctLabels() {
    if (pctMode === "of") {
      $("pctALabel").textContent = "Percent (%)";
      $("pctMidLabel").textContent = "of";
      $("pctBLabel").textContent = "Value (Y)";
      $("pctOutLabel").textContent = "RESULT";
    } else if (pctMode === "ratio") {
      $("pctALabel").textContent = "Value (X)";
      $("pctMidLabel").textContent = "of";
      $("pctBLabel").textContent = "Total (Y)";
      $("pctOutLabel").textContent = "PERCENTAGE";
    } else {
      $("pctALabel").textContent = "Discount (%)";
      $("pctMidLabel").textContent = "off";
      $("pctBLabel").textContent = "Price";
      $("pctOutLabel").textContent = "FINAL PRICE";
    }
  }

  function runPercentCalculation() {
    const rawA = $("pctA").value.trim();
    const rawB = $("pctB").value.trim();
    const resEl = $("pctResult");
    const metaEl = $("pctMeta");
    const sendBtn = $("sendPctToCalcBtn");

    if (rawA === "" || rawB === "") {
      resEl.classList.add("is-error");
      resEl.textContent = "Enter both values.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastPctValue = null;
      return;
    }

    const a = Number(rawA);
    const b = Number(rawB);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      resEl.classList.add("is-error");
      resEl.textContent = "Enter valid numbers.";
      metaEl.textContent = "";
      sendBtn.hidden = true;
      lastPctValue = null;
      return;
    }

    resEl.classList.remove("is-error");
    if (pctMode === "of") {
      lastPctValue = (a / 100) * b;
      resEl.textContent = formatNumber(lastPctValue);
      metaEl.textContent = `${formatNumber(a)}% × ${formatNumber(b)} = ${formatNumber(lastPctValue)}`;
    } else if (pctMode === "ratio") {
      if (b === 0) {
        resEl.classList.add("is-error");
        resEl.textContent = "Total cannot be zero.";
        metaEl.textContent = "";
        sendBtn.hidden = true;
        lastPctValue = null;
        return;
      }
      lastPctValue = (a / b) * 100;
      resEl.textContent = `${formatNumber(lastPctValue)}%`;
      metaEl.textContent = `${formatNumber(a)} ÷ ${formatNumber(b)} × 100`;
    } else {
      const savedAmt = (a / 100) * b;
      lastPctValue = b - savedAmt;
      resEl.textContent = formatNumber(lastPctValue);
      metaEl.textContent = `You save: ${formatNumber(savedAmt)} (${formatNumber(a)}% off ${formatNumber(b)})`;
    }
    sendBtn.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Wake Lock API (Keep Screen Awake)
     ------------------------------------------------------------------------ */
  async function syncWakeLock() {
    if (!("wakeLock" in navigator)) return;
    if (settings.wakeLock) {
      try {
        if (!wakeLockSentinel) {
          wakeLockSentinel = await navigator.wakeLock.request("screen");
          wakeLockSentinel.addEventListener("release", () => {
            wakeLockSentinel = null;
          });
        }
      } catch {
        /* Browser may refuse wake lock in background */
      }
    } else if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch {}
      wakeLockSentinel = null;
    }
  }

  /* ------------------------------------------------------------------------
     Navigation, Themes, Appearance & Modals
     ------------------------------------------------------------------------ */
  function applyCalcMode() {
    const sci = settings.scientific;
    $("scientificKeys").hidden = !sci;
    $("sciModeBtn").classList.toggle("active", sci);
    $("sciModeBtn").setAttribute("aria-pressed", String(sci));
    $("stdModeBtn").classList.toggle("active", !sci);
    $("stdModeBtn").setAttribute("aria-pressed", String(!sci));
    document.querySelector(".memory-bar").classList.toggle("show-brackets", !sci);
  }

  function applyKeypadSize() {
    document.body.dataset.keypadSize = settings.keypadSize;
    $("keypadSizeSetting").value = settings.keypadSize;
  }

  function switchSideTab(tabName) {
    document.querySelectorAll(".side-tab").forEach(btn => {
      const match = btn.dataset.tab === tabName;
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-selected", String(match));
    });
    document.querySelectorAll(".side-panel").forEach(panel => {
      const match = panel.dataset.panel === tabName;
      panel.hidden = !match;
      panel.classList.toggle("active", match);
    });
  }

  function switchView(viewName) {
    document.querySelector(".workspace").dataset.activeView = viewName;
    document.querySelectorAll(".mobile-tab").forEach(btn => {
      const match = btn.dataset.view === viewName;
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
    if (viewName !== "calculator") switchSideTab(viewName);
  }

  function updateThemeMeta() {
    const meta = $("themeColorMeta");
    if (!meta) return;
    const pal = THEME_META_COLORS[currentTheme] || THEME_META_COLORS.midnight;
    meta.setAttribute("content", settings.light ? pal.light : pal.dark);
  }

  function applyTheme(theme) {
    if (!VALID_THEMES.includes(theme)) theme = "midnight";
    currentTheme = theme;
    document.body.dataset.theme = theme;
    store.set(KEYS.theme, theme);
    document.querySelectorAll("button[data-theme]").forEach(btn => {
      const active = btn.dataset.theme === theme;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    updateThemeMeta();
  }

  function applyAppearance() {
    const light = Boolean(settings.light);
    document.body.classList.toggle("light", light);
    $("appearanceBtn").setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
    $("darkModeBtn").classList.toggle("active", !light);
    $("darkModeBtn").setAttribute("aria-pressed", String(!light));
    $("lightModeBtn").classList.toggle("active", light);
    $("lightModeBtn").setAttribute("aria-pressed", String(light));
    updateThemeMeta();
  }

  function refreshAllNumbers() {
    updateIndicators();
    updatePreview();
    if (!$("result").classList.contains("is-error") && Number.isFinite(currentResult)) {
      showFinalResult(currentResult, false);
    }
    renderHistory();
    runUnitConversion();
    runFractionCalculation();
    runPercentCalculation();
  }

  function saveSettings() {
    store.set(KEYS.settings, settings);
  }

  function openSettings() {
    closeInstallModal();
    updateStorageSummary();
    $("settingsBackdrop").hidden = false;
    $("settingsDrawer").hidden = false;
    $("settingsBtn").setAttribute("aria-expanded", "true");
    $("closeSettingsBtn").focus();
  }

  function closeSettings() {
    $("settingsBackdrop").hidden = true;
    $("settingsDrawer").hidden = true;
    $("settingsBtn").setAttribute("aria-expanded", "false");
  }

  function openInstallModal() {
    closeSettings();
    updateInstallUI();
    $("installBackdrop").hidden = false;
    $("installModal").hidden = false;
    $("closeInstallBtn").focus();
  }

  function closeInstallModal() {
    $("installBackdrop").hidden = true;
    $("installModal").hidden = true;
  }

  function updateStorageSummary() {
    const el = $("storageInfoText");
    if (!el) return;
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("calculate-")) {
          bytes += (k.length + (localStorage.getItem(k) || "").length) * 2;
        }
      }
    } catch {}
    const kb = (bytes / 1024).toFixed(1);
    el.textContent = `v${APP_VERSION} · ${history.length} history · ${kb} KB local`;
  }

  function updateInstallUI() {
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    const badge = $("modalInstallState");
    const actionBtn = $("modalInstallActionBtn");
    const hint = $("modalInstallHint");
    const topLabel = $("installBtnLabel");

    if (standalone) {
      badge.textContent = "Installed on this device";
      actionBtn.hidden = true;
      hint.textContent = "You are already running Calculate in standalone app mode.";
      topLabel.textContent = "App Info";
      $("pwaStatusText").textContent = "Running as an installed app.";
    } else if (installPrompt) {
      badge.textContent = "Ready for 1-click install";
      actionBtn.hidden = false;
      hint.textContent = "Click Install Now to add Calculate directly to your home screen or desktop.";
      topLabel.textContent = "Install App";
      $("pwaStatusText").textContent = "Ready to install on your device for offline use.";
    } else {
      badge.textContent = "Works offline after first visit";
      actionBtn.hidden = true;
      hint.textContent = "Follow the quick steps below for Android, iPhone/iPad, or Desktop.";
      topLabel.textContent = "Install";
      $("pwaStatusText").textContent = "Install Calculate for quick home screen access and offline use.";
    }
  }

  async function triggerNativeInstall() {
    if (!installPrompt) {
      openInstallModal();
      return;
    }
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      showToast("Installing Calculate…");
    }
    installPrompt = null;
    updateInstallUI();
  }

  function syncSettingsControls() {
    $("soundSetting").checked = settings.sound;
    $("vibrateSetting").checked = settings.vibrate;
    $("separatorSetting").checked = settings.separator;
    $("precisionSetting").value = String(settings.precision);
    $("keypadSizeSetting").value = settings.keypadSize;
    $("autoCopySetting").checked = settings.autoCopy;
    $("saveHistorySetting").checked = settings.saveHistory;
    $("restoreExprSetting").checked = settings.restoreExpr;
    $("wakeLockSetting").checked = settings.wakeLock;
  }

  /* ------------------------------------------------------------------------
     Keyboard Visual Flash
     ------------------------------------------------------------------------ */
  function flashKeyForInput(keyLabel) {
    const map = {
      "+": '[data-insert="+"]',
      "-": '[data-insert="−"]',
      "*": '[data-insert="×"]',
      "/": '[data-insert="÷"]',
      Enter: '[data-action="calculate"]',
      "=": '[data-action="calculate"]',
      Backspace: '[data-action="delete"]',
      Escape: '[data-action="clear"]'
    };
    const sel = map[keyLabel] || `[data-insert="${CSS.escape ? CSS.escape(keyLabel) : keyLabel}"]`;
    const btn = document.querySelector(sel);
    if (!btn) return;
    btn.classList.add("is-pressed");
    setTimeout(() => btn.classList.remove("is-pressed"), 100);
  }

  function isTypingInOtherControl(target) {
    if (!target || target === $("expression")) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  /* ------------------------------------------------------------------------
     Delegated Keypad & UI Event Wiring
     ------------------------------------------------------------------------ */
  function handleKeypadClick(event) {
    const btn = event.target.closest("button");
    if (!btn) return;

    if (btn.dataset.insert !== undefined) {
      const val = btn.dataset.insert;
      playTone(/[+−×÷^]/.test(val) ? "op" : "key");
      insertAtCursor(val, true);
      return;
    }

    const action = btn.dataset.action;
    if (!action) return;

    switch (action) {
      case "clear": clearAll(); break;
      case "delete": playTone("key"); deleteLastChar(); break;
      case "calculate": performCalculation(); break;
      case "sign": playTone("key"); toggleSign(); break;
      case "second":
        secondMode = !secondMode;
        playTone("op");
        applySecondMode();
        break;
      case "mc":
      case "mr":
      case "mplus":
      case "mminus":
      case "ans":
        handleMemory(action);
        break;
    }
  }

  function bindEvents() {
    // Fast event delegation across all calculator button groups
    $("scientificKeys").addEventListener("click", handleKeypadClick);
    $("mainKeys").addEventListener("click", handleKeypadClick);
    document.querySelector(".memory-bar").addEventListener("click", handleKeypadClick);

    $("expression").addEventListener("input", () => {
      justCalculated = false;
      updatePreview();
    });

    // Global keyboard support
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        if (!$("installModal").hidden) { event.preventDefault(); closeInstallModal(); return; }
        if (!$("settingsDrawer").hidden) { event.preventDefault(); closeSettings(); return; }
      }
      if (isTypingInOtherControl(event.target)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!$("settingsDrawer").hidden || !$("installModal").hidden) return;

      const exprInput = $("expression");
      const focused = document.activeElement === exprInput;
      const key = event.key;

      if (key === "Enter" || (key === "=" && !focused)) {
        event.preventDefault();
        flashKeyForInput("Enter");
        performCalculation();
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        flashKeyForInput("Escape");
        clearAll();
        return;
      }

      if (!focused) {
        if (key === "Backspace") {
          event.preventDefault();
          flashKeyForInput("Backspace");
          deleteLastChar();
          return;
        }
        if (/^[0-9.()+\-*/^%!]$/.test(key)) {
          event.preventDefault();
          const mapped = key === "*" ? "×" : key === "/" ? "÷" : key === "-" ? "−" : key;
          flashKeyForInput(key);
          playTone(/[+\-*/^]/.test(key) ? "op" : "key");
          insertAtCursor(mapped, true);
        }
      } else if (key === "=") {
        event.preventDefault();
        flashKeyForInput("Enter");
        performCalculation();
      } else if (/^[0-9.()+\-*/^%!]$/.test(key)) {
        flashKeyForInput(key);
      } else if (key === "Backspace") {
        flashKeyForInput("Backspace");
      }
    });

    // Calculator mode toggle
    $("sciModeBtn").addEventListener("click", () => { settings.scientific = true; saveSettings(); applyCalcMode(); });
    $("stdModeBtn").addEventListener("click", () => { settings.scientific = false; saveSettings(); applyCalcMode(); });

    // Angle mode
    const setAngle = mode => {
      settings.angleMode = mode;
      saveSettings();
      updateIndicators();
      updatePreview();
      setStatus(`Angle unit set to ${mode === "DEG" ? "Degrees" : "Radians"}.`);
    };
    $("angleBtn").addEventListener("click", () => setAngle(settings.angleMode === "DEG" ? "RAD" : "DEG"));
    $("degSettingBtn").addEventListener("click", () => setAngle("DEG"));
    $("radSettingBtn").addEventListener("click", () => setAngle("RAD"));

    // Number format (Std / Sci)
    const setFmt = fmt => {
      settings.numFormat = fmt;
      saveSettings();
      refreshAllNumbers();
    };
    $("fmtStdBtn").addEventListener("click", () => setFmt("std"));
    $("fmtSciBtn").addEventListener("click", () => setFmt("sci"));

    // Copy result
    $("copyBtn").addEventListener("click", () => {
      if ($("result").classList.contains("is-error")) {
        showToast("Nothing valid to copy");
        return;
      }
      copyText($("result").textContent, "Copied");
    });

    // History search, clear, export
    $("historySearch").addEventListener("input", event => {
      historyQuery = event.target.value;
      renderHistory();
    });
    $("historyClearBtn").addEventListener("click", () => {
      if (!history.length) return;
      history = [];
      historyQuery = "";
      $("historySearch").value = "";
      saveHistory();
      showToast("History cleared");
    });
    $("historyExportBtn").addEventListener("click", exportHistory);
    $("drawerExportBtn").addEventListener("click", exportHistory);

    // Tabs & mobile nav
    document.querySelectorAll(".side-tab").forEach(btn => {
      btn.addEventListener("click", () => switchSideTab(btn.dataset.tab));
    });
    document.querySelectorAll(".mobile-tab").forEach(btn => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Themes & appearance
    document.querySelectorAll("button[data-theme]").forEach(btn => {
      btn.addEventListener("click", () => {
        applyTheme(btn.dataset.theme);
        showToast(`${btn.dataset.theme.charAt(0).toUpperCase() + btn.dataset.theme.slice(1)} theme applied`);
      });
    });
    const setLight = isLight => { settings.light = isLight; saveSettings(); applyAppearance(); };
    $("appearanceBtn").addEventListener("click", () => setLight(!settings.light));
    $("darkModeBtn").addEventListener("click", () => setLight(false));
    $("lightModeBtn").addEventListener("click", () => setLight(true));

    // Settings drawer & extra settings
    $("settingsBtn").addEventListener("click", openSettings);
    $("closeSettingsBtn").addEventListener("click", closeSettings);
    $("settingsBackdrop").addEventListener("click", closeSettings);

    $("soundSetting").addEventListener("change", e => {
      settings.sound = e.target.checked;
      saveSettings();
      if (settings.sound) playTone("equals");
    });
    $("vibrateSetting").addEventListener("change", e => {
      settings.vibrate = e.target.checked;
      saveSettings();
      if (settings.vibrate) triggerHaptic(20);
    });
    $("separatorSetting").addEventListener("change", e => {
      settings.separator = e.target.checked;
      saveSettings();
      refreshAllNumbers();
    });
    $("precisionSetting").addEventListener("change", e => {
      settings.precision = Number(e.target.value);
      saveSettings();
      refreshAllNumbers();
    });
    $("keypadSizeSetting").addEventListener("change", e => {
      settings.keypadSize = e.target.value;
      saveSettings();
      applyKeypadSize();
    });
    $("autoCopySetting").addEventListener("change", e => {
      settings.autoCopy = e.target.checked;
      saveSettings();
    });
    $("saveHistorySetting").addEventListener("change", e => {
      settings.saveHistory = e.target.checked;
      saveSettings();
    });
    $("restoreExprSetting").addEventListener("change", e => {
      settings.restoreExpr = e.target.checked;
      saveSettings();
      if (settings.restoreExpr) persistLastExpr();
      else store.remove(KEYS.lastExpr);
    });
    $("wakeLockSetting").addEventListener("change", e => {
      settings.wakeLock = e.target.checked;
      saveSettings();
      syncWakeLock();
    });

    $("checkUpdateBtn").addEventListener("click", async () => {
      if (!swRegistration) {
        showToast("Offline service not active yet");
        return;
      }
      try {
        await swRegistration.update();
        showToast(swRegistration.waiting ? "Update ready — refresh page" : `Up to date (v${APP_VERSION})`);
      } catch {
        showToast("Could not check for updates offline");
      }
    });

    $("resetDataBtn").addEventListener("click", () => {
      settings = { ...DEFAULT_SETTINGS };
      memory = 0;
      lastAnswer = 0;
      currentResult = 0;
      secondMode = false;
      store.remove(KEYS.memory);
      store.remove(KEYS.lastAnswer);
      store.remove(KEYS.lastExpr);
      saveSettings();
      syncSettingsControls();
      applyTheme("midnight");
      applyAppearance();
      applyCalcMode();
      applyKeypadSize();
      applySecondMode();
      syncWakeLock();
      clearAll();
      refreshAllNumbers();
      updateStorageSummary();
      showToast("Settings & memory reset");
    });

    // Install & Features modal
    $("installBtn").addEventListener("click", openInstallModal);
    $("drawerInstallBtn").addEventListener("click", openInstallModal);
    $("closeInstallBtn").addEventListener("click", closeInstallModal);
    $("installBackdrop").addEventListener("click", closeInstallModal);
    $("modalInstallActionBtn").addEventListener("click", triggerNativeInstall);

    $("shareAppBtn").addEventListener("click", async () => {
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Calculate — Smart Scientific Calculator",
            text: "Try Calculate — fast, offline-ready scientific calculator with 5 themes, unit converter, fraction & percent tools.",
            url: LIVE_URL
          });
          return;
        } catch {
          /* Fall back to copy link */
        }
      }
      copyText(LIVE_URL, "Link copied");
    });

    // Unit Converter
    $("unitType").addEventListener("change", () => {
      fillUnitOptions($("unitType").value);
      runUnitConversion();
    });
    $("unitValue").addEventListener("input", runUnitConversion);
    $("unitFrom").addEventListener("change", runUnitConversion);
    $("unitTo").addEventListener("change", runUnitConversion);
    $("convertBtn").addEventListener("click", runUnitConversion);
    $("swapUnitsBtn").addEventListener("click", () => {
      const f = $("unitFrom");
      const t = $("unitTo");
      const prev = f.value;
      f.value = t.value;
      t.value = prev;
      runUnitConversion();
    });
    $("sendUnitToCalcBtn").addEventListener("click", () => {
      if (lastUnitValue === null) return;
      switchView("calculator");
      insertAtCursor(sanitizeForInsert(lastUnitValue), true);
      showToast("Converted value inserted");
    });

    // Fraction Calculator
    ["aNum", "aDen", "bNum", "bDen"].forEach(id => $(id).addEventListener("input", runFractionCalculation));
    $("fractionOp").addEventListener("change", runFractionCalculation);
    $("fractionBtn").addEventListener("click", runFractionCalculation);
    $("sendFractionToCalcBtn").addEventListener("click", () => {
      if (lastFractionDecimal === null) return;
      switchView("calculator");
      insertAtCursor(sanitizeForInsert(lastFractionDecimal), true);
      showToast("Fraction decimal inserted");
    });

    // Percent & Discount Tool
    $("pctModeGroup").addEventListener("click", event => {
      const btn = event.target.closest("[data-pct-mode]");
      if (!btn) return;
      pctMode = btn.dataset.pctMode;
      document.querySelectorAll("#pctModeGroup .seg-btn").forEach(b => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      updatePctLabels();
      runPercentCalculation();
    });
    $("pctA").addEventListener("input", runPercentCalculation);
    $("pctB").addEventListener("input", runPercentCalculation);
    $("sendPctToCalcBtn").addEventListener("click", () => {
      if (lastPctValue === null) return;
      switchView("calculator");
      insertAtCursor(sanitizeForInsert(lastPctValue), true);
      showToast("Value inserted");
    });

    // PWA Lifecycle Events
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      installPrompt = event;
      updateInstallUI();
    });
    window.addEventListener("appinstalled", () => {
      installPrompt = null;
      updateInstallUI();
      showToast("Calculate installed!");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && settings.wakeLock) syncWakeLock();
    });
  }

  /* ------------------------------------------------------------------------
     Service Worker Registration
     ------------------------------------------------------------------------ */
  function registerServiceWorker() {
    const isSecure =
      location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1";
    if (!("serviceWorker" in navigator) || !isSecure) return;

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js")
        .then(reg => {
          swRegistration = reg;
          const markReady = () => {
            $("offlineBadge").hidden = false;
            $("modalCacheState").textContent = "Offline Ready";
          };
          if (reg.active) markReady();
          else if (reg.installing) {
            reg.installing.addEventListener("statechange", e => {
              if (e.target.state === "activated") markReady();
            });
          }
          reg.addEventListener("updatefound", () => {
            const next = reg.installing;
            if (!next) return;
            next.addEventListener("statechange", () => {
              if (next.state === "installed" && navigator.serviceWorker.controller) {
                showToast("New version ready — refresh to update");
              }
            });
          });
        })
        .catch(() => {
          $("modalCacheState").textContent = "Online Mode";
        });
    });
  }

  /* ------------------------------------------------------------------------
     Startup
     ------------------------------------------------------------------------ */
  function init() {
    $("year").textContent = String(new Date().getFullYear());
    syncSettingsControls();
    applyTheme(currentTheme);
    applyAppearance();
    applyCalcMode();
    applyKeypadSize();
    applySecondMode();

    if (settings.restoreExpr) {
      const savedExpr = store.get(KEYS.lastExpr, "");
      if (typeof savedExpr === "string" && savedExpr) $("expression").value = savedExpr;
    }

    updateIndicators();
    renderHistory();
    fillUnitOptions("length");
    runUnitConversion();
    runFractionCalculation();
    updatePctLabels();
    runPercentCalculation();
    updatePreview();
    updateStorageSummary();
    updateInstallUI();

    if (settings.wakeLock) syncWakeLock();
    bindEvents();
    registerServiceWorker();
  }

  init();
})();
