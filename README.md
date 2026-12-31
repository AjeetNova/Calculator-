<div align="center">

<img src="icon.svg" width="84" height="84" alt="Calculate App Icon">

<h1>Calculate</h1>

<p><strong>A modern, installable scientific calculator with smart tools, five colour themes, and offline support.</strong></p>

<p>
  <a href="https://ajeetnova.github.io/Calculator-/">
    <img src="https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-8b5cf6?style=for-the-badge&logo=githubpages&logoColor=white" alt="Live Demo">
  </a>
  <a href="https://github.com/ajeetnova/Calculator-">
    <img src="https://img.shields.io/badge/Source-GitHub-181717?style=for-the-badge&logo=github" alt="GitHub Repository">
  </a>
</p>

<br>

<img src="assets/preview.png" alt="Calculate — Desktop Preview" width="860">

</div>

---

## About

**Calculate** is a responsive scientific calculator web application and Progressive Web App (PWA) built with HTML5, CSS3, and vanilla JavaScript. Designed for phones, tablets, and desktop browsers, it runs with zero external JavaScript frameworks and evaluates mathematical expressions safely using a custom recursive-descent parser (no `eval()` or `Function()`).

**Live Website:** [https://ajeetnova.github.io/Calculator-/](https://ajeetnova.github.io/Calculator-/)

---

## Features

### Basic & Scientific Calculator
- Addition, subtraction, multiplication, division, percentage, and decimal calculations
- Smart positive/negative toggle (`±`), brackets `(` `)`, clear all (`AC`), and single-character delete (`DEL`)
- Trigonometric functions: `sin`, `cos`, `tan` with `DEG` / `RAD` angle switching
- Logarithms & powers: `log` (base 10), `ln`, square root (`√`), square (`x²`), and exponentiation (`xʸ`)
- **`2nd` Inverse Mode:** `sin⁻¹` (`asin`), `cos⁻¹` (`acos`), `tan⁻¹` (`atan`), `10ˣ`, `eˣ`, cube root (`∛`), `x³`, reciprocal (`1/x`), ceiling (`⌈x⌉`), and floor (`⌊x⌋`)
- Extra functions & constants: factorial (`x!`), absolute value (`abs`), `π`, Euler's number (`e`), and `Ans`
- Implicit multiplication support (for example: `2π`, `2sin(30)`, `(2+3)(4+5)`)
- Safe error handling for division by zero, negative square roots, inverse trig domain errors, non-positive logarithms, undefined tangents, factorial overflow, and malformed expressions
- Switch smoothly between **Scientific** and **Standard** modes
- Full keyboard support (`Enter`, `Backspace`, `Esc`, digits, operators, and brackets)

### Live Calculation Preview
- Evaluates valid expressions continuously as you type
- Shows clear, human-readable error hints for incomplete or invalid syntax
- Keeps the final result prominent with one-click copy to clipboard

### Memory Functions
- `MC` (Memory Clear), `MR` (Memory Recall), `M+` (Add to Memory), `M−` (Subtract from Memory), and `Ans` (Previous Answer)
- Visual memory indicator badge in the display whenever a value is stored
- Memory and previous answer persist in `localStorage`

### Calculation History
- Saves completed expressions, results, angle unit (`DEG`/`RAD`), and timestamps in `localStorage`
- Instant **search bar** to filter past calculations and **Export (`.txt`)** download
- Click any entry to reload its expression, or tap `Ans` to insert its result
- Delete individual entries or clear all history
- Persists across page refreshes

### Smart Tools
- **Unit Converter (7 Offline Categories)**
  - **Length:** Meter, Kilometer, Centimeter, Millimeter, Mile, Foot, Inch
  - **Weight:** Kilogram, Gram, Milligram, Pound, Ounce
  - **Temperature:** Celsius, Fahrenheit, Kelvin (with absolute zero validation)
  - **Area:** Square Meter, Square Kilometer, Square Centimeter, Square Foot, Square Inch, Acre, Hectare
  - **Data Storage:** Byte, Kilobyte, Megabyte, Gigabyte, Terabyte
  - **Speed:** m/s, km/h, mph, knot
  - **Time:** Second, Minute, Hour, Day, Week
  - Live conversion, unit swap button, conversion ratio hint, and **Use in Calculator** button
- **Fraction Calculator**
  - Addition, subtraction, multiplication, and division
  - Automatic GCD simplification with visual stacked fraction display
  - Shows mixed number form (when improper) and decimal equivalent
  - Prevents empty fields, non-integer inputs, zero denominators, and division by zero
- **Percent & Discount Calculator**
  - Three instant modes: `% of Y`, `X is % of Y`, and `Discount` (final price + savings amount)
  - **Use in Calculator** button to drop results right into the main display

### Five Premium Colour Themes & Appearance
| Theme | Palette |
|---|---|
| **Midnight** | Black & Purple |
| **Ocean** | Navy & Blue |
| **Gold** | Black & Gold |
| **Emerald** | Dark Green |
| **Rose** | Dark Pink |

- Every theme supports both **Dark** and **Light** appearance modes
- Selected theme and appearance are remembered locally and synced with the browser theme colour

### Settings Panel
- Slide-over settings drawer with:
  - Dark / Light appearance switcher and visual swatch cards for all five colour themes
  - Decimal precision (`4`, `6`, `8`, `10`, or `12` digits) and number format (**Standard** / **Scientific**)
  - Angle unit (`DEG` / `RAD`), **Keypad Size** (`Compact` / `Normal` / `Large`), and **Thousands Separator** (`1,234,567.89`)
  - **Button Sound** (Web Audio API), **Haptic Vibration**, and **Auto-Copy on Equals**
  - **Save History**, **Restore Last Expression**, and **Keep Screen Awake** (Wake Lock API)
  - Keyboard shortcuts reference, local storage summary, **Check Update**, **Export History**, and one-click reset

### Progressive Web App (PWA), Install Guide & Offline Support
- Web App Manifest (`manifest.json`) configured for standalone home screen installation
- Custom vector app icon (`icon.svg`) and PNG icons (`assets/icon-192.png`, `assets/icon-512.png`)
- In-app **Install App & Features** modal with live 1-click install prompt (when supported), step-by-step instructions for Android Chrome/Edge, iPhone/iPad Safari, and Desktop Chrome/Edge, Share/Copy Link, and a complete overview of real features
- Non-blocking font loading, deferred script execution, and event delegation for fast load times
- Service Worker (`sw.js`) caches only same-origin application files (`index.html`, `style.css`, `script.js`, `manifest.json`, and app icons) with automatic old-cache cleanup
- Works offline after the first successful online visit

---

## Technologies Used

- **HTML5** — Semantic markup, accessibility labels, PWA metadata
- **CSS3** — CSS custom properties for theming, Grid/Flexbox responsive layouts, smooth transitions
- **Vanilla JavaScript (ES6+)** — Safe recursive-descent math parser, `localStorage` persistence, Web Audio API, Service Worker API
- **GitHub Pages** — Static hosting & deployment

---

## Project Structure

```text
Calculator-/
│
├── index.html          # Main application markup & metadata
├── style.css           # Design system, 5 Dark/Light themes, responsive layouts
├── script.js           # Safe math engine, tools, memory, history, settings & PWA logic
├── manifest.json       # Web App Manifest for installability
├── sw.js               # Service Worker for offline caching
├── icon.svg            # Vector app icon
├── README.md           # Project documentation
│
└── assets/
    ├── icon-192.png    # 192×192 PNG app icon (Android / iOS)
    ├── icon-512.png    # 512×512 PNG app icon (PWA splash / maskable)
    └── preview.png     # Application screenshot
```

---

## Running Locally & Installing

### Run Locally
1. Clone this repository:
   ```bash
   git clone https://github.com/ajeetnova/Calculator-.git
   cd Calculator-
   ```
2. Serve the directory with any static HTTP server (required for Service Worker & PWA testing), for example:
   ```bash
   python3 -m http.server 8000
   ```
3. Open `http://localhost:8000` in your browser.

### Install as an App (PWA)
1. Visit [https://ajeetnova.github.io/Calculator-/](https://ajeetnova.github.io/Calculator-/).
2. On supported browsers (Chrome, Edge, Android browsers), click **Install App** in the top bar or inside **Settings**.
3. On iOS Safari, tap **Share** → **Add to Home Screen**.

---

## Developer

**Ajeet Vishwakarma**
- GitHub: [@ajeetnova](https://github.com/ajeetnova)
- Repository: [ajeetnova/Calculator-](https://github.com/ajeetnova/Calculator-)
- Live Site: [https://ajeetnova.github.io/Calculator-/](https://ajeetnova.github.io/Calculator-/)

---

<div align="center">
  <sub>Calculate — Smart calculations. Simple experience.</sub>
</div>
