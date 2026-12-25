
"use strict";

const expressionDisplay = document.getElementById("expression");
const resultDisplay = document.getElementById("result");
const scientificGrid = document.getElementById("scientificGrid");

let expression = "";
let lastResult = 0;
let justCalculated = false;
let isScientific = false;
let angleMode = "DEG";

let history = [];

const $ = (id) => document.getElementById(id);

function updateDisplay() {
  expressionDisplay.textContent = expression || "Ready to calculate";
}

function formatNumber(value) {
  if (!Number.isFinite(value)) {
    throw new Error("Invalid result");
  }

  if (Object.is(value, -0)) value = 0;

  return Number(value.toPrecision(12)).toString();
}

function insert(value) {
  if (justCalculated) {
    if (/^[0-9.]$/.test(value)) {
      expression = "";
    }
    justCalculated = false;
  }

  if (expression.length > 250) return;

  expression += value;
  updateDisplay();
  preview();
}

function clearAll() {
  expression = "";
  resultDisplay.textContent = "0";
  expressionDisplay.textContent = "Ready to calculate";
  justCalculated = false;
}

function deleteLast() {
  if (justCalculated) {
    clearAll();
    return;
  }

  const functions = [
    "sqrt(", "sin(", "cos(", "tan(",
    "log(", "abs(", "ln("
  ];

  const match = functions.find(fn => expression.endsWith(fn));

  if (match) {
    expression = expression.slice(0, -match.length);
  } else {
    expression = expression.slice(0, -1);
  }

  updateDisplay();
  preview();
}

function tokenize(input) {
  const tokens = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?|([a-zA-Z]+)|(.))/y;

  let position = 0;

  while (position < input.length) {
    pattern.lastIndex = position;
    const match = pattern.exec(input);

    if (!match) throw new Error("Invalid expression");

    position = pattern.lastIndex;

    if (match[1] !== undefined) {
      const number = Number(match[1] + (match[2] ? "e" + match[2] : ""));

      if (!Number.isFinite(number)) {
        throw new Error("Invalid number");
      }

      tokens.push({ type: "number", value: number });
    } else if (match[3]) {
      tokens.push({ type: "name", value: match[3] });
    } else {
      const symbol = match[4];

      if ("+-*/%^!()".includes(symbol)) {
        tokens.push({ type: "symbol", value: symbol });
      } else {
        throw new Error("Invalid character");
      }
    }
  }

  return tokens;
}

function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error("Factorial requires an integer from 0 to 170");
  }

  let answer = 1;

  for (let i = 2; i <= n; i++) {
    answer *= i;
  }

  return answer;
}

function calculate(input) {
  if (!input || input.length > 250) {
    throw new Error("Invalid expression");
  }

  const tokens = tokenize(input);
  let index = 0;

  function peek(value) {
    return tokens[index]?.value === value;
  }

  function take() {
    return tokens[index++];
  }

  function checked(value) {
    if (!Number.isFinite(value)) {
      throw new Error("Math error");
    }
    return value;
  }

  function primary() {
    const token = take();

    if (!token) throw new Error("Incomplete expression");

    if (token.type === "number") return token.value;

    if (token.value === "(") {
      const value = additive();

      if (!peek(")")) throw new Error("Missing )");

      take();
      return value;
    }

    if (token.type === "name") {
      const name = token.value.toLowerCase();

      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;

      if (!peek("(")) throw new Error("Function requires parentheses");

      take();
      const value = additive();

      if (!peek(")")) throw new Error("Missing )");

      take();

      const radians = angleMode === "DEG"
        ? value * Math.PI / 180
        : value;

      switch (name) {
        case "sqrt": return checked(Math.sqrt(value));
        case "sin": return checked(Math.sin(radians));
        case "cos": return checked(Math.cos(radians));
        case "tan":
          if (Math.abs(Math.cos(radians)) < 1e-12) {
            throw new Error("Undefined tangent");
          }
          return checked(Math.tan(radians));
        case "log": return checked(Math.log10(value));
        case "ln": return checked(Math.log(value));
        case "abs": return Math.abs(value);
        default: throw new Error("Unknown function");
      }
    }

    throw new Error("Unexpected input");
  }

  function postfix() {
    let value = primary();

    while (peek("!")) {
      take();
      value = factorial(value);
    }

    return value;
  }

  function power() {
    let value = postfix();

    if (peek("^")) {
      take();
      value = checked(Math.pow(value, unary()));
    }

    return value;
  }

  function unary() {
    if (peek("+")) {
      take();
      return unary();
    }

    if (peek("-")) {
      take();
      return -unary();
    }

    return power();
  }

  function multiplicative() {
    let value = unary();

    while (["*", "/", "%"].some(peek)) {
      const operator = take().value;
      const right = unary();

      if (operator === "*") value *= right;

      if (operator === "/") {
        if (right === 0) throw new Error("Cannot divide by zero");
        value /= right;
      }

      if (operator === "%") {
        if (right === 0) throw new Error("Cannot divide by zero");
        value %= right;
      }

      checked(value);
    }

    return value;
  }

  function additive() {
    let value = multiplicative();

    while (peek("+") || peek("-")) {
      const operator = take().value;
      const right = multiplicative();

      value = operator === "+"
        ? value + right
        : value - right;

      checked(value);
    }

    return value;
  }

  const result = additive();

  if (index !== tokens.length) {
    throw new Error("Unexpected operator");
  }

  return checked(result);
}

function preview() {
  if (!expression) {
    resultDisplay.textContent = "0";
    return;
  }

  try {
    const value = calculate(expression);
    resultDisplay.textContent = formatNumber(value);
  } catch {
    resultDisplay.textContent = "—";
  }
}

function calculateResult() {
  try {
    const result = calculate(expression);
    const formatted = formatNumber(result);

    history.unshift({
      expression,
      result: formatted
    });

    history = history.slice(0, 50);

    lastResult = result;
    resultDisplay.textContent = formatted;
    expressionDisplay.textContent = expression + " =";
    expression = formatted;
    justCalculated = true;

    renderHistory();
  } catch (error) {
    resultDisplay.textContent = error.message;
  }
}

function renderHistory() {
  const list = $("historyList");

  if (!history.length) {
    list.innerHTML = '<p class="empty">No calculations yet.</p>';
    return;
  }

  list.replaceChildren();

  history.forEach(item => {
    const row = document.createElement("div");
    row.className = "history-item";

    const small = document.createElement("small");
    small.textContent = item.expression;

    const strong = document.createElement("strong");
    strong.textContent = "= " + item.result;

    row.append(small, strong);

    row.addEventListener("click", () => {
      expression = item.result;
      justCalculated = false;
      updateDisplay();
      preview();
    });

    list.appendChild(row);
  });
}

document.querySelectorAll("[data-value]").forEach(button => {
  button.addEventListener("click", () => {
    insert(button.dataset.value);
  });
});

document.querySelectorAll("[data-action]").forEach(button => {
  button.addEventListener("click", () => {
    const action = button.dataset.action;

    if (action === "clear") clearAll();
    if (action === "delete") deleteLast();
    if (action === "calculate") calculateResult();

    if (action === "sign") {
      if (justCalculated) {
        expression = "(-" + expression + ")";
        justCalculated = false;
      } else if (expression) {
        expression = "(-" + expression + ")";
      } else {
        expression = "-";
      }

      updateDisplay();
      preview();
    }
  });
});

// Theme switching
document.querySelectorAll(".theme").forEach(button => {
  button.addEventListener("click", () => {
    document.body.dataset.theme = button.dataset.theme;

    document.querySelectorAll(".theme").forEach(item => {
      item.classList.toggle("active", item === button);
    });
  });
});

// Scientific mode
$("modeToggle").addEventListener("click", () => {
  isScientific = !isScientific;

  scientificGrid.classList.toggle("show", isScientific);

  $("modeLabel").textContent = isScientific
    ? "SCIENTIFIC MODE"
    : "STANDARD MODE";

  $("modeToggle").textContent = isScientific
    ? "STANDARD ↗"
    : "SCIENTIFIC ↗";
});

// Angle mode shortcut
$("modeLabel").addEventListener("click", () => {
  angleMode = angleMode === "DEG" ? "RAD" : "DEG";
  $("modeLabel").textContent =
    (isScientific ? "SCIENTIFIC" : "STANDARD") +
    " MODE • " + angleMode;

  preview();
});

// History
$("historyToggle").addEventListener("click", () => {
  $("historyPanel").classList.add("open");
});

$("closeHistory").addEventListener("click", () => {
  $("historyPanel").classList.remove("open");
});

$("historyClear").addEventListener("click", () => {
  history = [];
  renderHistory();
});

// Copy result
$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(resultDisplay.textContent);
    $("copyBtn").textContent = "✓ Copied!";
    setTimeout(() => {
      $("copyBtn").textContent = "▣ Copy Result";
    }, 1500);
  } catch {
    $("copyBtn").textContent = "Copy unavailable";
  }
});

// Keyboard support
document.addEventListener("keydown", event => {
  if (/^[0-9.+\-*/()%!]$/.test(event.key)) {
    insert(event.key);
  } else if (event.key === "Enter") {
    event.preventDefault();
    calculateResult();
  } else if (event.key === "Backspace") {
    deleteLast();
  } else if (event.key === "Escape") {
    clearAll();
  }
});

$("year").textContent = new Date().getFullYear();

renderHistory();
updateDisplay();
