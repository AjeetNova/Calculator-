/* ==========================================================================
   Calculate — Smart Scientific Calculator
   Zero eval() / zero Function() — pure recursive-descent expression engine
   ========================================================================== */

(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  /* ------------------------------------------------------------------------
     Storage Helpers & Constants
     ------------------------------------------------------------------------ */
  const KEYS = {
    history: "calculate-history",
    settings: "calculate-settings",
    theme: "calculate-theme",
    memory: "calculate-memory",
    lastAnswer: "calculate-last-answer"
  };

  const VALID_THEMES = ["midnight", "ocean", "gold", "emerald", "rose"];

  const THEME_META_COLORS = {
    midnight: { dark: "#09090f", light: "#f3f1fa" },
    ocean:    { dark: "#07111e", light: "#edf4fb" },
    gold:     { dark: "#0b0a07", light: "#f8f5ec" },
    emerald:  { dark: "#07120d", light: "#edf7f2" },
    rose:     { dark: "#12090e", light: "#fcf1f6" }
  };

  const DEFAULT_SETTINGS = {
    sound: false,
    precision: 8,
    light: false,
    angleMode: "DEG",
    scientific: true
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
        /* Storage may be restricted or full */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* Ignore storage errors */
      }
    }
  };

  /* ------------------------------------------------------------------------
     Application State
     ------------------------------------------------------------------------ */
  const savedSettings = store.get(KEYS.settings, {});
  let settings = {
    sound: Boolean(savedSettings.sound),
    precision: [4, 6, 8, 10, 12].includes(Number(savedSettings.precision))
      ? Number(savedSettings.precision)
      : DEFAULT_SETTINGS.precision,
    light: Boolean(savedSettings.light),
    angleMode: savedSettings.angleMode === "RAD" ? "RAD" : "DEG",
    scientific: savedSettings.scientific !== false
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
  let installPrompt = null;
  let audioCtx = null;
  let toastTimer = null;
  let justCalculated = false;
  let activeTab = "history";

  /* ------------------------------------------------------------------------
     Formatting Helpers
     ------------------------------------------------------------------------ */
  function formatNumber(value, precision = settings.precision) {
    if (!Number.isFinite(value)) {
      throw new Error("Result is out of range");
    }
    if (Object.is(value, -0) || Math.abs(value) === 0) {
      return "0";
    }

    const abs = Math.abs(value);
    const digits = Math.max(0, Math.min(12, Number(precision) || 8));

    // Use scientific notation for extremely small or large magnitudes
    if (abs >= 1e15 || abs < 1e-6) {
      const expDigits = Math.min(digits, 8);
      return value
        .toExponential(expDigits)
        .replace(/(\.\d*?[1-9])0+e/, "$1e")
        .replace(/\.0+e/, "e");
    }

    // Remove IEEE 754 binary floating-point artifacts (e.g. 0.1 + 0.2)
    const cleaned = Number(value.toPrecision(12));
    const fixed = cleaned.toFixed(digits);
    return fixed.replace(/\.?0+$/, "") || "0";
  }

  function formatExpressionForDisplay(raw) {
    return raw
      .replace(/\*/g, "×")
      .replace(/\//g, "÷");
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

  function sanitizeForInsert(num) {
    if (!Number.isFinite(num)) return "0";
    const formatted = formatNumber(num, Math.max(settings.precision, 10));
    return num < 0 ? `(${formatted})` : formatted;
  }

  /* ------------------------------------------------------------------------
     Safe Mathematical Expression Parser (No eval / No Function)
     Supports: + - * / ^ ! % ( ), unary +/-, implicit multiplication,
     pi, e, ans, sin, cos, tan, log, ln, sqrt, abs, DEG/RAD
     ------------------------------------------------------------------------ */
  function normalizeExpression(source) {
    return source
      .replace(/\s+/g, "")
      .replace(/[×·]/g, "*")
      .replace(/÷/g, "/")
      .replace(/[−–—]/g, "-")
      .replace(/π/g, "pi")
      .replace(/√/g, "sqrt")
      .replace(/²/g, "^2");
  }

  function tokenizeExpression(text) {
    const raw = text.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z]+|[+\-*/^()%!]/g);
    if (!raw || raw.join("") !== text) {
      throw new Error("Invalid character in expression");
    }

    const CONSTANTS = new Set(["pi", "e", "ans"]);
    const FUNCTIONS = new Set(["sin", "cos", "tan", "log", "ln", "sqrt", "abs"]);

    const isValueToken = t => {
      if (!t) return false;
      const lower = t.toLowerCase();
      return (
        /^(?:\d|\.)/.test(t) ||
        t === ")" ||
        t === "!" ||
        t === "%" ||
        CONSTANTS.has(lower)
      );
    };

    const isStartToken = t => {
      if (!t) return false;
      const lower = t.toLowerCase();
      return (
        t === "(" ||
        /^(?:\d|\.)/.test(t) ||
        CONSTANTS.has(lower) ||
        FUNCTIONS.has(lower)
      );
    };

    // Validate identifiers and insert implicit multiplication tokens
    const tokens = [];
    for (let i = 0; i < raw.length; i++) {
      const tok = raw[i];
      if (/^[a-zA-Z]+$/.test(tok)) {
        const lower = tok.toLowerCase();
        if (!CONSTANTS.has(lower) && !FUNCTIONS.has(lower)) {
          // Handle concatenated constants like "pie" -> wait, don't guess unknown words
          throw new Error(`Unknown function "${tok}"`);
        }
      }

      if (tokens.length > 0) {
        const prev = tokens[tokens.length - 1];
        const prevLower = prev.toLowerCase();
        const currLower = tok.toLowerCase();

        // Don't insert * between two raw adjacent numbers (would be weird),
        // but DO insert * in cases like 2pi, 2(3), (2)(3), 2sin(30), pi(2), 3!2, 50%2, sin(30)cos(60)
        const bothNumbers = /^(?:\d|\.)/.test(prev) && /^(?:\d|\.)/.test(tok);
        const isFunctionFollowedByParen = FUNCTIONS.has(prevLower) && tok === "(";

        if (!bothNumbers && !isFunctionFollowedByParen && isValueToken(prev) && isStartToken(tok)) {
          tokens.push("*");
        }
        // Reject bare malformed decimal like "1.2.3"
        if (bothNumbers) {
          throw new Error("Invalid number format");
        }
        // Reject bare constant immediately followed by nothing ambiguous
        void currLower;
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
    if (typeof source !== "string") {
      throw new Error("Enter a valid expression");
    }
    const text = normalizeExpression(source);
    if (!text) {
      throw new Error("Enter an expression");
    }
    if (text.length > 260) {
      throw new Error("Expression is too long");
    }

    const tokens = tokenizeExpression(text);
    let pos = 0;

    const peek = () => tokens[pos];
    const take = () => tokens[pos++];
    const factor = angleMode === "DEG" ? Math.PI / 180 : 1;

    const FUNCTIONS = {
      sin: x => snapZero(Math.sin(x * factor)),
      cos: x => snapZero(Math.cos(x * factor)),
      tan: x => {
        const c = Math.cos(x * factor);
        if (Math.abs(c) < 1e-12) {
          throw new Error("Undefined tangent");
        }
        return snapZero(Math.tan(x * factor));
      },
      log: x => {
        if (x <= 0) throw new Error("Log requires a positive number");
        return Math.log10(x);
      },
      ln: x => {
        if (x <= 0) throw new Error("Ln requires a positive number");
        return Math.log(x);
      },
      sqrt: x => {
        if (x < 0) throw new Error("Cannot take √ of a negative number");
        return Math.sqrt(x);
      },
      abs: x => Math.abs(x)
    };

    // Grammar (high to low precedence):
    // primary -> number | constant | func '(' expr ')' | '(' expr ')'
    // postfix -> primary ('!' | '%')*
    // power   -> postfix ('^' unary)?       (right-associative; -2^2 = -(2^2), 2^-3 = 2^(-3))
    // unary   -> ('+' | '-') unary | power
    // expr    -> binary precedence climbing (+, - = 1; *, / = 2)

    function parsePrimary() {
      const token = take();
      if (token === undefined) {
        throw new Error("Incomplete expression");
      }

      if (token === "(") {
        if (peek() === ")") {
          throw new Error("Empty brackets");
        }
        const value = parseBinary(1);
        if (take() !== ")") {
          throw new Error("Missing closing bracket");
        }
        return value;
      }

      if (token === ")") {
        throw new Error("Unexpected closing bracket");
      }

      if (/^(?:\d|\.)/.test(token)) {
        const value = Number(token);
        if (!Number.isFinite(value)) {
          throw new Error("Invalid number");
        }
        return value;
      }

      if (/^[a-zA-Z]+$/.test(token)) {
        const name = token.toLowerCase();
        if (name === "pi") return Math.PI;
        if (name === "e") return Math.E;
        if (name === "ans") return lastAnswer;

        const fn = FUNCTIONS[name];
        if (!fn) {
          throw new Error(`Unknown function "${token}"`);
        }

        if (take() !== "(") {
          throw new Error(`Add brackets after ${name}`);
        }
        if (peek() === ")") {
          throw new Error(`Enter a value for ${name}()`);
        }
        const arg = parseBinary(1);
        if (take() !== ")") {
          throw new Error("Missing closing bracket");
        }
        return fn(arg);
      }

      throw new Error("Incomplete expression");
    }

    function parsePostfix() {
      let value = parsePrimary();
      while (peek() === "!" || peek() === "%") {
        const op = take();
        value = op === "!" ? factorial(value) : value / 100;
        if (!Number.isFinite(value)) {
          throw new Error("Result is out of range");
        }
      }
      return value;
    }

    function parsePower() {
      let base = parsePostfix();
      if (peek() === "^") {
        take();
        const exponent = parseUnary();
        const out = Math.pow(base, exponent);
        if (Number.isNaN(out)) {
          throw new Error("Invalid power operation");
        }
        if (!Number.isFinite(out)) {
          throw new Error("Result is out of range");
        }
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

        if (!Number.isFinite(left)) {
          throw new Error("Result is out of range");
        }
      }
      return left;
    }

    const result = parseBinary(1);
    if (pos !== tokens.length) {
      const leftover = tokens[pos];
      if (leftover === ")") {
        throw new Error("Unexpected closing bracket");
      }
      throw new Error("Check your expression syntax");
    }
    if (!Number.isFinite(result)) {
      throw new Error("Result is out of range");
    }
    return snapZero(result);
  }

  /* ------------------------------------------------------------------------
     Feedback: Status Line, Toast & Audio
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

  function playTone(kind = "key") {
    if (!settings.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }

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
      /* Audio playback is optional */
    }
  }

  /* ------------------------------------------------------------------------
     Calculator Display, Preview & Memory Indicators
     ------------------------------------------------------------------------ */
  function updateIndicators() {
    $("angleBtn").textContent = settings.angleMode;
    $("angleBtn").setAttribute(
      "aria-label",
      `Angle unit: ${settings.angleMode === "DEG" ? "Degrees" : "Radians"}`
    );
    $("angleIndicator").textContent = settings.angleMode;

    $("degSettingBtn").classList.toggle("active", settings.angleMode === "DEG");
    $("degSettingBtn").setAttribute("aria-pressed", String(settings.angleMode === "DEG"));
    $("radSettingBtn").classList.toggle("active", settings.angleMode === "RAD");
    $("radSettingBtn").setAttribute("aria-pressed", String(settings.angleMode === "RAD"));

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

  function updatePreview() {
    const source = $("expression").value;
    const previewEl = $("preview");
    const labelEl = $("previewLabel");
    const resultEl = $("result");

    resultEl.classList.remove("is-error");

    if (!source.trim()) {
      previewEl.textContent = "";
      previewEl.classList.remove("is-error");
      labelEl.textContent = "READY";
      return;
    }

    try {
      const val = evaluateExpression(source);
      const formatted = formatNumber(val);
      previewEl.textContent = `= ${formatted}`;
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

  function showResultError(message) {
    const resultEl = $("result");
    resultEl.classList.add("is-error");
    resultEl.textContent = message;
  }

  function performCalculation() {
    const input = $("expression");
    const source = input.value.trim();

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

      // Avoid duplicating identical consecutive top entry
      const top = history[0];
      if (!top || top.expression !== source || top.result !== formatted || top.angleMode !== settings.angleMode) {
        history.unshift({
          expression: source,
          result: formatted,
          numericResult: value,
          angleMode: settings.angleMode,
          timestamp: Date.now()
        });
        history = history.slice(0, 100);
        saveHistory();
      }

      justCalculated = true;
      updateIndicators();
      setStatus("");
      playTone("equals");
    } catch (err) {
      showResultError(err.message);
      setStatus(err.message, true);
      playTone("error");
    }
  }

  /* ------------------------------------------------------------------------
     Editing Helpers (Insert, Delete, Smart Sign Toggle)
     ------------------------------------------------------------------------ */
  function insertAtCursor(text, replaceIfJustCalculated = false) {
    const input = $("expression");
    const isOperator = /^[+\-*/^×÷−!%]$/.test(text) || text === "^2";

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
    try {
      input.setSelectionRange(caret, caret);
    } catch {
      /* Safe fallback on older browsers */
    }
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
      if (justCalculated && lastAnswer !== 0) {
        const negated = -lastAnswer;
        input.value = formatNumber(negated);
        justCalculated = false;
        updatePreview();
      } else {
        input.value = "−";
        updatePreview();
      }
      return;
    }

    justCalculated = false;
    // Pattern 1: trailing "(-number)" or "(−number)" -> "number"
    let updated = value.replace(/\([−-](\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)\)$/i, "$1");
    if (updated !== value) {
      input.value = updated;
      updatePreview();
      return;
    }

    // Pattern 2: entire expression is a single negative number "-5" -> "5"
    if (/^[−-](\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i.test(value.trim())) {
      input.value = value.trim().slice(1);
      updatePreview();
      return;
    }

    // Pattern 3: entire expression is a single positive number "5" -> "-5"
    if (/^(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i.test(value.trim())) {
      input.value = "−" + value.trim();
      updatePreview();
      return;
    }

    // Pattern 4: ends with "+5" -> "−5" or "−5" -> "+5"
    const opMatch = value.match(/^(.*?)([+−-])(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i);
    if (opMatch && opMatch[1].length > 0 && !/[(*÷×^+-−]$/.test(opMatch[1])) {
      const flipped = opMatch[2] === "+" ? "−" : "+";
      input.value = opMatch[1] + flipped + opMatch[3];
      updatePreview();
      return;
    }

    // Pattern 5: trailing number or constant after ×, ÷, ^, ( -> wrap in (−...)
    const tailMatch = value.match(/^(.*?)(\d*\.?\d+(?:e[+-]?\d+)?|π|e|Ans)$/i);
    if (tailMatch) {
      input.value = tailMatch[1] + "(−" + tailMatch[2] + ")";
      updatePreview();
      return;
    }

    // Pattern 6: ends with "−(" wrap/unwrap
    if (/^[−-]\((.+)\)$/.test(value)) {
      input.value = value.slice(2, -1);
      updatePreview();
      return;
    }

    // Fallback: wrap full expression in negation
    input.value = `−(${value})`;
    updatePreview();
  }

  function clearAll() {
    $("expression").value = "";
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
     Memory Operations (MC, MR, M+, M−, Ans)
     ------------------------------------------------------------------------ */
  function getMemoryOperand() {
    const expr = $("expression").value.trim();
    if (expr) {
      try {
        return evaluateExpression(expr);
      } catch {
        return null;
      }
    }
    return Number.isFinite(currentResult) ? currentResult : 0;
  }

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

    const operand = getMemoryOperand();
    if (operand === null || !Number.isFinite(operand)) {
      setStatus("Fix the expression before updating memory.", true);
      playTone("error");
      return;
    }

    if (action === "mplus") {
      memory += operand;
      setStatus(`Added ${formatNumber(operand)} to memory (M = ${formatNumber(memory)}).`);
      showToast(`M = ${formatNumber(memory)}`);
    } else if (action === "mminus") {
      memory -= operand;
      setStatus(`Subtracted ${formatNumber(operand)} from memory (M = ${formatNumber(memory)}).`);
      showToast(`M = ${formatNumber(memory)}`);
    }

    if (Math.abs(memory) < 1e-15) memory = 0;
    store.set(KEYS.memory, memory);
    updateIndicators();
    playTone("op");
  }

  /* ------------------------------------------------------------------------
     Calculation History
     ------------------------------------------------------------------------ */
  function saveHistory() {
    store.set(KEYS.history, history);
    renderHistory();
  }

  function updateHistoryBadges() {
    const count = history.length;
    const badge = $("historyBadge");
    const mobileBadge = $("mobileHistoryBadge");
    if (count > 0) {
      const label = count > 99 ? "99+" : String(count);
      badge.textContent = label;
      mobileBadge.textContent = label;
      badge.hidden = false;
      mobileBadge.hidden = false;
    } else {
      badge.hidden = true;
      mobileBadge.hidden = true;
    }
    $("historyClearBtn").disabled = count === 0;
    $("historyClearBtn").style.opacity = count === 0 ? "0.45" : "1";
  }

  function renderHistory() {
    const list = $("historyList");
    list.textContent = "";
    updateHistoryBadges();

    if (!history.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";

      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.8");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "9");
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", "M12 7v5l3 2");
      svg.append(circle, path);

      const title = document.createElement("strong");
      title.textContent = "No calculations yet";
      const desc = document.createElement("p");
      desc.textContent = "Your completed expressions are saved here automatically.";
      empty.append(svg, title, desc);
      list.append(empty);
      return;
    }

    history.forEach((item, index) => {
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
      const displayVal = Number.isFinite(item.numericResult)
        ? formatNumber(item.numericResult)
        : item.result;
      res.textContent = `= ${displayVal}`;

      const time = document.createElement("span");
      time.className = "history-time";
      const modeLabel = item.angleMode ? `${item.angleMode} · ` : "";
      time.textContent = `${modeLabel}${formatRelativeTime(item.timestamp)}`;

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
      useAns.setAttribute("aria-label", "Insert result into calculator");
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
      del.title = "Delete this entry";
      del.setAttribute("aria-label", "Delete history entry");
      del.textContent = "✕";
      del.addEventListener("click", () => {
        history.splice(index, 1);
        saveHistory();
        setStatus("History entry deleted.");
      });

      actions.append(useAns, del);
      row.append(body, actions);
      list.append(row);
    });
  }

  /* ------------------------------------------------------------------------
     Mode, Tabs & Mobile View Switching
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

  function switchSideTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll(".side-tab").forEach(btn => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });
    document.querySelectorAll(".side-panel").forEach(panel => {
      const isMatch = panel.dataset.panel === tabName;
      panel.hidden = !isMatch;
      panel.classList.toggle("active", isMatch);
    });
  }

  function switchView(viewName) {
    const workspace = document.querySelector(".workspace");
    workspace.dataset.activeView = viewName;

    document.querySelectorAll(".mobile-tab").forEach(btn => {
      const isMatch = btn.dataset.view === viewName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });

    if (viewName !== "calculator") {
      switchSideTab(viewName);
    }
  }

  /* ------------------------------------------------------------------------
     Themes, Appearance & Settings Drawer
     ------------------------------------------------------------------------ */
  function updateThemeMeta() {
    const meta = $("themeColorMeta");
    if (!meta) return;
    const palette = THEME_META_COLORS[currentTheme] || THEME_META_COLORS.midnight;
    meta.setAttribute("content", settings.light ? palette.light : palette.dark);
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
    $("appearanceBtn").setAttribute("title", light ? "Switch to dark mode" : "Switch to light mode");

    $("darkModeBtn").classList.toggle("active", !light);
    $("darkModeBtn").setAttribute("aria-pressed", String(!light));
    $("lightModeBtn").classList.toggle("active", light);
    $("lightModeBtn").setAttribute("aria-pressed", String(light));

    updateThemeMeta();
  }

  function saveSettings() {
    store.set(KEYS.settings, settings);
  }

  function openSettings() {
    $("settingsBackdrop").hidden = false;
    $("settingsDrawer").hidden = false;
    $("settingsBtn").setAttribute("aria-expanded", "true");
    $("closeSettingsBtn").focus();
  }

  function closeSettings() {
    $("settingsBackdrop").hidden = true;
    $("settingsDrawer").hidden = true;
    $("settingsBtn").setAttribute("aria-expanded", "false");
    $("settingsBtn").focus();
  }

  /* ------------------------------------------------------------------------
     Unit Converter (Exact NIST Conversion Factors)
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
    }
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

    if (category === "length") {
      fromSel.value = "Kilometer";
      toSel.value = "Meter";
    } else if (category === "weight") {
      fromSel.value = "Kilogram";
      toSel.value = "Pound";
    } else {
      fromSel.value = "Celsius";
      toSel.value = "Fahrenheit";
    }
  }

  function convertTemperature(value, from, to) {
    let celsius = value;
    if (from === "Fahrenheit") celsius = (value - 32) * (5 / 9);
    else if (from === "Kelvin") celsius = value - 273.15;

    if (celsius < -273.15 - 1e-9) {
      throw new Error("Temperature cannot be below absolute zero (−273.15 °C / 0 K)");
    }

    if (to === "Celsius") return celsius;
    if (to === "Fahrenheit") return celsius * (9 / 5) + 32;
    return celsius + 273.15;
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
        const fromDef = UNIT_DEFS[type][from];
        const toDef = UNIT_DEFS[type][to];
        converted = (value * fromDef.factor) / toDef.factor;
        const unitRatio = fromDef.factor / toDef.factor;
        formulaEl.textContent = `1 ${fromDef.symbol} = ${formatNumber(unitRatio)} ${toDef.symbol}`;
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
     Fraction Calculator (Auto-simplify with GCD, Mixed + Decimal Output)
     ------------------------------------------------------------------------ */
  function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b !== 0) {
      const temp = b;
      b = a % b;
      a = temp;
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

    const createStack = (n, d) => {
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
      const sign = num < 0 ? "−" : "";
      const wholePart = Math.floor(absN / den);
      const rem = absN % den;

      const whole = document.createElement("span");
      whole.className = "frac-whole";
      whole.textContent = `${sign}${wholePart}`;

      const eq = document.createElement("span");
      eq.style.color = "var(--muted)";
      eq.textContent = "=";

      container.append(whole, createStack(rem, den), eq, createStack(num, den));
    } else {
      container.append(createStack(num, den));
    }
  }

  function runFractionCalculation() {
    const rawValues = [
      $("aNum").value.trim(),
      $("aDen").value.trim(),
      $("bNum").value.trim(),
      $("bDen").value.trim()
    ];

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
    if (op === "+") {
      n = a * d + c * b;
      den = b * d;
    } else if (op === "-") {
      n = a * d - c * b;
      den = b * d;
    } else if (op === "*") {
      n = a * c;
      den = b * d;
    } else if (op === "/") {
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

    if (den < 0) {
      n = -n;
      den = -den;
    }

    const divisor = gcd(n, den);
    n /= divisor;
    den /= divisor;

    const decimal = n / den;
    lastFractionDecimal = decimal;

    resultEl.classList.remove("is-error");
    renderFractionVisual(n, den);
    resultEl.textContent = den === 1 ? `${n}` : `${n} / ${den}`;

    const decText = `Decimal: ${formatNumber(decimal)}`;
    if (Math.abs(n) > den && den !== 1) {
      const sign = n < 0 ? "−" : "";
      const whole = Math.floor(Math.abs(n) / den);
      const rem = Math.abs(n) % den;
      metaEl.textContent = `Mixed: ${sign}${whole} ${rem}/${den}  ·  ${decText}`;
    } else {
      metaEl.textContent = decText;
    }

    sendBtn.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Keyboard Support & Visual Key Press Flash
     ------------------------------------------------------------------------ */
  function flashKeyForInput(keyLabel) {
    const selectorMap = {
      "+": '[data-insert="+"]',
      "-": '[data-insert="−"]',
      "*": '[data-insert="×"]',
      "/": '[data-insert="÷"]',
      Enter: '[data-action="calculate"]',
      "=": '[data-action="calculate"]',
      Backspace: '[data-action="delete"]',
      Escape: '[data-action="clear"]'
    };
    const sel = selectorMap[keyLabel] || `[data-insert="${CSS.escape ? CSS.escape(keyLabel) : keyLabel}"]`;
    const btn = document.querySelector(sel);
    if (!btn) return;
    btn.classList.add("is-pressed");
    setTimeout(() => btn.classList.remove("is-pressed"), 110);
  }

  function isTypingInOtherControl(target) {
    if (!target || target === $("expression")) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  /* ------------------------------------------------------------------------
     Event Wiring
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Keypad insert buttons
    document.querySelectorAll("[data-insert]").forEach(btn => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.insert;
        playTone(/[+−×÷^]/.test(val) ? "op" : "key");
        insertAtCursor(val, true);
      });
    });

    // Keypad action buttons
    document.querySelectorAll("[data-action]").forEach(btn => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.action;
        switch (action) {
          case "clear":
            clearAll();
            break;
          case "delete":
            playTone("key");
            deleteLastChar();
            break;
          case "calculate":
            performCalculation();
            break;
          case "sign":
            playTone("key");
            toggleSign();
            break;
          case "mc":
          case "mr":
          case "mplus":
          case "mminus":
          case "ans":
            handleMemory(action);
            break;
        }
      });
    });

    // Expression direct typing
    $("expression").addEventListener("input", () => {
      justCalculated = false;
      updatePreview();
    });

    // Global smart keyboard support
    document.addEventListener("keydown", event => {
      // Escape closes settings drawer first
      if (event.key === "Escape" && !$("settingsDrawer").hidden) {
        event.preventDefault();
        closeSettings();
        return;
      }

      // Do not hijack keys when interacting with other inputs/selects or modifiers
      if (isTypingInOtherControl(event.target)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!$("settingsDrawer").hidden) return;

      const exprInput = $("expression");
      const isFocusedOnExpr = document.activeElement === exprInput;
      const key = event.key;

      if (key === "Enter" || (key === "=" && !isFocusedOnExpr)) {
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

      if (!isFocusedOnExpr) {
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
      } else {
        if (key === "=") {
          event.preventDefault();
          flashKeyForInput("Enter");
          performCalculation();
        } else if (/^[0-9.()+\-*/^%!]$/.test(key)) {
          flashKeyForInput(key);
        } else if (key === "Backspace") {
          flashKeyForInput("Backspace");
        }
      }
    });

    // Mode toggle (Scientific / Standard)
    $("sciModeBtn").addEventListener("click", () => {
      settings.scientific = true;
      saveSettings();
      applyCalcMode();
    });
    $("stdModeBtn").addEventListener("click", () => {
      settings.scientific = false;
      saveSettings();
      applyCalcMode();
    });

    // Angle mode toggle
    const setAngleMode = mode => {
      settings.angleMode = mode;
      saveSettings();
      updateIndicators();
      updatePreview();
      setStatus(`Angle unit set to ${mode === "DEG" ? "Degrees" : "Radians"}.`);
    };
    $("angleBtn").addEventListener("click", () => {
      setAngleMode(settings.angleMode === "DEG" ? "RAD" : "DEG");
    });
    $("degSettingBtn").addEventListener("click", () => setAngleMode("DEG"));
    $("radSettingBtn").addEventListener("click", () => setAngleMode("RAD"));

    // Copy Result
    $("copyBtn").addEventListener("click", async () => {
      const text = $("result").textContent;
      if ($("result").classList.contains("is-error")) {
        showToast("Nothing valid to copy");
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        showToast(`Copied ${text}`);
        setStatus("Result copied to clipboard.");
      } catch {
        // Fallback for non-secure contexts
        const temp = document.createElement("textarea");
        temp.value = text;
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.append(temp);
        temp.select();
        try {
          document.execCommand("copy");
          showToast(`Copied ${text}`);
        } catch {
          showToast("Copy unavailable in this browser");
        }
        temp.remove();
      }
    });

    // History clear
    $("historyClearBtn").addEventListener("click", () => {
      if (!history.length) return;
      history = [];
      saveHistory();
      showToast("History cleared");
      setStatus("History cleared.");
    });

    // Desktop side tabs
    document.querySelectorAll(".side-tab").forEach(btn => {
      btn.addEventListener("click", () => switchSideTab(btn.dataset.tab));
    });

    // Mobile view tabs
    document.querySelectorAll(".mobile-tab").forEach(btn => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Themes (header dots + settings swatch cards)
    document.querySelectorAll("button[data-theme]").forEach(btn => {
      btn.addEventListener("click", () => {
        applyTheme(btn.dataset.theme);
        showToast(`${btn.dataset.theme.charAt(0).toUpperCase() + btn.dataset.theme.slice(1)} theme applied`);
      });
    });

    // Light / Dark appearance
    const setLightMode = isLight => {
      settings.light = isLight;
      saveSettings();
      applyAppearance();
    };
    $("appearanceBtn").addEventListener("click", () => setLightMode(!settings.light));
    $("darkModeBtn").addEventListener("click", () => setLightMode(false));
    $("lightModeBtn").addEventListener("click", () => setLightMode(true));

    // Settings drawer
    $("settingsBtn").addEventListener("click", openSettings);
    $("closeSettingsBtn").addEventListener("click", closeSettings);
    $("settingsBackdrop").addEventListener("click", closeSettings);

    $("soundSetting").addEventListener("change", event => {
      settings.sound = event.target.checked;
      saveSettings();
      if (settings.sound) playTone("equals");
    });

    $("precisionSetting").addEventListener("change", event => {
      settings.precision = Number(event.target.value);
      saveSettings();
      updateIndicators();
      updatePreview();
      if (!$("result").classList.contains("is-error") && Number.isFinite(currentResult)) {
        showFinalResult(currentResult, false);
      }
      renderHistory();
      runUnitConversion();
      runFractionCalculation();
    });

    $("resetDataBtn").addEventListener("click", () => {
      settings = { ...DEFAULT_SETTINGS };
      memory = 0;
      lastAnswer = 0;
      currentResult = 0;
      store.remove(KEYS.memory);
      store.remove(KEYS.lastAnswer);
      saveSettings();
      applyTheme("midnight");
      applyAppearance();
      applyCalcMode();
      $("soundSetting").checked = settings.sound;
      $("precisionSetting").value = String(settings.precision);
      updateIndicators();
      clearAll();
      renderHistory();
      runUnitConversion();
      runFractionCalculation();
      showToast("Settings & memory reset");
    });

    // Unit Converter
    document.querySelectorAll("#unitCategoryGroup .seg-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.category;
        document.querySelectorAll("#unitCategoryGroup .seg-btn").forEach(b => {
          const active = b.dataset.category === cat;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        $("unitType").value = cat;
        fillUnitOptions(cat);
        runUnitConversion();
      });
    });
    $("unitType").addEventListener("change", () => {
      fillUnitOptions($("unitType").value);
      runUnitConversion();
    });
    $("unitValue").addEventListener("input", runUnitConversion);
    $("unitFrom").addEventListener("change", runUnitConversion);
    $("unitTo").addEventListener("change", runUnitConversion);
    $("convertBtn").addEventListener("click", runUnitConversion);
    $("swapUnitsBtn").addEventListener("click", () => {
      const fromSel = $("unitFrom");
      const toSel = $("unitTo");
      const prevFrom = fromSel.value;
      fromSel.value = toSel.value;
      toSel.value = prevFrom;
      runUnitConversion();
    });
    $("sendUnitToCalcBtn").addEventListener("click", () => {
      if (lastUnitValue === null) return;
      switchView("calculator");
      insertAtCursor(sanitizeForInsert(lastUnitValue), true);
      showToast("Converted value inserted");
    });

    // Fraction Calculator
    ["aNum", "aDen", "bNum", "bDen"].forEach(id => {
      $(id).addEventListener("input", runFractionCalculation);
    });
    $("fractionOp").addEventListener("change", runFractionCalculation);
    $("fractionBtn").addEventListener("click", runFractionCalculation);
    $("sendFractionToCalcBtn").addEventListener("click", () => {
      if (lastFractionDecimal === null) return;
      switchView("calculator");
      insertAtCursor(sanitizeForInsert(lastFractionDecimal), true);
      showToast("Fraction decimal inserted");
    });

    // PWA Install Prompt
    const triggerInstall = async () => {
      if (!installPrompt) {
        showToast("Use your browser menu to Install App");
        return;
      }
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        $("pwaStatusText").textContent = "Installing Calculate on your device…";
      }
      installPrompt = null;
      $("installBtn").hidden = true;
      $("drawerInstallBtn").hidden = true;
    };

    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      installPrompt = event;
      $("installBtn").hidden = false;
      $("drawerInstallBtn").hidden = false;
      $("pwaStatusText").textContent = "Ready to install on your home screen for offline use.";
    });

    $("installBtn").addEventListener("click", triggerInstall);
    $("drawerInstallBtn").addEventListener("click", triggerInstall);

    window.addEventListener("appinstalled", () => {
      installPrompt = null;
      $("installBtn").hidden = true;
      $("drawerInstallBtn").hidden = true;
      $("pwaStatusText").textContent = "Calculate is installed on this device.";
      showToast("Calculate installed!");
    });
  }

  /* ------------------------------------------------------------------------
     Service Worker Registration (HTTPS & Localhost)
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
          const markReady = () => {
            $("offlineBadge").hidden = false;
          };
          if (reg.active) {
            markReady();
          } else if (reg.installing) {
            reg.installing.addEventListener("statechange", e => {
              if (e.target.state === "activated") markReady();
            });
          }
          // Keep service worker updated cleanly
          reg.addEventListener("updatefound", () => {
            const next = reg.installing;
            if (!next) return;
            next.addEventListener("statechange", () => {
              if (next.state === "installed" && navigator.serviceWorker.controller) {
                showToast("App updated — refresh for latest version");
              }
            });
          });
        })
        .catch(() => {
          /* Offline caching unavailable in this environment */
        });
    });
  }

  /* ------------------------------------------------------------------------
     Startup Initialization
     ------------------------------------------------------------------------ */
  function init() {
    $("year").textContent = String(new Date().getFullYear());
    $("soundSetting").checked = settings.sound;
    $("precisionSetting").value = String(settings.precision);

    applyTheme(currentTheme);
    applyAppearance();
    applyCalcMode();
    updateIndicators();
    renderHistory();

    fillUnitOptions("length");
    runUnitConversion();
    runFractionCalculation();
    updatePreview();

    if (window.matchMedia("(display-mode: standalone)").matches) {
      $("pwaStatusText").textContent = "Running as an installed app.";
    }

    bindEvents();
    registerServiceWorker();
    void activeTab;
  }

  init();
})();
